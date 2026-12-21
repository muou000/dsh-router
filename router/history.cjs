'use strict';
const { createHash } = require('node:crypto');
const { hostRequire, loadHost } = require('./host.cjs');
const { benchmarkRemote } = require('./benchmark-catalog.cjs');
const { MAX_EXECUTION_CANDIDATES } = require('./plan.cjs');
const { MAX_BENCHMARK_MINIMUMS } = require('./benchmark-ranking.cjs');

const LIMIT = 32;
const sessionKey = id => createHash('sha256').update(id).digest('hex');

// Serialize the read-modify-write for one session even when its first record is new.
// Keep the pending queue per session; the host backend owns atomic durable writes.
function historyTable(table, schema) {
  const pending = new Map();
  function readHistory(id) {
    const records = structuredClone(table.get(sessionKey(id))?.records ?? []);
    // A duplicate group reference is not an excluded model. Keep the raw receipt intact.
    for (const row of records) {
      if (row.exclusions?.length) row.exclusions = row.exclusions.filter(item => item.reason !== 'duplicate_candidate');
    }
    return records;
  }
  function record(id, summary) {
    if (typeof id !== 'string' || !id.length) throw new TypeError('A session id is required');
    const entry = schema.parse(summary);
    const key = sessionKey(id);
    const previous = pending.get(key) ?? Promise.resolve();
    const write = previous.catch(() => {}).then(async () => {
      const old = table.get(key)?.records ?? [];
      const records = [entry, ...old.filter(item => item.requestId !== entry.requestId)].slice(0, LIMIT);
      await table.put(key, { records });
    });
    pending.set(key, write);
    return write.finally(() => { if (pending.get(key) === write) pending.delete(key); });
  }
  return { readHistory, record, drain: () => Promise.allSettled([...pending.values()]) };
}

function recordSchema(z) {
  const name = z.string().min(1).max(256);
  const code = z.string().min(1).max(128);
  const unit = z.number().min(0).max(1);
  const percentage = z.number().min(0).max(100);
  const micros = z.string().regex(/^\d{1,48}$/);
  const profile = z.object({
    source: code.optional(), difficulty: unit,
    domains: z.array(z.object({ id: code, weight: unit, essential: z.boolean(), requiredCapability: percentage.optional(),
      tier: z.enum(['routine', 'standard', 'hard']).optional(),
      benchmarkMinimums: z.array(z.object({ id: code, score: z.number().finite() })).min(1).max(MAX_BENCHMARK_MINIMUMS).optional(),
    })).min(1).max(6),
  });
  const benchmarkEvidence = z.object({
    domain: code, benchmarkId: code, score: z.number().finite(), capability: percentage,
    taskSeconds: z.number().positive().finite().optional(), turnsPerTask: z.number().nonnegative().finite().optional(),
    tier: z.enum(['routine', 'standard', 'hard']).optional(), threshold: z.number().finite().optional(),
    thresholdSource: code.optional(), scaleSource: code.optional(),
  });
  // Object parsing strips extra keys, including provider error payloads and prompts.
  return z.object({
    requestId: name, turn: z.number().int().nullable(), step: z.number().int().nullable(),
    selectionSeq: z.number().int().nullable().optional(),
    planDigest: name.nullable(), group: name.nullable(), source: name.nullable(),
    reasonCodes: z.array(code).max(64), ledger: z.array(name).max(MAX_EXECUTION_CANDIDATES),
    exclusions: z.array(z.object({ id: name, reason: code })).max(2 * MAX_EXECUTION_CANDIDATES),
    attempts: z.array(z.object({ id: name, outcome: code, code: code.optional() })).max(MAX_EXECUTION_CANDIDATES),
    actualCandidate: name.nullable(), actualRoute: z.object({ provider: name, model: name, reasoningEffort: name.optional() }).nullable().optional(),
    actualGroup: name.nullable().optional(),
    decision: z.object({
      method: code, category: name.nullable().optional(),
      simpleProbability: z.number().min(0).max(1).nullable().optional(),
      threshold: z.number().min(0).max(1).nullable().optional(),
      competenceScore: z.number().min(0).max(1).nullable().optional(),
      applicability: z.number().min(0).max(1).nullable().optional(),
      protection: z.boolean(), inherited: z.boolean(), fallback: z.boolean(),
      assessmentEligible: z.boolean().optional(), targetTurn: z.number().int().nullable().optional(),
      singleGroup: z.boolean(),
    }).optional(),
    ranking: z.object({
      strategy: code, domain: code.optional(), qualityTolerance: percentage.optional(),
      taskProfile: profile.optional(), preferredCandidateId: name.nullable().optional(), affinityApplied: z.boolean(),
      appliedMinimums: z.array(z.object({ group: code.optional(), domain: code, benchmarkId: code,
        threshold: z.number().finite(), thresholdSource: code })).max(12).optional(),
      positions: z.array(z.object({
        id: name, group: code, quality: z.number().min(0).max(100).nullable(),
        costMicros: z.string().regex(/^\d{1,48}$/).nullable(), reasonCodes: z.array(code).max(16),
        benchmarkId: code.optional(), benchmarkScore: z.number().finite().optional(),
        outputTokensPerSecond: z.number().positive().finite().optional(),
        blendedScore: z.number().min(0).max(100).nullable().optional(), qualityFloor: z.number().min(0).max(100).optional(),
        taskSeconds: z.number().positive().finite().optional(), timingMetric: code.optional(), costSource: code.optional(),
        costBenchmarkId: code.optional(),
        benchmarkCostMicros: micros.optional(), referenceCostMicros: micros.nullable().optional(),
        capabilityScore: percentage.optional(), requiredCapability: percentage.optional(),
        estimatedTaskSeconds: z.number().positive().finite().nullable().optional(), timingBenchmarkId: code.optional(),
        estimatedTaskCostMicros: micros.nullable().optional(), benchmarkEvidence: z.array(benchmarkEvidence).max(6).optional(),
        benchmarkSnapshot: z.object({ modelId: name, date: name, effort: name.optional() }).optional(),
      })).max(MAX_EXECUTION_CANDIDATES).optional(),
    }).optional(),
    status: code, responseStarted: z.boolean(),
  });
}

// The dialog is a read. Commands would append a command/run and command/done
// pair on every open. This uses the same Session-scoped Agent lookup instead.
async function registerRouterRemote(ctx, readHistory, schema, z, catalog) {
  const { TypertRemoteService, RemoteError } = await loadHost('@deepseek-ai/dsh-typert-protocol');
  const owner = '@muou000/dsh-router';
  const service = 'dshRouterHistory';
  class HistoryRemote extends TypertRemoteService {
    constructor(scope) { super(scope, service); }
    read(agent) { return readHistory(agent.session.id); }
  }
  const invocations = [{
    id: `${owner}#${service}/read`, service, namespace: service, method: 'read', invocation: { kind: 'direct' },
    parameters: [{ name: 'agent', wire: 'agentId', source: 'lookup', lookup: 'agent',
      codec: { mode: 'strict', typeSymbol: '@deepseek-ai/dsh-session/types#SessionId', create: () => z.string().min(1) } }],
    result: { mode: 'strict', typeSymbol: `${owner}#SelectionRecords`, create: () => z.array(schema).max(LIMIT) },
  }];
  const benchmark = benchmarkRemote(catalog, TypertRemoteService, RemoteError, z, owner);
  invocations.push(...benchmark.invocations);
  ctx.typert.register({ package: owner, face: 'host', schemas: [], model: { services: [], events: [], objects: [] }, invocations });
  ctx.plugin(HistoryRemote);
  ctx.plugin(benchmark.Service);
}

async function openHistory(ctx, benchmarkCatalog) {
  const { defineDomain, domainTable } = await loadHost('@deepseek-ai/dsh-storage-domain');
  const z = hostRequire()('zod').z;
  const schema = recordSchema(z);
  const domain = await ctx.storageDomain.open(defineDomain({
    name: 'dsh_router_history', version: 1, layout: 'per-record',
    tables: { sessions: domainTable(z.object({ records: z.array(schema).max(LIMIT) })) },
  }));
  const history = historyTable(domain.table('sessions'), schema);
  ctx.inject(['typert'], scope => registerRouterRemote(scope, history.readHistory, schema, z, benchmarkCatalog));
  ctx.effect(() => async () => { await history.drain(); await domain.close(); });
  return history;
}
module.exports = { openHistory, historyTable, recordSchema };
