'use strict';

const { createHash } = require('node:crypto');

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
  return candidate;
}

/** Compile an immutable, detached snapshot. Group arrays own candidate order. */
function compilePlan(config) {
  if (config == null) return null;
  record(config, 'plan');
  if (!['fixed_model', 'smart_saving'].includes(config.mode)) throw new TypeError('unsupported plan mode');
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
  const regular = names(config.regular, 'regular');
  const primary = names(config.primary === undefined ? [] : config.primary, 'primary');
  if (!regular.length || (config.mode === 'smart_saving' && !primary.length)) throw new TypeError('required candidate group is empty');
  for (const id of [...regular, ...primary]) if (!ids.has(id)) throw new TypeError(`unknown candidate id: ${id}`);
  const complexPhrases = [...new Set(names(config.complexPhrases === undefined ? [] : config.complexPhrases, 'complexPhrases')
    .map(s => s.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ')))].sort();
  const snapshot = { mode: config.mode, candidates, regular, primary, complexPhrases };
  if (config.budgetMicros !== undefined) snapshot.budgetMicros = count(config.budgetMicros, 'budgetMicros');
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

function quote(candidate, facts, requirements) {
  const value = facts.quoteMicros ?? candidate.quoteMicros;
  if (value !== undefined) return knownCount(value) ? BigInt(value) : null;
  let numerator = 0n;
  for (const [price, tokens] of [
    [candidate.inputPriceMicrosPerMillion, requirements.inputTokens],
    [candidate.outputPriceMicrosPerMillion, requirements.outputTokens],
  ]) {
    if (price === 0 || tokens === 0) continue;
    if (price === undefined || tokens === undefined) return null;
    numerator += BigInt(tokens) * BigInt(price);
  }
  return (numerator + 999999n) / 1000000n;
}

function exclusion(candidate, facts, req, budget) {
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
    const cost = quote(candidate, facts, req);
    if (cost === null) return 'quote_unknown';
    if (cost > BigInt(budget)) return 'budget_exceeded';
  }
  return null;
}

/** Evaluate exact published bindings for this request and freeze their attempt order. */
function freezeCandidates(snapshot, group, requirements = {}, catalogFacts) {
  if (!snapshot) throw new TypeError('a published plan is required');
  if (group !== 'regular' && group !== 'primary') throw new TypeError('unknown candidate group');
  if (!(catalogFacts instanceof Map)) throw new TypeError('catalogFacts must be a Map keyed by candidate id');
  validateRequirements(requirements);
  const budgets = [snapshot.budgetMicros, requirements.budgetMicros].filter(v => v !== undefined);
  const budget = budgets.length ? Math.min(...budgets) : undefined;
  const effectiveGroup = snapshot.mode === 'fixed_model' ? 'regular' : group;
  const order = snapshot.mode === 'fixed_model' ? snapshot.regular : effectiveGroup === 'primary'
    ? snapshot.primary : [...snapshot.regular, ...snapshot.primary];
  const byId = new Map(snapshot.candidates.map(c => [c.id, c]));
  const seen = new Set();
  const candidates = [];
  const exclusions = [];
  for (const id of order) {
    const candidate = byId.get(id);
    const reason = seen.has(id) ? 'duplicate_candidate' : exclusion(candidate, catalogFacts.get(id), requirements, budget);
    seen.add(id);
    if (reason) exclusions.push({ id, reason });
    else candidates.push(candidate);
  }
  return frozen({ candidates, exclusions, digest: snapshot.digest, group: effectiveGroup });
}

module.exports = { compilePlan, freezeCandidates };
