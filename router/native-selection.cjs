'use strict';

const { randomUUID } = require('node:crypto');
const { AUTO } = require('./model-selection.cjs');
const { loadHost } = require('./host.cjs');
const { prepareNativeSelection, peekNativeSelectionFailure } = require('./adapter.cjs');

const ROUTE_DEADLINE_MS = 600000;

function isAuto(selection) {
  return selection?.provider === AUTO.provider && selection?.model === AUTO.model;
}

function sameSelection(left, right) {
  return left?.provider === right?.provider && left?.model === right?.model && left?.reasoningEffort === right?.reasoningEffort;
}

function isRouteMessage(agent, message) {
  return message?.role === 'user' && (message.source?.kind === 'user' ||
    (agent.session.header.origin === 'subagent' && message.source?.kind === 'agent-message'));
}

function routeMessages(agent, messages) {
  return messages.filter(message => isRouteMessage(agent, message));
}

function stepKey(turn, step) { return String(turn) + ':' + String(step); }
function messageKey(messages) { return messages.map(message => message.id).join('|'); }
function sessionEventKey(event) {
  if (!Number.isSafeInteger(event?.seq)) return null;
  const data = event.data ?? {};
  return [event.type, event.seq, data.turn ?? '', data.step ?? '', data.id ?? '', data.message?.id ?? '',
    data.message?.toolCallId ?? data.message?.source?.callId ?? ''].join(':');
}

function rememberOffset(work, event) {
  if (work.offsets.length < 96 && Number.isSafeInteger(event.seq)) work.offsets.push(event.seq);
  else work.complete = false;
}

function completedPrior(work) {
  if (!work || !work.complete || !work.stepClosed || !work.stepAccepted || !work.userId ||
      !work.assistantId || !work.executed) return null;
  return { ...work.executed, complete: true, turn: work.turnSeq, nativeTurn: work.turn,
    userId: work.userId, assistantId: work.assistantId, offsets: work.offsets };
}

function errorCode(error) {
  const code = error?.failure?.code ?? error?.code;
  return typeof code === 'string' && code.length > 0 && code.length <= 128 ? code : 'PROVIDER_ERROR';
}

const CLEARED_RUNTIME_CONTEXT = '<system-reminder>\nCurrent runtime context: none. Earlier runtime-context snapshots no longer apply.\n</system-reminder>';

function runtimeContextMessage(retained, sections, createUserMessage) {
  if (retained === undefined && sections.length === 0) return undefined;
  if (retained !== null && retained !== undefined && retained.sections !== undefined &&
      JSON.stringify(retained.sections) === JSON.stringify(sections)) return undefined;
  const body = sections.map(section => section.text).join('\n\n')
    .replace(/<\/system-reminder\s*>/giu, tag => '<\\' + tag.slice(1));
  const intro = retained === undefined
    ? 'The following information describes your current session:'
    : 'The following information describes your current session. It replaces earlier versions of this context, including any retained in conversation summaries.';
  const text = sections.length === 0 ? CLEARED_RUNTIME_CONTEXT
    : '<system-reminder>\n' + intro + '\n\n' + body + '\n</system-reminder>';
  return createUserMessage({ content: [{ type: 'text', text }],
    source: { kind: 'runtime-context', form: 'snapshot', sections } });
}

async function registerNativeSelection(ctx, { getPlan, record, readHistory, benchmarkCatalog }) {
  const [agentApi, toolPipeline, promptApi, llmApi] = await Promise.all([
    loadHost('@deepseek-ai/dsh-agent'),
    loadHost('@deepseek-ai/dsh-tools/pipeline'),
    loadHost('@deepseek-ai/dsh-system-prompt'),
    loadHost('@deepseek-ai/dsh-llm'),
  ]);
  const { assembleContextFor } = agentApi;
  const { ToolStep } = toolPipeline;
  const { renderContextSections } = promptApi;
  const { createUserMessage } = llmApi;
  const logger = ctx.logger('dsh-router');
  const states = new Map();
  const disposers = new Map();
  const globalDisposers = [];

  function logFailure(label, error) {
    logger.warn(label + ': ' + errorCode(error));
  }

  async function recordSafely(sessionId, summary) {
    try { await record(sessionId, structuredClone(summary)); }
    catch (error) { logFailure('failed to record native route history', error); }
  }

  function selectProgrammatically(agent, state, selection) {
    state.programmaticSelection += 1;
    try { agent.model.select(selection); }
    finally { state.programmaticSelection -= 1; }
  }

  async function restoreAuto(agent, state) {
    if (!state.autoEnabled) return false;
    const previous = agent.model.current();
    if (isAuto(previous)) { state.activeRoute = previous; return true; }
    await ctx.llm.resolveCallConfig(AUTO);
    if (!state.autoEnabled || !sameSelection(previous, agent.model.current())) return false;
    selectProgrammatically(agent, state, AUTO);
    state.activeRoute = AUTO;
    state.selection = null;
    state.pendingRequestId = null;
    return true;
  }

  async function prepare(agent, messages, signal) {
    const latestUser = routeMessages(agent, messages).at(-1);
    if (!latestUser) return null;
    const routeTimer = AbortSignal.timeout(ROUTE_DEADLINE_MS);
    const routeSignal = signal ? AbortSignal.any([signal, routeTimer]) : routeTimer;
    const modelSelection = agent.model.current() ?? AUTO;
    const toolStep = ToolStep.capture(agent.ctx.tools, agent);
    const assembly = await agent.ctx.systemPrompt.assemble({
      ...assembleContextFor(agent, routeSignal), modelSelection, toolStep,
    });
    routeSignal.throwIfAborted();
    const system = assembly.systemUpdates(false).flatMap(update => Array.isArray(update.message.content)
      ? update.message.content.filter(block => block.type === 'text').map(block => block.text)
      : []).join('\n\n');
    const requestMessages = [...agent.session.deriveMessages(), ...messages];
    const state = states.get(agent.session.id);
    const context = runtimeContextMessage(state?.runtimeContextRetained, renderContextSections(assembly), createUserMessage);
    if (context) requestMessages.push(context);
    const header = agent.session.requestHeader();
    const controls = header?.config ?? {};
    const maxTokens = header?.adapterDefaults?.maxTokens === true
      ? undefined : controls.maxTokens ?? agent.options.maxTokens;
    const opts = { messages: requestMessages, system: system || undefined, tools: assembly.tools,
      sessionId: agent.session.id, temperature: controls.temperature, maxTokens, stop: controls.stop,
      nativeRouteInputKey: messageKey(routeMessages(agent, messages)) };
    const turn = { session: agent.session, userId: latestUser.id, human: latestUser,
      nativeTurn: (state.prior?.nativeTurn ?? 0) + 1, prior: state.prior ?? null, previous: null,
      toolCount: 0, usedTools: 0, toolProof: false, complete: false, offsets: [] };
    const result = await prepareNativeSelection(ctx, { getPlan, benchmarkCatalog }, opts, turn, routeSignal);
    routeSignal.throwIfAborted();
    return result;
  }

  function pendingMessages(agent) {
    // AgentLoop claims next-step messages before one queued next-turn prompt.
    return [...agent.inbox.nextStep, ...agent.inbox.nextTurn.slice(0, 1)];
  }

  async function commitSelection(agent, state, result, inputMessages) {
    if (!state.autoEnabled || !result) return null;
    if (!result.selection) {
      const previous = state.selection?.summary;
      const restored = await restoreAuto(agent, state);
      if (!restored) return result;
      if (['selected', 'auto_pending'].includes(previous?.status) && previous.requestId !== result.summary?.requestId) {
        await recordSafely(agent.session.id, {
          ...previous, status: 'cancelled', reasonCodes: [...previous.reasonCodes, 'route_unavailable_before_request'],
        });
      }
      state.selection = null;
      state.pendingRequestId = null;
      return result;
    }
    const summary = { ...result.summary, status: 'selected', responseStarted: false, attempts: [] };
    const previous = state.selection?.summary;
    const selectionSeqBefore = agent.session.seq;
    selectProgrammatically(agent, state, result.selection);
    summary.selectionSeq = agent.session.seq > selectionSeqBefore ? selectionSeqBefore : previous?.selectionSeq ?? null;
    if (['selected', 'auto_pending'].includes(previous?.status) && previous.requestId !== summary.requestId) {
      await recordSafely(agent.session.id, {
        ...previous, status: 'cancelled', reasonCodes: [...previous.reasonCodes, 'auto_intent_consumed'],
      });
    }
    state.activeRoute = result.selection;
    state.selection = { route: result.selection, summary, inputKey: messageKey(routeMessages(agent, inputMessages ?? [])) };
    state.pendingRequestId = summary.requestId;
    await recordSafely(agent.session.id, summary);
    return { ...result, summary };
  }

  async function selectStablePending(agent, state, getMessages, signal) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      signal?.throwIfAborted();
      if (!state.autoEnabled) return null;
      const messages = getMessages();
      if (!routeMessages(agent, messages).length) return null;
      const before = messageKey(messages);
      const result = await prepare(agent, messages, signal);
      if (before !== messageKey(getMessages())) continue;
      if (!state.autoEnabled) return null;
      return commitSelection(agent, state, result, messages);
    }
    throw new Error('Auto routing input kept changing during preflight');
  }

  function startIdlePreflight(agent, state) {
    if (state.preflight || !state.autoEnabled || agent.status !== 'idle') return state.preflight;
    let job;
    try {
      job = agent.runMaintenance(async signal => {
        try {
          await state.rebuildPromise;
          await Promise.resolve();
          await selectStablePending(agent, state, () => pendingMessages(agent), signal);
        } catch (error) {
          logFailure('native route preflight failed', error);
          try { await restoreAuto(agent, state); }
          catch (restoreError) { logFailure('failed to restore Auto after preflight', restoreError); }
        }
      });
    } catch (error) {
      logFailure('could not start native route preflight', error);
      return undefined;
    }
    let tracked;
    tracked = Promise.resolve(job).finally(() => {
      if (state.preflight === tracked) state.preflight = null;
    });
    state.preflight = tracked;
    void tracked.catch(error => logFailure('native route preflight settled with an error', error));
    return tracked;
  }

  function ensureRequest(state, turn, step) {
    const key = stepKey(turn, step);
    const existing = state.requests.get(key);
    if (existing) return existing;
    const selected = state.selection?.summary;
    if (!state.autoEnabled || !selected || selected.actualCandidate == null ||
        (!['selected', 'auto_pending'].includes(selected.status) &&
          (selected.turn === turn && selected.step === step))) return null;
    const summary = structuredClone(selected);
    summary.requestId = state.pendingRequestId ?? randomUUID();
    summary.turn = turn;
    summary.step = step;
    summary.status = 'failed';
    summary.responseStarted = false;
    summary.attempts = [];
    state.pendingRequestId = null;
    state.requests.set(key, summary);
    return summary;
  }

  function finishRequest(state, key, summary, status, attempt) {
    if (state.requests.get(key) !== summary) return Promise.resolve(false);
    if (attempt) summary.attempts.push(attempt);
    summary.status = status;
    if (state.selection?.summary?.requestId === summary.requestId) state.selection.summary = summary;
    state.requests.delete(key);
    return recordSafely(state.agent.session.id, summary).then(() => true);
  }

  async function restorePrior(agent, state, lastRoute) {
    const history = readHistory(agent.session.id);
    lastRoute ??= history.find(row => row.turn !== null || row.status === 'selected' || row.status === 'auto_pending');
    const rows = history.filter(row => row.turn !== null && row.step !== null && row.status === 'success');
    const receipts = new Map(rows.map(row => [stepKey(row.turn, row.step), row]));
    const events = await agent.session.readEvents();
    const latestSelection = events.findLast(event => event.type === 'model/selection');
    if (!isAuto(agent.model.current()) && lastRoute?.actualRoute && lastRoute.selectionSeq != null &&
        latestSelection?.seq > lastRoute.selectionSeq && !isAuto(latestSelection.data) &&
        sameSelection(agent.model.current(), latestSelection.data)) {
      state.autoEnabled = false;
      state.selection = null;
      state.pendingRequestId = null;
    }
    const surface = new Set(agent.session.surface.nodes);
    let retainedContext;
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index];
      if (event.type !== 'user/message' || event.data?.source?.kind !== 'runtime-context') continue;
      if (retainedContext === undefined) retainedContext = null;
      if (!surface.has(event.seq)) continue;
      retainedContext = { seq: event.seq, sections: event.data.source.form === 'snapshot' ? event.data.source.sections : undefined };
      break;
    }
    state.runtimeContextRetained = retainedContext;
    let work = null;
    let prior = null;
    for (const event of events) {
      if (event.type === 'turn/start') {
        work = { turn: event.data.turn, turnSeq: event.seq, step: null, userId: null, assistantId: null, offsets: [],
          pendingTools: new Set(), complete: true, stepClosed: true, stepAccepted: false, executed: null };
        continue;
      }
      if (!work) continue;
      if (event.type === 'step/start') {
        if (!work.stepClosed || event.data.step !== (work.step ?? 0) + 1) work.complete = false;
        work.step = event.data.step; work.stepClosed = false; work.stepAccepted = false; work.pendingTools = new Set();
      } else if (event.type === 'user/message' && isRouteMessage(agent, event.data)) {
        if (work.userId) work.complete = false;
        work.userId = event.data.id; rememberOffset(work, event);
      } else if (event.type === 'assistant/attempt') {
        work.complete = false;
      } else if (event.type === 'assistant/message') {
        const message = event.data.message;
        const receipt = receipts.get(stepKey(event.data.turn, event.data.step));
        const route = receipt?.actualRoute;
        if (!route || event.data.turn !== work.turn || event.data.step !== work.step || event.data.interrupted ||
            message?.role !== 'assistant' || message.source?.kind !== 'model' ||
            message.source.provider !== route.provider || message.source.model !== route.model || !message.id || work.stepAccepted) {
          work.complete = false; continue;
        }
        work.stepAccepted = true; work.assistantId = message.id; rememberOffset(work, event);
        const identity = { planDigest: receipt.planDigest, category: receipt.decision?.category, domain: receipt.ranking?.domain,
          group: receipt.actualGroup, candidateId: receipt.actualCandidate, selectedGroup: receipt.group };
        if (work.executed && Object.keys(identity).some(key => identity[key] !== work.executed[key])) work.complete = false;
        work.executed = identity;
        for (const block of message.content ?? []) {
          if (block.type !== 'tool-call') continue;
          if (!block.id || work.pendingTools.has(block.id) || work.pendingTools.size >= 96) work.complete = false;
          else work.pendingTools.add(block.id);
        }
      } else if (event.type === 'tool/result') {
        const message = event.data.message;
        const callId = message?.toolCallId ?? message?.source?.callId;
        if (!work.stepAccepted || event.data.turn !== work.turn || event.data.step !== work.step ||
            message?.role !== 'tool' || !work.pendingTools.delete(callId)) work.complete = false;
        rememberOffset(work, event);
      } else if (event.type === 'step/end') {
        if (!work.stepAccepted || work.pendingTools.size || event.data.turn !== work.turn || event.data.step !== work.step) work.complete = false;
        work.stepClosed = true;
      } else if (event.type === 'turn/end') {
        if (event.data.turn === work.turn && event.data.reason?.kind === 'completed' && work.complete && work.stepClosed &&
            work.stepAccepted && work.userId && work.assistantId && work.executed) {
          prior = { ...work.executed, complete: true, turn: work.turnSeq, nativeTurn: work.turn,
            userId: work.userId, assistantId: work.assistantId, offsets: work.offsets };
        } else prior = null;
        work = null;
      }
    }
    state.prior = prior;
  }

  async function handleRequestError(state, payload, next) {
    const key = stepKey(payload.turn, payload.step);
    const summary = ensureRequest(state, payload.turn, payload.step);
    if (!summary) return next();
    const code = payload.failure?.code ?? 'PROVIDER_ERROR';
    const attempt = { id: summary.actualCandidate ?? payload.provider, outcome: 'failed', code };
    let action;
    try { action = await next(); }
    catch (error) {
      const cancelled = payload.signal?.aborted || code === 'ABORTED';
      await finishRequest(state, key, summary, cancelled ? 'cancelled' : summary.responseStarted ? 'interrupted' : 'failed',
        cancelled ? { ...attempt, outcome: 'cancelled', code: 'ABORTED' } : attempt);
      throw error;
    }
    if (payload.signal?.aborted || code === 'ABORTED') {
      await finishRequest(state, key, summary, 'cancelled', { ...attempt, outcome: 'cancelled', code: 'ABORTED' });
      return action;
    }
    if (action?.kind === 'retry') {
      summary.attempts.push(attempt);
      return action;
    }
    await finishRequest(state, key, summary, summary.responseStarted ? 'interrupted' : 'failed', attempt);
    return action;
  }

  function bindAgent(agent) {
    const existing = states.get(agent.session.id);
    if (existing?.agent === agent) return existing;
    const current = agent.model.current();
    let last;
    try { last = readHistory(agent.session.id).find(row =>
      row.turn !== null || row.status === 'selected' || row.status === 'auto_pending'); }
    catch (error) { logFailure('failed to read route history while attaching Agent', error); }
    const historyMatches = last?.selectionSeq != null && last.actualRoute && sameSelection(current, last.actualRoute) &&
      ['selected', 'auto_pending', 'success', 'failed', 'interrupted', 'cancelled'].includes(last.status);
    const state = { agent, autoEnabled: isAuto(current) || Boolean(historyMatches), programmaticSelection: 0,
      selection: historyMatches ? { route: current, summary: last } : null, pendingRequestId: null,
      activeRoute: current, requests: new Map(), preflight: null, prior: null, turnWork: null,
      runtimeContextRetained: undefined, rebuildPromise: null, seenSessionEvents: new Set() };
    states.set(agent.session.id, state);
    state.rebuildPromise = state.autoEnabled
      ? restorePrior(agent, state, last).catch(error => {
        logFailure('failed to rebuild native route history', error);
        state.prior = null;
      })
      : Promise.resolve();

    const dispose = agent.ctx.effect(() => {
      const stops = [];
      stops.push(agent.ctx.on('agent/inbox/inserted', ({ message }) => {
        if (state.autoEnabled && isRouteMessage(agent, message)) {
          startIdlePreflight(agent, state);
        }
      }));
      stops.push(agent.ctx.on('agent/pre-step', async ({ messages: claimedMessages, modelSelection, signal }, next) => {
        const decision = await next();
        await state.rebuildPromise;
        const users = routeMessages(agent, decision.kind === 'enter' ? decision.messages : []);
        const inputKey = messageKey(users);
        const selectedInputChanged = Boolean(state.selection && users.length && state.selection.inputKey !== inputKey);
        const currentPlanDigest = getPlan()?.digest ?? null;
        const selectedPlanChanged = Boolean(state.selection?.summary && state.selection.summary.planDigest !== currentPlanDigest);
        const routeStale = selectedInputChanged || selectedPlanChanged;
        if (!state.autoEnabled || (!isAuto(modelSelection) && !routeStale) ||
            decision.kind !== 'enter' || !users.length) {
          return decision;
        }
        const failedPreflight = peekNativeSelectionFailure(agent.session.id);
        if (isAuto(modelSelection) && !routeStale && failedPreflight?.inputKey === inputKey &&
            failedPreflight.summary.planDigest === currentPlanDigest) return decision;
        try {
          const result = await prepare(agent, decision.messages, signal);
          if (!result?.selection) {
            if (routeStale) {
              for (let index = claimedMessages.length - 1; index >= 0; index -= 1) {
                agent.inbox.prepend('next-turn', claimedMessages[index]);
              }
              await commitSelection(agent, state, result, decision.messages);
              return { kind: 'reject' };
            }
            return decision;
          }
          for (let index = claimedMessages.length - 1; index >= 0; index -= 1) {
            agent.inbox.prepend('next-turn', claimedMessages[index]);
          }
          try { await commitSelection(agent, state, result, decision.messages); }
          catch (error) {
            logFailure('failed to commit native model selection', error);
            return { kind: 'reject' };
          }
          return { kind: 'reject' };
        } catch (error) {
          logFailure('pre-step native route fallback failed', error);
          return decision;
        }
      }));
      stops.push(agent.ctx.on('agent/assistant-stream', async ({ frame }) => {
        if (frame.type === 'start') { ensureRequest(state, frame.turn, frame.step); return; }
        const key = stepKey(frame.turn, frame.step);
        const summary = state.requests.get(key);
        if (!summary) return;
        if (frame.type === 'chunk') {
          if (frame.chunk?.type !== 'finish') summary.responseStarted = true;
          return;
        }
        if (frame.outcome?.kind !== 'committed' || frame.outcome.eventType !== 'assistant/message') return;
        if (summary.interrupted) {
          await finishRequest(state, key, summary, 'cancelled', { id: summary.actualCandidate, outcome: 'cancelled', code: 'ABORTED' });
        } else {
          await finishRequest(state, key, summary, 'success', { id: summary.actualCandidate, outcome: 'success' });
        }
      }));
      stops.push(agent.ctx.on('agent/request-error', (payload, next) => handleRequestError(state, payload, next)));
      stops.push(agent.ctx.on('agent/turn-stopping', async () => {
        try { await restoreAuto(agent, state); }
        catch (error) { logFailure('failed to restore Auto after completed turn', error); }
      }));
      stops.push(agent.ctx.on('agent/error', async ({ error, turn, step }) => {
        const key = stepKey(turn, step);
        let summary = state.requests.get(key);
        if (!summary && state.autoEnabled && state.pendingRequestId && state.selection?.summary) {
          summary = structuredClone(state.selection.summary);
          summary.requestId = state.pendingRequestId ?? randomUUID();
          summary.turn = turn;
          summary.step = step;
          summary.responseStarted = false;
          summary.attempts = [];
          state.requests.set(key, summary);
        }
        if (!summary) return;
        const status = summary.responseStarted ? 'interrupted' : 'failed';
        await finishRequest(state, key, summary, status, { id: summary.actualCandidate, outcome: status, code: errorCode(error) });
        state.selection = null;
        state.pendingRequestId = null;
      }));
      return () => { for (const stop of stops) stop(); };
    }, 'dsh-router: native model selection');
    disposers.set(agent.session.id, dispose);
    return state;
  }

  const bindCreated = ctx.on('agent/created', async ({ agent, source }) => {
    const state = bindAgent(agent);
    if (source === 'startup' && agent.session.header.origin === 'subagent') {
      const parentState = states.get(agent.session.header.parentSession);
      const inheritedRoute = parentState?.autoEnabled &&
        sameSelection(agent.model.current(), parentState.agent.model.current());
      if (inheritedRoute) {
        const previous = agent.model.current();
        try {
          await ctx.llm.resolveCallConfig(AUTO);
          if (parentState.autoEnabled && sameSelection(previous, agent.model.current())) {
            state.autoEnabled = true;
            selectProgrammatically(agent, state, AUTO);
            state.activeRoute = AUTO;
            state.selection = null;
            state.pendingRequestId = null;
          }
        } catch (error) {
          logFailure('failed to enable inherited Auto routing for subagent', error);
        }
      }
    }
    if (state.autoEnabled && routeMessages(agent, pendingMessages(agent)).length) {
      void startIdlePreflight(agent, state);
    }
  });
  const unbindDisposed = ctx.on('agent/disposed', ({ agent }) => {
    const dispose = disposers.get(agent.session.id);
    if (dispose) { dispose(); disposers.delete(agent.session.id); }
    states.delete(agent.session.id);
  });
  const observeSession = ctx.on('session/event', async (session, event) => {
    const state = states.get(session.id);
    if (!state) return;
    const eventKey = sessionEventKey(event);
    if (eventKey !== null) {
      if (state.seenSessionEvents.has(eventKey)) return;
      state.seenSessionEvents.add(eventKey);
      if (state.seenSessionEvents.size > 256) state.seenSessionEvents.delete(state.seenSessionEvents.values().next().value);
    }
    if (event.type === 'user/message' && event.data?.source?.kind === 'runtime-context') {
      state.runtimeContextRetained = {
        seq: event.seq,
        sections: event.data.source.form === 'snapshot' ? event.data.source.sections : undefined,
      };
    } else if (state.runtimeContextRetained && typeof event.surfaceOp === 'object' &&
        event.sourceEventSeqs?.includes(state.runtimeContextRetained.seq)) {
      state.runtimeContextRetained = null;
    }
    if (event.type === 'model/selection') {
      if (state.programmaticSelection > 0) return;
      if (!isAuto(event.data)) {
        state.autoEnabled = false;
        if (state.selection?.summary && (state.pendingRequestId || ['selected', 'auto_pending'].includes(state.selection.summary.status))) {
          await recordSafely(session.id, { ...state.selection.summary, status: 'cancelled' });
        }
        state.activeRoute = event.data;
        state.selection = null;
        state.pendingRequestId = null;
        return;
      }
      state.autoEnabled = true;
      if (!state.turnWork) {
        state.rebuildPromise = restorePrior(state.agent, state).catch(error => {
          logFailure('failed to rebuild native route history', error);
          state.prior = null;
        });
      }
      // DSH has already captured the current step's selection. If Auto is
      // chosen mid-turn, restore that concrete route for native continuation;
      // the next user task is routed again at its own pre-step.
      if (state.agent.status === 'running' && state.activeRoute && !isAuto(state.activeRoute)) {
        const userId = state.turnWork?.userId;
        let planDigest = null;
        try { planDigest = getPlan()?.digest ?? null; }
        catch (error) { logFailure('could not snapshot plan for pending Auto intent', error); }
        const pending = { requestId: randomUUID(), turn: null, step: null, planDigest,
          group: null, source: null, reasonCodes: ['auto_pending_native_turn'], ledger: [], exclusions: [], attempts: [],
          actualCandidate: null, actualRoute: state.activeRoute, actualGroup: null,
          status: 'auto_pending', responseStarted: false };
        const selectionSeqBefore = session.seq;
        selectProgrammatically(state.agent, state, state.activeRoute);
        pending.selectionSeq = session.seq > selectionSeqBefore ? selectionSeqBefore : state.selection?.summary?.selectionSeq ?? null;
        state.selection = { route: state.activeRoute, summary: pending, inputKey: userId ? messageKey([{ id: userId }]) : '' };
        state.pendingRequestId = null;
        await recordSafely(session.id, pending);
        return;
      }
      state.activeRoute = AUTO;
      state.selection = null;
      state.pendingRequestId = null;
      return;
    }
    if (event.type === 'turn/start') {
      if (state.prior && state.prior.nativeTurn + 1 !== event.data.turn) state.prior = null;
      state.turnWork = { turn: event.data.turn, turnSeq: event.seq, step: null, userId: null,
        assistantId: null, offsets: [], pendingTools: new Set(), complete: true, stepClosed: true,
        stepAccepted: false, executed: null, toolCount: 0, toolError: false, toolProof: false };
      return;
    }
    const work = state.turnWork;
    if (!work) return;
    if (event.type === 'step/start') {
      if (!work.stepClosed || event.data.step !== (work.step ?? 0) + 1) work.complete = false;
      work.step = event.data.step;
      work.stepClosed = false;
      work.stepAccepted = false;
      work.pendingTools = new Set();
      work.toolError = false;
      return;
    }
    if (event.type === 'user/message') {
      if (!isRouteMessage(state.agent, event.data)) return;
      if (work.userId) { work.complete = false; state.prior = null; }
      work.userId = event.data.id;
      rememberOffset(work, event);
      return;
    }
    if (event.type === 'assistant/attempt') {
      work.complete = false;
      return;
    }
    if (event.type === 'assistant/message') {
      const message = event.data.message;
      // DSH rc.4 can deliver the committed assistant message through the
      // session event stream without emitting the older assistant-stream
      // outcome frame. Reuse the same request receipt so native routing
      // history still reaches success (and create it if the start frame was
      // omitted by the Host).
      const summary = ensureRequest(state, event.data.turn, event.data.step);
      if (event.data.interrupted && summary) summary.interrupted = true;
      const route = summary?.actualRoute;
      if (!route || event.data.turn !== work.turn || event.data.step !== work.step ||
          event.data.interrupted || message?.role !== 'assistant' || message.source?.kind !== 'model' ||
          message.source.provider !== route.provider || message.source.model !== route.model || !message.id || work.stepAccepted) {
        work.complete = false;
        return;
      }
      work.assistantId = message.id;
      work.stepAccepted = true;
      rememberOffset(work, event);
      work.executed = { planDigest: summary.planDigest, category: summary.decision?.category,
        domain: summary.ranking?.domain, group: summary.actualGroup, candidateId: summary.actualCandidate,
        selectedGroup: summary.group };
      for (const block of message.content ?? []) {
        if (block.type !== 'tool-call') continue;
        if (!block.id || work.pendingTools.has(block.id) || work.pendingTools.size >= 96) work.complete = false;
        else work.pendingTools.add(block.id);
      }
      if (summary && !(message.content ?? []).some(block => block.type === 'tool-call')) {
        // Wait for turn/end before committing success. A late abort/error must
        // still be able to replace this provisional assistant message.
        summary.pendingSuccess = true;
      }
      return;
    }
    if (event.type === 'tool/result') {
      work.toolCount += 1;
      const result = event.data.message;
      const callId = result?.toolCallId ?? result?.source?.callId;
      if (!work.stepAccepted || event.data.turn !== work.turn || event.data.step !== work.step ||
          result?.role !== 'tool' || !work.pendingTools.delete(callId)) {
        work.complete = false;
        work.toolError = true;
      } else if (result.isError) {
        work.toolError = true;
        work.toolProof = false;
      } else if (!work.pendingTools.size && !work.toolError) {
        work.toolProof = true;
      }
      rememberOffset(work, event);
      return;
    }
    if (event.type === 'step/end') {
      if (!work.stepAccepted || work.pendingTools.size || event.data.turn !== work.turn || event.data.step !== work.step) {
        work.complete = false;
      }
      work.stepClosed = true;
      const key = stepKey(work.turn, work.step);
      const summary = state.requests.get(key);
      if (summary && !summary.pendingSuccess && work.complete && !work.toolError &&
          event.data.turn === work.turn && event.data.step === work.step) {
        await finishRequest(state, key, summary, 'success', { id: summary.actualCandidate, outcome: 'success' });
      }
      return;
    }
    if (event.type !== 'turn/end') return;
    if (event.data.turn === work.turn && event.data.reason?.kind === 'completed' && work.complete &&
        work.stepClosed && work.stepAccepted && work.userId && work.assistantId && work.executed) {
      state.prior = completedPrior(work);
    } else {
      state.prior = null;
    }
    if (event.data.reason?.kind === 'aborted') {
      const writes = [];
      for (const [key, summary] of state.requests) {
        if (summary.turn === event.data.turn) {
          writes.push(finishRequest(state, key, summary, 'cancelled',
            { id: summary.actualCandidate, outcome: 'cancelled', code: 'ABORTED' }));
        }
      }
      await Promise.all(writes);
    } else if (event.data.reason?.kind === 'completed') {
      const writes = [];
      for (const [key, summary] of state.requests) {
        if (summary.turn === event.data.turn && summary.pendingSuccess) {
          writes.push(finishRequest(state, key, summary, 'success', { id: summary.actualCandidate, outcome: 'success' }));
        }
      }
      await Promise.all(writes);
    }
    state.turnWork = null;
  });
  globalDisposers.push(bindCreated, unbindDisposed, observeSession);

  for (const agent of ctx.agents.list()) {
    const state = bindAgent(agent);
    if (state.autoEnabled && routeMessages(agent, pendingMessages(agent)).length) startIdlePreflight(agent, state);
  }

  return () => {
    for (const dispose of globalDisposers) dispose();
    for (const state of states.values()) state.autoEnabled = false;
    for (const dispose of disposers.values()) dispose();
    states.clear();
    disposers.clear();
  };
}

module.exports = { registerNativeSelection };
