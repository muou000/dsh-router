'use strict';

const { TASK_DOMAINS, domainBenchmarks, INTELLIGENCE_INDEX_ID, MAX_BENCHMARK_MINIMUMS } = require('./benchmark-ranking.cjs');

const metrics = {
  'mlcr-aa': 'Percent of long medical-record reasoning tasks passed, focused on the hardest MLCR tiers.',
  healthbench: 'Rubric-based quality of responses to realistic health conversations.',
  'gdp-pdf': 'All-pass percentage on professional long-PDF tasks: every criterion must pass in an attempt. A score of 30 means 30% of attempts met every criterion. Mean criterion pass rate is a different metric.',
  'aa-lcr-v1.1': 'Percent of open-answer long-document questions passed by answer matching. Lower scores indicate more failed questions across this document suite.',
  'mmmu-pro': 'Accuracy on expert multimodal questions requiring visual interpretation and reasoning.',
  mka: 'Weighted success rate on multimodal knowledge work requiring visual evidence and artifacts.',
  'harvey-lab-aa-v1.1': 'Rubric-based performance on realistic legal work.',
  'apex-agents-aa': 'Success at professional tasks that require an agent to use applications and tools.',
  'automationbench-aa': 'Partial-credit score on cross-application workflow automation tasks.',
  'enterpriseops-gym-aa': 'Success on enterprise workflow tasks with tool use and process constraints.',
  'terminal-bench-4.1': 'Verified task success in a terminal across technical and operational work.',
  'itbench-aa': 'Verified task performance in IT operations scenarios.',
  'gpqa-diamond': 'Accuracy on difficult expert science questions.',
  critpt: 'Success on research-level theoretical physics problems.',
  'aime-2025': 'Accuracy on AIME 2025 competition math problems.',
  'math-500': 'Accuracy on 500 competition-style problems from the MATH dataset.',
  'frontiercode-aa-2.0': 'Task success on challenging real repository coding work, judged by tests.',
  livecodebench: 'Success on programming challenges, evaluated against test cases.',
  'aa-analystagent': 'Task success on analytical work that requires tool use and evaluation of data.',
  'aa-briefcase-v1.1': 'Relative Elo for analytical and presentation quality of agentic knowledge-work deliverables, combining pairwise judgments and rubric results. GPT-5.5 Medium is the 1000-point anchor.',
  'gdpval-aa-v2.1': 'Relative Elo from blind head-to-head judgments of professional deliverables. DeepSeek V4.1 Flash Max is the 1600-point anchor.',
  ifbench: 'Strict success on verifiable output constraints. Use this for demanding instruction adherence, such as interacting format constraints.',
  'aa-omniscience-v1.1': 'Signed net score: 100 × (correct minus incorrect) / all questions. Negative means more wrong than correct, zero means they balance, and positive means more correct than wrong. Partial answers and abstentions add zero to the numerator.',
  'mmlu-pro': 'Accuracy on challenging knowledge and reasoning questions across academic domains.',
  'intelligence-index-v5.0.2': 'Composite points from nine evaluations across knowledge work, coding, science and general capabilities. A higher value means stronger measured performance on that version of the suite.',
};

// Task examples help the judge connect the metric to the work it must route.
// They are ordered by complexity and intentionally carry no numerical cutoffs.
const taskProgression = {
  medical_records: 'Locate an explicit record entry → reconcile a patient timeline → synthesize fragmented records with contradictions.',
  professional_pdf: 'Locate a field in a PDF → compare tables or passages → deliver a sourced analysis satisfying multiple interdependent criteria.',
  vision: 'Identify an explicit visual detail → interpret a chart or diagram → reconcile evidence across multiple views.',
  medical: 'Explain a familiar health term → reason from several supplied findings → evaluate ambiguity and justify uncertainty.',
  legal: 'Locate a clause → apply a rule to stated facts → reconcile conflicting authorities or contract terms.',
  automation: 'Complete a single known action → coordinate several workflow steps → handle branching policies and partial failures.',
  operations: 'Follow a known operational procedure → diagnose across logs and state → verify a multi-system recovery.',
  science: 'Recall an established principle → apply it with constraints → evaluate specialist reasoning and competing explanations.',
  math: 'Apply a standard formula → solve a multi-step problem → derive and verify a result with unfamiliar constraints.',
  coding: 'Make a bounded edit → implement or debug with tests → trace cross-module behavior and verify edge cases.',
  professional: 'Extract or summarize an input → produce a checked deliverable → synthesize conflicting sources into a defensible result.',
  long_document: 'Find an explicit fact → combine evidence across sections or documents → resolve contradictions and cite exact sources.',
  instruction: 'Follow one clear requirement → satisfy several independent constraints → verify interacting or strict structural constraints.',
  knowledge: 'Recall a common fact → distinguish related or incomplete facts → resolve specialist facts and handle uncertainty explicitly.',
  general: 'Acknowledge or greet → explain a bounded topic → synthesize a multi-step task without a dominant specialist domain.',
};

// Published plans and benchmark catalogs are immutable identities. Cache the
// expensive guidance projection per pair; snapshot imports replace the catalog
// object atomically, so a new snapshot naturally misses this cache.
const guidanceCache = new WeakMap();
const emptyCatalogKey = Object.freeze({});

function freezeGuidance(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) freezeGuidance(child);
  return Object.freeze(value);
}

function benchmarkGuidance(plan, catalog) {
  const planKey = plan && typeof plan === 'object' ? plan : null;
  const catalogKey = catalog && typeof catalog === 'object' ? catalog : emptyCatalogKey;
  if (planKey) {
    let byCatalog = guidanceCache.get(planKey);
    if (!byCatalog) { byCatalog = new WeakMap(); guidanceCache.set(planKey, byCatalog); }
    const cached = byCatalog.get(catalogKey);
    if (cached) return cached;
  }
  const { ranking } = plan;
  const general = new Set(domainBenchmarks('general'));
  for (const entries of [ranking.benchmarkThresholds, ranking.qualityFloors, ranking.benchmarkScales]) {
    for (const { id } of entries ?? []) if (INTELLIGENCE_INDEX_ID.test(id)) general.add(id);
  }
  for (const { benchmarks } of plan.candidates ?? []) {
    for (const { id } of benchmarks ?? []) if (INTELLIGENCE_INDEX_ID.test(id)) general.add(id);
  }
  for (const id of catalog?.indexIds ?? []) {
    if (general.size >= MAX_BENCHMARK_MINIMUMS) break;
    general.add(id);
  }
  const domains = Object.fromEntries(TASK_DOMAINS.map(domain => [domain, domain === 'general'
    ? [...general].slice(0, MAX_BENCHMARK_MINIMUMS) : domainBenchmarks(domain)]));
  const benchmarks = Object.fromEntries([...new Set(Object.values(domains).flat())].map(id => {
    const reference = catalog?.summary?.(id);
    const configured = ranking.benchmarkThresholds?.find(entry => entry.id === id);
    const floor = ranking.qualityFloors?.find(entry => entry.id === id);
    const scale = ranking.benchmarkScales?.find(entry => entry.id === id);
    return [id, {
      measure: Object.hasOwn(metrics, id) ? metrics[id] : 'Version-specific Artificial Analysis Intelligence Index composite points.',
      ...(reference && { reference }),
      ...(configured && { configured_minimums: { routine: configured.routine, standard: configured.standard, hard: configured.hard } }),
      ...(floor && { quality_floor: floor.score }),
      ...(scale && { configured_scale: [scale.minScore, scale.maxScore] }),
    }];
  }));
  const result = freezeGuidance({ ...(catalog?.date && { snapshot_date: catalog.date }), domains, task_examples: taskProgression, benchmarks });
  if (planKey) guidanceCache.get(planKey).set(catalogKey, result);
  return result;
}

module.exports = { benchmarkGuidance };
