'use strict';

const { benchmarkFacts, INTELLIGENCE_INDEX_ID } = require('./benchmark-ranking.cjs');

const MAX_SNAPSHOT_BYTES = 32 * 1024 * 1024;
const MAX_MODELS = 10_000;
const MAX_ALIASES = 100_000;
const MAX_CACHE_ENTRIES = 16_384;
const idKey = value => value.normalize('NFKC').trim().toLowerCase();

// AA slugs may encode a decimal release as `-5-2` where the provider uses `-5.2`.
// Keep exact identifiers preferred, including date-suffixed snapshots.
function releaseAlias(value) {
  const match = /^([a-z][a-z0-9-]*?-v?)(\d{1,2})[.-](\d{1,2})(?=$|-[a-z])([a-z0-9-]*)$/u.exec(value);
  return match ? `${match[1]}${match[2]}.${match[3]}${match[4]}` : undefined;
}
const isName = value => typeof value === 'string' && value.length > 0 && value.length <= 256 &&
  value.trim() === value && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);
const price = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2}))?$/u.test(value)) return false;
  const day = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(Date.parse(value)) && Number.isFinite(day) && new Date(day).toISOString().slice(0, 10) === value.slice(0, 10);
}

function effortKey(value) {
  const key = idKey(value);
  if (['non-reasoning', 'non-thinking', 'no-thinking', 'off'].includes(key)) return 'none';
  if (['x-high', 'extra-high'].includes(key)) return 'xhigh';
  return key;
}

const missing = Object.freeze({ status: 'missing' });
const unavailable = Object.freeze({ status: 'unavailable' });
const ambiguous = rows => Object.freeze({ status: 'ambiguous', candidateIds: Object.freeze(rows.slice(0, 16).map(row => row.modelId)) });

function createBenchmarkCatalog(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || snapshot.schemaVersion !== 1 ||
      !Array.isArray(snapshot.models) || snapshot.models.length > MAX_MODELS) throw new TypeError('unsupported benchmark snapshot');
  if (!snapshot.models.length) return Object.freeze({ lookup: () => unavailable });
  if (!validDate(snapshot.capturedAt)) throw new TypeError('invalid benchmark snapshot timestamp');
  const byId = new Map(), byAlias = new Map(), byRelease = new Map(), cache = new Map();
  const unknownEfforts = new Set();
  const scoresByBenchmark = new Map();
  let totalAliases = 0;
  for (const raw of snapshot.models) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !isName(raw.id) || !Array.isArray(raw.modelIds) || raw.modelIds.length > 64 ||
        raw.modelIds.some(alias => !isName(alias)) || (raw.effort !== undefined && !isName(raw.effort)) ||
        (raw.reasoningModel !== undefined && typeof raw.reasoningModel !== 'boolean') ||
        (raw.inputPriceMicrosPerMillion !== undefined && price(raw.inputPriceMicrosPerMillion) === undefined) ||
        (raw.outputPriceMicrosPerMillion !== undefined && price(raw.outputPriceMicrosPerMillion) === undefined) ||
        (raw.benchmarks !== undefined && !Array.isArray(raw.benchmarks))) {
      throw new TypeError('invalid benchmark snapshot model');
    }
    totalAliases += raw.modelIds.length + 1;
    if (totalAliases > MAX_ALIASES) throw new TypeError('too many benchmark aliases');
    const id = idKey(raw.id);
    if (byId.has(id)) throw new TypeError('duplicate benchmark snapshot model');
    const facts = benchmarkFacts({ benchmarks: raw.benchmarks ?? [] });
    for (const { id, score } of facts.benchmarks) {
      if (!scoresByBenchmark.has(id)) scoresByBenchmark.set(id, []);
      scoresByBenchmark.get(id).push(score);
    }
    const row = Object.freeze({
      status: 'matched', modelId: raw.id, effort: raw.effort, snapshotDate: snapshot.capturedAt,
      benchmarks: Object.freeze(facts.benchmarks.map(entry => Object.freeze(entry))),
      inputPriceMicrosPerMillion: price(raw.inputPriceMicrosPerMillion),
      outputPriceMicrosPerMillion: price(raw.outputPriceMicrosPerMillion),
    });
    byId.set(id, row);
    if (raw.reasoningModel === true && !row.effort) unknownEfforts.add(row);
    for (const alias of new Set([id, ...raw.modelIds.map(idKey)])) {
      if (!byAlias.has(alias)) byAlias.set(alias, []);
      byAlias.get(alias).push(row);
      const release = releaseAlias(alias);
      if (release) {
        if (!byRelease.has(release)) byRelease.set(release, new Set());
        byRelease.get(release).add(row);
      }
    }
  }

  function match(model, effort, explicitId) {
    if (explicitId) {
      const row = byId.get(explicitId);
      return row && (!effort || (row.effort && effortKey(row.effort) === effort)) ? row : missing;
    }
    const choices = byAlias.get(model) ?? [...(byRelease.get(releaseAlias(model)) ?? [])];
    if (!effort && choices.length > 1) {
      // Auto effort (unspecified): prefer a single explicit default row if the
      // release carries one (a non-reasoning, effort-less record). Otherwise the
      // effort genuinely matters, so report the candidates instead of guessing.
      const defaults = choices.filter(row => !row.effort && !unknownEfforts.has(row));
      if (defaults.length === 1) return defaults[0];
      return ambiguous(choices);
    }
    const valid = choices.filter(row => row.effort ? effortKey(row.effort) === effort : !effort && !unknownEfforts.has(row));
    if (valid.length === 1) return valid[0];
    if (valid.length) return ambiguous(valid);
    if (choices.length && !effort) return ambiguous(choices);
    return missing;
  }

  function lookup(provider, model, reasoningEffort = '', aaModelId = '') {
    if (!isName(provider) || !isName(model) || typeof reasoningEffort !== 'string' || typeof aaModelId !== 'string' ||
        (reasoningEffort && !isName(reasoningEffort)) || (aaModelId && !isName(aaModelId))) return missing;
    const effort = effortKey(reasoningEffort);
    const modelId = idKey(model), exactId = idKey(aaModelId);
    const key = JSON.stringify([provider, modelId, effort, exactId]);
    if (cache.has(key)) return cache.get(key);
    const row = match(modelId, effort, exactId);
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, row);
    return row;
  }
  const summaries = new Map();
  for (const [id, scores] of scoresByBenchmark) {
    scores.sort((a, b) => a - b);
    const at = fraction => scores[Math.round((scores.length - 1) * fraction)];
    summaries.set(id, Object.freeze({ count: scores.length, min: at(0), p10: at(.1), p50: at(.5), p90: at(.9), max: at(1) }));
  }
  return Object.freeze({ lookup, summary: id => summaries.get(id),
    indexIds: Object.freeze([...summaries.keys()].filter(id => INTELLIGENCE_INDEX_ID.test(id)).sort()), date: snapshot.capturedAt });
}

function withBenchmarkData(candidate, result) {
  if (result?.status !== 'matched') return candidate;
  const rows = new Map(result.benchmarks.map(row => [row.id, row]));
  for (const manual of candidate.benchmarks ?? []) rows.set(manual.id, manual);
  return {
    ...candidate,
    benchmarks: [...rows.values()],
    catalogInputPriceMicrosPerMillion: result.inputPriceMicrosPerMillion,
    catalogOutputPriceMicrosPerMillion: result.outputPriceMicrosPerMillion,
  };
}

function benchmarkRemote(catalog, TypertRemoteService, RemoteError, z, owner) {
  const service = 'dshRouterBenchmarks';
  class BenchmarkRemote extends TypertRemoteService {
    constructor(scope) { super(scope, service); }
    lookup(provider, model, reasoningEffort, aaModelId) {
      return catalog.lookup(provider, model, reasoningEffort, aaModelId);
    }
    getStatus() { return catalog.getStatus(); }
    async importSnapshot(json) {
      try { return await catalog.importSnapshot(json); }
      catch (error) {
        const code = ['dsh-router/snapshot-invalid', 'dsh-router/snapshot-too-large'].includes(error?.code)
          ? error.code : 'dsh-router/snapshot-unavailable';
        const message = code === 'dsh-router/snapshot-invalid' ? 'Invalid benchmark snapshot'
          : code === 'dsh-router/snapshot-too-large' ? 'Benchmark snapshot exceeds 32 MiB'
          : 'Benchmark snapshot could not be imported';
        throw new RemoteError(code, message, {});
      }
    }
  }
  const direct = (method, parameters) => ({
    id: `${owner}#${service}/${method}`, service, namespace: service, method, invocation: { kind: 'direct' },
    parameters, result: { mode: 'src-json' },
  });
  // None of these endpoints names a session: their data and mutation are global,
  // so Gateway must ask non-owner callers for global rather than session access.
  const invocations = [direct('lookup', ['provider', 'model', 'reasoningEffort', 'aaModelId'].map(name => ({
    name, wire: name, source: 'json',
    codec: { mode: 'strict', typeSymbol: `${owner}#BenchmarkLookupString`, create: () => z.string().max(256) },
  }))), direct('getStatus', []), direct('importSnapshot', [{
    name: 'json', wire: 'json', source: 'json',
    codec: { mode: 'strict', typeSymbol: `${owner}#BenchmarkSnapshotJson`, create: () => z.string().max(MAX_SNAPSHOT_BYTES) },
  }])];
  return { invocations, Service: BenchmarkRemote };
}

module.exports = { MAX_SNAPSHOT_BYTES, createBenchmarkCatalog, withBenchmarkData, benchmarkRemote };
