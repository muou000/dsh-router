'use strict';

const { createHash, randomUUID } = require('node:crypto');
const { decide } = require('./decision.cjs');
const { freezeCandidates, selectedCandidateIds, MAX_REASONING_VARIANTS } = require('./plan.cjs');
const { STRATEGY: DOMAIN_BALANCED, requestDomain, normalizeTaskProfile } = require('./benchmark-ranking.cjs');

const PROVIDER = 'dsh-router';
const MODEL = 'auto';
const MODEL_NAME = '自动 / Auto';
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

// Retain only event offsets and routing identities between turns. Read text again from
// the committed Session, where file and tool data still have their original types.
const MAX_STAGE_EVENTS = 96;
const MAX_IDLE_SESSIONS = 256;

function rememberEvent(state, event) {
  if (state.offsets.length < MAX_STAGE_EVENTS && Number.isSafeInteger(event.seq)) state.offsets.push(event.seq);
  else state.complete = false;
}

function acceptAssistant(state, event) {
  const { message, turn, step, interrupted } = event.data;
  const receipt = state.pendingReceipt;
  state.pendingReceipt = null;
  state.toolProof = false;
  state.toolError = false;
  if (!receipt || receipt.status !== 'success' || receipt.step !== step || turn !== state.nativeTurn ||
      step !== state.step || interrupted || message?.role !== 'assistant' || message.source?.kind !== 'model' ||
      message.source.provider !== PROVIDER || message.source.model !== MODEL || !message.id || state.stepAccepted) {
    state.complete = false;
    return;
  }
  const identity = { planDigest: receipt.planDigest, category: receipt.decision.category,
    domain: receipt.ranking?.domain, group: receipt.actualGroup, candidateId: receipt.actualCandidate, selectedGroup: receipt.group };
  if (state.executed && Object.keys(identity).some(key => identity[key] !== state.executed[key])) state.complete = false;
  state.executed = identity;
  state.assistantId = message.id;
  state.stepAccepted = true;
  for (const block of message.content ?? []) {
    if (block.type !== 'tool-call') continue;
    if (!block.id || state.pendingTools.has(block.id) || state.pendingTools.size >= MAX_STAGE_EVENTS) state.complete = false;
    else state.pendingTools.add(block.id);
  }
  rememberEvent(state, event);
}

function turnTracker(ctx) {
  const active = new Map();
  const completed = new Map();
  ctx.on('session/event', (session, event) => {
    const key = session.id;
    if (event.type === 'turn/start') {
      const prior = completed.get(key);
      completed.delete(key); // A manual, failed or interrupted next turn consumes the old history, too.
      active.set(key, { session, turn: event.seq, nativeTurn: event.data.turn, step: null, userId: null,
        prior: prior?.nativeTurn + 1 === event.data.turn ? prior : null, previous: null,
        toolCount: 0, usedTools: 0, offsets: [], pendingTools: new Set(), complete: true, stepClosed: true });
      return;
    }
    const state = active.get(key);
    if (!state) return;
    switch (event.type) {
      case 'step/start':
        if (!state.stepClosed || event.data.step !== (state.step ?? 0) + 1) state.complete = false;
        state.step = event.data.step;
        state.stepClosed = false;
        state.stepAccepted = false;
        state.pendingReceipt = null;
        break;
      case 'user/message':
        if (event.data?.source?.kind !== 'user') break;
        if (state.userId) { state.complete = false; state.prior = null; }
        state.userId = event.data.id;
        state.human = event.data;
        state.previous = null;
        state.usedTools = state.toolCount;
        rememberEvent(state, event);
        break;
      case 'assistant/attempt': state.complete = false; break;
      case 'assistant/message': acceptAssistant(state, event); break;
      case 'tool/result': {
        state.toolCount++;
        const result = event.data.message;
        if (!state.stepAccepted || event.data.turn !== state.nativeTurn || event.data.step !== state.step ||
            result?.role !== 'tool' || !state.pendingTools.delete(result.toolCallId)) {
          state.complete = false;
          state.toolError = true;
          state.toolProof = false;
        } else if (!state.pendingTools.size && !state.toolError) state.toolProof = true;
        rememberEvent(state, event);
        break;
      }
      case 'step/end':
        if (!state.stepAccepted || state.pendingTools.size || event.data.turn !== state.nativeTurn || event.data.step !== state.step) state.complete = false;
        state.stepClosed = true;
        break;
      case 'turn/end':
        if (event.data.turn === state.nativeTurn && event.data.reason?.kind === 'completed' && state.complete &&
            state.stepClosed && state.stepAccepted && state.userId && state.assistantId && state.executed) {
          completed.set(key, { ...state.executed, complete: true, turn: state.turn, nativeTurn: state.nativeTurn,
            userId: state.userId, assistantId: state.assistantId, offsets: state.offsets });
          if (completed.size > MAX_IDLE_SESSIONS) completed.delete(completed.keys().next().value);
        }
        active.delete(key);
        break;
    }
  });
  ctx.on('session/closed', session => { active.delete(session.id); completed.delete(session.id); });
  return active;
}

function historicalInput(turn, opts, plan) {
  const prior = turn?.prior;
  if (prior?.planDigest !== plan.digest || !turn?.session?.eventAt) return null;
  const accepted = [];
  for (const offset of prior.offsets) {
    let ev;
    try { ev = turn.session.eventAt(offset); } catch { return null; }
    if (!ev || !['user/message','assistant/message','tool/result'].includes(ev.type)) return null;
    const msg = ev.type === 'user/message' ? ev.data : ev.data.message;
    if (!msg?.id || !['user', 'assistant', 'tool'].includes(msg.role)) return null;
    accepted.push(msg);
  }
  // Only a continuous accepted prefix can be the scored stage. Compression or a
  // replay that omits a step drops this optional evidence, leaving current routing usable.
  const history = opts.messages.filter(m => m.role === 'assistant' || m.role === 'tool' || (m.role === 'user' && m.source?.kind === 'user'));
  const start = history.length - accepted.length - 1;
  if (start < 0 || history.at(-1)?.id !== turn.userId || accepted.some((msg,i) => history[start+i]?.id !== msg.id || history[start+i].role !== msg.role)) return null;
  return { stage: prior, messages: accepted };
}

async function requestDecision(llm, plan, opts, turn, signal) {
  const purpose = opts.purpose === 'main' ? undefined : opts.purpose;
  const user = opts.messages.findLast(m => m.role === 'user' && m.source?.kind === 'user');
  const current = !purpose && turn?.userId && user?.id === turn.userId ? user : undefined;
  const native = current && turn.human?.role === 'user' ? turn.human : undefined;
  const text = (native ?? current)?.content?.filter(b => b.type === 'text').map(b => b.text).join('\n');
  const continuation = Boolean(!purpose && turn?.previous && turn.toolCount > turn.usedTools);
  const evidence = current && !continuation ? historicalInput(turn, opts, plan) : null;
  const messages = native ? [...(evidence?.messages ?? []),native] : [];
  const previous = continuation && !turn.toolProof ? undefined : turn?.previous;
  const result = await decide(plan, { text, purpose, continuation, previous, messages,
    currentUserId: native?.id, precedingStage: evidence?.stage ?? null,
    historyPartial: (turn?.nativeTurn ?? 1) > (evidence ? 2 : 1) }, { llm, signal });
  if (plan.ranking?.strategy === DOMAIN_BALANCED && !purpose) {
    const userInput = native ?? user;
    const domainText = text ?? userInput?.content?.filter(b => b.type === 'text').map(b => b.text).join('\n');
    const domain = requestDomain(domainText, userInput?.content?.some(b => b.type === 'image' && !b.offloaded));
    const verified = ['model', 'inherited'].includes(result.taskProfile?.source);
    const unavailable = plan.decision?.type === 'model' && !verified;
    const difficulty = result.group === 'primary' ? 0.7 : 0.35;
    if (!result.taskProfile && !unavailable) {
      result.taskProfile = normalizeTaskProfile({ source: 'heuristic', difficulty, domains: [{ id: domain, weight: 1, essential: true }] });
    }
    Object.assign(result, { domain, taskProfileVerified: verified, taskProfileUnavailable: unavailable });
  }
  const affinity = result.source === 'inherited' && turn.toolProof && turn.complete ? turn.executed : evidence?.stage;
  if (turn && !purpose) {
    turn.previous = result;
    turn.usedTools = turn.toolCount;
    turn.toolProof = false;
  }
  return { result, prior: evidence?.stage ?? null, affinity: affinity ?? null };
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

async function prepareLedger(ctx, plan, decision, prior, opts, signal, benchmarkCatalog) {
  const { llm } = ctx;
  const antigravity = ctx.get?.('antigravityRoutingCapabilities');
  const { images, requirements } = requestSurface(opts);
  // One request ranks against a single imported snapshot even if a new file is
  // published while provider discovery or preparation is still in flight.
  const benchmarks = benchmarkCatalog?.snapshot?.() ?? benchmarkCatalog;
  const catalogs = new Map();
  const facts = new Map();
  const calls = new Map();
  const { temperature, maxTokens, stop } = opts;
  const selection = { category: decision.category, domain: decision.domain, preferredCandidateId: prior?.candidateId,
    preferredGroup: prior?.group, preferredCategory: plan.mode === 'custom_branches' ? prior?.category : null,
    preferredPlanDigest: prior?.planDigest, taskProfile: decision.taskProfile, taskProfileVerified: decision.taskProfileVerified,
    taskProfileUnavailable: decision.taskProfileUnavailable, restrictPrimary: decision.protected,
    skipTaskProfile: opts.purpose != null && opts.purpose !== 'main' };
  const selected = selectedCandidateIds(plan, decision.group, decision.category, selection);
  const benchmarkRanking = plan.ranking?.strategy === DOMAIN_BALANCED;
  const routeKey = (provider, model, effort) => JSON.stringify([provider, model, effort]);
  const pinnedRoutes = new Set(plan.candidates.filter(candidate => candidate.reasoningEffort !== undefined)
    .map(({ provider, model, reasoningEffort }) => routeKey(provider, model, reasoningEffort)));
  const reservedIds = new Set(plan.candidates.map(candidate => candidate.id));
  function variantId(id, effort) {
    const label = `${id} · ${effort}`;
    if (label.length <= 256 && !id.includes(' · ') && !effort.includes(' · ') && !reservedIds.has(label)) {
      reservedIds.add(label);
      return label;
    }
    for (let counter = 0; ; counter++) {
      const hash = createHash('sha256').update(JSON.stringify([id, effort, counter])).digest('hex').slice(0, 16);
      const key = `${id.slice(0, 96)} · ${effort.slice(0, 96)} · ${hash}`;
      if (!reservedIds.has(key)) {
        reservedIds.add(key);
        return key;
      }
    }
  }
  await Promise.all(plan.candidates.filter(c => selected.has(c.id)).map(async candidate => {
    const { id, provider, model, reasoningEffort, aaModelId } = candidate;
    const base = { available: false };
    facts.set(id, base);
    if (provider === PROVIDER) return;
    if (!catalogs.has(provider)) catalogs.set(provider, abortable(() => llm.listModels(provider), signal));
    let member;
    try {
      member = (await catalogs.get(provider)).find(entry => entry.id === model && entry.provider === provider);
    } catch {
      signal.throwIfAborted();
      return;
    }
    if (!member) return;

    async function prepare(route) {
      const config = { provider, model, reasoningEffort: route.reasoningEffort, temperature, maxTokens, stop };
      try {
        const call = await abortable(() => llm.prepareCall(config, signal), signal);
        const effort = call.config.reasoningEffort ?? member.reasoning?.defaultEffort;
        // Explicit variants must keep their requested effort through preparation.
        if (route.reasoningEffort !== undefined && call.config.reasoningEffort !== route.reasoningEffort) return null;
        const benchmarkMatch = benchmarkRanking ? benchmarks?.lookup(provider, model, effort ?? '', aaModelId ?? '') : undefined;
        calls.set(route.id, call);
        return { available: true, benchmarkMatch, reasoningEffort: effort,
          tools: provider === 'antigravity' ? antigravity?.tools : undefined,
          inputModalities: supportedModalities(member, call),
          contextWindow: contextWindow(llm, route, call, images, opts) };
      } catch {
        signal.throwIfAborted();
        // Preparation failures exclude only the affected route.
        return null;
      }
    }

    Object.assign(base, await prepare(candidate));
    if (!benchmarkRanking || selection.skipTaskProfile || decision.taskProfileUnavailable ||
        reasoningEffort !== undefined || aaModelId !== undefined || candidate.benchmarks?.length || !benchmarks) return;
    // The Host's listModels entries identify routes but omit reasoning metadata.
    let modelInfo;
    try {
      modelInfo = await abortable(() => llm.resolveModelInfo(provider, model, signal), signal);
    } catch {
      signal.throwIfAborted();
      return;
    }
    const efforts = [...new Set(modelInfo.reasoning?.efforts.map(effort => effort.id) ?? [])];
    const variants = efforts.filter(effort => {
      if (effort === base.reasoningEffort || pinnedRoutes.has(routeKey(provider, model, effort))) return false;
      const match = benchmarks.lookup(provider, model, effort);
      return match.status === 'matched' && match.benchmarks.length > 0;
    }).slice(0, MAX_REASONING_VARIANTS).map(effort => ({ ...candidate, id: variantId(id, effort), reasoningEffort: effort }));
    base.variants = await Promise.all(variants.map(async route => ({ candidate: route, facts: await prepare(route) })));
  }));
  return { ledger: freezeCandidates(plan, decision.group, requirements, facts, selection), calls };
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
async function* dispatch(ctx, opts, plan, turn, summary, signal, benchmarkCatalog) {
  if (!plan) { summary.status = 'missing_plan'; yield failure('PLAN_MISSING'); return; }
  signal.throwIfAborted();
  summary.planDigest = plan.digest;
  const { result: decision, prior, affinity } = await requestDecision(ctx.llm, plan, opts, turn, signal);
  const method = decision.source === 'inherited' ? 'inherited' : plan.mode === 'free_first' ? 'free_first' :
    ['model','extension','fixed','auxiliary'].includes(decision.source) ? decision.source : 'heuristic';
  summary.decision = { method, category: decision.category ?? null,
    simpleProbability: decision.pSimple, threshold: decision.threshold ?? null,
    competenceScore: decision.competence, applicability: decision.applicability,
    protection: decision.protected, assessmentEligible: decision.assessmentEligible,
    targetTurn: decision.assessmentEligible ? prior?.turn ?? null : null,
    inherited: decision.source === 'inherited', fallback: Boolean(decision.decisionFallback), singleGroup: decision.singleGroup };
  Object.assign(summary, { group: decision.group, source: decision.source, reasonCodes: decision.reasonCodes });
  const { calls, ledger } = await prepareLedger(ctx, plan, decision, affinity, opts, signal, benchmarkCatalog);
  summary.ledger = ledger.candidates.map(c => c.id);
  summary.exclusions = ledger.exclusions;
  summary.ranking = { ...ledger.ranking, positions: ledger.positions,
    preferredCandidateId: ledger.ranking.affinityApplied ? affinity?.candidateId ?? null : null };
  summary.actualGroup = null;
  if (!ledger.candidates.length) { summary.status = 'no_eligible_candidates'; yield failure('NO_ELIGIBLE'); return; }
  for (const candidate of ledger.candidates) {
    signal.throwIfAborted();
    const call = calls.get(candidate.id);
    summary.actualCandidate = candidate.id;
    summary.actualGroup = ledger.positions.find(position => position.id === candidate.id).group;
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

function createAdapter(ctx, { getPlan, record, benchmarkCatalog, deadlineMs = 600000 }, { LlmAdapter, resolveRetryPolicy }) {
  const active = turnTracker(ctx);
  return new class extends LlmAdapter {
    providerInfo(provider) { return { id: provider, name: 'DSH Router' }; }
    async listModels() { return [{ provider: PROVIDER, id: MODEL, name: MODEL_NAME }]; }
    async resolveModel(provider, model) {
      if (provider !== PROVIDER || model !== MODEL) throw new Error('Unknown automatic model route');
      const plan = getPlan();
      const windows = plan?.candidates.map(c => c.contextWindow) ?? [];
      // Omitting the modality field keeps the Host from converting images to
      // text handles before we can filter the concrete candidates. The Host
      // assembles a complete leading prompt and a complete current tool list.
      return { provider, id: model, name: MODEL_NAME, ...(windows.length && windows.every(n => Number.isSafeInteger(n) && n > 0)
        ? { context: { contextWindow: Math.min(...windows) } } : {}) };
    }
    providerRetryPolicy() { return resolveRetryPolicy({ mode: 'normal', maxRetries: 0 }, PROVIDER); }
    async *stream(opts) {
      const timer = AbortSignal.timeout(deadlineMs);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timer]) : timer;
      const turn = opts.purpose && opts.purpose !== 'main' ? null : active.get(opts.sessionId);
      const summary = newSummary(turn);
      if (turn) {
        if (turn.inFlight || turn.pendingReceipt) turn.complete = false;
        turn.inFlight = (turn.inFlight ?? 0) + 1;
      }
      let terminal;
      try {
        signal.throwIfAborted();
        for await (const chunk of dispatch(ctx, opts, getPlan(), turn, summary, signal, benchmarkCatalog)) {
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
          try {
            await record(opts.sessionId, summary);
            if (turn && terminal && turn.step === summary.step) turn.pendingReceipt = summary;
          } catch { terminal = failure('ROUTE_RECORD_FAILED'); }
        }
        if (turn) turn.inFlight--;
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
