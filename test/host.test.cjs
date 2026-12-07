'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { hostRequire, loadHost } = require('../router/host.cjs');

test('a linked bundle resolves shared dependencies from packaged Desktop without DSH_INSTALL_DIR', async t => {
  const resources = mkdtempSync(join(tmpdir(), 'dsh-router-host-'));
  const originalResources = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  const originalInstall = process.env.DSH_INSTALL_DIR;
  const originalNoAsar = process.noAsar;
  t.after(() => {
    if (originalResources) Object.defineProperty(process, 'resourcesPath', originalResources);
    else delete process.resourcesPath;
    if (originalInstall === undefined) delete process.env.DSH_INSTALL_DIR;
    else process.env.DSH_INSTALL_DIR = originalInstall;
    rmSync(resources, { recursive: true, force: true });
    if (process.versions.electron) process.noAsar = originalNoAsar;
  });

  // A normal directory stands in for the archive in this fixture.
  if (process.versions.electron) process.noAsar = true;
  const runtime = join(resources, 'app.asar', 'dsh');
  const dependency = join(runtime, 'node_modules', 'router-host-fixture');
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(runtime, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop-runtime' }));
  writeFileSync(join(dependency, 'index.js'), 'module.exports = "shared host dependency";');
  Object.defineProperty(process, 'resourcesPath', { value: resources, configurable: true });
  delete process.env.DSH_INSTALL_DIR;

  assert.equal(hostRequire()('router-host-fixture'), 'shared host dependency');
  assert.equal((await loadHost('router-host-fixture')).default, 'shared host dependency');
});
