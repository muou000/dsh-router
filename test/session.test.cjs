'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { registerSession } = require('../router/session.cjs');
const { AUTO, keepAutoSessionLocal } = require('../router/model-selection.cjs');

function agent(id, initial = { provider: 'manual', model: 'A' }) {
  let selection = initial;
  return { session: { id }, model: { current: () => selection, select: value => { selection = value; } } };
}

async function host({ resolve = async () => {}, plan = { revision: 1 }, history = () => [] } = {}) {
  const commands = new Map();
  await registerSession({
    commands: { register(definition) { commands.set(definition.name, definition); } },
    llm: { resolveCallConfig: resolve },
    get sessionController() { assert.fail('ordinary selectModel persists the deployment default'); },
    get agentDefaultModel() { assert.fail('session selection must never touch defaults'); },
  }, { getPlan: () => plan, readHistory: history });
  return (name, receivingAgent, rawInput = '', signal = new AbortController().signal) =>
    commands.get(name).handler({ agent: receivingAgent, rawInput, signal });
}

test('Auto is local to the authorized agent and changing the route is idempotent', async () => {
  let calls = 0;
  const run = await host({ resolve: async route => { assert.deepEqual(route, AUTO); calls++; } });
  const a = agent('one'), b = agent('two');
  assert.equal((await run('router-auto', a)).kind, 'success');
  assert.equal((await run('router-auto', a)).kind, 'success');
  assert.equal(calls, 1);
  assert.deepEqual(a.model.current(), AUTO);
  assert.equal(b.model.current().model, 'A');
  assert.equal((await run('router-auto', b, ' one')).kind, 'error');
  assert.equal(b.model.current().model, 'A');
});

test('selection errors, cancellation and concurrent manual input preserve the current route', async () => {
  const a = agent('one');
  const unavailable = await host({ resolve() { throw Error('provider unavailable'); } });
  await assert.rejects(unavailable('router-auto', a), /provider unavailable/);
  const controller = new AbortController();
  const cancelled = await host({ resolve: () => controller.abort() });
  await assert.rejects(cancelled('router-auto', a, '', controller.signal), { name: 'AbortError' });
  assert.equal(a.model.current().model, 'A');
  const changed = await host({ resolve: () => a.model.select({ provider: 'manual', model: 'B' }) });
  assert.equal((await changed('router-auto', a)).kind, 'error');
  assert.equal(a.model.current().model, 'B');
});

test('no plan preserves Auto intent and returns a setup instruction', async () => {
  const a = agent('one'), run = await host({ plan: null });
  assert.match((await run('router-auto', a, ' zh')).text, /配置候选/);
  assert.deepEqual(a.model.current(), AUTO);
});

test('history can only read the receiving session and emits bounded, allowlisted metadata', async () => {
  const ids = [];
  const run = await host({ history(id) {
    ids.push(id);
    return Array.from({ length: 33 }, (_, i) => ({ requestId: `req-${i}-end`, group: 'regular', ledger: ['A', 'B'],
      attempts: [{ id: 'A', outcome: 'failed', code: 'RATE_LIMIT' }, { id: 'B', outcome: 'success' }],
      ranking: { strategy: 'domain_balanced', positions: [{ id: 'B', group: 'primary',
        benchmarkSnapshot: { modelId: 'fixture', effort: 'high', date: '2026-12-09' } }] },
      actualCandidate: 'B', actualRoute: { provider: 'fixture', model: 'large', reasoningEffort: 'high' }, status: 'success', prompt: 'PRIVATE' }));
  } });
  const a = agent('one');
  assert.equal((await run('router-history', a, ' two')).kind, 'error');
  const { text } = await run('router-history', a, ' en');
  assert.deepEqual(ids, ['one']);
  assert.equal(text.split('\n\n').length, 32);
  assert.equal(text.split('\n')[0], '1. Succeeded — fixture/large');
  assert.match(text, /Reasoning effort: high/);
  assert.match(text, /snapshot=fixture\/high@2026-12-09/);
  assert.match(text, /1\. A — Failed \(RATE_LIMIT\)\n\s+2\. B — Succeeded/);
  assert.doesNotMatch(text, /PRIVATE|req-32-end/);
});

test('history retains legacy candidate IDs and localizes receipts with no model', async () => {
  const run = await host({ history: () => [
    { requestId: 'legacy-request', actualCandidate: 'legacy-candidate', status: 'success' },
    { requestId: 'missing-plan', actualCandidate: null, status: 'missing_plan' },
  ] });
  const { text } = await run('router-history', agent('one'));
  assert.match(text, /^1\. 成功 — 候选: legacy-candidate/);
  assert.match(text, /^2\. 未发布方案 — 未尝试模型/m);
  assert.match(text, /请求 ID: legacy-request/);
});

test('the native picker default-save guard ignores Auto and preserves manual persistence', async () => {
  const manual = { provider: 'manual', model: 'B', reasoningEffort: 'high' };
  class Defaults {
    async saveSelection(value) { this.saved = value; }
  }
  const defaults = new Defaults();
  const restore = keepAutoSessionLocal(defaults);
  await defaults.saveSelection(manual);
  assert.equal(defaults.saved, manual);
  await defaults.saveSelection(AUTO);
  assert.equal(defaults.saved, manual);
  restore();
  assert.equal(defaults.saveSelection, Defaults.prototype.saveSelection);
});
