#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { link, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import benchmarkRanking from '../router/benchmark-ranking.cjs';

const apiOrigin = 'https://artificialanalysis.ai';
const apiPath = '/api/v2/language/models';
const source = 'Artificial Analysis';
const attributionUrl = `${apiOrigin}/`;
const termsUrl = 'https://artificialanalysiscdn.com/legal/ProDataPlatformTerms.pdf';
const indexField = 'artificial_analysis_intelligence_index';

// API proportions are converted to the percentage-point scale used by the router.
// Preserve Elo and signed index scores on their published scales.
const scoreFields = new Map([
  ['aa_analyst_agent', ['aa-analystagent', 100]],
  ['aa_briefcase_elo', ['aa-briefcase-v1.1', 1]],
  ['aa_lcr', ['aa-lcr-v1.1', 100]],
  ['aa_omniscience_index', ['aa-omniscience-v1.1', 1]],
  ['automationbench_aa', ['automationbench-aa', 100]],
  ['apex_agents_aa', ['apex-agents-aa', 100]],
  ['critpt', ['critpt', 100]],
  ['critpt_v2', ['critpt-v2', 100]],
  ['critpt_v2_hard', ['critpt-v2-hard', 100]],
  ['enterprise_ops_gym_aa', ['enterpriseops-gym-aa', 100]],
  ['frontiercode_v1_1', ['frontiercode-aa-1.1', 100]],
  ['frontiercode_v2_0', ['frontiercode-aa-2.0', 100]],
  ['gdp_pdf', ['gdp-pdf', 100]],
  ['gdpval_aa_elo', ['gdpval-aa-v2.1', 1]],
  ['gpqa_diamond', ['gpqa-diamond', 100]],
  ['harvey_lab_aa_v1_1', ['harvey-lab-aa-v1.1', 100]],
  ['healthbench', ['healthbench', 100]],
  ['healthbench_professional', ['healthbench-professional', 100]],
  ['hle', ['humanitys-last-exam', 100]],
  ['hle_diamond', ['hle-diamond', 100]],
  ['ifbench', ['ifbench', 100]],
  ['itbench_aa', ['itbench-aa', 100]],
  ['mka_climb_wsr', ['mka', 100]],
  ['mlcr_overall', ['mlcr-aa', 100]],
  ['mmmu_pro', ['mmmu-pro', 100]],
  ['scicode', ['scicode', 100]],
  ['tau2_telecom', ['tau2-bench', 100]],
  ['tau_banking', ['tau3-banking', 100]],
  ['terminalbench_hard', ['terminalbench-hard', 100]],
  ['terminalbench_science', ['terminal-bench-science', 100]],
  ['terminalbench_v2_1', ['terminal-bench-2.1', 100]],
  ['terminalbench_v4_0', ['terminal-bench-4.0', 100]],
  ['terminalbench_v4_1', ['terminal-bench-4.1', 100]],
  ['vials_aa', ['vials-aa', 100]],
]);

const effortLabels = new Map([
  ['none', 'none'], ['non-reasoning', 'none'], ['non-thinking', 'none'], ['no-thinking', 'none'], ['off', 'none'],
  ['minimal', 'minimal'], ['low', 'low'], ['medium', 'medium'], ['high', 'high'],
  ['xhigh', 'xhigh'], ['x-high', 'xhigh'], ['extra-high', 'xhigh'], ['max', 'max'],
  ['thinking', 'thinking'], ['reasoning', 'reasoning'],
]);

const isRecord = value => value != null && typeof value === 'object' && !Array.isArray(value);
const hasText = value => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 256;
const sorted = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function modelIdentity(row, alias) {
  const { id, name, slug } = row;
  if (![id, name, slug].every(hasText)) throw new TypeError('Language model data is missing a valid id, name or slug');
  const suffix = /\(([^()]*)\)$/u.exec(name)?.[1];
  const labels = suffix?.split(',').map(label => label.trim().toLowerCase());
  const explicitEffort = labels && effortLabels.get(labels[0]);
  const qualified = labels?.length > 1 || (suffix && !explicitEffort);
  // Keep the exact row identity and display name. An unqualified slug could select
  // an unintended fallback variant when the official name has extra qualifiers.
  const modelIds = new Set([id, name]);
  if (!qualified) modelIds.add(slug);
  if (labels?.length === 1 && explicitEffort) {
    const effortSuffix = `-${labels[0]}`;
    if (slug.length > effortSuffix.length && slug.toLowerCase().endsWith(effortSuffix)) {
      modelIds.add(slug.slice(0, -effortSuffix.length));
    }
  }
  if (alias) {
    if (!isRecord(alias) || !Array.isArray(alias.modelIds) || !alias.modelIds.every(hasText) ||
        (alias.effort !== undefined && !hasText(alias.effort))) {
      throw new TypeError(`Invalid model alias for ${id}`);
    }
    for (const modelId of alias.modelIds) modelIds.add(modelId);
  }
  if (modelIds.size > 64) throw new TypeError(`Too many aliases for ${id}`);
  return { id, name, slug, modelIds: [...modelIds].sort(sorted), effort: alias?.effort ?? explicitEffort };
}

function asMicros(usd) {
  if (!Number.isFinite(usd) || usd < 0) return undefined;
  const micros = Math.round(usd * 1_000_000);
  return Number.isSafeInteger(micros) ? micros : undefined;
}

function indexVersionOf(reported, confirmed) {
  if (!Number.isFinite(reported) || reported <= 0) throw new TypeError('Response is missing the Intelligence Index version');
  const version = Number.isInteger(reported) ? `${reported}.0` : String(reported);
  if (confirmed === undefined) return version;
  if (!/^\d+\.\d+\.\d+$/u.test(confirmed) || !confirmed.startsWith(`${version}.`)) {
    throw new TypeError(`--index-version must name a verified patch of ${version}`);
  }
  return confirmed;
}

function validatePages(pages) {
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !isRecord(page) || !Array.isArray(page.data))) {
    throw new TypeError('Expected one or more documented language-model list response pages');
  }
  const [first] = pages;
  if (pages.some(page => page.intelligence_index_version !== first.intelligence_index_version || page.tier !== first.tier)) {
    throw new Error('Response pages contain mixed API tiers or Intelligence Index versions');
  }
  if (!['free', 'pro', 'commercial'].includes(first.tier)) throw new TypeError('Response is missing a valid data tier');
  const hasPagination = pages.some(page => page.pagination !== undefined);
  if (hasPagination) {
    const ordered = pages.slice().sort((a, b) => a.pagination?.page - b.pagination?.page);
    for (const [index, page] of ordered.entries()) {
      const pagination = page.pagination;
      if (!isRecord(pagination) || pagination.page !== index + 1 ||
          pagination.total_pages !== ordered.length || pagination.has_more !== (index + 1 < ordered.length)) {
        throw new Error('Response pages are incomplete or have inconsistent pagination');
      }
    }
  }
  return first;
}

// A separately licensed export can fill fields absent from the model-list endpoint.
function addMeasurements(models, measurements) {
  if (!Array.isArray(measurements)) throw new TypeError('Expected an array of supplemental model records');
  const modelById = new Map(models.map(model => [model.id, model]));
  const seen = new Set();
  for (const record of measurements) {
    const model = isRecord(record) && modelById.get(record.modelId);
    if (!model || seen.has(model.id) || !Array.isArray(record.benchmarks) || !record.benchmarks.length) {
      throw new Error('Supplemental measurements require unique existing AA model IDs and benchmark records');
    }
    seen.add(model.id);
    const merged = new Map(model.benchmarks.map(benchmark => [benchmark.id, benchmark]));
    const benchmarkIds = new Set();
    for (const measurement of record.benchmarks) {
      if (!isRecord(measurement) || typeof measurement.id !== 'string' || benchmarkIds.has(measurement.id)) {
        throw new Error(`Invalid or duplicate supplemental benchmark for ${model.id}`);
      }
      benchmarkIds.add(measurement.id);
      const existing = merged.get(measurement.id);
      if (existing && measurement.score !== undefined && measurement.score !== existing.score) {
        throw new Error(`Supplemental score conflicts with ${model.id} on ${measurement.id}`);
      }
      merged.set(measurement.id, { ...existing, ...measurement });
    }
    const { benchmarks } = benchmarkRanking.benchmarkFacts({ benchmarks: [...merged.values()] });
    model.benchmarks = benchmarks;
  }
}

export function convertLanguageModels(pages, { indexVersion, aliases = {}, measurements = [], capturedAt = new Date().toISOString() } = {}) {
  const first = validatePages(pages);
  if (!isRecord(aliases)) throw new TypeError('Aliases must be an object keyed by the exact Artificial Analysis model id');
  const version = indexVersionOf(first.intelligence_index_version, indexVersion);
  const combinedId = `intelligence-index-v${version}`;
  const models = [];
  const ids = new Set();
  const discoveredFields = new Map();
  for (const row of pages.flatMap(page => page.data)) {
    if (!isRecord(row) || !isRecord(row.evaluations)) {
      throw new TypeError('Expected a documented language-model row with evaluations');
    }
    if (row.trusted_access === true) continue;
    const alias = Object.hasOwn(aliases, row.id) ? aliases[row.id] : undefined;
    const identity = modelIdentity(row, alias);
    if (ids.has(identity.id)) throw new Error(`Duplicate Artificial Analysis model id ${identity.id}`);
    ids.add(identity.id);
    const benchmarks = [];
    const { evaluations } = row;
    if (Number.isFinite(evaluations[indexField])) {
      const indexScore = { id: combinedId, score: evaluations[indexField] };
      const time = row.performance_v3?.time_per_task_seconds;
      if (Number.isFinite(time) && time > 0) {
        indexScore.taskSeconds = time;
        indexScore.timingMetric = 'aa-index-estimated';
      }
      const cost = asMicros(row.artificial_analysis_intelligence_index_cost?.cost_per_task?.total_cost);
      if (cost !== undefined) indexScore.taskCostMicros = cost;
      discoveredFields.set(combinedId, indexField);
      benchmarks.push(indexScore);
    }
    for (const [key, [id, factor]] of scoreFields) {
      const raw = evaluations[key];
      if (!Number.isFinite(raw) || (factor === 100 && (raw < 0 || raw > 1))) continue;
      discoveredFields.set(id, key);
      const score = factor === 100 ? Number((raw * factor).toPrecision(15)) : raw;
      benchmarks.push({ id, score });
    }
    const { pricing } = row;
    const inputPriceMicrosPerMillion = asMicros(pricing?.price_1m_input_tokens);
    const outputPriceMicrosPerMillion = asMicros(pricing?.price_1m_output_tokens);
    const model = { ...identity, benchmarks: benchmarks.sort((a, b) => sorted(a.id, b.id)) };
    if (inputPriceMicrosPerMillion !== undefined) model.inputPriceMicrosPerMillion = inputPriceMicrosPerMillion;
    if (outputPriceMicrosPerMillion !== undefined) model.outputPriceMicrosPerMillion = outputPriceMicrosPerMillion;
    if (typeof row.reasoning_model === 'boolean') model.reasoningModel = row.reasoning_model;
    models.push(model);
  }
  for (const id of Object.keys(aliases)) {
    if (!ids.has(id)) throw new Error(`Alias references an unknown Artificial Analysis model id ${id}`);
  }
  addMeasurements(models, measurements);
  return {
    schemaVersion: 1, source, attributionUrl, termsUrl, capturedAt,
    coverage: {
      supplementalModels: measurements.length,
      apiTier: first.tier,
      intelligenceIndexVersion: version,
      indexVersionPrecision: indexVersion === undefined ? 'major-minor' : 'explicit-patch',
      scoreFields: Object.fromEntries([...discoveredFields].sort(([a], [b]) => sorted(a, b))),
      taskMetrics: 'Intelligence Index time and cost when reported by the API',
    },
    models: models.sort((a, b) => sorted(a.id, b.id)),
  };
}

async function fetchPages(tier, key) {
  const pages = [];
  const endpoint = tier === 'free' ? `${apiPath}/free` : apiPath;
  for (let page = 1; page <= 100; page++) {
    const url = new URL(endpoint, apiOrigin);
    url.searchParams.set('page', String(page));
    const response = await fetch(url, {
      headers: { 'x-api-key': key, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Artificial Analysis Data API returned HTTP ${response.status} on page ${page}`);
    let body;
    try { body = await response.json(); }
    catch { throw new Error(`Invalid Data API response on page ${page}`); }
    const pagination = body?.pagination;
    if (!isRecord(pagination) || pagination.page !== page || typeof pagination.has_more !== 'boolean') {
      throw new Error(`Invalid Data API pagination on page ${page}`);
    }
    pages.push(body);
    if (!pagination.has_more) return pages;
  }
  throw new Error('Data API pagination exceeded 100 pages');
}

async function readJson(path) {
  const text = await readFile(path, 'utf8');
  try { return JSON.parse(text.replace(/^\uFEFF/u, '')); }
  catch { throw new Error('Invalid JSON in an input file'); }
}

async function writeSnapshot(output, snapshot) {
  const target = resolve(output);
  const temporary = join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
  let created = false;
  try {
    await writeFile(temporary, `${JSON.stringify(snapshot)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    created = true;
    // Publish only after the write completes, and never replace an existing file.
    await link(temporary, target);
  } catch (error) {
    if (error?.code === 'EEXIST') throw new Error('Output already exists; choose a new path');
    throw error;
  } finally {
    if (created) await rm(temporary, { force: true });
  }
}

const usage = `Usage:
  node scripts/sync-artificial-analysis.mjs --fetch free|pro --output <local-path> [--index-version <x.y.z>] [--aliases <path>]
  node scripts/sync-artificial-analysis.mjs --input <authorized-api-page.json> [--input <next-page.json>] --output <local-path> [--index-version <x.y.z>] [--aliases <path>]

--fetch reads ARTIFICIAL_ANALYSIS_API_KEY and fetches the documented Language Models endpoint.
--index-version records an explicitly verified patch. Otherwise the snapshot uses the API's major.minor version.
--aliases is a JSON object keyed by AA model id. Each entry contains modelIds (array) and optional effort (exact provider value).
--measurements <path> imports authorized supplemental records as [{modelId, benchmarks: [...]}].
The output is for local use under the applicable Data Platform Terms. Keep it outside the package unless redistribution is licensed.
`;

async function main() {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean' }, fetch: { type: 'string' }, input: { type: 'string', multiple: true },
    output: { type: 'string' }, 'index-version': { type: 'string' }, aliases: { type: 'string' }, measurements: { type: 'string' },
  } });
  if (values.help) { process.stdout.write(usage); return; }
  if (!values.output || Boolean(values.fetch) === Boolean(values.input)) {
    throw new Error('Choose --fetch or --input and provide a local --output path. See --help.');
  }
  const aliases = values.aliases ? await readJson(values.aliases) : {};
  let pages;
  if (values.fetch) {
    if (!['free', 'pro'].includes(values.fetch)) throw new Error('--fetch must be free or pro');
    const key = process.env.ARTIFICIAL_ANALYSIS_API_KEY?.trim();
    if (!key) throw new Error('Set ARTIFICIAL_ANALYSIS_API_KEY to use the documented Data API');
    pages = await fetchPages(values.fetch, key);
  } else {
    const inputs = await Promise.all(values.input.map(readJson));
    pages = inputs.flat();
  }
  const measurements = values.measurements ? await readJson(values.measurements) : [];
  const snapshot = convertLanguageModels(pages, { aliases, measurements, indexVersion: values['index-version'] });
  if (!snapshot.models.length) throw new Error('No eligible language-model data was returned');
  await writeSnapshot(values.output, snapshot);
  console.log(`Saved ${snapshot.models.length} Artificial Analysis model rows for local use.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : 'Artificial Analysis import failed');
    process.exitCode = 1;
  });
}
