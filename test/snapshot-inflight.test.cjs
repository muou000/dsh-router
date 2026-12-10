'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBenchmarkCatalog } = require('../router/benchmark-catalog.cjs');
const { compilePlan } = require('../router/plan.cjs');
const { createAdapter } = require('../router/adapter.cjs');

function catalog(scores, firstLookup) {
  const models = Object.entries(scores).map(([id, [score, taskSeconds]]) => ({
    id, modelIds: [id], benchmarks: [{ id: 'frontiercode-aa-2.0', score, taskSeconds, timingMetric: 'aa-benchmark-estimated' }],
  }));
  const real = createBenchmarkCatalog({ schemaVersion: 1, capturedAt: '2026-12-09', models });
  return { ...real, lookup(...args) {
    const value = real.lookup(...args);
    if (args[1] === 'a') firstLookup?.();
    return value;
  } };
}

test('a benchmark import during classification cannot change the scores used to execute that decision', { timeout: 5000 }, async () => {
  const scores = { a: [90, 100], b: [10, 1] };
  let active = catalog(scores);
  const next = catalog({ a: [15, 100], b: [93, 1] });
  const plan = compilePlan({
    mode: 'fixed_model', regular: ['a', 'b'],
    candidates: ['a', 'b'].map(id => ({ id, provider: 'fixture', model: id, inputModalities: ['text'], contextWindow: 100000 })),
    decision: { type: 'model', provider: 'classifier', model: 'judge' },
    ranking: { strategy: 'domain_balanced' },
  });
  const records = [], decisions = [], handlers = new Map();
  const ctx = { on: (name, handler) => handlers.set(name, handler), llm: {
    listModels: async provider => (provider === 'classifier' ? ['judge'] : ['a', 'b']).map(id => ({ id, provider })),
    prepareCall: async config => ({ config, async *stream(opts) {
      if (config.provider === 'classifier') {
        decisions.push(JSON.parse(opts.messages[0].content[0].text).benchmark_guidance);
        active = next;
        yield { type: 'text-delta', index: 0, text: JSON.stringify({ domains: [{ id: 'coding', weight: 1,
          essential: true, tier: 'hard', benchmarkMinimums: [{ id: 'frontiercode-aa-2.0', score: 50 }] }] }) };
      }
      yield { type: 'finish', reason: { kind: 'stop' } };
    } }),
  } };
  const adapter = createAdapter(ctx, { getPlan: () => plan, record: async (_session, row) => records.push(row),
    benchmarkCatalog: { snapshot: () => active } }, { LlmAdapter: class {}, resolveRetryPolicy: value => value });
  const session = { id: 'snapshot-decision' };
  const message = { role: 'user', id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: '请重构代码' }] };
  const emit = (type, data) => handlers.get('session/event')(session, { type, data, seq: 1 });
  emit('turn/start', { turn: 1 });
  emit('step/start', { step: 1 });
  emit('user/message', message);
  const frames = await Array.fromAsync(adapter.stream({ provider: 'dsh-router', model: 'auto', sessionId: session.id, messages: [message] }));
  assert.equal(frames.at(-1).reason.kind, 'stop');
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].benchmarks['frontiercode-aa-2.0'].reference.max, 90);
  assert.equal(records[0].actualCandidate, 'a');
  assert.equal(records[0].ranking.positions[0].benchmarkEvidence[0].threshold, 50);
});

test('a request retains one benchmark snapshot while a file is imported', { timeout: 5000 }, async () => {
  let startSecond, seenFirst;
  const second = new Promise(resolve => { startSecond = resolve; });
  const first = new Promise(resolve => { seenFirst = resolve; });
  const oldCatalog = catalog({ a: [90, 100], b: [10, 1] }, seenFirst);
  const newCatalog = catalog({ a: [10, 100], b: [90, 1] });
  let active = oldCatalog;
  const shared = { snapshot: () => active, lookup: (...args) => active.lookup(...args) };
  const plan = compilePlan({
    mode: 'fixed_model', regular: ['a', 'b'],
    candidates: ['a', 'b'].map(id => ({ id, provider: 'fixture', model: id, inputModalities: ['text'], contextWindow: 100000 })),
    ranking: { strategy: 'domain_balanced', benchmarkThresholds: [{ id: 'frontiercode-aa-2.0', routine: 50, standard: 50, hard: 50 }] },
  });
  const records = [];
  const ctx = { on() {}, llm: {
    listModels: async provider => ['a', 'b'].map(id => ({ id, provider })),
    prepareCall: async config => {
      if (config.model === 'b') await second;
      return { config, async *stream() { yield { type: 'finish', reason: { kind: 'stop' } }; } };
    },
  } };
  const adapter = createAdapter(ctx, { getPlan: () => plan, record: async (_session, row) => records.push(row), benchmarkCatalog: shared },
    { LlmAdapter: class {}, resolveRetryPolicy: value => value });
  const request = Array.fromAsync(adapter.stream({ provider: 'dsh-router', model: 'auto', sessionId: 'snapshot-fixture',
    messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '请重构代码' }] }] }));
  await first;
  active = newCatalog;
  startSecond();
  await request;
  assert.equal(records[0].actualCandidate, 'a');
  assert.deepEqual(records[0].ledger, ['a']);
  assert.deepEqual(records[0].exclusions, [{ id: 'b', reason: 'benchmark_quality_below_floor' }]);
});
