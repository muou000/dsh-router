'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const entry = 'dsh-router';
const plan = {
  mode: 'smart_saving',
  candidates: [
    { id: 'regular', provider: 'acceptance-models', model: 'regular', inputModalities: ['text'],
      defaultInputPriceMicrosPerMillion: 100000, defaultOutputPriceMicrosPerMillion: 200000 },
    { id: 'primary', provider: 'acceptance-models', model: 'primary', quality: 100 },
  ],
  regular: ['regular'],
  primary: ['primary'],
  budgetMicros: 0,
  ranking: { strategy: 'domain_balanced', qualityFloors: [{ id: 'frontiercode-aa-2.0', score: 25 }] },
};

module.exports = async function verifySettings(ctx, root, cold) {
  const { settings, sessionController, modelController, agentDefaultModel } = ctx;
  // Read the same JSON descriptor the browser receives and use its revision for every write.
  const describe = () => JSON.parse(JSON.stringify(settings.describe({ redactSecrets: true })))
    .find(form => form.ns === entry);
  const deadline = Date.now() + 10000;
  let initial = describe();
  while (!initial && Date.now() < deadline) {
    await delay(25);
    initial = describe();
  }
  assert.ok(initial, 'router exposes live settings');
  assert.equal(initial.autoGenerate, false);
  const expectPublished = view => {
    assert.equal(view.value.plan.mode, plan.mode);
    assert.deepEqual(view.value.plan.candidates.map(candidate => candidate.model), ['regular', 'primary']);
    assert.ok(view.value.plan.candidates.every(candidate => candidate.tools === undefined));
    assert.deepEqual(view.value.plan.regular, plan.regular);
    assert.deepEqual(view.value.plan.primary, plan.primary);
    assert.deepEqual(view.value.plan.candidates[0].inputModalities, ['text']);
    assert.equal(view.value.plan.budgetMicros, 0);
    assert.equal(view.value.plan.candidates[0].defaultInputPriceMicrosPerMillion, 100000);
    assert.equal(view.value.plan.candidates[0].defaultOutputPriceMicrosPerMillion, 200000);
    assert.deepEqual(view.value.plan.ranking.qualityFloors, plan.ranking.qualityFloors);
  };
  const publish = (value, revision) => settings.mutate(entry, [{ op: 'set', path: ['plan'], value }], revision);
  const namespace = 'dshRouterBenchmarks';
  const invoke = (method, args = {}) => ctx.typertGateway.invoke({ namespace, method, peer: ctx.connection.browserPeer, args });
  const lookup = reasoningEffort => invoke('lookup', { provider: 'acceptance-models', model: 'regular', reasoningEffort, aaModelId: '' });
  if (cold) {
    expectPublished(initial);
    assert.equal((await invoke('getStatus')).status, 'available');
    assert.equal((await lookup('high')).benchmarks[0].score, 52);
    await publish(null, initial.revision);
    assert.equal(describe().value.plan, null);
    return { event: 'cold' };
  }

  assert.equal(initial.value.plan ?? null, null);
  assert.equal((await invoke('getStatus')).status, 'empty');
  const snapshotPath = join(root, 'aa-snapshot.json');
  const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  const uploaded = await invoke('importSnapshot', { json: JSON.stringify(snapshot) });
  assert.equal(uploaded.status, 'imported');
  assert.equal(uploaded.modelCount, 2);
  assert.equal((await lookup('low')).benchmarks[0].score, 30);
  assert.equal((await lookup('high')).benchmarks[0].score, 31);
  assert.equal((await lookup('')).status, 'ambiguous');
  await assert.rejects(invoke('importSnapshot', { json: '{' }), { code: 'dsh-router/snapshot-invalid' });
  assert.equal((await lookup('high')).benchmarks[0].score, 31);
  if (process.env.ROUTER_TEST_SNAPSHOT_FILE) {
    const json = readFileSync(process.env.ROUTER_TEST_SNAPSHOT_FILE, 'utf8');
    const source = JSON.parse(json);
    const actual = await invoke('importSnapshot', { json });
    assert.equal(actual.status, 'imported');
    assert.equal(actual.modelCount, source.models.length);
    assert.ok(actual.modelCount > 0);
    assert.equal((await invoke('getStatus')).modelCount, actual.modelCount);
    const variant = source.models.find(model => model.effort && model.benchmarks?.length);
    assert.ok(variant, 'the supplied snapshot contains a measured reasoning variant');
    const matched = await invoke('lookup', { provider: 'acceptance-models', model: variant.modelIds[0] ?? variant.id,
      reasoningEffort: variant.effort, aaModelId: variant.id });
    assert.equal(matched.modelId, variant.id);
  }
  snapshot.models.find(model => model.effort === 'high').benchmarks[0].score = 52;
  assert.equal((await invoke('importSnapshot', { json: JSON.stringify(snapshot) })).status, 'imported');
  await modelController.catalog();
  assert.equal((await lookup('high')).benchmarks[0].score, 52);
  const catalog = await modelController.catalog();
  const auto = { provider: 'dsh-router', model: 'auto' };
  assert.equal(catalog.groups.find(group => group.id === auto.provider)?.models[0]?.id, auto.model);
  assert.deepEqual(catalog.groups.find(group => group.id === 'acceptance-models')?.models.map(model => model.id),
    ['regular', 'primary', 'judge']);
  const workspacePath = join(root, 'workspace');
  mkdirSync(workspacePath, { recursive: true });
  const { workspace } = await ctx.workspaceController.create({ path: workspacePath });
  const { sessionId } = await sessionController.create({ workspaceId: workspace.workspaceId });
  const manual = { provider: 'acceptance-models', model: 'regular' };
  await agentDefaultModel.saveSelection(manual);
  const selection = await sessionController.selectModel({ sessionId, ...auto });
  assert.deepEqual(selection.selected, auto);
  assert.deepEqual((await sessionController.resolveAgent(sessionId)).agent.model.current(), auto);
  // Drain any background save ordered by the native picker, then verify it never wrote Auto.
  await agentDefaultModel.saves;
  assert.deepEqual(agentDefaultModel.currentSelection(), manual);
  const second = await sessionController.create({ workspaceId: workspace.workspaceId });
  assert.deepEqual((await sessionController.resolveAgent(second.sessionId)).agent.model.current(), manual);

  const routingPlan = { mode: 'fixed_model', candidates: [plan.candidates[0]], regular: ['regular'] };
  for (const [floor, effort] of [[25, 'low'], [40, 'high']]) {
    await publish({ ...routingPlan, ranking: { strategy: 'domain_balanced', qualityFloors: [{ id: 'frontiercode-aa-2.0', score: floor }] } }, describe().revision);
    const before = readFileSync(join(root, 'observations.jsonl'), 'utf8').split('\n').filter(Boolean).length;
    await ctx.sessionController.prompt({
      sessionId,
      requestId: randomUUID(),
      mode: 'queue',
      content: [{ type: 'text', text: '重构代码' }],
    }, AbortSignal.timeout(10000));
    const resolved = await sessionController.resolveAgent(sessionId);
    assert.ok(!resolved.error, resolved.error?.message);
    await resolved.agent.whenIdle();
    const observed = readFileSync(join(root, 'observations.jsonl'), 'utf8').split('\n').filter(Boolean)
      .slice(before).map(line => JSON.parse(line));
    assert.deepEqual(observed.filter(event => event.event === 'header').map(event => ({ provider: event.provider, model: event.model })),
      [{ provider: 'acceptance-models', model: 'regular' }], JSON.stringify({ before, observed }));
    assert.equal(observed.findLast(event => event.event === 'end')?.reason, 'completed');
    const [receipt] = await ctx.typertGateway.invoke({ namespace: 'dshRouterHistory', method: 'read',
      peer: ctx.connection.browserPeer, args: { agentId: sessionId } });
    assert.equal(receipt.actualRoute.reasoningEffort, effort);
    assert.equal(receipt.ranking.positions[0].benchmarkSnapshot.modelId, `acceptance-regular-${effort}`);
  }
  await publish(plan, describe().revision);
  const saved = describe();
  assert.ok(saved.revision > initial.revision);
  expectPublished(saved);

  await assert.rejects(publish({ ...plan, regular: ['missing'] }, saved.revision), /unknown candidate id: missing/);
  await assert.rejects(publish(null, initial.revision), { code: 'SETTINGS_CONFLICT' });
  const afterRejections = describe();
  assert.equal(afterRejections.revision, saved.revision);
  assert.deepEqual(afterRejections.value, saved.value, 'invalid and stale edits leave the saved plan intact');
  return { event: 'ready', revision: saved.revision };
};
