'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { compilePlan, freezeCandidates } = require('../router/plan.cjs');

// The browser artifact is a single lazy factory. Exercise its data functions
// without mounting the plugin, exposing test exports or rendering React.
const source = readFileSync(require.resolve('../router/client.js'), 'utf8');
const definitions = source.match(/const ns = [\s\S]*?(?=return \{\s+inject:)/);
assert.ok(definitions, 'expected the DSH client factory declarations');
const client = runInNewContext(definitions[0] + `
  ({ emptyPlan, addCandidate, planToPublish, rankingEditsFor, emptyRankingEdits, cachedSnapshotLookup, previewEfforts })`);

const route = model => ({ provider: 'fixture', model });
const add = (plan, model) => client.addCandidate(plan, undefined, route(model));
const publish = (plan, edits = client.emptyRankingEdits) => structuredClone(
  client.planToPublish(plan, key => key, client.rankingEditsFor(plan, edits)));

test('History exposes pending state and stable composite item keys', () => {
  const history = source.slice(source.indexOf('function historyItemKey'), source.indexOf('function SetupHint'));
  assert.match(history, /function historyItemKey\(/);
  assert.doesNotMatch(history, /key: index/);
  assert.match(history, /setPending\(true\)/);
  assert.match(history, /'aria-busy': pending \? 'true' : 'false'/);
});

test('History receipt headings describe their localized outcome badge', () => {
  const history = source.slice(source.indexOf('function HistoryReceipt'), source.indexOf('function History({'));
  assert.match(history, /const statusId = historyDomId\('dsh-router-history-status', row\.requestId\)/);
  assert.match(history, /'aria-describedby': statusId/);
  assert.match(history, /id: statusId/);
});

test('History restricted, empty and retry states expose accessible status names', () => {
  const history = source.slice(source.indexOf('function History({'), source.indexOf('function SetupHint'));
  assert.match(history, /historyRestricted.*role: 'status'/s);
  assert.match(history, /type: 'button', 'aria-label': t\('retry'\)/);
  assert.match(history, /t\('empty'\)/);
  assert.match(history, /else content = h\('p', \{ role: 'status'/);
});

test('DSH 0.3 registers the router settings section and loads the models catalog', async () => {
  let entry;
  runInNewContext(source, { window: { __ModuleLoader__: { load(value) { entry = value; } } } });
  const plugin = entry.factory(() => ({})); // Registration needs no React rendering.
  const catalog = { ok: true, value: { groups: [], failures: [] } };
  const sections = [];
  const ctx = {
    remote: { settings: {}, models: { catalog: async () => catalog }, $mount: async () => {} },
    configForms: { describe: () => ({}) },
    locale: { bind: () => key => key, register: () => () => {} },
    effect: start => start(),
    inject(names, start) {
      // Missing services leave the callback pending, as they do in Cordis.
      if (names.every(name => name.split('.').reduce((obj, key) => obj?.[key], ctx))) return start(ctx);
    },
    slots: {
      inject(name, start) { if (name === 'settings.section') start(); },
      register(options) { sections.push(options); },
    },
  };
  plugin.apply(ctx);
  const section = sections.find(row => row.name === 'settings.section' && row.id === 'dsh-router');
  assert.ok(section, 'Automatic model selection must appear in Settings');
  assert.equal(await section.inject().loadCatalog(), catalog);
});

test('a snapshot change reported by another client refreshes cached matches only once', async () => {
  let count = 0;
  const cache = client.cachedSnapshotLookup(Promise.resolve({ lookup: async () => ({ ok: true, value: { score: ++count } }) }));
  const read = () => cache.lookup('fixture', 'model', '', '');
  cache.observeStatus({ importedAt: null });
  const first = await read();
  cache.observeStatus({ importedAt: null });
  assert.strictEqual(await read(), first);
  cache.observeStatus({ importedAt: '2026-12-12T00:00:00.000Z' });
  assert.equal((await read()).score, 2);
  cache.observeStatus({ importedAt: '2026-12-12T00:00:00.000Z' });
  assert.equal((await read()).score, 2);
  assert.equal(cache.getSnapshot(), 1);
});

test('first status load invalidates lookups that started before it', async () => {
  let score = 1;
  const cache = client.cachedSnapshotLookup(Promise.resolve({ lookup: async () => ({ ok: true, value: { score } }) }));
  const read = () => cache.lookup('fixture', 'model', '', '');
  assert.equal((await read()).score, 1);
  score = 2;
  cache.observeStatus({ importedAt: '2026-12-12T01:00:00.000Z' });
  assert.equal((await read()).score, 2);
});

test('provider multipliers publish as provider policies without manual price controls', () => {
  const plan = publish(add(client.emptyPlan(), 'A'));
  const edits = { ...client.emptyRankingEdits, providerPriceMultipliers: { fixture: '1.5' } };
  const saved = publish(plan, edits);
  assert.deepEqual(saved.providerPriceMultipliers, [{ provider: 'fixture', multiplier: 1.5 }]);
  assert.doesNotMatch(source, /input\('benchmarks'/);
  assert.equal(source.includes("input('inputPriceMicrosPerMillion'"), false);
  assert.equal(source.includes("input('outputPriceMicrosPerMillion'"), false);
});

test('a primary preview includes efforts pinned only in the regular group', () => {
  const auto = { ...route('A'), id: 'auto' };
  const pinned = { ...route('A'), id: 'pinned', reasoningEffort: 'high' };
  const plan = { candidates: [auto, pinned], regular: ['pinned'], primary: ['auto'] };
  const reasoning = { efforts: [{ id: 'low' }, { id: 'high' }] };
  assert.deepEqual(client.previewEfforts(plan, auto, reasoning, 'low'), ['high']);
  plan.primary.push('pinned');
  assert.deepEqual(client.previewEfforts(plan, auto, reasoning, 'low'), []);
});

test('publishing the same pool incrementally retains every primary fallback', () => {
  const first = add(client.emptyPlan(), 'A');
  const next = publish(add(publish(first), 'B'));
  assert.deepEqual(next, publish(add(first, 'B')));
  const plan = compilePlan(next);
  const facts = new Map([[plan.candidates[1].id, { available: true }]]);
  const result = freezeCandidates(plan, 'primary', {}, facts, { taskProfileUnavailable: true });
  assert.deepEqual(result.candidates.map(candidate => candidate.model), ['B']);
});

test('adding a pooled candidate preserves a custom fallback order and explicit group edits', () => {
  const plan = publish(add(add(client.emptyPlan(), 'A'), 'B'));
  plan.primary.reverse();
  const next = publish(add(plan, 'C'));
  assert.deepEqual(next.primary, plan.primary);
  assert.equal(next.regular.length, 3);
  const grouped = publish(client.addCandidate(next, 'primary', route('C')));
  assert.deepEqual(grouped.primary, [...plan.primary, next.regular.at(-1)]);
  assert.equal(grouped.candidates.length, 3);
});

test('existing partially rated pools stay editable without silently rating unknown candidates', () => {
  const plan = publish(add(add(client.emptyPlan(), 'A'), 'B'));
  plan.ranking = { strategy: 'quality_first' };
  assert.throws(() => publish(plan), /rankingInvalid/);
  plan.candidates[1].quality = 90;
  plan.decision = { type: 'model', provider: 'fixture', model: 'judge', timeoutMs: 3000 };
  const saved = client.planToPublish(plan, key => key, client.rankingEditsFor(plan, client.emptyRankingEdits), { value: 4000 });
  assert.equal(saved.decision.timeoutMs, 4000);
  assert.equal(Object.hasOwn(saved.candidates[0], 'quality'), false);
  const compiled = compilePlan(saved);
  const facts = new Map(compiled.candidates.map(c => [c.id, { available: true }]));
  const result = freezeCandidates(compiled, 'primary', {}, facts);
  assert.deepEqual(result.candidates.map(c => c.model), ['B']);
  assert.equal(result.exclusions[0].reason, 'quality_unknown');
});

test('scored strategies require editable ratings, including an anchor outside the groups', () => {
  for (const ranking of [{ strategy: 'quality_first' }, { strategy: 'cheapest_with_rating_guard', anchor: 'anchor' }]) {
    const plan = publish(add(client.emptyPlan(), 'A'));
    plan.ranking = ranking;
    if (ranking.anchor) plan.candidates.push({ ...route('anchor'), id: 'anchor' });
    const edit = quality => ({ candidates: { 'candidate-1': { quality }, anchor: { quality: '0' } } });
    for (const bad of ['', '-1', '101', 'NaN']) assert.throws(() => publish(plan, edit(bad)), /rankingInvalid/);
    if (ranking.anchor) assert.throws(() => publish(plan, { candidates: { 'candidate-1': { quality: '95' } } }), /rankingInvalid/);
    const saved = compilePlan(publish(plan, edit('90,5')));
    const small = publish(plan, edit('0.0000001'));
    assert.equal(publish(small).candidates[0].quality, 1e-7);
    assert.equal(saved.candidates[0].quality, 90.5);
    if (ranking.anchor) assert.equal(saved.candidates[1].quality, 0);
    assert.equal(freezeCandidates(saved, 'primary', {}, new Map([['candidate-1', { available: true }]])).candidates.length, 1);
  }
});
