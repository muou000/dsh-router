'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBenchmarkCatalog } = require('../router/benchmark-catalog.cjs');
const { compilePlan } = require('../router/plan.cjs');
const { createAdapter } = require('../router/adapter.cjs');

const benchmarkId = 'frontiercode-aa-2.0';
const variant = (effort, score, taskSeconds) => ({
  id: `fixture-${effort}`, modelIds: ['fixture-model'], effort,
  benchmarks: [{ id: benchmarkId, score, taskSeconds, timingMetric: 'aa-benchmark-estimated' }],
});
function catalogFor(models) {
  return createBenchmarkCatalog({ schemaVersion: 1, capturedAt: '2026-12-09T00:00:00Z', models });
}

test('benchmark catalog distinguishes efforts and reports uncertain matches', () => {
  const high = variant('high', 48, 90);
  const catalog = catalogFor([variant('low', 30, 10), high]);
  const match = catalog.lookup('fixture', 'fixture-model', 'high');
  assert.equal(match.modelId, 'fixture-high');
  high.benchmarks[0].score = 0;
  assert.strictEqual(catalog.lookup('fixture', 'fixture-model', 'high'), match);
  assert.equal(match.benchmarks[0].score, 48);
  assert.deepEqual(catalog.lookup('fixture', 'fixture-model', '').candidateIds, ['fixture-low', 'fixture-high']);
  assert.equal(catalog.lookup('fixture', 'fixture-model', 'low', 'fixture-high').status, 'missing');
  assert.equal(catalog.lookup('fixture', 'different-model', 'high', 'fixture-high').status, 'matched');
});

test('AA release slugs match dotted model versions without guessing an effort', () => {
  const models = [
    { ...variant('low', 31, 10), modelIds: ['fixture-model-5-2'] },
    { ...variant('high', 49, 60), modelIds: ['fixture-model-5-2'] },
    { id: 'unlabelled', modelIds: ['unlabelled-model'], reasoningModel: true, benchmarks: [] },
  ];
  const catalog = catalogFor(models);
  assert.equal(catalog.lookup('fixture', 'fixture-model-5.2', 'high').modelId, 'fixture-high');
  assert.equal(catalog.lookup('fixture', 'fixture-model-5.2', 'low').modelId, 'fixture-low');
  assert.equal(catalog.lookup('fixture', 'fixture-model-5.2-2026-12-09', 'high').status, 'missing');
  assert.equal(catalog.lookup('fixture', 'fixture-model-5.2', 'medium').status, 'missing');
  assert.equal(catalog.lookup('fixture', 'unlabelled-model').status, 'ambiguous');
  assert.equal(catalog.lookup('fixture', 'unlabelled-model', '', 'unlabelled').status, 'matched');
});

test('an authorized API payload keeps the same provider model separate by effort', async () => {
  const { convertLanguageModels } = await import('../scripts/sync-artificial-analysis.mjs');
  const snapshot = convertLanguageModels([{ tier: 'pro', intelligence_index_version: 5, data: [
    { id: 'aa-fixture-low', name: 'Fixture Model (Low)', slug: 'fixture-model-low', reasoning_model: true,
      evaluations: { artificial_analysis_intelligence_index: 30 }, performance_v3: { time_per_task_seconds: 10 } },
    { id: 'aa-fixture-high', name: 'Fixture Model (High)', slug: 'fixture-model-high', reasoning_model: true,
      evaluations: { artificial_analysis_intelligence_index: 42 }, performance_v3: { time_per_task_seconds: 35 } },
  ] }]);
  const catalog = createBenchmarkCatalog(snapshot);
  for (const [effort, expected] of [['low', 10], ['high', 35]]) {
    const match = catalog.lookup('fixture', 'fixture-model', effort);
    assert.equal(match.benchmarks[0].id, 'intelligence-index-v5.0');
    assert.equal(match.benchmarks[0].taskSeconds, expected);
  }
});

test('authorized supplementary measurements attach only to the exact AA model variant', async () => {
  const { convertLanguageModels } = await import('../scripts/sync-artificial-analysis.mjs');
  const pages = [{ tier: 'pro', intelligence_index_version: 5, data: ['low', 'high'].map(effort => ({
    id: `aa-${effort}`, name: `Demo (${effort})`, slug: `demo-${effort}`,
    evaluations: { frontiercode_v2_0: 0.42 },
  })) }];
  const measurements = [{ modelId: 'aa-high', benchmarks: [{ id: benchmarkId, taskSeconds: 75,
    timingMetric: 'aa-benchmark-estimated', turnsPerTask: 4.5, taskCostMicros: 12345 }] }];
  const snapshot = convertLanguageModels(pages, { measurements });
  const catalog = createBenchmarkCatalog(snapshot);
  assert.equal(snapshot.coverage.supplementalModels, 1);
  assert.deepEqual(catalog.lookup('fixture', 'demo', 'high').benchmarks[0], {
    id: benchmarkId, score: 42, taskSeconds: 75, timingMetric: 'aa-benchmark-estimated', turnsPerTask: 4.5, taskCostMicros: 12345,
  });
  assert.equal(catalog.lookup('fixture', 'demo', 'low').benchmarks[0].taskSeconds, undefined);
  assert.throws(() => convertLanguageModels(pages, { measurements: [{ ...measurements[0], modelId: 'unknown' }] }), /existing AA model IDs/);
  assert.throws(() => convertLanguageModels(pages, { measurements: [{ modelId: 'aa-high', benchmarks: [{ id: benchmarkId, score: 77 }] }] }), /Supplemental score conflicts/);
});

test('Auto fills benchmark data with the captured default effort and preserves published overrides', async () => {
  const catalog = catalogFor([variant('low', 25, 1), variant('high', 49, 60)]);
  const candidates = [
    { id: 'default', provider: 'fixture', model: 'fixture-model' },
    { id: 'low', provider: 'fixture', model: 'fixture-model', reasoningEffort: 'low' },
  ].map(candidate => ({ ...candidate, inputModalities: ['text'], contextWindow: 10000 }));
  const plan = {
    mode: 'fixed_model', regular: ['default', 'low'], candidates,
    ranking: { strategy: 'domain_balanced', benchmarkThresholds: [{ id: benchmarkId, routine: 35, standard: 39, hard: 43 }] },
  };
  let compiled = compilePlan(plan);
  const calls = [], records = [];
  const llm = {
    listModels: async provider => [{ id: 'fixture-model', provider }],
    prepareCall: async config => {
      const effective = { ...config, reasoningEffort: config.reasoningEffort ?? 'high' };
      return { config: effective, async *stream() {
        calls.push(effective.reasoningEffort);
        yield { type: 'finish', reason: { kind: 'stop' } };
      } };
    },
  };
  const adapter = createAdapter({ on() {}, llm }, {
    getPlan: () => compiled, record: async (_id, row) => records.push(row), benchmarkCatalog: catalog,
  }, { LlmAdapter: class {}, resolveRetryPolicy: value => value });
  const opts = { provider: 'dsh-router', model: 'auto', sessionId: 'fixture-session',
    messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '重构代码' }] }] };
  await Array.fromAsync(adapter.stream(opts));
  assert.deepEqual(calls, ['high']);
  assert.equal(records[0].ranking.positions[0].benchmarkSnapshot.modelId, 'fixture-high');
  assert.ok(records[0].exclusions.some(row => row.id === 'low' && row.reason === 'benchmark_quality_below_floor'));

  const measuredOverride = { ...candidates[1], benchmarks: [variant('low', 45, 1).benchmarks[0]] };
  compiled = compilePlan({ ...plan, candidates: [candidates[0], measuredOverride] });
  await Array.fromAsync(adapter.stream(opts));
  assert.deepEqual(calls, ['high', 'low']);
  assert.equal(records[1].ranking.positions[0].estimatedTaskSeconds, 1);
});

test('Auto uses measured reasoning variants of one configured model as separate routes', async () => {
  const catalog = catalogFor([variant('low', 30, 1), variant('high', 50, 60), variant('max', 90, 0.5)]);
  const plan = {
    mode: 'fixed_model', regular: ['model'],
    candidates: [{ id: 'model', provider: 'fixture', model: 'fixture-model', inputModalities: ['text'], contextWindow: 10000 }],
    ranking: { strategy: 'domain_balanced', benchmarkThresholds: [{ id: benchmarkId, routine: 35, standard: 39, hard: 43 }] },
  };
  let compiled = compilePlan(plan);
  const calls = [], records = [], prepared = [];
  const llm = {
    listModels: async () => [{ id: 'fixture-model', provider: 'fixture' }],
    resolveModelInfo: () => ({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }),
    prepareCall: async config => {
      prepared.push(config.reasoningEffort);
      return { config, async *stream(request) {
        calls.push(request.reasoningEffort);
        yield { type: 'finish', reason: { kind: 'stop' } };
      } };
    },
  };
  const adapter = createAdapter({ on() {}, llm }, {
    getPlan: () => compiled, record: async (_id, row) => records.push(row), benchmarkCatalog: catalog,
  }, { LlmAdapter: class {}, resolveRetryPolicy: value => value });
  const opts = { provider: 'dsh-router', model: 'auto', sessionId: 'fixture-session',
    messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '重构代码' }] }] };
  await Array.fromAsync(adapter.stream(opts));
  assert.deepEqual(calls, ['high']);
  assert.deepEqual(prepared, [undefined, 'low', 'high']);
  assert.equal(records[0].actualRoute.reasoningEffort, 'high');
  assert.equal(records[0].ranking.positions[0].benchmarkSnapshot.modelId, 'fixture-high');

  compiled = compilePlan({ ...plan, ranking: { strategy: 'domain_balanced',
    benchmarkThresholds: [{ id: benchmarkId, routine: 20, standard: 20, hard: 20 }] } });
  await Array.fromAsync(adapter.stream(opts));
  assert.deepEqual(calls, ['high', 'low']);
  assert.deepEqual(records[1].ranking.positions.map(row => row.benchmarkSnapshot.modelId), ['fixture-low', 'fixture-high']);
  assert.equal(records[1].ranking.positions[1].id, records[0].actualCandidate);

  compiled = compilePlan({ ...plan, candidates: [{ ...plan.candidates[0], reasoningEffort: 'low' }], ranking: { strategy: 'domain_balanced' } });
  prepared.length = 0;
  await Array.fromAsync(adapter.stream(opts));
  assert.deepEqual(prepared, ['low']);
  assert.equal(records[2].actualRoute.reasoningEffort, 'low');
});

test('only selected bindings reserve efforts and empty catalogs skip effort discovery', async () => {
  const candidate = { provider: 'fixture', model: 'fixture-model', inputModalities: ['text'], contextWindow: 10000 };
  const plan = compilePlan({ mode: 'custom_branches', defaultBranch: 'code',
    candidates: [{ ...candidate, id: 'auto' }, { ...candidate, id: 'pinned', reasoningEffort: 'high' }],
    branches: [{ id: 'code', description: 'Coding', regular: ['auto'] },
      { id: 'other', description: 'Other', regular: ['pinned'] }],
    ranking: { strategy: 'domain_balanced', benchmarkThresholds: [{ id: benchmarkId, routine: 35, standard: 39, hard: 43 }] },
  });
  const calls = [];
  let discoveries = 0;
  const llm = {
    listModels: async () => [{ provider: candidate.provider, id: candidate.model }],
    resolveModelInfo() { discoveries++; return { reasoning: { efforts: [{ id: 'high' }] } }; },
    prepareCall: async config => ({ config, async *stream() {
      calls.push(config.reasoningEffort);
      yield { type: 'finish', reason: { kind: 'stop' } };
    } }),
  };
  for (const models of [[], [variant('high', 50, 1)]]) {
    const adapter = createAdapter({ on() {}, llm }, { getPlan: () => plan, benchmarkCatalog: catalogFor(models) }, { LlmAdapter: class {} });
    await Array.fromAsync(adapter.stream({ messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'code' }] }] }));
  }
  assert.equal(discoveries, 1);
  assert.deepEqual(calls, ['high']);
});

test('an empty snapshot remains unavailable while malformed catalog data is rejected', () => {
  assert.equal(createBenchmarkCatalog({ schemaVersion: 1, capturedAt: null, models: [] }).lookup('a', 'b').status, 'unavailable');
  const model = variant('high', 49, 60);
  assert.throws(() => catalogFor([model, model]), /duplicate/);
  assert.throws(() => catalogFor([{ ...model, inputPriceMicrosPerMillion: -1 }]), /invalid/);
  assert.throws(() => catalogFor([{ ...model, reasoningModel: 'true' }]), /invalid/);
  assert.throws(() => catalogFor([{ ...model, modelIds: ['bad\u0000alias'] }]), /invalid/);
  assert.throws(() => createBenchmarkCatalog({ schemaVersion: 1, capturedAt: '2026-02-30', models: [model] }), /timestamp/);
});
