'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const host = require('../router/host.cjs');
const adapter = require('../router/adapter.cjs');
const { compilePlan } = require('../router/plan.cjs');

const originalLoadHost = host.loadHost;
const originalPrepareNativeSelection = adapter.prepareNativeSelection;
let selections;

host.loadHost = async name => ({
  '@deepseek-ai/dsh-agent': { assembleContextFor: () => ({}) },
  '@deepseek-ai/dsh-tools/pipeline': { ToolStep: { capture: () => ({}) } },
  '@deepseek-ai/dsh-system-prompt': { renderContextSections: () => [], },
  '@deepseek-ai/dsh-llm': { createUserMessage: value => value },
}[name]);
adapter.prepareNativeSelection = async (_ctx, _services, opts, turn) => {
  selections.push({ sessionId: opts.sessionId, source: turn.human.source.kind });
  const selection = { provider: 'fixture', model: `${opts.sessionId}-routed` };
  return {
    summary: { requestId: `${opts.sessionId}-request`, planDigest: 'plan', actualCandidate: 'candidate',
      actualRoute: selection, actualGroup: 'regular', reasonCodes: [], attempts: [], decision: {}, ranking: {} },
    selection,
  };
};
const { registerNativeSelection } = require('../router/native-selection.cjs');

function listeners() {
  const values = new Map();
  return {
    add(name, listener) {
      const list = values.get(name) ?? [];
      list.push(listener); values.set(name, list);
      return () => values.set(name, list.filter(item => item !== listener));
    },
    async emit(name, ...args) {
      for (const listener of values.get(name) ?? []) await listener(...args);
    },
  };
}

function makeAgent(id, { selection, origin, parentSession } = {}) {
  const global = makeAgent.global;
  const scoped = listeners();
  const events = [];
  let seq = 0;
  let current = selection ?? { provider: 'dsh-router', model: 'auto' };
  const session = {
    id, header: { id, origin, parentSession }, surface: { nodes: [] },
    get seq() { return seq; },
    deriveMessages: () => [], requestHeader: () => ({ config: {} }), readEvents: async () => events,
  };
  const agent = {
    session, status: 'idle', options: {}, inbox: { nextStep: [], nextTurn: [] },
    ctx: {
      tools: {}, systemPrompt: { assemble: async () => ({ tools: [], systemUpdates: () => [] }) },
      effect(callback) { return callback(); },
      on: (...args) => scoped.add(...args),
    },
    model: {
      current: () => current,
      select(value) {
        current = { ...value };
        const event = { type: 'model/selection', data: current, seq: ++seq };
        events.push(event);
        void global.emit('session/event', session, event);
      },
    },
    async runMaintenance(task) {
      this.maintenance = task(new AbortController().signal);
      return this.maintenance;
    },
    async whenIdle() { await this.maintenance; },
  };
  agent.emit = (name, payload) => scoped.emit(name, { agent, ...payload });
  return agent;
}

async function setup({ delayedRecord = false } = {}) {
  const global = listeners();
  makeAgent.global = global;
  selections = [];
  const records = [];
  const ctx = {
    logger: () => ({ warn() {} }),
    on: (...args) => global.add(...args),
    llm: { resolveCallConfig: async () => ({}) },
    agents: { list: () => [] },
  };
  const dispose = await registerNativeSelection(ctx, {
    getPlan: () => ({ digest: 'plan' }), record: async (_sessionId, summary) => {
      if (delayedRecord) await new Promise(resolve => setImmediate(resolve));
      records.push(summary);
    }, readHistory: () => [],
  });
  return { global, dispose, records, create: (id, options) => makeAgent(id, options) };
}

async function createAgent(global, agent) {
  await global.emit('agent/created', { agent, source: 'startup' });
}

async function insert(agent, message) {
  agent.inbox.nextTurn.push(message);
  await agent.emit('agent/inbox/inserted', { message });
  await agent.whenIdle();
}

test('automatic route returns to Auto at the awaited turn stop boundary', async () => {
  const { global, dispose, create } = await setup();
  const agent = create('root');
  await createAgent(global, agent);
  await insert(agent, { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] });
  assert.equal(agent.model.current().model, 'root-routed');
  await agent.emit('agent/assistant-stream', { frame: { type: 'start', turn: 1, step: 1 } });
  await agent.emit('agent/assistant-stream', { frame: { type: 'end', turn: 1, step: 1,
    outcome: { kind: 'committed', eventType: 'assistant/message', seq: 2 } } });
  assert.equal(agent.model.current().model, 'root-routed');

  await agent.emit('agent/turn-stopping', { turn: 1, signal: new AbortController().signal });

  assert.deepEqual(agent.model.current(), { provider: 'dsh-router', model: 'auto' });
  dispose();
});

test('session assistant messages complete native route receipts when stream outcomes are absent', async () => {
  const { global, dispose, create, records } = await setup();
  const agent = create('session-event');
  await createAgent(global, agent);
  await insert(agent, { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] });
  await global.emit('session/event', agent.session, { type: 'turn/start', data: { turn: 1 }, seq: 1 });
  await global.emit('session/event', agent.session, { type: 'step/start', data: { turn: 1, step: 1 }, seq: 2 });
  await global.emit('session/event', agent.session, { type: 'user/message', data: { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] }, seq: 3 });
  await global.emit('session/event', agent.session, { type: 'assistant/message', data: { turn: 1, step: 1, message: {
    id: 'assistant-1', role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'session-event-routed' }, content: [{ type: 'text', text: 'ok' }],
  } }, seq: 4 });
  await global.emit('session/event', agent.session, { type: 'step/end', data: { turn: 1, step: 1 }, seq: 5 });
  await global.emit('session/event', agent.session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } }, seq: 6 });
  assert.equal(records.at(-1).status, 'success');
  assert.equal(records.at(-1).actualRoute.model, 'session-event-routed');
  dispose();
});

test('tool continuation closes each native receipt and allocates the next step', async () => {
  const { global, dispose, create, records } = await setup();
  const agent = create('tool-continuation');
  await createAgent(global, agent);
  await insert(agent, { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] });
  const emit = (type, data, seq) => global.emit('session/event', agent.session, { type, data, seq });
  await emit('turn/start', { turn: 1 }, 1);
  await emit('step/start', { turn: 1, step: 1 }, 2);
  await emit('user/message', { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] }, 3);
  await emit('assistant/message', { turn: 1, step: 1, message: {
    id: 'assistant-tool', role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'tool-continuation-routed' },
    content: [{ type: 'tool-call', id: 'tool-1', name: 'fixture', arguments: '{}' }],
  } }, 4);
  await emit('tool/result', { turn: 1, step: 1, message: { role: 'tool', toolCallId: 'tool-1', content: [{ type: 'text', text: 'ok' }] } }, 5);
  await emit('step/end', { turn: 1, step: 1 }, 6);
  await emit('step/start', { turn: 1, step: 2 }, 7);
  await emit('assistant/message', { turn: 1, step: 2, message: {
    id: 'assistant-final', role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'tool-continuation-routed' },
    content: [{ type: 'text', text: 'done' }],
  } }, 8);
  await emit('step/end', { turn: 1, step: 2 }, 9);
  await emit('turn/end', { turn: 1, reason: { kind: 'completed' } }, 10);

  const terminal = records.filter(row => row.turn === 1 && ['success', 'cancelled', 'failed', 'interrupted'].includes(row.status));
  assert.deepEqual(terminal.map(row => [row.step, row.status]).sort((a, b) => a[0] - b[0]),
    [[1, 'success'], [2, 'success']]);
  assert.equal(new Set(terminal.map(row => row.requestId)).size, 2);
  dispose();
});

test('aborted session turns cancel provisional native receipts', async () => {
  const { global, dispose, create, records } = await setup({ delayedRecord: true });
  const agent = create('aborted-session-event');
  await createAgent(global, agent);
  await insert(agent, { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] });
  const emit = (type, data, seq) => global.emit('session/event', agent.session, { type, data, seq });
  await emit('turn/start', { turn: 1 }, 1);
  await emit('step/start', { turn: 1, step: 1 }, 2);
  await emit('user/message', { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] }, 3);
  await emit('assistant/message', { turn: 1, step: 1, message: {
    id: 'assistant-aborted', role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'aborted-session-event-routed' },
    content: [{ type: 'text', text: 'partial' }],
  } }, 4);
  await emit('step/end', { turn: 1, step: 1 }, 5);
  await emit('turn/end', { turn: 1, reason: { kind: 'aborted' } }, 6);

  const terminal = records.filter(row => row.turn === 1 && row.status !== 'selected');
  assert.deepEqual(terminal.map(row => row.status), ['cancelled']);
  assert.equal(terminal[0].attempts.at(-1).code, 'ABORTED');
  dispose();
});

test('duplicate session assistant events are idempotent by event sequence', async () => {
  const { global, dispose, create, records } = await setup();
  const agent = create('duplicate-session-event');
  await createAgent(global, agent);
  await insert(agent, { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] });
  const emit = (type, data, seq) => global.emit('session/event', agent.session, { type, data, seq });
  await emit('turn/start', { turn: 1 }, 1);
  await emit('step/start', { turn: 1, step: 1 }, 2);
  await emit('user/message', { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] }, 3);
  const assistant = { turn: 1, step: 1, message: {
    id: 'assistant-duplicate', role: 'assistant', source: { kind: 'model', provider: 'fixture', model: 'duplicate-session-event-routed' },
    content: [{ type: 'text', text: 'ok' }],
  } };
  await emit('assistant/message', assistant, 4);
  await emit('assistant/message', assistant, 4);
  await emit('step/end', { turn: 1, step: 1 }, 5);
  await emit('turn/end', { turn: 1, reason: { kind: 'completed' } }, 6);

  const terminal = records.filter(row => row.turn === 1 && row.status !== 'selected');
  assert.deepEqual(terminal.map(row => row.status), ['success']);
  dispose();
});

test('a child of an automatic Agent routes its delegated task independently', async () => {
  const { global, dispose, create } = await setup();
  const parent = create('parent');
  await createAgent(global, parent);
  await insert(parent, { id: 'user-1', role: 'user', source: { kind: 'user' }, content: [] });
  assert.equal(parent.model.current().model, 'parent-routed');

  const child = create('child', { selection: parent.model.current(), origin: 'subagent', parentSession: parent.session.id });
  await createAgent(global, child);
  await insert(child, { id: 'delegated-1', role: 'user',
    source: { kind: 'agent-message', senderSessionId: parent.session.id }, content: [] });

  assert.equal(selections.filter(item => item.sessionId === 'child').length, 1);
  assert.deepEqual(selections.find(item => item.sessionId === 'child'), { sessionId: 'child', source: 'agent-message' });
  assert.equal(child.model.current().model, 'child-routed');

  const explicit = { provider: 'manual', model: 'child-override' };
  const explicitChild = create('explicit-child', { selection: explicit, origin: 'subagent', parentSession: parent.session.id });
  await createAgent(global, explicitChild);
  await insert(explicitChild, { id: 'delegated-2', role: 'user',
    source: { kind: 'agent-message', senderSessionId: parent.session.id }, content: [] });
  assert.equal(selections.some(item => item.sessionId === 'explicit-child'), false);
  assert.deepEqual(explicitChild.model.current(), explicit);
  dispose();
});

test('manual parent keeps its inherited child route manual', async () => {
  const { global, dispose, create } = await setup();
  const manual = { provider: 'manual', model: 'fixed' };
  const parent = create('manual-parent', { selection: manual });
  await createAgent(global, parent);
  const child = create('manual-child', { selection: manual, origin: 'subagent', parentSession: parent.session.id });
  await createAgent(global, child);
  await insert(child, { id: 'delegated-1', role: 'user',
    source: { kind: 'agent-message', senderSessionId: parent.session.id }, content: [] });
  assert.equal(selections.length, 0);
  assert.deepEqual(child.model.current(), manual);
  dispose();
});

test('decision model receives the delegated task content for an automatic child', async () => {
  const plan = compilePlan({
    mode: 'smart_saving',
    candidates: [
      { id: 'regular', provider: 'models', model: 'regular-model', inputModalities: ['text'], contextWindow: 10000 },
      { id: 'primary', provider: 'models', model: 'primary-model', inputModalities: ['text'], contextWindow: 10000 },
    ],
    regular: ['regular'], primary: ['primary'],
    decision: { type: 'model', provider: 'judge', model: 'judge-model' },
  });
  const delegated = { id: 'delegated-1', role: 'user',
    source: { kind: 'agent-message', senderSessionId: 'parent' },
    content: [{ type: 'text', text: 'Review the router change and identify risks.' }] };
  let decisionInput;
  const llm = {
    async listModels(provider) {
      return provider === 'judge' ? [{ provider, id: 'judge-model' }] :
        provider === 'models' ? plan.candidates.map(candidate => ({ provider, id: candidate.model })) : [];
    },
    async prepareCall(config) {
      if (config.provider !== 'judge') return { config };
      return { config, stream: async function* (options) {
        decisionInput = JSON.parse(options.messages[0].content[0].text).latest_user;
        yield { type: 'text-delta', index: 0, text: '{"pSimple":0.9}' };
        yield { type: 'finish', reason: { kind: 'stop' } };
      } };
    },
  };
  const result = await originalPrepareNativeSelection({ llm }, { getPlan: () => plan },
    { sessionId: 'child', messages: [delegated], tools: [] },
    { userId: delegated.id, human: delegated, nativeTurn: 1, prior: null, previous: null,
      toolCount: 0, usedTools: 0, toolProof: false, complete: false, offsets: [] },
    new AbortController().signal);

  assert.ok(result.selection);
  assert.equal(result.summary.source, 'model');
  assert.deepEqual(decisionInput, [{ kind: 'text', text: delegated.content[0].text }]);
});

test.after(() => {
  host.loadHost = originalLoadHost;
  adapter.prepareNativeSelection = originalPrepareNativeSelection;
});
