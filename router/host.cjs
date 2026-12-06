'use strict';
const { createRequire } = require('node:module');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

// A directory-installed bundle and DSH Desktop do not share a node_modules tree.
function hostRequire() {
  return process.env.DSH_INSTALL_DIR
    ? createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
    : require;
}
function loadHost(name) {
  return import(pathToFileURL(hostRequire().resolve(name)).href);
}
module.exports = { hostRequire, loadHost };
