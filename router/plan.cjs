'use strict';

const { createHash } = require('node:crypto');
const { quality, normalizeRanking, rankingExclusion, rankGroup, quote } = require('./ranking.cjs');

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
}

function name(value, label) {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > 256) {
    throw new TypeError(`${label} must be a trimmed nonempty string of at most 256 characters`);
  }
  return value;
}

function names(value, label) {
  if (!Array.isArray(value) || value.length > 64) throw new TypeError(`${label} must be an array of at most 64 strings`);
  return Array.from(value, entry => name(entry, label));
}

function count(value, label, min = 0) {
  if (!Number.isSafeInteger(value) || value < min) throw new TypeError(`${label} must be a safe integer >= ${min}`);
  return value;
}

function frozen(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const entry of Object.values(value)) frozen(entry);
    Object.freeze(value);
  }
  return value;
}

function candidateOf(config) {
  record(config, 'candidate');
  const candidate = {};
  for (const key of ['id', 'provider', 'model']) candidate[key] = name(config[key], `candidate.${key}`);
  if (candidate.provider === 'dsh-router') throw new TypeError('automatic route cannot target dsh-router');
  if (config.reasoningEffort !== undefined) candidate.reasoningEffort = name(config.reasoningEffort, 'reasoningEffort');
  if (config.tools !== undefined) {
    if (typeof config.tools !== 'boolean') throw new TypeError('candidate.tools must be boolean');
    candidate.tools = config.tools;
  }
  if (config.inputModalities !== undefined) candidate.inputModalities = [...new Set(names(config.inputModalities, 'inputModalities'))].sort();
  if (config.contextWindow !== undefined) candidate.contextWindow = count(config.contextWindow, 'contextWindow', 1);
  for (const key of ['quoteMicros', 'inputPriceMicrosPerMillion', 'outputPriceMicrosPerMillion']) {
    if (config[key] !== undefined) candidate[key] = count(config[key], key);
  }
  if (config.quality !== undefined) candidate.quality = quality(config.quality, 'candidate.quality');
  if (config.free !== undefined) {
    if (typeof config.free !== 'boolean') throw new TypeError('candidate.free must be boolean');
    candidate.free = config.free;
  }
  return candidate;
}

function groupIds(value, label, ids, required = false) {
  const group = names(value === undefined ? [] : value, label);
  if (required && !group.length) throw new TypeError(`required candidate group ${label} is empty`);
  for (const id of group) if (!ids.has(id)) throw new TypeError(`unknown candidate id: ${id}`);
  return group;
}

function compileBranches(config, ids) {
  if (!Array.isArray(config.branches) || config.branches.length < 2 || config.branches.length > 16) {
    throw new TypeError('custom_branches requires 2 to 16 branches');
  }
  const branchIds = new Set();
  const branches = Array.from(config.branches, branch => {
    record(branch, 'branch');
    const id = name(branch.id, 'branch.id');
    if (id === 'smart_saving' || !id.isWellFormed() || Array.from(id).length > 128) {
      throw new TypeError('branch.id must be at most 128 Unicode scalars and cannot be smart_saving');
    }
    if (branchIds.has(id)) throw new TypeError(`duplicate branch id: ${id}`);
    branchIds.add(id);
    const description = branch.description;
    if (typeof description !== 'string' || !description.trim() || description.length > 4096) {
      throw new TypeError('branch.description must contain text of at most 4096 characters');
    }
    return { id, description: description.trim(),
      regular: groupIds(branch.regular, `branch ${id}.regular`, ids, true),
      primary: groupIds(branch.primary, `branch ${id}.primary`, ids) };
  });
  if (!branchIds.has(config.defaultBranch)) throw new TypeError('defaultBranch must be a published branch id');
  return { branches, defaultBranch: config.defaultBranch };
}

/** Compile an immutable, detached snapshot. Group arrays own candidate order. */
function compilePlan(config) {
  if (config == null) return null;
  record(config, 'plan');
  if (!['fixed_model', 'smart_saving', 'custom_branches', 'free_first'].includes(config.mode)) throw new TypeError('unsupported plan mode');
  if (!Array.isArray(config.candidates) || !config.candidates.length || config.candidates.length > 64) throw new TypeError('plan requires 1 to 64 candidates');
  const candidates = Array.from(config.candidates, candidateOf);
  const ids = new Set();
  const routes = new Set();
  for (const candidate of candidates) {
    if (ids.has(candidate.id)) throw new TypeError(`duplicate candidate id: ${candidate.id}`);
    const route = JSON.stringify([candidate.provider, candidate.model, candidate.reasoningEffort]);
    if (routes.has(route)) throw new TypeError(`duplicate candidate route: ${candidate.id}`);
    ids.add(candidate.id);
    routes.add(route);
  }
  const regular = groupIds(config.regular, 'regular', ids, config.mode === 'fixed_model' || config.mode === 'smart_saving');
  const primary = groupIds(config.primary, 'primary', ids, config.mode === 'smart_saving');
  const complexPhrases = [...new Set(names(config.complexPhrases === undefined ? [] : config.complexPhrases, 'complexPhrases')
    .map(s => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ')))].sort();
  // Preserve the legacy field order: old digests identify persisted decisions.
  const snapshot = { mode: config.mode, candidates, regular, primary, complexPhrases };
  if (config.budgetMicros !== undefined) snapshot.budgetMicros = count(config.budgetMicros, 'budgetMicros');
  if (config.mode === 'custom_branches') Object.assign(snapshot, compileBranches(config, ids));
  if (config.mode === 'free_first') {
    snapshot.free = groupIds(config.free, 'free', ids, true);
    const freeIds = new Set(candidates.filter(c => c.free === true).map(c => c.id));
    for (const id of snapshot.free) if (!freeIds.has(id)) throw new TypeError(`free candidate ${id} requires free: true`);
  }
  const ranking = normalizeRanking(config.ranking, ids);
  if (ranking !== undefined) snapshot.ranking = ranking;
  if (config.decision != null) snapshot.decision = require('./extension.cjs').normalizeDecision(config.decision);
  snapshot.digest = createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
  return frozen(snapshot);
}

function validateRequirements(requirements) {
  record(requirements, 'requirements');
  if (requirements.tools !== undefined && typeof requirements.tools !== 'boolean') throw new TypeError('requirements.tools must be boolean');
  if (requirements.inputModalities !== undefined) names(requirements.inputModalities, 'requirements.inputModalities');
  for (const key of ['contextTokens', 'inputTokens', 'outputTokens', 'budgetMicros']) {
    if (requirements[key] !== undefined) count(requirements[key], `requirements.${key}`);
  }
}

function knownCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function exclusion(candidate, facts, req, budget, cost) {
  if (!facts || facts.available !== true) return 'route_unavailable';
  if (req.tools) {
    if (facts.tools === false || candidate.tools === false) return 'tools_unsupported';
    if (facts.tools !== true && candidate.tools !== true) return 'tools_unknown';
  }
  if (req.inputModalities?.length) {
    const declared = [candidate.inputModalities, facts.inputModalities].filter(Array.isArray);
    if (!declared.length) return 'modalities_unknown';
    if (declared.some(list => req.inputModalities.some(type => !list.includes(type)))) return 'modality_unsupported';
  }
  if (req.contextTokens !== undefined) {
    const windows = [candidate.contextWindow, facts.contextWindow].filter(knownCount);
    if (!windows.length) return 'context_unknown';
    if (req.contextTokens > Math.min(...windows)) return 'context_exceeded';
  }
  if (budget !== undefined) {
    if (cost === null) return 'quote_unknown';
    if (cost > BigInt(budget)) return 'budget_exceeded';
  }
  return null;
}

function selectPath(snapshot, requested, category) {
  if (snapshot.mode === 'free_first') return { category: null, groups: [['free', snapshot.free], ['primary', snapshot.primary]] };
  if (requested !== 'regular' && requested !== 'primary') throw new TypeError('unknown candidate group');
  if (snapshot.mode === 'fixed_model') return { category: null, groups: [['regular', snapshot.regular]] };
  const branch = snapshot.mode === 'custom_branches'
    ? snapshot.branches.find(b => b.id === category) ?? snapshot.branches.find(b => b.id === snapshot.defaultBranch)
    : null;
  const { regular, primary } = branch ?? snapshot;
  const groups = requested === 'primary' && primary.length ? [['primary', primary]] : [['regular', regular], ['primary', primary]];
  return { category: branch?.id ?? 'smart_saving', groups };
}

function selectedCandidateIds(snapshot, group, category) {
  const path = selectPath(snapshot, group, category);
  return new Set(path.groups.flatMap(([, ids]) => ids));
}

/** Evaluate exact bindings for this request. Each selected group owns its own ordering. */
function freezeCandidates(snapshot, group, requirements = {}, catalogFacts, context = {}) {
  if (!snapshot) throw new TypeError('a published plan is required');
  if (!(catalogFacts instanceof Map)) throw new TypeError('catalogFacts must be a Map keyed by candidate id');
  validateRequirements(requirements);
  const budgets = [snapshot.budgetMicros, requirements.budgetMicros].filter(v => v !== undefined);
  const budget = budgets.length ? Math.min(...budgets) : undefined;
  const { category, groups } = selectPath(snapshot, group, context.category);
  const startGroup = groups[0][0];
  const strategy = snapshot.ranking?.strategy ?? 'manual';
  const byId = new Map(snapshot.candidates.map(c => [c.id, c]));
  const anchor = byId.get(snapshot.ranking?.anchor)?.quality;
  const match = snapshot.ranking?.cacheAffinity && context.preferredGroup === startGroup
    && (snapshot.mode !== 'custom_branches' || context.preferredCategory === category)
    && (context.preferredPlanDigest === undefined || context.preferredPlanDigest === snapshot.digest);
  const seen = new Set();
  const candidates = [];
  const positions = [];
  const exclusions = [];
  let affinityApplied = false;
  for (const [groupId, ids] of groups) {
    const rows = [];
    for (const id of ids) {
      const candidate = byId.get(id);
      const facts = catalogFacts.get(id);
      const cost = facts ? quote(candidate, facts, requirements) : null;
      const reason = seen.has(id) ? 'duplicate_candidate' : exclusion(candidate, facts, requirements, budget, cost)
        ?? rankingExclusion(strategy, candidate.quality, anchor, snapshot.ranking?.maxQualityGap);
      seen.add(id);
      if (reason) exclusions.push({ id, reason });
      else rows.push({ candidate, cost });
    }
    const preferredId = match && groupId === startGroup ? context.preferredCandidateId : undefined;
    for (const row of rankGroup(rows, strategy, preferredId)) {
      const { candidate, cost, affinity } = row;
      const reasonCodes = [strategy];
      if (cost === null && strategy !== 'manual') reasonCodes.push('cost_unknown');
      if (affinity) { reasonCodes.push('cache_affinity'); affinityApplied = true; }
      candidates.push(candidate);
      positions.push({ id: candidate.id, group: groupId, quality: candidate.quality ?? null, costMicros: cost?.toString() ?? null, reasonCodes });
    }
  }
  return frozen({ candidates, exclusions, digest: snapshot.digest, group: startGroup, category, positions,
    ranking: { strategy, affinityApplied } });
}

module.exports = { compilePlan, freezeCandidates, selectedCandidateIds };
