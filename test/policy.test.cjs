'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { compilePlan, freezeCandidates } = require('../router/plan.cjs');
const { classify } = require('../router/classify.cjs');

function draft(overrides = {}) {
  return {
    mode: 'smart_saving', regular: ['r'], primary: ['p'],
    candidates: [
      { id: 'r', provider: 'subscription', model: 'shared' },
      { id: 'p', provider: 'api', model: 'shared' },
    ],
    ...overrides,
  };
}
const catalog = (r = {}, p = {}) => new Map([
  ['r', { available: true, ...r }], ['p', { available: true, ...p }],
]);
const ids = ledger => ledger.candidates.map(c => c.id);

test('publication produces a deterministic detached snapshot and bounds its configuration', () => {
  assert.equal(compilePlan(null), null);
  assert.equal(compilePlan(undefined), null);
  const raw = draft({ complexPhrases: ['月末结账'], budgetMicros: 0 });
  raw.candidates[0].inputModalities = ['text', 'image'];
  const first = compilePlan(raw);
  const { regular, candidates, ...rest } = structuredClone(raw);
  candidates[0].inputModalities.reverse();
  assert.equal(compilePlan({ candidates, ...rest, regular }).digest, first.digest);
  assert.match(first.digest, /^[a-f0-9]{64}$/);
  raw.candidates[0].inputModalities.length = 0;
  raw.regular.push('p');
  assert.deepEqual(first.candidates[0].inputModalities, ['image', 'text']);
  assert.deepEqual(first.regular, ['r']);
  assert.notEqual(first.digest, compilePlan(raw).digest);
  assert.throws(() => first.candidates[0].inputModalities.push('audio'), TypeError);
  assert.throws(() => { first.budgetMicros = 5; }, TypeError);
  assert.throws(() => compilePlan(draft({ regular: Array(65).fill('r') })), /64/);
});

test('publication rejects ambiguous, dangling and recursive candidates and invalid budget', () => {
  for (const invalid of [draft({ mode: 'free_first' }), draft({ primary: [] }), draft({ regular: ['unknown'] }),
    draft({ budgetMicros: -1 }), draft({ budgetMicros: 0.25 }), draft({ candidates: [draft().candidates[0], draft().candidates[0]] }),
    draft({ candidates: [{ id: 'r', provider: 'dsh-router', model: 'auto' }] }),
    draft({ candidates: [{ id: 'r', provider: 'a', model: 'b', inputModalities: [null] }] }),
    draft({ candidates: [{ id: 'r', provider: 'a', model: 'b' }, { id: 'p', provider: 'a', model: 'b' }] }),
  ]) assert.throws(() => compilePlan(invalid), TypeError);
  assert.deepEqual(compilePlan(draft({ mode: 'fixed_model', primary: undefined })).primary, []);
});

test('freezes exact bindings in publication order, keeps distinct sources, and only falls up', () => {
  const plan = compilePlan(draft({ regular: ['r', 'r'], primary: ['r', 'p'] }));
  const ledger = freezeCandidates(plan, 'regular', {}, catalog());
  assert.deepEqual(ids(ledger), ['r', 'p']);
  assert.deepEqual(ledger.candidates.map(c => c.provider), ['subscription', 'api']);
  assert.deepEqual(ledger.exclusions.map(e => e.reason), ['duplicate_candidate', 'duplicate_candidate']);
  assert.equal(ledger.digest, plan.digest);
  assert.throws(() => ledger.candidates.pop(), TypeError);
  assert.deepEqual(ids(freezeCandidates(compilePlan(draft()), 'primary', {}, catalog())), ['p']);
  const fixed = compilePlan(draft({ mode: 'fixed_model', regular: ['p', 'r'] }));
  assert.deepEqual(ids(freezeCandidates(fixed, 'primary', {}, catalog())), ['p', 'r']);
});

test('known capabilities are required per request, with configured and catalog limits intersected', () => {
  const raw = draft();
  Object.assign(raw.candidates[0], { tools: true, contextWindow: 1000, inputModalities: ['text', 'image'] });
  const plan = compilePlan(raw);
  const req = { tools: true, inputModalities: ['image'], contextTokens: 500 };
  const facts = catalog({}, { tools: true, inputModalities: ['text', 'image'], contextWindow: 500 });
  const first = freezeCandidates(plan, 'regular', req, facts);
  assert.deepEqual(ids(first), ['r', 'p']);
  facts.get('r').inputModalities = ['text'];
  facts.get('p').contextWindow = 499;
  const second = freezeCandidates(plan, 'regular', req, facts);
  assert.deepEqual(second.exclusions, [{ id: 'r', reason: 'modality_unsupported' }, { id: 'p', reason: 'context_exceeded' }]);
  assert.deepEqual(ids(second), []);
  assert.deepEqual(ids(first), ['r', 'p']);
  facts.get('r').tools = false;
  facts.delete('p');
  assert.deepEqual(freezeCandidates(plan, 'regular', req, facts).exclusions.map(e => e.reason), ['tools_unsupported', 'route_unavailable']);
});

test('tool requests assume support for configured models unless the provider explicitly rules it out', () => {
  const raw = draft();
  raw.candidates[0].tools = false; // A candidate may have been left unchecked in an older settings page.
  const plan = compilePlan(raw);
  assert.deepEqual(ids(freezeCandidates(plan, 'regular', { tools: true }, catalog())), ['r', 'p']);
  const ledger = freezeCandidates(plan, 'regular', { tools: true }, catalog({ tools: false }));
  assert.deepEqual(ids(ledger), ['p']);
  assert.deepEqual(ledger.exclusions, [{ id: 'r', reason: 'tools_unsupported' }]);
});

test('a missing fact for other mandatory request requirements leaves a clear exclusion', () => {
  const plan = compilePlan(draft());
  for (const [req, reason] of [[{ inputModalities: ['text'] }, 'modalities_unknown'],
    [{ contextTokens: 1 }, 'context_unknown'], [{ budgetMicros: 0 }, 'quote_unknown']]) {
    assert.deepEqual(freezeCandidates(plan, 'primary', req, catalog()).exclusions, [{ id: 'p', reason }]);
  }
});

test('budget requires a known request quote or a token-based bound, rounded up once', () => {
  const raw = draft({ budgetMicros: 10 });
  Object.assign(raw.candidates[0], { inputPriceMicrosPerMillion: 1001, outputPriceMicrosPerMillion: 1001 });
  raw.candidates[1].quoteMicros = 11;
  const plan = compilePlan(raw);
  const freeze = (req = {}, facts = catalog()) => freezeCandidates(plan, 'regular', req, facts);
  assert.deepEqual(ids(freeze({ inputTokens: 499, outputTokens: 500, budgetMicros: 1 })), ['r']);
  assert.deepEqual(freeze({ inputTokens: 500, outputTokens: 500, budgetMicros: 1 }).exclusions.map(e => e.reason), ['budget_exceeded', 'budget_exceeded']);
  assert.deepEqual(freeze({ inputTokens: 20 }).exclusions.map(e => e.reason), ['quote_unknown', 'budget_exceeded']);
  assert.deepEqual(ids(freeze({ budgetMicros: 30 }, catalog({ quoteMicros: 10 }))), ['r']);
  assert.deepEqual(ids(freeze({ budgetMicros: 0 }, catalog({ quoteMicros: 0 }, { quoteMicros: 0 }))), ['r', 'p']);
  assert.throws(() => freeze({ budgetMicros: NaN }), TypeError);
  assert.throws(() => freeze({ inputTokens: -5 }), TypeError);
});

test('local heuristic counts independent signals and keeps code fragments out of semantic matches', () => {
  const plan = compilePlan(draft({ complexPhrases: ['月末结账'] }));
  for (const [text, group, score] of [
    ['今天星期几？', 'regular', 0], ['修改 a.rs 和 b.rs', 'primary', 3], ['解释并发安全', 'regular', 2],
    ['Fix cross-module metadata', 'primary', 3], ['再次修改同一个 a.rs 和 a.rs', 'regular', 1],
    ['```js\n// architecture design fix a.rs b.rs 月末结账\n```\n请解释这个例子', 'regular', 0],
    ['1. 解释并发安全\n2. 给出案例', 'primary', 3], ['月末结账', 'primary', 3],
  ]) {
    const result = classify(plan, { text });
    assert.equal(result.group, group, text);
    assert.equal(result.score, score, text);
    assert.equal(result.digest, plan.digest);
  }
  assert.deepEqual(classify(plan, { text: '修改 a.rs 和 b.rs' }).reasonCodes, ['multi_file_scope', 'implementation_action']);
  assert.equal(classify(plan, { text: '月末结账' }).source, 'phrase');
});

test('only a verified same-turn continuation with matching plan identity inherits the group', () => {
  const plan = compilePlan(draft());
  const previous = classify(plan, { text: '你好' });
  const next = classify(plan, { continuation: true, previous });
  assert.equal(next.group, 'regular');
  assert.equal(next.source, 'inherited');
  assert.equal(next.score, null);
  for (const input of [{ text: '继续。', previous }, {}, { continuation: true, previous: { ...previous, digest: 'old' } }]) {
    const choice = classify(plan, input);
    assert.equal(choice.group, 'primary');
    assert.equal(choice.source, 'unresolved');
  }
  assert.equal(classify(plan, { text: '修改整个项目', previous }).group, 'primary');
  assert.equal(classify(plan, { text: '早上好', previous: next }).source, 'heuristic');
});

test('fixed selection and auxiliary purposes skip local difficulty assessment', () => {
  const plan = compilePlan(draft());
  const previous = classify(plan, { text: '修改跨模块接口' });
  for (const purpose of ['compaction', 'session-title']) {
    const selected = classify(plan, { purpose, text: '修改跨模块接口', continuation: true, previous });
    assert.equal(selected.source, 'auxiliary');
    assert.equal(selected.group, 'regular');
    assert.equal(selected.score, null);
  }
  assert.equal(classify(plan, { purpose: 'unverified', text: 'hi' }).group, 'primary');
  assert.equal(classify(compilePlan(draft({ mode: 'fixed_model' })), { text: '修改跨模块接口' }).source, 'fixed');
});
