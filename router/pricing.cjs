'use strict';

const REFERENCE_TOKENS = { inputTokens: 1000, outputTokens: 1000 };
const MULTIPLIER_SCALE = 1_000_000;
const DEFAULT_MULTIPLIER = 1;

// USD per million tokens, in microunits. Peak, uncached input for the published
// DeepSeek API bindings. These estimates are not used as hard budget quotes.
// https://api-docs.deepseek.com/quick_start/pricing/ (2026-12-08)
const LISTED_PRICES = new Map([
  ['deepseek-flash', [300_000, 1_200_000]],
  ['deepseek-v4-pro', [1_320_000, 3_960_000]],
]);

function rates(candidate, includeListed) {
  const listed = includeListed && candidate.provider === 'deepseek-official' ? LISTED_PRICES.get(candidate.model) : undefined;
  return [
    candidate.inputPriceMicrosPerMillion ?? candidate.defaultInputPriceMicrosPerMillion ?? listed?.[0]
      ?? (includeListed ? candidate.catalogInputPriceMicrosPerMillion : undefined),
    candidate.outputPriceMicrosPerMillion ?? candidate.defaultOutputPriceMicrosPerMillion ?? listed?.[1]
      ?? (includeListed ? candidate.catalogOutputPriceMicrosPerMillion : undefined),
  ];
}

function normalizePriceMultiplier(value, label = 'priceMultiplier') {
  if (!Number.isFinite(value) || value < 0 || value > 1000) throw new TypeError(`${label} must be a finite number between 0 and 1000`);
  const rounded = Math.round(value * MULTIPLIER_SCALE);
  const normalized = rounded / MULTIPLIER_SCALE;
  if (!Number.isSafeInteger(rounded) || Math.abs(value - normalized) > 1e-12) throw new TypeError(`${label} must have at most 6 decimal places`);
  return normalized;
}

function multiplierUnits(value) {
  const normalized = value === undefined ? DEFAULT_MULTIPLIER : normalizePriceMultiplier(Number(value));
  return BigInt(Math.round(normalized * MULTIPLIER_SCALE));
}

function configuredMultiplier(provider, policy) {
  if (!policy) return undefined;
  if (Array.isArray(policy)) return policy.find(entry => entry?.provider === provider)?.multiplier;
  if (typeof policy === 'object') return policy[provider];
  return undefined;
}

function resolvePriceMultiplier(candidate, facts, policy) {
  const value = configuredMultiplier(candidate?.provider, policy)
    ?? facts?.priceMultiplier ?? facts?.providerPriceMultiplier ?? candidate?.priceMultiplier;
  return value === undefined ? DEFAULT_MULTIPLIER : normalizePriceMultiplier(Number(value));
}

function withPriceMultiplier(candidate, facts, policy) {
  const multiplier = resolvePriceMultiplier(candidate, facts, policy);
  return multiplier === DEFAULT_MULTIPLIER ? candidate : { ...candidate, priceMultiplier: multiplier };
}

function applyMultiplierMicros(value, multiplier) {
  const amount = BigInt(value);
  const units = multiplierUnits(multiplier);
  const denominator = BigInt(MULTIPLIER_SCALE);
  return (amount * units + denominator - 1n) / denominator;
}

function atRates([inputPrice, outputPrice], { inputTokens, outputTokens }, multiplier = DEFAULT_MULTIPLIER) {
  let numerator = 0n;
  for (const [price, tokens] of [[inputPrice, inputTokens], [outputPrice, outputTokens]]) {
    if (price === 0 || tokens === 0) continue;
    if (price === undefined || tokens === undefined) return null;
    numerator += BigInt(tokens) * BigInt(price);
  }
  const denominator = 1_000_000n * BigInt(MULTIPLIER_SCALE);
  const scaled = numerator * multiplierUnits(multiplier);
  return (scaled + denominator - 1n) / denominator;
}

function fixedQuote(candidate, facts) { return facts.quoteMicros ?? candidate.quoteMicros; }

// Integer request quotes are in microunits. Null denotes an unknown upper bound.
function quote(candidate, facts, request, includeListed = false, policy) {
  const fixed = fixedQuote(candidate, facts);
  const multiplier = resolvePriceMultiplier(candidate, facts, policy);
  if (fixed !== undefined) return Number.isSafeInteger(fixed) && fixed >= 0 ? applyMultiplierMicros(fixed, multiplier) : null;
  // prepareCall can materialize a different default cap for each candidate.
  return atRates(rates(candidate, includeListed), {
    inputTokens: request.inputTokens, outputTokens: request.outputTokens ?? facts.outputTokens,
  }, multiplier);
}

function estimateAtBenchmarkRates({ candidate, facts }, measurement) {
  if (!measurement || fixedQuote(candidate, facts) !== undefined) return null;
  const inputTokens = Math.ceil(measurement.inputTokensPerTask);
  const outputTokens = Math.ceil(measurement.outputTokensPerTask);
  if (!Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens)) return null;
  return atRates(rates(candidate, true), { inputTokens, outputTokens }, resolvePriceMultiplier(candidate, facts));
}

function estimateTaskCosts(rows, benchmarkIds) {
  const complete = values => values.every(value => value !== null);
  // Compare one workload and one pricing basis across the whole group.
  for (const benchmarkId of benchmarkIds) {
    const measurements = rows.map(row => row.benchmarks.get(benchmarkId));
    const taskRates = rows.map((row, index) => estimateAtBenchmarkRates(row, measurements[index]));
    if (complete(taskRates)) return { source: 'task_rates', values: taskRates, benchmarkId };
    const benchmark = measurements.map((entry, index) => entry?.taskCostMicros === undefined
      ? null : applyMultiplierMicros(entry.taskCostMicros, resolvePriceMultiplier(rows[index].candidate, rows[index].facts)));
    if (complete(benchmark)) return { source: 'benchmark', values: benchmark, benchmarkId };
  }

  const request = rows.map(row => row.cost);
  if (complete(request)) return { source: 'request', values: request };

  // A fixed per-request quote is not the same workload as a reference token estimate.
  const fixed = rows.every(row => fixedQuote(row.candidate, row.facts) !== undefined);
  const reference = rows.map(row => fixed || fixedQuote(row.candidate, row.facts) === undefined
    ? quote(row.candidate, row.facts, REFERENCE_TOKENS, true) : null);
  if (complete(reference)) return { source: 'reference', values: reference };

  return { source: null, values: rows.map(() => null) };
}

module.exports = {
  quote, estimateTaskCosts, normalizePriceMultiplier, resolvePriceMultiplier, withPriceMultiplier, applyMultiplierMicros,
};
