'use strict';

const { randomUUID } = require('node:crypto');
const { classify } = require('./classify.cjs');
const { freezeCandidates } = require('./plan.cjs');

const PROVIDER = 'dsh-router';
const MODEL = 'auto';
const RETRYABLE = new Set(['RATE_LIMIT', 'TRANSPORT', 'SERVER', 'TIMEOUT', 'QUOTA', 'ACCOUNT_QUOTA', 'STREAM_CLOSED', 'EMPTY_RESPONSE']);
const KNOWN_ERRORS = new Set([...RETRYABLE, 'ABORTED', 'AUTH', 'INVALID_CREDENTIAL', 'MISSING_CREDENTIAL', 'CONTENT_REFUSED', 'CONTEXT_WINDOW_EXCEEDED', 'INVALID_REQUEST', 'UNSUPPORTED_REASONING_EFFORT', 'IMAGE_OFFLOAD_REQUIRED', 'INVALID_RESPONSE', 'NO_ADAPTER']);

function failureCode(error) {
  if (error?.name === 'AbortError') return 'ABORTED';
  const code = error?.failure?.code ?? error?.code;
  return KNOWN_ERRORS.has(code) ? code : 'PROVIDER_ERROR';
}

function failure(code) {
  return { type: 'finish', reason: { kind: code === 'ABORTED' ? 'aborted' : 'error', failure: { code, message: `DSH Router: ${code}` } } };
}

// Some catalog implementations do not accept a signal. Release the request even
// when discovery hangs. The outstanding promise has a rejection observer.
function abortable(op, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(() => { signal.throwIfAborted(); return op(); }).then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

function turnTracker(ctx) {
  const active = new Map();
  ctx.on('session/event', (session, event) => {
    const key = session.id;
    if (event.type === 'turn/start') {
      active.set(key, { turn: event.seq, step: null, userId: null, previous: null, toolCount: 0, usedTools: 0 });
      return;
    }
    const state = active.get(key);
    if (!state) return;
    if (event.type === 'turn/end') active.delete(key);
    if (event.type === 'step/start') state.step = event.data?.step ?? null;
    if (event.type === 'tool/result') state.toolCount++;
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') {
      state.userId = event.data.id;
      state.previous = null;
      state.usedTools = state.toolCount;
    }
  });
  ctx.on('session/closed', session => active.delete(session.id));
  return active;
}

function requestDecision(plan, opts, turn) {
  const purpose = opts.purpose === 'main' ? undefined : opts.purpose;
  const user = opts.messages.findLast(m => m.role === 'user' && m.source?.kind === 'user');
  // A late-loaded plugin or an auxiliary call may see the old human message
  // in history. Only a matching native event binds it to this turn.
  const current = !purpose && turn?.userId && user?.id === turn.userId ? user : undefined;
  const text = current?.content?.filter(b => b.type === 'text').map(b => b.text).join('\n');
  const continuation = Boolean(!purpose && turn?.previous && turn.toolCount > turn.usedTools);
  const result = classify(plan, { text, purpose, continuation, previous: turn?.previous });
  if (turn && !purpose) {
    turn.previous = result;
    turn.usedTools = turn.toolCount;
  }
  return result;
}

function requestSurface(opts) {
  const messages = opts.messages.map(({ role, content }) => ({ role, content }));
  const blocks = messages.flatMap(m => Array.isArray(m.content) ? m.content : []);
  const images = blocks.filter(b => b.type === 'image');
  const retainedImages = images.some(b => !b.offloaded);
  // Image references can contain large encoded payloads. Serialize only text
  // and tool data here; each candidate owns its visual projection and pricing.
  const inputBytes = Buffer.byteLength(JSON.stringify([opts.system, messages, opts.tools],
    (_key, value) => value?.type === 'image' ? { type: 'image-ref' } : value));
  return { images, requirements: {
    tools: Boolean(opts.tools?.length || messages.some(m => m.role === 'tool') || blocks.some(b => b.type === 'tool-call')),
    inputModalities: retainedImages ? ['text', 'image'] : ['text'],
    contextTokens: inputBytes + (opts.maxTokens ?? 0),
    // Without an image quote, per-token text prices cannot prove a hard cap.
    inputTokens: images.length ? undefined : inputBytes, outputTokens: opts.maxTokens,
  } };
}

function supportedModalities(member, prepared) {
  const advertised = member.inputModalities, exact = prepared.inputModalities;
  if (!exact || !advertised) return exact ?? advertised;
  return exact.filter(type => advertised.includes(type));
}

function contextWindow(llm, candidate, prepared, images, opts) {
  const known = [candidate.contextWindow, prepared.context?.contextWindow].filter(Number.isSafeInteger);
  if (!known.length) return undefined;
  let extraTokens = opts.maxTokens === undefined ? (prepared.config.maxTokens ?? 0) : 0;
  if (images.length) {
    const pricing = llm.imageRequestPricing?.(candidate.provider, candidate.model);
    if (pricing) {
      for (const price of pricing.priceImages(images)) extraTokens += price.visualTokens + Buffer.byteLength(price.text);
    }
    // Without candidate pricing only the text reservation is known. The
    // candidate still performs its authoritative image preflight at dispatch.
  }
  return Math.max(0, Math.min(...known) - extraTokens);
}

async function prepareLedger(llm, plan, group, opts, signal) {
  const { images, requirements } = requestSurface(opts);
  const catalogs = new Map();
  const facts = new Map();
  const calls = new Map();
  const { temperature, maxTokens, stop } = opts;
  await Promise.all(plan.candidates.map(async candidate => {
    const { id, provider, model, reasoningEffort } = candidate;
    facts.set(id, { available: false });
    if (provider === PROVIDER) return;
    try {
      if (!catalogs.has(provider)) catalogs.set(provider, abortable(() => llm.listModels(provider), signal));
      const member = (await catalogs.get(provider)).find(entry => entry.id === model && entry.provider === provider);
      if (!member) return;
      const config = { provider, model, reasoningEffort, temperature, maxTokens, stop };
      const prepared = await abortable(() => llm.prepareCall(config, signal), signal);
      facts.set(id, { available: true, inputModalities: supportedModalities(member, prepared),
        contextWindow: contextWindow(llm, candidate, prepared, images, opts) });
      calls.set(id, prepared);
    } catch {
      signal.throwIfAborted();
      // Membership and generation-bound preparation are both required. An
      // invalid/removed route affects its own eligibility only.
    }
  }));
  return { ledger: freezeCandidates(plan, group, requirements, facts), calls };
}

function candidateRequest(opts, call, signal) {
  const { system, tools, toolHistory, purpose, sessionId } = opts;
  const messages = opts.messages.map(message => {
    if (message.role !== 'assistant' || !message.source || message.source.replayState === undefined) return message;
    const { replayState, ...source } = message.source;
    return { ...message, source };
  });
  return { system, messages, tools, toolHistory, purpose, sessionId, ...call.config, signal };
}

function newSummary(turn) {
  return { requestId: randomUUID(), turn: turn?.turn ?? null, step: turn?.step ?? null,
    planDigest: null, group: null, source: null, reasonCodes: [], ledger: [], exclusions: [], attempts: [],
    actualCandidate: null, actualRoute: null, status: 'failed', responseStarted: false };
}

function routeOf({ provider, model, reasoningEffort }) {
  return { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) };
}

// The registration owns Host retry policy. Each frozen candidate is dispatched
// once; an adapter may have provider-internal retries outside the DSH protocol.
async function* dispatch(llm, opts, plan, turn, summary, signal) {
  if (!plan) { summary.status = 'missing_plan'; yield failure('PLAN_MISSING'); return; }
  signal.throwIfAborted();
  summary.planDigest = plan.digest;
  const decision = requestDecision(plan, opts, turn);
  Object.assign(summary, { group: decision.group, source: decision.source, reasonCodes: decision.reasonCodes });
  const { calls, ledger } = await prepareLedger(llm, plan, decision.group, opts, signal);
  summary.ledger = ledger.candidates.map(c => c.id);
  summary.exclusions = ledger.exclusions;
  if (!ledger.candidates.length) { summary.status = 'no_eligible_candidates'; yield failure('NO_ELIGIBLE'); return; }
  for (const candidate of ledger.candidates) {
    signal.throwIfAborted();
    const call = calls.get(candidate.id);
    summary.actualCandidate = candidate.id;
    summary.actualRoute = routeOf(call.config);
    const attempt = { id: candidate.id, outcome: 'failed' };
    summary.attempts.push(attempt);
    let iterator;
    let code = 'STREAM_CLOSED';
    try {
      iterator = call.stream(candidateRequest(opts, call, signal))[Symbol.asyncIterator]();
      while (true) {
        const item = await abortable(() => iterator.next(), signal);
        signal.throwIfAborted();
        if (item.done) break;
        const chunk = item.value;
        if (chunk.type !== 'finish') {
          // Even a block-start, tool fragment or usage record belongs to this
          // candidate once it has been passed to the Host.
          summary.responseStarted = true;
          yield chunk;
          continue;
        }
        if (chunk.reason.kind === 'aborted') { code = 'ABORTED'; break; }
        if (chunk.reason.kind === 'error') { code = failureCode(chunk.reason.failure); break; }
        attempt.outcome = 'success';
        summary.status = 'success';
        // The virtual route cannot own an underlying adapter's private replay state.
        yield { type: 'finish', reason: chunk.reason };
        return;
      }
    } catch (error) {
      code = failureCode(error);
    } finally {
      if (iterator?.return) {
        // On abort the provider sees the same signal. A misbehaving provider
        // must not hold the terminal cancellation or the deadline hostage.
        const closed = Promise.resolve().then(() => iterator.return());
        if (signal.aborted) closed.catch(() => {});
        else await abortable(() => closed, signal);
      }
    }
    if (signal.aborted) signal.throwIfAborted();
    attempt.code = code;
    if (code === 'ABORTED') { attempt.outcome = summary.status = 'cancelled'; yield failure(code); return; }
    if (summary.responseStarted || !RETRYABLE.has(code)) {
      attempt.outcome = summary.status = summary.responseStarted ? 'interrupted' : 'failed';
      yield failure(code);
      return;
    }
  }
  summary.status = 'exhausted';
  yield failure('CANDIDATES_EXHAUSTED');
}

function createAdapter(ctx, { getPlan, record, deadlineMs = 600000 }, { LlmAdapter, resolveRetryPolicy }) {
  const active = turnTracker(ctx);
  return new class extends LlmAdapter {
    listModels() { return Promise.resolve([]); } // Only the session-local menu action selects this route.
    async resolveModel(provider, model) {
      if (provider !== PROVIDER || model !== MODEL) throw new Error('Unknown automatic model route');
      const plan = getPlan();
      const windows = plan?.candidates.map(c => c.contextWindow) ?? [];
      // Omitting the modality field keeps the Host from converting images to
      // text handles before we can filter the concrete candidates. The Host
      // assembles a complete leading prompt and a complete current tool list.
      return { provider, id: model, name: '自动', ...(windows.length && windows.every(n => Number.isSafeInteger(n) && n > 0)
        ? { context: { contextWindow: Math.min(...windows) } } : {}) };
    }
    providerRetryPolicy() { return resolveRetryPolicy({ mode: 'normal', maxRetries: 0 }, PROVIDER); }
    async *stream(opts) {
      const timer = AbortSignal.timeout(deadlineMs);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timer]) : timer;
      const turn = opts.purpose && opts.purpose !== 'main' ? null : active.get(opts.sessionId);
      const summary = newSummary(turn);
      let terminal;
      try {
        signal.throwIfAborted();
        for await (const chunk of dispatch(ctx.llm, opts, getPlan(), turn, summary, signal)) {
          if (chunk.type === 'finish') terminal = chunk;
          else yield chunk;
        }
      } catch (error) {
        const code = signal.aborted ? (opts.signal?.aborted ? 'ABORTED' : 'ROUTE_DEADLINE') : failureCode(error);
        summary.status = code === 'ABORTED' ? 'cancelled' : code === 'ROUTE_DEADLINE' ? 'timed_out' : summary.responseStarted ? 'interrupted' : 'failed';
        const last = summary.attempts.at(-1);
        if (last) Object.assign(last, { outcome: summary.status, code });
        terminal = failure(code);
      } finally {
        if (!terminal) {
          summary.status = 'cancelled';
          const last = summary.attempts.at(-1);
          if (last) Object.assign(last, { outcome: 'cancelled', code: 'ABORTED' });
        }
        if (opts.sessionId) {
          try { await record(opts.sessionId, summary); }
          catch { terminal = failure('ROUTE_RECORD_FAILED'); }
        }
      }
      yield terminal;
    }
  }();
}

async function registerAdapter(ctx, options) {
  const host = await require('./host.cjs').loadHost('@deepseek-ai/dsh-llm');
  return ctx.llm.registerAdapter([PROVIDER], createAdapter(ctx, options, host));
}

module.exports = { registerAdapter, createAdapter };
