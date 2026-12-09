'use strict';

const { MAX_SNAPSHOT_BYTES, createBenchmarkCatalog } = require('./benchmark-catalog.cjs');
const { hostRequire, loadHost } = require('./host.cjs');

const EMPTY = Object.freeze({ status: 'empty', modelCount: 0, capturedAt: null, importedAt: null });
const INVALID = 'dsh-router/snapshot-invalid';
const TOO_LARGE = 'dsh-router/snapshot-too-large';
const UNAVAILABLE = 'dsh-router/snapshot-unavailable';

class SnapshotError extends Error {
  constructor(code) { super(code); this.code = code; }
}

// Nothing from the file, including a JSON parser diagnostic, enters an error or log.
function prepareSnapshot(json) {
  if (typeof json !== 'string') throw new SnapshotError(INVALID);
  if (Buffer.byteLength(json, 'utf8') > MAX_SNAPSHOT_BYTES) throw new SnapshotError(TOO_LARGE);
  try {
    const snapshot = JSON.parse(json.replace(/^\uFEFF/u, ''));
    if (!snapshot || !Array.isArray(snapshot.models) || !snapshot.models.length) throw new Error();
    const catalog = createBenchmarkCatalog(snapshot);
    return { catalog, modelCount: snapshot.models.length, capturedAt: snapshot.capturedAt };
  } catch {
    throw new SnapshotError(INVALID);
  }
}

// One domain record owns the entire snapshot. A put is atomic at the storage
// boundary; keep serving the old immutable catalog until that put resolves.
function snapshotStore(table, logger) {
  let current = { catalog: createBenchmarkCatalog({ schemaVersion: 1, models: [] }), status: EMPTY, json: undefined };
  let pending;
  let closed = false;
  const stored = table.get('current');
  if (stored !== undefined) {
    try {
      const prepared = prepareSnapshot(stored.json);
      if (typeof stored.importedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(stored.importedAt) ||
          !Number.isFinite(Date.parse(stored.importedAt))) throw new Error();
      current = { catalog: prepared.catalog, json: stored.json, status: Object.freeze({ status: 'available',
        modelCount: prepared.modelCount, capturedAt: prepared.capturedAt, importedAt: stored.importedAt }) };
    } catch {
      // An invalid record can be replaced from Settings; do not echo its contents.
      logger?.warn('Saved benchmark snapshot is invalid or unavailable');
    }
  }

  async function performImport(json) {
    const prepared = prepareSnapshot(json);
    // Re-importing the same file does not rewrite durable state or change its date.
    if (current.json === json) return { ...current.status, status: 'imported' };
    const importedAt = new Date().toISOString();
    const status = Object.freeze({ status: 'available', modelCount: prepared.modelCount,
      capturedAt: prepared.capturedAt, importedAt });
    try { await table.put('current', { json, importedAt }); }
    catch { throw new SnapshotError(UNAVAILABLE); }
    current = { catalog: prepared.catalog, status, json };
    return { ...status, status: 'imported' };
  }

  function importSnapshot(json) {
    // Avoid buffering arbitrarily many 32 MiB concurrent imports. A caller can retry.
    if (closed || pending) throw new SnapshotError(UNAVAILABLE);
    const write = performImport(json);
    pending = write;
    write.then(() => { if (pending === write) pending = undefined; }, () => { if (pending === write) pending = undefined; });
    return write;
  }

  return {
    lookup: (...args) => current.catalog.lookup(...args),
    // Capture once per routing decision so one ledger never combines versions.
    snapshot: () => current.catalog,
    getStatus: () => ({ ...current.status }),
    importSnapshot,
    async close() { closed = true; if (pending) await pending.catch(() => {}); },
  };
}

async function openBenchmarkStorage(ctx, logger) {
  const { defineDomain, domainTable } = await loadHost('@deepseek-ai/dsh-storage-domain');
  const z = hostRequire()('zod').z;
  const domain = await ctx.storageDomain.open(defineDomain({
    name: 'dsh_router_benchmarks', version: 1, layout: 'per-record',
    // Validate the full record in snapshotStore so even a corrupt or older
    // record cannot prevent manual routing and can be replaced by the user.
    tables: { snapshots: domainTable(z.unknown()) },
  }));
  try {
    const store = snapshotStore(domain.table('snapshots'), logger);
    ctx.effect(() => async () => { await store.close(); await domain.close(); });
    return store;
  } catch (error) {
    await domain.close();
    throw error;
  }
}

module.exports = { openBenchmarkStorage, snapshotStore, prepareSnapshot };
