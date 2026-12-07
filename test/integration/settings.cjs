'use strict';

const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const entry = 'dsh-router';
const plan = {
  mode: 'smart_saving',
  candidates: [
    { id: 'regular', provider: 'acceptance-models', model: 'regular', inputModalities: ['text'] },
    { id: 'primary', provider: 'acceptance-models', model: 'primary', quality: 100 },
  ],
  regular: ['regular'],
  primary: ['primary'],
  budgetMicros: 0,
};

module.exports = async function verifySettings(ctx, root, cold) {
  const { settings, sessionController, agentDefaultModel } = ctx;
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
  };
  const publish = (value, revision) => settings.mutate(entry, [{ op: 'set', path: ['plan'], value }], revision);
  if (cold) {
    expectPublished(initial);
    await publish(null, initial.revision);
    assert.equal(describe().value.plan, null);
    return { event: 'cold' };
  }

  assert.equal(initial.value.plan, null);
  const catalog = await sessionController.modelCatalog();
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

  await publish(plan, initial.revision);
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
