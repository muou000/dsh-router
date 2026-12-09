#!/usr/bin/env node
// Convert the user's local AA page-archive snapshot; this script does not access the network.
import { createHash } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const MAX_POINTER_BYTES = 64 * 1024;
const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024; // The catalog loader has the same limit.
const MAX_RECORDS = 100_000;
const INDEX_ID = 'intelligence-index-v5.0.2';
const DATE = '2026-12-09';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const DIGEST = /^[0-9a-f]{64}$/u;
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const isName = x => typeof x === 'string' && x.length > 0 && x.length <= 256 && x === x.trim();
const keyOf = x => x.normalize('NFKC').toLowerCase();
const sorted = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const equalNullable = (a, b) => (a ?? null) === (b ?? null);
const number = x => typeof x === 'number' && Number.isFinite(x);

class ConversionError extends Error {}
function fail(message) { throw new ConversionError(message); }

// Only mappings checked against the 2026-12-09 site archive are listed here.
// Percentage boards use source proportions; Elo and signed index scores keep their units.
const scoreFields = [
  ['aime25', 'aime-2025', 'proportion'],
  ['analystAgent', 'aa-analystagent', 'proportion'],
  ['apexAgents', 'apex-agents-aa', 'proportion'],
  ['automationBenchPartialScore', 'automationbench-aa', 'proportion'],
  ['critpt', 'critpt', 'proportion'],
  ['critptAgenticHard', 'critpt-v2-hard', 'proportion'],
  ['enterpriseOpsGym', 'enterpriseops-gym-aa', 'proportion'],
  ['frontierCode', 'frontiercode-aa-1.1', 'proportion'],
  ['frontierCode20', 'frontiercode-aa-2.0', 'proportion'],
  ['frontierphysics', 'frontierphysics', 'proportion'],
  ['gdpPdfAllPass', 'gdp-pdf', 'proportion'],
  ['gdpval', 'gdpval-aa-v2.1', 'elo'],
  ['gpqa', 'gpqa-diamond', 'proportion'],
  ['healthbench', 'healthbench', 'proportion'],
  ['healthbenchProfessional', 'healthbench-professional', 'proportion'],
  ['hle', 'humanitys-last-exam', 'proportion'],
  ['hleDiamond', 'hle-diamond', 'proportion'],
  ['ifbench', 'ifbench', 'proportion'],
  ['itBenchSre', 'itbench-aa', 'proportion'],
  ['lcr', 'aa-lcr-v1.1', 'proportion'],
  ['livecodebench', 'livecodebench', 'proportion'],
  ['mkaClimbWsr', 'mka', 'proportion'],
  ['mlcrOverall', 'mlcr-aa', 'proportion'],
  ['mmmuPro', 'mmmu-pro', 'proportion'],
  ['omniscience', 'aa-omniscience-v1.1', 'signed-index'],
  ['scicode', 'scicode', 'proportion'],
  ['tau2', 'tau2-bench', 'proportion'],
  ['tauBanking', 'tau3-banking', 'proportion'],
  ['terminalBench21', 'terminal-bench-2.1', 'proportion'],
  ['terminalBench40', 'terminal-bench-4.0', 'proportion'],
  ['terminalBench41', 'terminal-bench-4.1', 'proportion'],
  ['terminalBenchScience', 'terminal-bench-science', 'proportion'],
  ['terminalbenchHard', 'terminalbench-hard', 'proportion'],
  ['vials', 'vials-aa', 'proportion'],
  ['briefcaseBreakdown.overall.elo', 'aa-briefcase-v1.1', 'elo'],
];
const effortLabels = new Map([
  ['none', 'none'], ['non-reasoning', 'none'], ['non-thinking', 'none'], ['no-thinking', 'none'], ['off', 'none'],
  ['minimal', 'minimal'], ['low', 'low'], ['medium', 'medium'], ['high', 'high'],
  ['xhigh', 'xhigh'], ['x-high', 'xhigh'], ['extra-high', 'xhigh'], ['max', 'max'],
  ['thinking', 'thinking'], ['reasoning', 'reasoning'],
]);
const effortKey = value => isName(value) ? effortLabels.get(value.toLowerCase().replaceAll(' ', '-')) : undefined;

// Reject links at every relative input component. Never open a path from the
// manifest until both its spelling and its components have been checked.
function safeInput(root, parts) {
  let current = root;
  for (const part of parts) {
    if (typeof part !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(part) || part === '.' || part === '..') {
      fail('Invalid snapshot path');
    }
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) fail('Snapshot links are not allowed');
  }
  return current;
}

// Read no more than the initial size plus one byte, after checking fstat. This
// also rejects a file that grows or shrinks while it is being read.
function readBounded(path, limit) {
  let fd;
  try {
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);
    fd = openSync(path, flags);
    const stat = fstatSync(fd);
    if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size > limit) fail('Invalid or oversized input file');
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (!n) break;
      offset += n;
    }
    if (offset !== stat.size) fail('Input file changed while reading');
    return bytes.subarray(0, offset);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function json(bytes, label) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/u, '');
    return JSON.parse(text);
  } catch { fail(`Invalid ${label} JSON`); }
}
function digest(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function checkedJsonLines(bytes) {
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/u, ''); }
  catch { fail('Invalid facts encoding'); }
  const lines = text.split(/\r?\n/u).filter(line => line.trim().length);
  if (lines.length > MAX_RECORDS) fail('Too many facts');
  return lines.map(line => {
    try { return JSON.parse(line); } catch { fail('Invalid facts JSONL'); }
  });
}

function loadStore(store) {
  const root = realpathSync(resolve(store));
  if (!statSync(root).isDirectory()) fail('Store must be a directory');
  const pointer = json(readBounded(safeInput(root, ['current.json']), MAX_POINTER_BYTES), 'current');
  if (!isObject(pointer) || pointer.schema !== 'dsh-router.aa-benchmark-current/v1' ||
      pointer.snapshot_id !== DATE || pointer.manifest_path !== `snapshots/${DATE}/manifest.json` ||
      typeof pointer.manifest_sha256 !== 'string' || !DIGEST.test(pointer.manifest_sha256)) {
    fail('Unsupported or invalid current snapshot');
  }
  const prefix = ['snapshots', DATE];
  const manifestBytes = readBounded(safeInput(root, [...prefix, 'manifest.json']), MAX_MANIFEST_BYTES);
  if (digest(manifestBytes) !== pointer.manifest_sha256) fail('Manifest integrity check failed');
  const manifest = json(manifestBytes, 'manifest');
  if (!isObject(manifest) || manifest.schema !== 'dsh-router.aa-benchmark-snapshot/v1' ||
      manifest.snapshot_id !== pointer.snapshot_id || !isObject(manifest.source) ||
      manifest.source.name !== 'Artificial Analysis' || manifest.source.captured_on !== DATE ||
      manifest.source.official_intelligence_index_version !== 'v5.0.2' || !isObject(manifest.files) ||
      !isObject(manifest.record_counts) || !Number.isSafeInteger(manifest.record_counts.model_configurations) ||
      manifest.record_counts.model_configurations < 0 || manifest.record_counts.model_configurations > MAX_RECORDS) {
    fail('Unsupported or invalid manifest');
  }
  const entries = Object.entries(manifest.files);
  if (entries.length < 2 || entries.length > 64 || !Object.hasOwn(manifest.files, 'models.json') ||
      !Object.hasOwn(manifest.files, 'model-benchmark-facts.jsonl')) fail('Manifest is missing required files');
  let total = 0;
  const required = Object.create(null);
  for (const [name, meta] of entries) {
    if (!isObject(meta) || !Number.isSafeInteger(meta.bytes) || meta.bytes < 0 || meta.bytes > MAX_FILE_BYTES ||
        typeof meta.sha256 !== 'string' || !DIGEST.test(meta.sha256)) fail('Invalid manifest file metadata');
    total += meta.bytes;
    if (total > MAX_TOTAL_BYTES) fail('Snapshot is too large');
    const data = readBounded(safeInput(root, [...prefix, name]), MAX_FILE_BYTES);
    if (data.length !== meta.bytes || digest(data) !== meta.sha256) fail('Snapshot file integrity check failed');
    if (name === 'models.json' || name === 'model-benchmark-facts.jsonl') required[name] = data;
  }
  const models = json(required['models.json'], 'models');
  const facts = checkedJsonLines(required['model-benchmark-facts.jsonl']);
  const count = manifest.record_counts.model_configurations;
  if (!Array.isArray(models) || models.length !== count || facts.length !== count) fail('Snapshot record counts do not match');
  return { root, manifest, models, facts };
}

function readAliases(path) {
  if (!path) return {};
  const aliases = json(readBounded(realpathSync(resolve(path)), MAX_MANIFEST_BYTES), 'aliases');
  if (!isObject(aliases)) fail('Aliases must be an object keyed by exact AA model ID');
  return aliases;
}
function micros(value) {
  if (!number(value) || value < 0) return undefined;
  const result = Math.round(value * 1_000_000);
  if (!Number.isSafeInteger(result) || (value > 0 && result === 0)) return undefined;
  return result;
}
function hasExtraQualifier(name, sourceEffort) {
  if (!isName(name)) return true;
  const match = /\(([^()]*)\)$/u.exec(name);
  if (!match) return false;
  // A second parenthesized suffix can identify a fallback or other variant.
  if (/\([^()]*\)\s*$/u.test(name.slice(0, match.index))) return true;
  const label = effortKey(match[1].trim());
  return !label || !sourceEffort || label !== sourceEffort;
}
function optionalValue(obj, path) {
  return path.split('.').reduce((value, key) => value?.[key], obj);
}

function recordsFor(models, facts, snapshotId) {
  const byId = new Map();
  for (const row of models) {
    if (!isObject(row) || !isName(row.id) || !UUID.test(row.id) || byId.has(keyOf(row.id))) fail('Invalid or duplicate source model ID');
    byId.set(keyOf(row.id), row);
  }
  const seen = new Set();
  const records = [];
  for (const fact of facts) {
    if (!isObject(fact) || fact.schema !== 'dsh-router.aa-benchmark-fact/v1' ||
        !isName(fact.aa_model_id) || !UUID.test(fact.aa_model_id) || fact.aa_model_key !== `aa:${fact.aa_model_id}` ||
        !isObject(fact.identity) || !isObject(fact.quality) || !isObject(fact.performance) ||
        !isObject(fact.pricing_and_cost) || !isObject(fact.provenance) || fact.provenance.snapshot_id !== snapshotId ||
        fact.provenance.source_name !== 'Artificial Analysis') fail('Invalid fact identity or provenance');
    const idKey = keyOf(fact.aa_model_id), raw = byId.get(idKey), identity = fact.identity;
    if (!raw || raw.id !== fact.aa_model_id || seen.has(idKey)) fail('Source models and facts do not match one-to-one');
    if (!isName(raw.slug) || !isName(raw.name) || !equalNullable(raw.slug, identity.model_slug) ||
        !equalNullable(raw.name, identity.display_name) || !equalNullable(raw.release?.slug, identity.release_slug) ||
        !equalNullable(raw.effort?.slug, identity.effort_slug) || !equalNullable(raw.effort?.label, identity.effort) ||
        !equalNullable(raw.isReasoning, identity.reasoning_model)) fail('Source model and fact identities differ');
    seen.add(idKey);
    const effort = effortKey(identity.effort_slug);
    const release = isName(identity.release_slug) ? identity.release_slug : undefined;
    const extraQualifier = hasExtraQualifier(raw.name, effort);
    const hasUnrecognizedEffort = identity.effort_slug != null && !effort;
    records.push({ raw, fact, effort, release, extraQualifier, hasUnrecognizedEffort });
  }
  if (seen.size !== byId.size) fail('Source models and facts do not match one-to-one');
  return records;
}

function convert(store, aliases) {
  const { manifest, models: sourceModels, facts } = store;
  const records = recordsFor(sourceModels, facts, manifest.snapshot_id);
  const byRelease = new Map();
  for (const record of records) {
    if (!record.release) continue;
    const key = keyOf(record.release);
    if (!byRelease.has(key)) byRelease.set(key, []);
    byRelease.get(key).push(record);
  }
  const blockedReleases = new Set();
  for (const [release, group] of byRelease) {
    if (group.some(({ raw, fact, effort, extraQualifier, hasUnrecognizedEffort }) => {
      const slug = keyOf(raw.slug), rawEffort = fact.identity.effort_slug;
      const exactVariant = slug === release || (isName(rawEffort) && slug === `${release}-${keyOf(rawEffort)}`);
      return !exactVariant || extraQualifier || hasUnrecognizedEffort ||
        (group.length > 1 && fact.identity.reasoning_model !== false && !effort);
    })) blockedReleases.add(release);
  }
  const scoreCounts = Object.fromEntries(scoreFields.map(([, id]) => [id, 0]));
  scoreCounts[INDEX_ID] = 0;
  const unavailable = { index: 0, indexTime: 0, indexCost: 0, inputPrice: 0, outputPrice: 0, invalidScores: 0,
    unknownEffort: 0, restrictedAliases: 0 };
  const unmapped = new Map();
  const ids = new Set();
  let aliasedModels = 0;
  const models = [];
  for (const { raw, fact, effort: recordedEffort, release, extraQualifier, hasUnrecognizedEffort } of records) {
    const id = raw.id;
    ids.add(id);
    const alias = Object.hasOwn(aliases, id) ? aliases[id] : undefined;
    if (alias !== undefined && (!isObject(alias) || !Array.isArray(alias.modelIds) ||
        !alias.modelIds.every(isName) || (alias.effort !== undefined && !isName(alias.effort)) ||
        !Object.keys(alias).every(key => key === 'modelIds' || key === 'effort') ||
        new Set(alias.modelIds.map(keyOf)).size !== alias.modelIds.length)) fail('Invalid explicit model alias');
    if (alias) aliasedModels++;
    const aliasesForModel = new Set();
    const releaseBlocked = release && blockedReleases.has(keyOf(release));
    if (!extraQualifier && !hasUnrecognizedEffort && !blockedReleases.has(keyOf(raw.slug))) aliasesForModel.add(raw.slug);
    if (release && !releaseBlocked) aliasesForModel.add(release);
    for (const modelId of alias?.modelIds ?? []) aliasesForModel.add(modelId);
    if (aliasesForModel.size > 64) fail('Too many aliases for a model');
    if (!aliasesForModel.has(raw.slug) || (release && releaseBlocked)) unavailable.restrictedAliases++;
    const effort = alias?.effort ?? recordedEffort;
    if ((fact.identity.reasoning_model !== false || hasUnrecognizedEffort) && !effort) unavailable.unknownEffort++;
    const benchmarks = [];
    const index = fact.quality.intelligence_index;
    if (isObject(index) && index.version === 'v5.0.2' && index.unit === 'score' && index.scale_min === 0 && index.scale_max === 100 &&
        number(index.value) && index.value >= 0 && index.value <= 100 && index.value === raw.intelligenceIndex) {
      const entry = { id: INDEX_ID, score: index.value };
      const seconds = raw.intelligenceIndexTimePerTask;
      if (number(seconds) && seconds > 0 && seconds === fact.performance.intelligence_index_time_per_task_seconds) {
        entry.taskSeconds = seconds;
        entry.timingMetric = 'aa-index-estimated';
      } else unavailable.indexTime++;
      const rawCost = raw.intelligenceIndexCostPerTask?.cost?.total;
      const cost = fact.pricing_and_cost.currency === 'USD' && rawCost === fact.pricing_and_cost.intelligence_index_cost_per_task_total_usd
        ? micros(rawCost) : undefined;
      if (cost !== undefined) entry.taskCostMicros = cost;
      else unavailable.indexCost++;
      benchmarks.push(entry);
      scoreCounts[INDEX_ID]++;
    } else unavailable.index++;
    for (const [field, benchmarkId, scale] of scoreFields) {
      const value = optionalValue(raw, field);
      if (value === null || value === undefined) continue;
      if (!number(value) || (scale === 'proportion' && (value < 0 || value > 1)) ||
          (scale === 'signed-index' && (value < -100 || value > 100))) { unavailable.invalidScores++; continue; }
      const score = scale === 'proportion' ? Number((value * 100).toPrecision(15)) : value;
      benchmarks.push({ id: benchmarkId, score });
      scoreCounts[benchmarkId]++;
    }
    const factScores = fact.quality.benchmark_scores;
    if (isObject(factScores)) for (const [field, value] of Object.entries(factScores)) {
      if (field === 'evaluationScores' || field === 'intelligenceIndex' || scoreFields.some(([name]) => name === field) || value == null) continue;
      if (!/^[a-zA-Z][a-zA-Z0-9]{0,79}$/u.test(field) || unmapped.size >= 128 && !unmapped.has(field)) fail('Invalid score field names');
      unmapped.set(field, (unmapped.get(field) ?? 0) + 1);
    }
    const model = {
      id, name: raw.name, slug: raw.slug, ...(release && { releaseSlug: release }),
      modelIds: [...aliasesForModel].sort(sorted),
      ...(effort && { effort }),
      ...(alias?.effort && { effortSource: 'user-alias', ...(recordedEffort && { recordedEffort }) }),
      reasoningModel: fact.identity.reasoning_model !== false || hasUnrecognizedEffort,
      benchmarks: benchmarks.sort((a, b) => sorted(a.id, b.id)),
    };
    for (const [rawField, factField, target, counter] of [
      ['price1mInputTokens', 'input_usd_per_1m_tokens', 'inputPriceMicrosPerMillion', 'inputPrice'],
      ['price1mOutputTokens', 'output_usd_per_1m_tokens', 'outputPriceMicrosPerMillion', 'outputPrice'],
    ]) {
      const price = fact.pricing_and_cost.currency === 'USD' && equalNullable(raw[rawField], fact.pricing_and_cost[factField])
        ? micros(raw[rawField]) : undefined;
      if (price === undefined) unavailable[counter]++;
      else model[target] = price;
    }
    models.push(model);
  }
  if (Object.keys(aliases).some(id => !ids.has(id))) fail('An alias references an unknown AA model ID');
  return {
    schemaVersion: 1,
    source: 'Artificial Analysis',
    attributionUrl: 'https://artificialanalysis.ai/',
    capturedAt: manifest.source.captured_on,
    coverage: {
      origin: 'local site archive; not a verified API export',
      snapshotId: manifest.snapshot_id,
      intelligenceIndexVersion: 'v5.0.2',
      scoresByLeaderboard: scoreCounts,
      scoreFields: Object.fromEntries(scoreFields.map(([field, id]) => [id, field])),
      scoreNotes: {
        'terminal-bench-science': 'Published task release 0.1.0, displayed as 0.1 in the archive',
        scicode: 'Source benchmark was under review when archived',
        frontierphysics: 'Headline Score, not Pass@1 or Verifier Pass Rate',
      },
      unavailable,
      unmappedFactScores: Object.fromEntries([...unmapped].sort(([a], [b]) => sorted(a, b))),
      explicitAliasModels: aliasedModels,
      timing: 'Intelligence Index estimated seconds per task only',
      pricing: 'AA model observations in USD per million tokens, not provider request quotes',
      modelBindings: 'AA aliases are join hints, not proof of executable provider bindings',
    },
    models: models.sort((a, b) => sorted(a.id, b.id)),
  };
}

function writeOutput(path, snapshot) {
  const output = resolve(path);
  const bytes = Buffer.from(`${JSON.stringify(snapshot)}\n`, 'utf8');
  if (bytes.length > MAX_OUTPUT_BYTES) fail('Converted snapshot exceeds catalog size limit');
  // Exclusive creation prevents overwriting any existing file, including any input
  // or aliases file and any existing symlink/hard link at the destination.
  let fd;
  try {
    fd = openSync(output, 'wx', 0o600);
    writeFileSync(fd, bytes);
  } catch (error) {
    if (fd !== undefined) {
      closeSync(fd); fd = undefined;
      try { unlinkSync(output); } catch { /* Preserve the original failure. */ }
    }
    if (error?.code === 'EEXIST') fail('Output already exists; choose a new path');
    fail('Unable to create output file');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const usage = `Usage: node scripts/convert-aa-store.mjs --store <directory> --output <new-file> [--aliases <file>]\n\n` +
  `Converts the verified 2026-12-09 local AA site-archive snapshot without network access.\n` +
  `Output must not already exist. Aliases are optional, keyed by exact AA UUID.\n`;
function main() {
  let values;
  try {
    ({ values } = parseArgs({ options: { store: { type: 'string' }, output: { type: 'string' },
      aliases: { type: 'string' }, help: { type: 'boolean' } }, allowPositionals: false }));
  } catch { fail('Invalid arguments; use --help'); }
  if (values.help) { process.stdout.write(usage); return; }
  if (!values.store || !values.output) fail('Provide --store and --output; use --help');
  const snapshot = convert(loadStore(values.store), readAliases(values.aliases));
  writeOutput(values.output, snapshot);
  console.log(`Converted ${snapshot.models.length} model configurations; see output coverage for skipped and unavailable data.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch (error) {
    console.error(error instanceof ConversionError ? error.message : 'Conversion failed: inaccessible or invalid input');
    process.exitCode = 1;
  }
}
