'use strict';

const STRATEGIES = ['manual', 'quality_first', 'cheapest_with_rating_guard'];

function quality(value, label) {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new TypeError(`${label} must be a number from 0 to 100`);
  return value;
}

function normalizeRanking(config, ids) {
  if (config == null) return undefined;
  if (typeof config !== 'object' || Array.isArray(config) || !STRATEGIES.includes(config.strategy)) {
    throw new TypeError('unsupported ranking strategy');
  }
  if (config.cacheAffinity !== undefined && typeof config.cacheAffinity !== 'boolean') throw new TypeError('ranking.cacheAffinity must be boolean');
  const ranking = { strategy: config.strategy };
  if (config.strategy === 'cheapest_with_rating_guard') {
    if (!ids.has(config.anchor)) throw new TypeError('ranking.anchor must reference a published candidate');
    ranking.anchor = config.anchor;
    ranking.maxQualityGap = quality(config.maxQualityGap === undefined ? 0 : config.maxQualityGap, 'ranking.maxQualityGap');
  } else if (config.anchor !== undefined || config.maxQualityGap !== undefined) {
    throw new TypeError('ranking.anchor and maxQualityGap require cheapest_with_rating_guard');
  }
  if (config.cacheAffinity) ranking.cacheAffinity = true;
  return ranking.strategy === 'manual' && !ranking.cacheAffinity ? undefined : ranking;
}

// Compare configured decimal scores exactly at their quality floor.
function decimalParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  return { coefficient: BigInt(integer + fraction), exponent: Number(exponent) - fraction.length };
}

function meetsQualityFloor(score, anchor, gap) {
  if (score >= anchor || gap >= anchor) return true;
  if (gap === 0) return false;
  const parts = [score, gap, anchor].map(decimalParts);
  const base = Math.min(...parts.map(p => p.exponent));
  const [q, g, a] = parts.map(p => p.coefficient * (10n ** BigInt(p.exponent - base)));
  return q + g >= a;
}

// Integer request quotes are expressed in microunits. null denotes an unknown upper bound.
function quote(candidate, facts, request) {
  const fixed = facts.quoteMicros ?? candidate.quoteMicros;
  if (fixed !== undefined) return Number.isSafeInteger(fixed) && fixed >= 0 ? BigInt(fixed) : null;
  let numerator = 0n;
  for (const [price, tokens] of [
    [candidate.inputPriceMicrosPerMillion, request.inputTokens],
    [candidate.outputPriceMicrosPerMillion, request.outputTokens],
  ]) {
    if (price === 0 || tokens === 0) continue;
    if (price === undefined || tokens === undefined) return null;
    numerator += BigInt(tokens) * BigInt(price);
  }
  return (numerator + 999999n) / 1000000n;
}

function compareCost(a, b) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

function rankingExclusion(strategy, score, anchor, gap) {
  if (strategy === 'manual') return null;
  if (strategy === 'cheapest_with_rating_guard' && anchor === undefined) return 'quality_anchor_unavailable';
  if (score === undefined) return 'quality_unknown';
  if (strategy === 'cheapest_with_rating_guard' && !meetsQualityFloor(score, anchor, gap)) return 'quality_guard_excluded';
  return null;
}

// Sort the eligible rows of one group. Publication order resolves exact ties.
function rankGroup(rows, strategy, preferredId) {
  if (strategy !== 'manual') rows.sort((a, b) => {
    const byQuality = b.candidate.quality - a.candidate.quality;
    const byCost = compareCost(a.cost, b.cost);
    return strategy === 'quality_first' ? byQuality || byCost : byCost || byQuality;
  });
  if (preferredId !== undefined) {
    const index = rows.findIndex(row => row.candidate.id === preferredId);
    if (index >= 0) {
      const [row] = rows.splice(index, 1);
      row.affinity = true;
      rows.unshift(row);
    }
  }
  return rows;
}

module.exports = { quality, normalizeRanking, rankingExclusion, rankGroup, quote };
