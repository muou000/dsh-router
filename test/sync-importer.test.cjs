'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.resolve(__dirname, '../scripts/sync-artificial-analysis.mjs');
const prefix = 'dsh-router-import-test-';
function fixture(t) {
  const root = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, prefix));
  t.after(() => {
    const actual = fs.realpathSync(dir);
    if (path.dirname(actual) !== root || !path.basename(actual).startsWith(prefix)) throw Error('Unexpected test directory');
    fs.rmSync(actual, { recursive: true, force: true });
  });
  const input = path.join(dir, 'api.json');
  const aliases = path.join(dir, 'aliases.json');
  const measurements = path.join(dir, 'measurements.json');
  const output = path.join(dir, 'snapshot.json');
  fs.writeFileSync(input, JSON.stringify({ tier: 'pro', intelligence_index_version: 5, data: [{
    id: 'fixture-high', name: 'Fixture (High)', slug: 'fixture-high',
    evaluations: { artificial_analysis_intelligence_index: 40 },
  }] }));
  fs.writeFileSync(aliases, '{}');
  fs.writeFileSync(measurements, '[]');
  const run = destination => spawnSync(process.execPath, [script, '--input', input, '--aliases', aliases,
    '--measurements', measurements, '--output', destination], { encoding: 'utf8' });
  return { input, aliases, measurements, output, run };
}

test('qualified model variants require explicit aliases and tiny positive prices are not free', async () => {
  const { convertLanguageModels } = await import('../scripts/sync-artificial-analysis.mjs');
  for (const name of ['Fixture (Fallback) (High)', 'Fixture (High, Fallback)']) {
    const data = [{ id: 'variant-id', name, slug: 'fixture-high', evaluations: {},
      pricing: { price_1m_input_tokens: 0.0000001, price_1m_output_tokens: 0 } }];
    const page = { tier: 'pro', intelligence_index_version: 5, data };
    const [row] = convertLanguageModels([page]).models;
    assert.deepEqual(row.modelIds, [name, 'variant-id']);
    assert.equal(row.inputPriceMicrosPerMillion, undefined);
    assert.equal(row.outputPriceMicrosPerMillion, 0);
    const aliases = { 'variant-id': { modelIds: ['fixture'] } };
    assert.ok(convertLanguageModels([page], { aliases }).models[0].modelIds.includes('fixture'));
  }
});

test('snapshot import does not overwrite original inputs or an existing output', t => {
  const f = fixture(t);
  for (const target of [f.input, f.aliases, f.measurements]) {
    const before = fs.readFileSync(target);
    const result = f.run(target);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Output already exists/);
    assert.deepEqual(fs.readFileSync(target), before);
  }
  const created = f.run(f.output);
  assert.equal(created.status, 0, created.stderr);
  assert.equal(JSON.parse(fs.readFileSync(f.output, 'utf8')).models.length, 1);
  const before = fs.readFileSync(f.output);
  assert.notEqual(f.run(f.output).status, 0);
  assert.deepEqual(fs.readFileSync(f.output), before);
});

test('malformed input is rejected without printing its contents', t => {
  const f = fixture(t);
  fs.writeFileSync(f.input, '{"credential":"secret-value-must-not-appear",');
  const result = f.run(f.output);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Invalid JSON in an input file/);
  assert.doesNotMatch(result.stderr + result.stdout, /secret-value-must-not-appear/);
  assert.equal(fs.existsSync(f.output), false);
});
