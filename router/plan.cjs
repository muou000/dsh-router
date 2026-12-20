'use strict';

const { createHash } = require('node:crypto');
const { quality, normalizeRanking, rankingExclusion, rankGroup } = require('./ranking.cjs');
const { quote, estimateTaskCosts, normalizePriceMultiplier, withPriceMultiplier } = require('./pricing.cjs');
const { STRATEGY: DOMAIN_BALANCED, benchmarkFacts, normalizeTaskProfile, rankByBenchmarks } = require('./benchmark-ranking.cjs');
const { withBenchmarkData } = require('./benchmark-catalog.cjs');

const MAX_PLAN_CANDIDATES = 64;
const MAX_REASONING_VARIANTS = 8;
const MAX_EXECUTION_CANDIDATES = MAX_PLAN_CANDIDATES * (1 + MAX_REASONING_VARIANTS);

function routeKey(candidate, effort = candidate.reasoningEffort) {
  return JSON.stringify([candidate.provider, candidate.model, effort]);
}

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

function providerPriceMultipliersOf(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 64) throw new TypeError('providerPriceMultipliers must be an array of at most 64 entries');
  const seen = new Set();
  return value.map((entry, index) => {
    record(entry, `providerPriceMultipliers[${index}]`);
    const provider = name(entry.provider, `providerPriceMultipliers[${index}].provider`);
    if (seen.has(provider)) throw new TypeError(`duplicate provider price multiplier: ${provider}`);
    seen.add(provider);
    return { provider, multiplier: normalizePriceMultiplier(entry.multiplier, `providerPriceMultipliers[${index}].multiplier`) };
  }).sort((a, b) => a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : 0);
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
  if (config.aaModelId !== undefined) candidate.aaModelId = name(config.aaModelId, 'aaModelId');
  // Keep the legacy field in old snapshots so their persisted plan digests remain valid.
  if (config.tools !== undefined) {
    if (typeof config.tools !== 'boolean') throw new TypeError('candidate.tools must be boolean');
    candidate.tools = config.tools;
  }
  if (config.inputModalities !== undefined) candidate.inputModalities = [...new Set(names(config.inputModalities, 'inputModalities'))].sort();
  if (config.contextWindow !== undefined) candidate.contextWindow = count(config.contextWindow, 'contextWindow', 1);
  for (const key of ['quoteMicros', 'inputPriceMicrosPerMillion', 'outputPriceMicrosPerMillion',
    'defaultInputPriceMicrosPerMillion', 'defaultOutputPriceMicrosPerMillion']) {
    if (config[key] !== undefined) candidate[key] = count(config[key], key);
  }
  if (config.quality !== undefined) candidate.quality = quality(config.quality, 'candidate.quality');
  if (config.free !== undefined) {
    if (typeof config.free !== 'boolean') throw new TypeError('candidate.free must be boolean');
    candidate.free = config.free;
  }
  return Object.assign(candidate, benchmarkFacts(config));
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
  if (!Array.isArray(config.candidates) || !config.candidates.length || config.candidates.length > MAX_PLAN_CANDIDATES) throw new TypeError('plan requires 1 to 64 candidates');
  const candidates = Array.from(config.candidates, candidateOf);
  const providerPriceMultipliers = providerPriceMultipliersOf(config.providerPriceMultipliers);
  const ids = new Set();
  const routes = new Set();
  for (const candidate of candidates) {
    if (ids.has(candidate.id)) throw new TypeError(`duplicate candidate id: ${candidate.id}`);
    const route = routeKey(candidate);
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
  if (providerPriceMultipliers?.length) snapshot.providerPriceMultipliers = providerPriceMultipliers;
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
  if (req.tools && facts.tools === false) return 'tools_unsupported';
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

function taskPath(snapshot, group, category, context) {
  if (snapshot.ranking?.strategy !== DOMAIN_BALANCED) return selectPath(snapshot, group, category);
  if (context.skipTaskProfile) return { ...selectPath(snapshot, group, category), skipTaskProfile: true };
  const taskProfile = normalizeTaskProfile(context.taskProfile, context.domain ?? 'general', context.fallbackDifficulty);
  const unavailable = context.taskProfileUnavailable === true || !taskProfile || taskProfile.source === 'unavailable';
  const groupMode = snapshot.mode === 'smart_saving' || snapshot.mode === 'custom_branches';
  const forcePrimary = unavailable || context.restrictPrimary === true;
  const path = selectPath(snapshot, forcePrimary && groupMode ? 'primary' : group, category);
  if (!unavailable && context.taskProfile != null && context.taskProfileVerified === true && groupMode && !forcePrimary) {
    const pooledPath = selectPath(snapshot, 'regular', category);
    return { ...pooledPath, taskProfile, pooled: true, plannedGroup: path.groups[0][0] };
  }
  return { ...path, taskProfile: unavailable ? null : taskProfile, unavailable };
}

function selectedCandidateIds(snapshot, group, category, context = {}) {
  const path = taskPath(snapshot, group, category, context);
  return new Set(path.groups.flatMap(([, ids]) => ids));
}

/** Evaluate exact bindings for this request. Each selected group owns its own ordering. */
function freezeCandidates(snapshot, group, requirements = {}, catalogFacts, context = {}) {
  if (!snapshot) throw new TypeError('a published plan is required');
  if (!(catalogFacts instanceof Map)) throw new TypeError('catalogFacts must be a Map keyed by candidate id');
  validateRequirements(requirements);
  const budgets = [snapshot.budgetMicros, requirements.budgetMicros].filter(v => v !== undefined);
  const budget = budgets.length ? Math.min(...budgets) : undefined;
  const { category, groups, taskProfile, pooled, plannedGroup, unavailable, skipTaskProfile } = taskPath(snapshot, group, context.category, context);
  const startGroup = plannedGroup ?? groups[0][0];
  const strategy = snapshot.ranking?.strategy ?? 'manual';
  const benchmarkRanking = strategy === DOMAIN_BALANCED;
  const byId = new Map(snapshot.candidates.map(c => [c.id, c]));
  const anchor = byId.get(snapshot.ranking?.anchor)?.quality;
  const match = !benchmarkRanking && snapshot.ranking?.cacheAffinity && context.preferredGroup === startGroup
    && (snapshot.mode !== 'custom_branches' || context.preferredCategory === category)
    && (context.preferredPlanDigest === undefined || context.preferredPlanDigest === snapshot.digest);
  const seen = new Set();
  const admittedRoutes = new Set();
  const candidates = [];
  const positions = [];
  const exclusions = [];
  const appliedMinimums = [];
  let affinityApplied = false;
  const candidateGroups = groups.map(([groupId, ids]) => {
    const rows = [];
    for (const id of ids) {
      const base = { candidate: byId.get(id), facts: catalogFacts.get(id) };
      for (const { candidate, facts } of [base, ...(benchmarkRanking ? base.facts?.variants ?? [] : [])]) {
        const pricedCandidate = facts ? withPriceMultiplier(candidate, facts, snapshot.providerPriceMultipliers) : candidate;
        const cost = facts ? quote(pricedCandidate, facts, requirements) : null;
        const reason = seen.has(candidate.id) ? 'duplicate_candidate' : exclusion(candidate, facts, requirements, budget, cost)
          ?? (benchmarkRanking ? null : rankingExclusion(strategy, candidate.quality, anchor, snapshot.ranking?.maxQualityGap));
        seen.add(candidate.id);
        if (reason) exclusions.push({ id: candidate.id, reason });
        else rows.push({ candidate: benchmarkRanking ? withBenchmarkData(pricedCandidate, facts.benchmarkMatch) : pricedCandidate, cost, facts, groupId, originId: id });
      }
    }
    return rows;
  });
  for (const [index, rows] of (pooled ? [candidateGroups.flat()] : candidateGroups).entries()) {
    const preferredId = match && index === 0 ? context.preferredCandidateId : undefined;
    let ranked;
    if (benchmarkRanking && (unavailable || skipTaskProfile)) {
      for (const row of rows) row.metrics = { reasonCodes: [unavailable ? 'task_profile_unavailable' : 'auxiliary_request', 'published_order'] };
      ranked = rows;
    } else if (benchmarkRanking) {
      const allowPublishedFallback = !context.taskProfileVerified && taskProfile.source === 'heuristic';
      const result = rankByBenchmarks(rows, taskProfile, snapshot.ranking, estimateTaskCosts, allowPublishedFallback);
      for (const minimum of result.appliedMinimums ?? []) {
        appliedMinimums.push(pooled ? minimum : { ...minimum, group: groups[index][0] });
      }
      ranked = result.rows;
      // Missing evidence is not a failed score. With no evidence-backed route,
      // retain the published conservative path, never arbitrary regular models.
      // Explicit calibration is strict: its missing data must still fail closed.
      const groupMode = snapshot.mode === 'smart_saving' || snapshot.mode === 'custom_branches';
      if (!ranked.length && groupMode && context.taskProfileVerified &&
          !snapshot.ranking.qualityFloors?.length && !snapshot.ranking.benchmarkThresholds?.length) {
        const primary = selectPath(snapshot, 'primary', category).groups.find(([id]) => id === 'primary')?.[1] ?? [];
        const missing = new Set(result.exclusions.filter(row => row.reason === 'benchmark_score_missing').map(row => row.id));
        ranked = rows.filter(row => primary.includes(row.originId) && missing.has(row.candidate.id))
          .sort((a, b) => primary.indexOf(a.originId) - primary.indexOf(b.originId))
          .map(row => ({ ...row, groupId: 'primary', metrics: { quality: null,
            reasonCodes: ['benchmark_unavailable', 'benchmark_primary_fallback', 'published_order'] } }));
      }
      const retained = new Set(ranked.map(row => row.candidate.id));
      exclusions.push(...result.exclusions.filter(row => !retained.has(row.id)));
    } else ranked = rankGroup(rows, strategy, preferredId);
    for (const { candidate, cost, affinity, metrics, groupId, facts } of ranked) {
      // An automatic effort and a pinned one can resolve to the same call.
      // Keep the first eligible route in actual dispatch order across groups.
      const route = routeKey(candidate, facts.reasoningEffort);
      if (admittedRoutes.has(route)) {
        exclusions.push({ id: candidate.id, reason: 'duplicate_route' });
        continue;
      }
      admittedRoutes.add(route);
      const { reasonCodes: scoreReasons = [], ...evidence } = metrics ?? {};
      const reasonCodes = [strategy, ...scoreReasons];
      if (pooled && !scoreReasons.includes('benchmark_primary_fallback')) reasonCodes.push('task_profile_compares_both_groups');
      if (cost === null && strategy !== 'manual') reasonCodes.push('cost_unknown');
      if (affinity) { reasonCodes.push('cache_affinity'); affinityApplied = true; }
      candidates.push(candidate);
      const aa = facts.benchmarkMatch;
      const benchmarkSnapshot = aa?.status === 'matched'
        ? { modelId: aa.modelId, effort: aa.effort, date: aa.snapshotDate } : undefined;
      positions.push({ id: candidate.id, group: groupId, quality: candidate.quality ?? null, costMicros: cost?.toString() ?? null,
        ...evidence, ...(benchmarkSnapshot && { benchmarkSnapshot }), reasonCodes });
    }
  }
  const domain = taskProfile?.domains.reduce((a, b) => a.weight >= b.weight ? a : b).id;
  return frozen({ candidates, exclusions, digest: snapshot.digest, group: startGroup, category, positions,
    ranking: { strategy, affinityApplied, ...(taskProfile && { domain, taskProfile }),
      ...(appliedMinimums.length && { appliedMinimums }) } });
}

module.exports = { compilePlan, freezeCandidates, selectedCandidateIds, routeKey, MAX_REASONING_VARIANTS, MAX_EXECUTION_CANDIDATES };
