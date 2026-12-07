'use strict';
const { existsSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

// A directory-installed bundle and DSH Desktop do not share a node_modules tree.
function hostRequire() {
  if (process.env.DSH_INSTALL_DIR) {
    return createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  }
  // Packaged Desktop can load plugins without the shell's installation variable.
  if (process.resourcesPath) {
    const manifest = join(process.resourcesPath, 'app.asar', 'dsh', 'package.json');
    if (existsSync(manifest)) return createRequire(manifest);
  }
  return require;
}
function loadHost(name) {
  return import(pathToFileURL(hostRequire().resolve(name)).href);
}
module.exports = { hostRequire, loadHost };
