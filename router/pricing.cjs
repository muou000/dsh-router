'use strict';

const REFERENCE_TOKENS = { inputTokens: 1000, outputTokens: 1000 };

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

function atRates([inputPrice, outputPrice], { inputTokens, outputTokens }) {
  let numerator = 0n;
  for (const [price, tokens] of [[inputPrice, inputTokens], [outputPrice, outputTokens]]) {
    if (price === 0 || tokens === 0) continue;
    if (price === undefined || tokens === undefined) return null;
    numerator += BigInt(tokens) * BigInt(price);
  }
  return (numerator + 999_999n) / 1_000_000n;
}

function fixedQuote(candidate, facts) { return facts.quoteMicros ?? candidate.quoteMicros; }

// Integer request quotes are in microunits. Null denotes an unknown upper bound.
function quote(candidate, facts, request, includeListed = false) {
  const fixed = fixedQuote(candidate, facts);
  if (fixed !== undefined) return Number.isSafeInteger(fixed) && fixed >= 0 ? BigInt(fixed) : null;
  // prepareCall can materialize a different default cap for each candidate.
  return atRates(rates(candidate, includeListed), {
    inputTokens: request.inputTokens, outputTokens: request.outputTokens ?? facts.outputTokens,
  });
}

function estimateAtBenchmarkRates({ candidate, facts }, measurement) {
  if (!measurement || fixedQuote(candidate, facts) !== undefined) return null;
  const inputTokens = Math.ceil(measurement.inputTokensPerTask);
  const outputTokens = Math.ceil(measurement.outputTokensPerTask);
  if (!Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens)) return null;
  return atRates(rates(candidate, true), { inputTokens, outputTokens });
}

function estimateTaskCosts(rows, benchmarkId) {
  const measurements = rows.map(({ candidate }) => candidate.benchmarks?.find(entry => entry.id === benchmarkId));
  const complete = values => values.every(value => value !== null);
  const taskRates = rows.map((row, index) => estimateAtBenchmarkRates(row, measurements[index]));
  if (complete(taskRates)) return { source: 'task_rates', values: taskRates };

  const request = rows.map(row => row.cost);
  if (complete(request)) return { source: 'request', values: request };

  // A fixed per-request quote is not the same workload as a reference token estimate.
  const fixed = rows.every(row => fixedQuote(row.candidate, row.facts) !== undefined);
  const reference = rows.map(row => fixed || fixedQuote(row.candidate, row.facts) === undefined
    ? quote(row.candidate, row.facts, REFERENCE_TOKENS, true) : null);
  if (complete(reference)) return { source: 'reference', values: reference };

  const benchmark = measurements.map(entry => entry?.taskCostMicros === undefined ? null : BigInt(entry.taskCostMicros));
  if (complete(benchmark)) return { source: 'benchmark', values: benchmark };
  return { source: null, values: benchmark.map(() => null) };
}

module.exports = { quote, estimateTaskCosts };
