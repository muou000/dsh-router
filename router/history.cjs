'use strict';
const { createHash } = require('node:crypto');
const { hostRequire, loadHost } = require('./host.cjs');

const LIMIT = 32;
const sessionKey = id => createHash('sha256').update(id).digest('hex');

// Serialize the read-modify-write for one session even when its first record is new.
// Keep the pending queue per session; the host backend owns atomic durable writes.
function historyTable(table, schema) {
  const pending = new Map();
  function readHistory(id) {
    return structuredClone(table.get(sessionKey(id))?.records ?? []);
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
  // Object parsing strips extra keys, including provider error payloads and prompts.
  return z.object({
    requestId: name, turn: z.number().int().nullable(), step: z.number().int().nullable(),
    planDigest: name.nullable(), group: name.nullable(), source: name.nullable(),
    reasonCodes: z.array(code).max(64), ledger: z.array(name).max(64),
    exclusions: z.array(z.object({ id: name, reason: code })).max(128),
    attempts: z.array(z.object({ id: name, outcome: code, code: code.optional() })).max(64),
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
      strategy: code, preferredCandidateId: name.nullable().optional(), affinityApplied: z.boolean(),
      positions: z.array(z.object({ id: name, group: code, quality: z.number().min(0).max(100).nullable(), costMicros: z.string().regex(/^\d{1,48}$/).nullable(), reasonCodes: z.array(code).max(16) })).max(64).optional(),
    }).optional(),
    status: code, responseStarted: z.boolean(),
  });
}

async function openHistory(ctx) {
  const { defineDomain, domainTable } = await loadHost('@deepseek-ai/dsh-storage-domain');
  const z = hostRequire()('zod').z;
  const schema = recordSchema(z);
  const domain = await ctx.storageDomain.open(defineDomain({
    name: 'dsh_router_history', version: 1, layout: 'per-record',
    tables: { sessions: domainTable(z.object({ records: z.array(schema).max(LIMIT) })) },
  }));
  const history = historyTable(domain.table('sessions'), schema);
  ctx.effect(() => async () => { await history.drain(); await domain.close(); });
  return history;
}
module.exports = { openHistory, historyTable, recordSchema };
