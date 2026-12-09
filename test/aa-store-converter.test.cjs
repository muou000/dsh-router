'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { createBenchmarkCatalog } = require('../router/benchmark-catalog.cjs');

const converter = path.resolve(__dirname, '../scripts/convert-aa-store.mjs');
const snapshotId = '2026-12-09';
const id = n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const file = value => Buffer.from(`${JSON.stringify(value)}\n`);

function row(n, effort, options = {}) {
  const slug = options.slug ?? `fixture-${effort}`;
  const name = options.name ?? `Fixture (${effort[0].toUpperCase()}${effort.slice(1)})`;
  const model = {
    id: id(n), slug, name, release: { slug: options.release ?? 'fixture' },
    effort: effort ? { slug: effort, label: effort[0].toUpperCase() + effort.slice(1) } : null,
    isReasoning: options.reasoning ?? true,
    intelligenceIndex: options.index ?? 42, intelligenceIndexTimePerTask: options.seconds ?? 25,
    intelligenceIndexCostPerTask: { cost: { total: 0.003 } },
    price1mInputTokens: 0.25, price1mOutputTokens: 1.5,
    frontierCode20: 0.491, frontierCode: 0.11, critptAgenticHard: 0.65, hleDiamond: 0.32,
    terminalBenchScience: 0.42, frontierphysics: 0.015, scicode: 0, vials: 0.2,
    aime25: 0.75, gdpPdfAllPass: 0.198,
    automationBenchPartialScore: 0.420797, enterpriseOpsGym: 0.500746, mlcrOverall: 0,
    briefcaseBreakdown: { overall: { elo: 0 } },
  };
  return Object.assign(model, options.changes);
}
function fact(model) {
  return {
    schema: 'dsh-router.aa-benchmark-fact/v1', aa_model_key: `aa:${model.id}`, aa_model_id: model.id,
    identity: {
      display_name: model.name, model_slug: model.slug, release_slug: model.release?.slug ?? null,
      effort: model.effort?.label ?? null, effort_slug: model.effort?.slug ?? null, reasoning_model: model.isReasoning,
    },
    quality: {
      intelligence_index: model.intelligenceIndex == null ? null : {
        value: model.intelligenceIndex, unit: 'score', scale_min: 0, scale_max: 100, version: 'v5.0.2',
      },
      benchmark_scores: { frontierCode20: model.frontierCode20, uncertainMetric: 0.5, evaluationScores: {} },
    },
    performance: {
      intelligence_index_time_per_task_seconds: model.intelligenceIndexTimePerTask ?? null,
      output_speed_tokens_per_second: 9999, time_per_task_seconds: 9,
    },
    pricing_and_cost: {
      currency: 'USD', input_usd_per_1m_tokens: model.price1mInputTokens ?? null,
      output_usd_per_1m_tokens: model.price1mOutputTokens ?? null,
      intelligence_index_cost_per_task_total_usd: model.intelligenceIndexCostPerTask?.cost?.total ?? null,
    },
    provenance: { source_name: 'Artificial Analysis', snapshot_id: snapshotId },
  };
}
function makeFixture(t, models = [row(1, 'low'), row(2, 'high')]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-aa-converter-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const store = path.join(dir, 'store');
  const snap = path.join(store, 'snapshots', snapshotId);
  fs.mkdirSync(snap, { recursive: true });
  const state = { dir, store, snap, models, facts: models.map(fact), extraFiles: {} };
  save(state);
  return state;
}
function save(state, modifications = {}) {
  const models = file(state.models);
  const facts = Buffer.from(state.facts.map(fact => JSON.stringify(fact)).join('\n') + '\n');
  const files = { 'models.json': models, 'model-benchmark-facts.jsonl': facts, ...state.extraFiles };
  for (const [name, bytes] of Object.entries(files)) {
    if (!name.includes('/') && !name.includes('\\')) fs.writeFileSync(path.join(state.snap, name), bytes);
  }
  const manifest = {
    schema: 'dsh-router.aa-benchmark-snapshot/v1', snapshot_id: snapshotId,
    source: { name: 'Artificial Analysis', captured_on: snapshotId, official_intelligence_index_version: 'v5.0.2' },
    record_counts: { model_configurations: state.models.length },
    files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, { sha256: sha(bytes), bytes: bytes.length }])),
    ...modifications.manifest,
  };
  const manifestBytes = file(manifest);
  fs.writeFileSync(path.join(state.snap, 'manifest.json'), manifestBytes);
  const current = {
    schema: 'dsh-router.aa-benchmark-current/v1', snapshot_id: snapshotId,
    manifest_path: `snapshots/${snapshotId}/manifest.json`, manifest_sha256: sha(manifestBytes),
    ...modifications.current,
  };
  fs.writeFileSync(path.join(state.store, 'current.json'), file(current));
}
function run(state, output = path.join(state.dir, 'output.json'), extra = []) {
  return spawnSync(process.execPath, [converter, '--store', state.store, '--output', output, ...extra], { encoding: 'utf8' });
}
function converted(state, extra = []) {
  const output = path.join(state.dir, 'output.json');
  const result = run(state, output, extra);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(fs.readFileSync(output, 'utf8'));
}

// These are synthetic fixtures. No private store is required for the tests.
test('converts official-model scores, prices and index task metrics and the catalog separates efforts', t => {
  const state = makeFixture(t);
  const snapshot = converted(state);
  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.coverage.origin, 'local site archive; not a verified API export');
  assert.equal(snapshot.coverage.unmappedFactScores.uncertainMetric, 2);
  assert.equal(snapshot.coverage.scoresByLeaderboard['frontiercode-aa-2.0'], 2);
  const catalog = createBenchmarkCatalog(snapshot);
  const low = catalog.lookup('fixture-provider', 'fixture', 'low');
  const high = catalog.lookup('fixture-provider', 'fixture', 'high');
  assert.equal(low.status, 'matched');
  assert.equal(low.modelId, id(1));
  assert.equal(high.modelId, id(2));
  assert.equal(catalog.lookup('fixture-provider', 'fixture').status, 'ambiguous');
  assert.equal(catalog.lookup('fixture-provider', 'fixture', 'medium').status, 'missing');
  assert.equal(low.inputPriceMicrosPerMillion, 250000);
  assert.equal(low.outputPriceMicrosPerMillion, 1500000);
  const scores = Object.fromEntries(low.benchmarks.map(entry => [entry.id, entry]));
  assert.deepEqual(scores['intelligence-index-v5.0.2'], {
    id: 'intelligence-index-v5.0.2', score: 42, taskSeconds: 25, timingMetric: 'aa-index-estimated', taskCostMicros: 3000,
  });
  assert.equal(scores['frontiercode-aa-2.0'].score, 49.1);
  assert.equal(scores['frontiercode-aa-1.1'].score, 11);
  assert.equal(scores['critpt-v2-hard'].score, 65);
  assert.equal(scores['hle-diamond'].score, 32);
  assert.equal(scores['terminal-bench-science'].score, 42);
  assert.equal(scores.frontierphysics.score, 1.5);
  assert.equal(scores.scicode.score, 0);
  assert.equal(scores['vials-aa'].score, 20);
  assert.match(snapshot.coverage.scoreNotes['terminal-bench-science'], /0\.1\.0/);
  assert.match(snapshot.coverage.scoreNotes.scicode, /under review/);
  assert.equal(scores['gdp-pdf'].score, 19.8);
  assert.equal(scores['automationbench-aa'].score, 42.0797);
  assert.equal(scores['enterpriseops-gym-aa'].score, 50.0746);
  assert.equal(scores['mlcr-aa'].score, 0);
  assert.equal(scores['aa-briefcase-v1.1'].score, 0);
  assert.deepEqual(snapshot.models[0].releaseSlug, 'fixture');
});

test('unknown reasoning effort, missing scores and missing prices remain unknown', t => {
  const model = row(3, '', { slug: 'mystery', name: 'Mystery', release: 'mystery', changes: {
    intelligenceIndex: null, intelligenceIndexTimePerTask: null, intelligenceIndexCostPerTask: null,
    price1mInputTokens: null, price1mOutputTokens: null, frontierCode20: null,
  } });
  const state = makeFixture(t, [model]);
  const snapshot = converted(state);
  const actual = snapshot.models[0];
  assert.equal(actual.effort, undefined);
  assert.equal(actual.reasoningModel, true);
  assert.equal(actual.inputPriceMicrosPerMillion, undefined);
  assert.equal(actual.outputPriceMicrosPerMillion, undefined);
  assert.ok(!actual.benchmarks.some(entry => entry.id === 'intelligence-index-v5.0.2' || entry.id === 'frontiercode-aa-2.0'));
  assert.equal(snapshot.coverage.unavailable.index, 1);
  assert.equal(snapshot.coverage.unavailable.inputPrice, 1);
  const catalog = createBenchmarkCatalog(snapshot);
  assert.equal(catalog.lookup('p', 'mystery').status, 'ambiguous');
  assert.equal(catalog.lookup('p', 'mystery', '', model.id).status, 'matched');
});

test('invalid scores and prices are omitted and throughput never becomes task seconds', t => {
  const model = row(1, 'low', { changes: {
    intelligenceIndexTimePerTask: null, price1mInputTokens: -1, price1mOutputTokens: Number.MAX_SAFE_INTEGER,
    frontierCode20: 1.5, aime25: '0.5', gdpPdfAllPass: 0,
  } });
  const state = makeFixture(t, [model]);
  const snapshot = converted(state);
  const actual = snapshot.models[0];
  const index = actual.benchmarks.find(entry => entry.id === 'intelligence-index-v5.0.2');
  assert.equal(index.taskSeconds, undefined);
  assert.equal(index.timingMetric, undefined);
  assert.equal(actual.inputPriceMicrosPerMillion, undefined);
  assert.equal(actual.outputPriceMicrosPerMillion, undefined);
  assert.ok(!actual.benchmarks.some(entry => ['frontiercode-aa-2.0', 'aime-2025'].includes(entry.id)));
  assert.equal(actual.benchmarks.find(entry => entry.id === 'gdp-pdf').score, 0);
  assert.equal(snapshot.coverage.unavailable.invalidScores, 2);
});

test('extra fallback qualifiers block unsafe release matches', t => {
  const fallback = row(3, 'high', { slug: 'fixture-high-fallback', name: 'Fixture (High, Default Fallback)' });
  const state = makeFixture(t, [row(1, 'low'), row(2, 'high'), fallback]);
  const snapshot = converted(state);
  const catalog = createBenchmarkCatalog(snapshot);
  assert.equal(catalog.lookup('p', 'fixture', 'high').status, 'missing');
  assert.equal(catalog.lookup('p', 'fixture-high-fallback', 'high').status, 'missing');
  assert.equal(catalog.lookup('p', 'anything', 'high', fallback.id).modelId, fallback.id);
  assert.ok(snapshot.coverage.unavailable.restrictedAliases > 0);
});

test('optional aliases apply only to the named UUID and reject duplicates and unknown IDs', t => {
  const model = row(3, '', { slug: 'mystery', name: 'Mystery', release: 'mystery' });
  const state = makeFixture(t, [model]);
  const aliasesFile = path.join(state.dir, 'aliases.json');
  fs.writeFileSync(aliasesFile, file({ [model.id]: { modelIds: ['provider-model'], effort: 'medium' } }));
  const snapshot = converted(state, ['--aliases', aliasesFile]);
  const catalog = createBenchmarkCatalog(snapshot);
  assert.equal(catalog.lookup('p', 'provider-model', 'medium').modelId, model.id);
  assert.equal(snapshot.models[0].effortSource, 'user-alias');
  fs.writeFileSync(aliasesFile, file({ [model.id]: { modelIds: ['provider-model', 'PROVIDER-MODEL'] } }));
  assert.match(run(state, path.join(state.dir, 'second.json'), ['--aliases', aliasesFile]).stderr, /Invalid explicit model alias/);
  fs.writeFileSync(aliasesFile, file({ [id(77)]: { modelIds: ['provider-model'] } }));
  assert.match(run(state, path.join(state.dir, 'third.json'), ['--aliases', aliasesFile]).stderr, /unknown AA model ID/);
});

test('rejects changed manifests and any changed snapshot file before writing output', t => {
  const state = makeFixture(t);
  fs.appendFileSync(path.join(state.snap, 'manifest.json'), ' ');
  let result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Manifest integrity check failed/);
  assert.equal(fs.existsSync(path.join(state.dir, 'output.json')), false);
  save(state);
  fs.appendFileSync(path.join(state.snap, 'model-benchmark-facts.jsonl'), ' ');
  result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Snapshot file integrity check failed/);
  save(state);
  fs.appendFileSync(path.join(state.snap, 'models.json'), ' ');
  result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Snapshot file integrity check failed/);
});

test('requires one-to-one identity and rejects malformed rows without logging their contents', t => {
  const state = makeFixture(t);
  state.facts[1] = { ...state.facts[0] };
  save(state);
  let result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /one-to-one/);
  state.facts = state.models.map(fact);
  state.facts[0].identity.model_slug = 'not-the-source-slug';
  save(state);
  result = run(state);
  assert.match(result.stderr, /identities differ/);
  save(state);
  const bad = Buffer.from('{"secret-value-do-not-print":\n');
  fs.writeFileSync(path.join(state.snap, 'model-benchmark-facts.jsonl'), bad);
  const manifestFile = path.join(state.snap, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  manifest.files['model-benchmark-facts.jsonl'] = { bytes: bad.length, sha256: sha(bad) };
  const manifestBytes = file(manifest);
  fs.writeFileSync(manifestFile, manifestBytes);
  const currentFile = path.join(state.store, 'current.json');
  const current = JSON.parse(fs.readFileSync(currentFile, 'utf8'));
  current.manifest_sha256 = sha(manifestBytes);
  fs.writeFileSync(currentFile, file(current));
  result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid facts JSONL/);
  assert.doesNotMatch(result.stdout + result.stderr, /secret-value-do-not-print/);
});

test('refuses existing output and input paths without modifying them', t => {
  const state = makeFixture(t);
  const existing = path.join(state.dir, 'existing.json');
  fs.writeFileSync(existing, 'keep existing');
  const input = path.join(state.store, 'current.json');
  const before = fs.readFileSync(input);
  for (const target of [existing, input, path.join(state.snap, 'models.json')]) {
    const result = run(state, target);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Output already exists/);
  }
  assert.equal(fs.readFileSync(existing, 'utf8'), 'keep existing');
  assert.deepEqual(fs.readFileSync(input), before);
});

test('rejects traversal in the pointer or file list and rejects oversized files before reading', t => {
  const state = makeFixture(t);
  save(state, { current: { manifest_path: '../outside.json' } });
  let result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /invalid current snapshot/);
  state.extraFiles = { '../outside.json': file({}) };
  save(state);
  result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid snapshot path/);
  state.extraFiles = { '..\\outside.json': file({}) };
  save(state);
  result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid snapshot path/);
  state.extraFiles = {};
  save(state);
  fs.truncateSync(path.join(state.store, 'current.json'), 64 * 1024 + 1);
  result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /oversized input file/);
});

test('rejects a linked snapshot file that points outside the snapshot', t => {
  const state = makeFixture(t);
  const linked = path.join(state.snap, 'models.json');
  const outside = path.join(state.dir, 'outside.json');
  fs.copyFileSync(linked, outside);
  fs.unlinkSync(linked);
  try { fs.symlinkSync(outside, linked, 'file'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes(error.code)) { t.skip('File symlinks are unavailable'); return; }
    throw error;
  }
  const result = run(state);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Snapshot links are not allowed/);
});
