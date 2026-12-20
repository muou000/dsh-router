#!/usr/bin/env node
'use strict';

// Offline-only shadow measurement. Reads a local snapshot and never writes files
// or calls the router decision path.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createBenchmarkCatalog } = require('../router/benchmark-catalog.cjs');
const { benchmarkGuidance } = require('../router/benchmark-guidance.cjs');
const { projectDecision } = require('../router/decision-context.cjs');
const { TASK_DOMAINS, domainBenchmarks, requestDomain, normalizeTaskProfile } = require('../router/benchmark-ranking.cjs');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SNAPSHOT = path.join(ROOT, 'router', 'data', 'aa-router-snapshot-2026-12-19.json');
const SPECIAL_DOMAINS = TASK_DOMAINS.filter(id => id !== 'general');
const PROBE_SIGNAL = Object.freeze({
  medical_records: 'review medical records',
  professional_pdf: 'inspect a PDF',
  vision: 'inspect this image',
  medical: 'evaluate symptoms',
  legal: 'review a legal contract',
  automation: 'run an automation workflow',
  operations: 'debug a terminal command',
  science: 'research physics',
  math: 'solve a math equation',
  coding: 'implement code in TypeScript',
  professional: 'perform data analysis',
  long_document: 'reconcile evidence across documents',
  instruction: 'translate and follow strict format',
  knowledge: 'answer a general knowledge question',
});
const PROBE_TEXT = 'Compare the requested work and verify the result.';

function bytes(value) { return Buffer.byteLength(JSON.stringify(value), 'utf8'); }
function pairText(a, b) { return PROBE_SIGNAL[a] + '; ' + PROBE_SIGNAL[b]; }
function pairs(values) {
  const result = [];
  for (let i = 0; i < values.length; i++) for (let j = i + 1; j < values.length; j++) result.push([values[i], values[j]]);
  return result;
}

function shortlist(full, selected) {
  const domains = [...new Set([...selected, 'general'])];
  const benchmarkIds = [...new Set(domains.flatMap(id => full.domains[id] ?? []))];
  return {
    ...(full.snapshot_date && { snapshot_date: full.snapshot_date }),
    domains: Object.fromEntries(domains.map(id => [id, full.domains[id]])),
    task_examples: Object.fromEntries(domains.map(id => [id, full.task_examples[id]])),
    benchmarks: Object.fromEntries(benchmarkIds.map(id => [id, full.benchmarks[id]])),
  };
}

function projectedBody(plan, guidance, advertisedDomains) {
  const request = { messages: [{ id: 'shadow-user', role: 'user', source: { kind: 'user' },
    content: [{ type: 'text', text: PROBE_TEXT }] }], currentUserId: 'shadow-user' };
  return projectDecision(plan, request, { task_profile_domains: advertisedDomains, benchmark_guidance: guidance });
}
function payloadStats(plan, guidance, advertisedDomains) {
  const body = projectedBody(plan, guidance, advertisedDomains);
  return { guidanceBytes: bytes(guidance), bodyBytes: bytes(body),
    guidanceDomains: Object.keys(guidance.domains).length, guidanceBenchmarks: Object.keys(guidance.benchmarks).length,
    advertisedDomains: advertisedDomains.length };
}

function profileFor(domains, full) {
  return { difficulty: 0.5, domains: domains.map(id => ({ id, weight: 1, essential: true, tier: 'standard',
    benchmarkMinimums: full.domains[id].map(benchmarkId => ({ id: benchmarkId, score: 50 })) })) };
}

// This mirrors reduceModel's production contract without invoking decide().
function acceptsProfile(profile, guidance) {
  const normalized = normalizeTaskProfile(profile);
  if (!normalized) return { accepted: false, reason: 'normalizeTaskProfile' };
  for (const domain of normalized.domains) {
    const allowed = guidance.domains[domain.id];
    if (!Array.isArray(allowed)) return { accepted: false, reason: 'domain_not_advertised:' + domain.id };
    if (domain.benchmarkMinimums && domain.benchmarkMinimums.some(({ id }) => !allowed.includes(id))) {
      return { accepted: false, reason: 'benchmark_not_advertised:' + domain.id };
    }
    if (!domain.benchmarkMinimums && domain.requiredCapability === undefined) {
      return { accepted: false, reason: 'capability_missing:' + domain.id };
    }
  }
  return { accepted: true };
}

function acceptance(full, variantFor) {
  const cases = [...SPECIAL_DOMAINS.map(domain => ({ kind: 'single', domains: [domain] })),
    ...pairs(SPECIAL_DOMAINS).map(([a, b]) => ({ kind: 'pair', domains: [a, b] }))];
  const rows = cases.map(item => ({ ...item, ...acceptsProfile(profileFor(item.domains, full), variantFor(item.domains)) }));
  const accepted = rows.filter(row => row.accepted).length;
  const byKind = Object.fromEntries(['single', 'pair'].map(kind => {
    const subset = rows.filter(row => row.kind === kind);
    return [kind, { total: subset.length, accepted: subset.filter(row => row.accepted).length }];
  }));
  return { total: rows.length, accepted, rejected: rows.length - accepted, rate: accepted / rows.length, byKind,
    rejectionReasons: Object.fromEntries([...new Set(rows.filter(row => !row.accepted).map(row => row.reason))]
      .map(reason => [reason, rows.filter(row => row.reason === reason).length])) };
}

function coverage(snapshot, full) {
  const models = Array.isArray(snapshot.models) ? snapshot.models : [];
  const entries = models.flatMap(model => Array.isArray(model.benchmarks) ? model.benchmarks : []);
  const ids = [...new Set(Object.values(full.domains).flat())];
  const byBenchmark = Object.fromEntries(ids.map(id => {
    const modelCount = models.filter(model => model.benchmarks?.some(entry => entry?.id === id)).length;
    return [id, { entries: entries.filter(entry => entry?.id === id).length, models: modelCount,
      rate: models.length ? modelCount / models.length : 0 }];
  }));
  const byDomain = Object.fromEntries(TASK_DOMAINS.map(domain => {
    const required = domainBenchmarks(domain);
    const modelCount = models.filter(model => { const seen = new Set((model.benchmarks ?? []).map(entry => entry?.id));
      return required.some(id => seen.has(id)); }).length;
    const allCount = models.filter(model => { const seen = new Set((model.benchmarks ?? []).map(entry => entry?.id));
      return required.every(id => seen.has(id)); }).length;
    return [domain, { benchmarks: required, modelsWithAny: modelCount, modelsWithAll: allCount,
      anyRate: models.length ? modelCount / models.length : 0, allRate: models.length ? allCount / models.length : 0 }];
  }));
  return { models: models.length, benchmarkEntries: entries.length, guidanceBenchmarkIds: ids.length, byBenchmark, byDomain };
}

function parseArgs() {
  const snapshotArg = process.argv.find(arg => arg.startsWith('--snapshot='));
  return { snapshotPath: path.resolve(ROOT, snapshotArg ? snapshotArg.slice('--snapshot='.length) : DEFAULT_SNAPSHOT),
    json: process.argv.includes('--json') };
}

function run() {
  const { snapshotPath, json } = parseArgs();
  const snapshotBytes = fs.readFileSync(snapshotPath);
  const snapshot = JSON.parse(snapshotBytes);
  const catalog = createBenchmarkCatalog(snapshot);
  const plan = { mode: 'smart_saving', digest: 'guidance-shadow', ranking: { strategy: 'domain_balanced' }, candidates: [] };
  const full = benchmarkGuidance(plan, catalog);
  const fullPayload = payloadStats(plan, full, TASK_DOMAINS);
  const byDomain = Object.fromEntries(SPECIAL_DOMAINS.map(domain => {
    const guidance = shortlist(full, [domain]);
    return [domain, { ...payloadStats(plan, guidance, [domain, 'general']), domains: [domain, 'general'] }];
  }));
  const requestDomainGuidance = domains => shortlist(full, [requestDomain(domains.map(id => PROBE_SIGNAL[id]).join('; '), false)]);
  const codingGuidance = shortlist(full, ['coding']);
  const pairsResult = pairs(SPECIAL_DOMAINS).map(([a, b]) => {
    const assigned = requestDomain(pairText(a, b), false);
    return { a, b, assigned, recognized: assigned === a || assigned === b };
  });
  const pairAssignments = Object.fromEntries(SPECIAL_DOMAINS.map(domain => [domain, pairsResult.filter(row => row.assigned === domain).length]));
  const imagePdfText = 'Please inspect the attached image in the PDF screenshot.';
  const imagePdfAssigned = requestDomain(imagePdfText, true);
  const imagePdf = { text: imagePdfText, hasImage: true, assigned: imagePdfAssigned,
    imageOnlyAssigned: requestDomain('Please inspect this image.', true), collision: imagePdfAssigned === 'professional_pdf' };
  const report = {
    generatedAt: new Date().toISOString(),
    snapshot: { path: path.relative(ROOT, snapshotPath).replaceAll('\\', '/'),
      sha256: crypto.createHash('sha256').update(snapshotBytes).digest('hex'), capturedAt: snapshot.capturedAt,
      source: snapshot.source, coverageOrigin: snapshot.coverage?.origin, intelligenceIndexVersion: snapshot.coverage?.intelligenceIndexVersion },
    payload: { full: fullPayload, conservativeByDomain: byDomain,
      conservativeCoding: payloadStats(plan, codingGuidance, ['coding', 'general']), bodyFixture: PROBE_TEXT },
    profileAcceptance: {
      corpus: { singleDomains: SPECIAL_DOMAINS.length, twoDomainCombinations: pairsResult.length, total: SPECIAL_DOMAINS.length + pairsResult.length,
        note: 'Profiles contain every full-guidance benchmarkMinimum; validation remains normalizeTaskProfile plus guidance-domain allowlist.' },
      full: acceptance(full, () => full), requestDomainShortlist: acceptance(full, domains => requestDomainGuidance(domains)),
      codingGeneralShortlist: acceptance(full, () => codingGuidance) },
    twoDomainCollision: { total: pairsResult.length, collapsed: pairsResult.length, collapseRate: 1,
      recognized: pairsResult.filter(row => row.recognized).length, assignments: pairAssignments, pairs: pairsResult },
    imagePdfCollision: imagePdf, snapshotCoverage: coverage(snapshot, full) };
  if (json) { process.stdout.write(JSON.stringify(report, null, 2) + '\n'); return; }
  const p = report.payload; const a = report.profileAcceptance;
  console.log('snapshot ' + report.snapshot.path + ' sha256=' + report.snapshot.sha256);
  console.log('payload full guidance=' + p.full.guidanceBytes + ' B body=' + p.full.bodyBytes + ' B; coding+general=' + p.conservativeCoding.guidanceBytes + ' B body=' + p.conservativeCoding.bodyBytes + ' B');
  console.log('profile acceptance full=' + a.full.accepted + '/' + a.full.total + ' (' + (a.full.rate * 100).toFixed(1) + '%); request-domain shortlist=' + a.requestDomainShortlist.accepted + '/' + a.requestDomainShortlist.total + ' (' + (a.requestDomainShortlist.rate * 100).toFixed(1) + '%); coding+general=' + a.codingGeneralShortlist.accepted + '/' + a.codingGeneralShortlist.total + ' (' + (a.codingGeneralShortlist.rate * 100).toFixed(1) + '%)');
  console.log('two-domain collapse=' + report.twoDomainCollision.collapsed + '/' + report.twoDomainCollision.total + '; PDF+image=' + report.imagePdfCollision.assigned + ' (image-only=' + report.imagePdfCollision.imageOnlyAssigned + ')');
  console.log('snapshot models=' + report.snapshotCoverage.models + ' benchmarkEntries=' + report.snapshotCoverage.benchmarkEntries + ' guidanceBenchmarkIds=' + report.snapshotCoverage.guidanceBenchmarkIds);
}

run();