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

async function setup() {
  const global = listeners();
  makeAgent.global = global;
  selections = [];
  const ctx = {
    logger: () => ({ warn() {} }),
    on: (...args) => global.add(...args),
    llm: { resolveCallConfig: async () => ({}) },
    agents: { list: () => [] },
  };
  const dispose = await registerNativeSelection(ctx, {
    getPlan: () => ({ digest: 'plan' }), record: async () => {}, readHistory: () => [],
  });
  return { global, dispose, create: (id, options) => makeAgent(id, options) };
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
