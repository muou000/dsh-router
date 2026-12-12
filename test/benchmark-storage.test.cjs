'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_SNAPSHOT_BYTES, benchmarkRemote } = require('../router/benchmark-catalog.cjs');
const { snapshotStore, prepareSnapshot } = require('../router/benchmark-storage.cjs');

const snapshot = (score = 42) => JSON.stringify({ schemaVersion: 1, capturedAt: '2026-12-09', models: [{
  id: 'fixture-high', modelIds: ['fixture'], effort: 'high', benchmarks: [{ id: 'frontiercode-aa-2.0', score }],
}] });
const fixture = () => {
  const data = new Map();
  let fail = false, delay;
  let writes = 0;
  return {
    data,
    table: { get: key => data.get(key), async put(key, value) {
      writes++;
      if (delay) await delay;
      if (fail) { fail = false; throw Error('sensitive backend detail'); }
      data.set(key, structuredClone(value));
    } },
    failNext() { fail = true; },
    delayWith(promise) { delay = promise; },
    writes: () => writes,
  };
};
const lookup = store => store.lookup('provider', 'fixture', 'high');

const rejectsCode = (promise, code) => assert.rejects(promise, error => error.code === code && !error.message.includes('private'));

test('snapshot import is immediately usable, durable, idempotent and restored on restart', async () => {
  const f = fixture();
  const store = snapshotStore(f.table);
  assert.deepEqual(store.getStatus(), { status: 'empty', modelCount: 0, capturedAt: null, importedAt: null });
  assert.equal(lookup(store).status, 'unavailable');
  await rejectsCode(store.importSnapshot(undefined), 'dsh-router/snapshot-invalid');
  const result = await store.importSnapshot(snapshot());
  assert.equal(result.status, 'imported');
  assert.equal(result.modelCount, 1);
  assert.equal(result.capturedAt, '2026-12-09');
  assert.ok(Number.isFinite(Date.parse(result.importedAt)));
  assert.equal(lookup(store).benchmarks[0].score, 42);
  const captured = store.snapshot();
  const row = captured.lookup('provider', 'fixture', 'high');
  assert.ok(Object.isFrozen(captured) && Object.isFrozen(row) && Object.isFrozen(row.benchmarks) && Object.isFrozen(row.benchmarks[0]));
  assert.deepEqual(await store.importSnapshot(snapshot()), result);
  assert.strictEqual(store.snapshot(), captured);
  assert.equal(f.writes(), 1);
  await store.close();
  const reopened = snapshotStore(f.table);
  assert.deepEqual(reopened.getStatus(), { ...result, status: 'available' });
  assert.equal(lookup(reopened).benchmarks[0].score, 42);
});

test('invalid, empty, malicious and failed writes leave the previous snapshot intact', async () => {
  const f = fixture(), store = snapshotStore(f.table);
  const old = await store.importSnapshot(snapshot());
  const invalid = [
    '{"private":',
    JSON.stringify({ schemaVersion: 1, capturedAt: null, models: [] }),
    JSON.stringify({ schemaVersion: 1, capturedAt: 'private', models: [{ id: 'x', modelIds: [] }] }),
    JSON.stringify({ schemaVersion: 1, capturedAt: '2026-12-09', models: [{ id: 'private', modelIds: [], benchmarks: [{ id: 'invalid', score: 1e999 }] }] }),
    JSON.stringify({ schemaVersion: 1, capturedAt: '2026-12-09', models: [{ id: 'private\u0000', modelIds: [] }] }),
    JSON.stringify({ schemaVersion: 1, capturedAt: '2026-12-09', models: [{ id: 'x', modelIds: [], outputPriceMicrosPerMillion: -5 }] }),
    JSON.stringify({ schemaVersion: 1, capturedAt: '2026-12-09', models: Array.from({ length: 10_001 }, (_, i) => ({ id: String(i), modelIds: [] })) }),
  ];
  for (const json of invalid) await rejectsCode(store.importSnapshot(json), 'dsh-router/snapshot-invalid');
  f.failNext();
  await rejectsCode(store.importSnapshot(snapshot(88)), 'dsh-router/snapshot-unavailable');
  assert.equal(lookup(store).benchmarks[0].score, 42);
  assert.deepEqual(store.getStatus(), { ...old, status: 'available' });
  assert.equal(lookup(snapshotStore(f.table)).benchmarks[0].score, 42);
  await store.importSnapshot(snapshot(88));
  assert.equal(lookup(store).benchmarks[0].score, 88);
});

test('the input limit counts actual UTF-8 bytes, not JavaScript characters', async () => {
  const f = fixture(), store = snapshotStore(f.table);
  await store.importSnapshot(snapshot());
  const json = `{"padding":"${'中'.repeat(Math.floor(MAX_SNAPSHOT_BYTES / 3))}"}`;
  assert.ok(json.length < MAX_SNAPSHOT_BYTES);
  assert.ok(Buffer.byteLength(json, 'utf8') > MAX_SNAPSHOT_BYTES);
  await rejectsCode(store.importSnapshot(json), 'dsh-router/snapshot-too-large');
  assert.equal(lookup(store).benchmarks[0].score, 42);
  const minimal = snapshot().slice(0, -1) + ',"padding":""}';
  const atLimit = minimal.slice(0, -2) + 'x'.repeat(MAX_SNAPSHOT_BYTES - Buffer.byteLength(minimal)) + '"}';
  assert.equal(Buffer.byteLength(atLimit), MAX_SNAPSHOT_BYTES);
  assert.equal(prepareSnapshot(atLimit).modelCount, 1);
});

test('concurrent imports are bounded and readers see only committed data', async () => {
  const f = fixture(), store = snapshotStore(f.table);
  await store.importSnapshot(snapshot());
  const previousCatalog = store.snapshot();
  let release;
  f.delayWith(new Promise(resolve => { release = resolve; }));
  const next = store.importSnapshot(snapshot(77));
  assert.equal(lookup(store).benchmarks[0].score, 42);
  assert.throws(() => store.importSnapshot(snapshot(55)), { code: 'dsh-router/snapshot-unavailable' });
  let closed = false;
  const closing = store.close().then(() => { closed = true; });
  await Promise.resolve();
  assert.equal(closed, false);
  release();
  await next;
  await closing;
  assert.equal(lookup(store).benchmarks[0].score, 77);
  assert.equal(previousCatalog.lookup('provider', 'fixture', 'high').benchmarks[0].score, 42);
  assert.throws(() => store.importSnapshot(snapshot(55)), { code: 'dsh-router/snapshot-unavailable' });
});

test('corrupt stored snapshot stays private and a new import can replace it', async () => {
  const f = fixture(), warnings = [];
  f.data.set('current', { json: '{ private', importedAt: 'invalid' });
  const store = snapshotStore(f.table, { warn: value => warnings.push(value) });
  assert.equal(store.getStatus().status, 'empty');
  assert.equal(warnings.length, 1);
  assert.doesNotMatch(warnings[0], /private/);
  await store.importSnapshot(snapshot());
  assert.equal(lookup(store).benchmarks[0].score, 42);
});

test('remote methods expose global endpoints and sanitize failure codes', async () => {
  const f = fixture(), store = snapshotStore(f.table);
  class StubService { constructor(_scope, service) { this.service = service; } }
  class StubRemoteError extends Error { constructor(code, message, details) { super(message); this.code = code; this.details = details; } }
  const z = { string: () => ({ max: () => ({}) }) };
  const remote = benchmarkRemote(store, StubService, StubRemoteError, z, '@muou000/dsh-router');
  assert.deepEqual(remote.invocations.map(row => row.method), ['lookup', 'getStatus', 'importSnapshot']);
  assert.deepEqual(remote.invocations.map(row => row.parameters.some(p => p.source === 'lookup')), [false, false, false]);
  assert.equal(remote.invocations[2].parameters[0].codec.typeSymbol, '@muou000/dsh-router#BenchmarkSnapshotJson');
  const svc = new remote.Service({});
  await assert.rejects(svc.importSnapshot('{private'), error => error.code === 'dsh-router/snapshot-invalid' && !error.message.includes('private'));
  f.failNext();
  await assert.rejects(svc.importSnapshot(snapshot()), error => error.code === 'dsh-router/snapshot-unavailable' && !error.message.includes('sensitive'));
  assert.equal((await svc.importSnapshot(snapshot())).status, 'imported');
});

test('installed Host storage and Gateway carry full-size imports and enforce permissions', { skip: !process.versions.electron }, async t => {
  const { mkdtemp, rm } = require('node:fs/promises');
  const { tmpdir } = require('node:os');
  const { join } = require('node:path');
  const { hostRequire, loadHost } = require('../router/host.cjs');
  const { openBenchmarkStorage } = require('../router/benchmark-storage.cjs');
  const [{ Context }, domainPackage, jsonPackage, registry, access, gateway, protocol, connection, clientConnection, clientGateway] =
    await Promise.all(['@deepseek-ai/cordis', '@deepseek-ai/dsh-storage-domain', '@deepseek-ai/dsh-storage-json',
      '@deepseek-ai/dsh-typert-registry', '@deepseek-ai/dsh-api-remote-access', '@deepseek-ai/dsh-api-gateway',
      '@deepseek-ai/dsh-typert-protocol', '@deepseek-ai/dsh-client-connection',
      '@deepseek-ai/dsh-client-connection/client', '@deepseek-ai/dsh-api-gateway/client'].map(loadHost));
  const dir = await mkdtemp(join(tmpdir(), 'dsh-router-snapshot-host-'));
  const backend = new jsonPackage.JsonStorageBackend(dir);
  const facility = new domainPackage.DomainFacility({ storage: { backend: { get: () => backend } },
    emit() {}, logger: { warn() {} } }, { backend: 'json' });
  const cleanups = [];
  const storeContext = { storageDomain: facility, effect(fn) { cleanups.push(fn()); } };
  const store = await openBenchmarkStorage(storeContext);
  const { Config, planReader } = require('../router/config.cjs');
  const plan = { mode: 'fixed_model', candidates: [{ id: 'one', provider: 'fixture', model: 'fixture' }], regular: ['one'] };
  const legacyConfig = Config({ plan, aaSnapshotUrl: 'https://old.invalid/private', aaSnapshotPath: 'unused.json' });
  const getPlan = planReader(legacyConfig);
  const publishedPlan = getPlan();
  assert.equal(publishedPlan.mode, 'fixed_model');
  const host = new Context(), client = new Context();
  t.after(async () => {
    await client.fiber.dispose();
    await host.fiber.dispose();
    for (const cleanup of cleanups.reverse()) await cleanup();
    await backend.close();
    await rm(dir, { recursive: true, force: true });
  });
  await host.plugin(registry.default);
  await host.plugin(access.default);
  await host.plugin(gateway.default, {});
  const z = hostRequire()('zod').z;
  const remote = benchmarkRemote(store, protocol.TypertRemoteService, protocol.RemoteError, z, '@muou000/dsh-router');
  await host.plugin(Object.assign(ctx => {
    ctx.typert.register({ package: '@muou000/dsh-router', face: 'host', schemas: [],
      model: { services: [], events: [], objects: [] }, invocations: remote.invocations });
    ctx.plugin(remote.Service);
  }, { inject: ['typert'] }));
  const owner = new connection.Peer(host, { principal: { kind: 'owner' } });
  const viewer = new connection.Peer(host, { principal: { kind: 'snapshot-test-viewer' } });
  let peer = owner;
  await client.plugin(registry.default);
  await client.plugin(ctx => clientConnection.installConnection(ctx, { interactions: 'none', transport: {
    rpc: { call: (_channel, endpoint, payload, signal) => host.typertGateway.invokeRpc(endpoint, payload, signal, peer) },
  } }));
  await client.plugin(clientGateway);
  await client.remote.$mount({ package: '@muou000/dsh-router', descriptors: remote.invocations });
  const rpc = client.remote.dshRouterBenchmarks;
  const base = JSON.parse(snapshot());
  base.padding = '';
  const remaining = 618668 - Buffer.byteLength(JSON.stringify(base));
  base.padding = 'x'.repeat(remaining);
  const realSize = JSON.stringify(base);
  assert.equal(Buffer.byteLength(realSize), 618668);
  const success = await rpc.importSnapshot(realSize);
  assert.equal(success.ok, true);
  assert.equal(success.value.status, 'imported');
  assert.equal(success.value.modelCount, 1);
  const bad = await rpc.importSnapshot('{private');
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'dsh-router/snapshot-invalid');
  assert.doesNotMatch(bad.error.message, /private/);
  const tooBig = await rpc.importSnapshot('中'.repeat(Math.floor(MAX_SNAPSHOT_BYTES / 3) + 1));
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.error.code, 'dsh-router/snapshot-too-large');
  peer = viewer;
  const denied = await rpc.importSnapshot(snapshot(77));
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, 'remote-access/denied');
  assert.doesNotMatch(denied.error.message, /fixture-high/);
  const deniedStatus = await rpc.getStatus();
  assert.equal(deniedStatus.ok, false);
  assert.equal(deniedStatus.error.code, 'remote-access/denied');
  // A session grant cannot authorize these global operations; a global read
  // grant authorizes only getStatus, not the separate import action.
  await host.plugin(Object.assign(ctx => ctx.remoteAccess.registerPolicy('snapshot-test-viewer', {
    bindings: () => [
      { role: { name: 'session-only', resource: 'session', actions: ['dshRouterBenchmarks/importSnapshot'] },
        resource: { kind: 'session', id: 'some-session' } },
      { role: { name: 'read-only', resource: 'global', actions: ['dshRouterBenchmarks/getStatus'] },
        resource: { kind: 'global' } },
    ],
  }), { inject: ['remoteAccess'] }));
  assert.equal((await rpc.getStatus()).ok, true);
  const stillDenied = await rpc.importSnapshot(snapshot(77));
  assert.equal(stillDenied.ok, false);
  assert.equal(stillDenied.error.code, 'remote-access/denied');
  assert.equal(lookup(store).benchmarks[0].score, 42);
  peer = owner;
  assert.equal((await rpc.getStatus()).value.modelCount, 1);
  assert.strictEqual(getPlan(), publishedPlan);
  await cleanups.pop()();
  const restored = await openBenchmarkStorage(storeContext);
  assert.equal(restored.getStatus().capturedAt, '2026-12-09');
  assert.equal(lookup(restored).benchmarks[0].score, 42);
  assert.strictEqual(getPlan(), publishedPlan);
});
