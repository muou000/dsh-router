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
  return { lookup(...args) {
    const value = real.lookup(...args);
    if (args[1] === 'a') firstLookup?.();
    return value;
  } };
}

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
