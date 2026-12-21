'use strict';

const STRATEGY = 'domain_balanced';
const GENERAL = 'intelligence-index-v5.0.2';
const INTELLIGENCE_INDEX_ID = /^intelligence-index-v\d+\.\d+(?:\.\d+)?$/u;
const TIERS = ['routine', 'standard', 'hard'];
const TIER_DIFFICULTY = { routine: 0.2, standard: 0.5, hard: 0.9 };
const TIMING_METRICS = ['aa-benchmark-wall-clock', 'aa-benchmark-estimated', 'aa-index-estimated'];
const BENCHMARK_ID = /^[a-z0-9][a-z0-9.-]{0,127}$/u;
const PROFILE_SOURCES = ['model', 'inherited', 'heuristic', 'unavailable'];
const PERCENT_BOARDS = new Set([
  'mlcr-aa', 'healthbench', 'gdp-pdf', 'aa-lcr-v1.1', 'mmmu-pro', 'mka',
  'harvey-lab-aa-v1.1', 'apex-agents-aa', 'automationbench-aa', 'enterpriseops-gym-aa',
  'terminal-bench-4.1', 'itbench-aa', 'gpqa-diamond', 'critpt', 'aime-2025', 'math-500',
  'frontiercode-aa-2.0', 'livecodebench', 'aa-analystagent', 'ifbench', 'mmlu-pro',
]);
const DOMAIN_TEXT_LIMIT = 12000;
const MAX_BENCHMARK_MINIMUMS = 8;

// Domain priority applies only when the latest user message supplies a signal.
// Keep one exact leaderboard/edition per comparison; never blend raw scales.
const DOMAINS = [
  ['medical_records', /病历(审核|审查|归纳|汇总)|医疗审核|保险理赔|\b(?:medical records?|clinical notes?|medical claims?)\b/u, ['mlcr-aa', 'healthbench']],
  ['professional_pdf', /\bpdf\b/u, ['gdp-pdf', 'aa-lcr-v1.1']],
  ['vision', /截图|识图|读图|看图|图中|图里|图像识别|\b(?:screenshot|diagram|photograph)\b|\b(?:this|attached) image\b/u, ['mmmu-pro', 'mka']],
  ['medical', /症状|诊断疾病|就医|临床|用药|\b(?:medical diagnosis|symptoms?|patients?|medication|clinical)\b/u, ['healthbench']],
  ['legal', /法律|合规|诉讼|法务|合同|\b(?:legal|litigation|contract review|regulatory compliance)\b/u, ['harvey-lab-aa-v1.1', 'apex-agents-aa']],
  ['automation', /工作流|客服|跨应用|自动化|\b(?:customer (?:service|support)|workflows?|automation)\b/u, ['automationbench-aa', 'enterpriseops-gym-aa']],
  ['operations', /运维|命令行|终端|容器|\b(?:kubernetes|devops|sre|terminal|shell|docker)\b/u, ['terminal-bench-4.1', 'itbench-aa']],
  ['science', /科研|物理|化学|生物学|\b(?:research experiment|physics|chemistry|biology|scientific)\b/u, ['gpqa-diamond', 'critpt']],
  ['math', /数学|代数|几何|微积分|概率论|数论|方程|勾股定理|求导|求积分|\b(?:mathematics|math|algebra|geometry|calculus|number theory|equations?|aime)\b/u, ['aime-2025', 'math-500']],
  ['coding', /编程|代码|脚本|重构|软件|单元测试|(?:修改|修复|实现).{0,12}(?:bug|接口|功能|模块|页面|路由)|\b(?:code|coding|programming|repository|repo|debug|refactor|python|javascript|typescript)\b|\b[\w-]+\.(?:cjs|mjs|tsx?|jsx?|py|rs|go|java)\b/u, ['frontiercode-aa-2.0', 'livecodebench']],
  ['professional', /数据分析|商业分析|财务|财报|市场分析|电子表格|幻灯片|\b(?:spreadsheet|financial (?:analysis|report)|business analysis|data analysis|presentation)\b/u, ['aa-analystagent', 'aa-briefcase-v1.1', 'gdpval-aa-v2.1']],
  ['long_document', /长文档|长文本|跨文档|\b(?:long (?:text|document)|across (?:the )?documents)\b/u, ['aa-lcr-v1.1', 'gdp-pdf']],
  ['instruction', /写作|改写|翻译|润色|文案|严格格式|\b(?:translate|rewrite|copywriting|proofread|strict format)\b/u, ['ifbench']],
  ['knowledge', /学术问答|知识问答|百科|\b(?:trivia|general knowledge|academic question)\b/u, ['aa-omniscience-v1.1', 'mmlu-pro']],
];
const LEADERBOARDS = new Map(DOMAINS.map(([domain, , ids]) => [domain, ids]));
const TASK_DOMAINS = Object.freeze([...LEADERBOARDS.keys(), 'general']);
const DOMAIN_IDS = new Set(TASK_DOMAINS);

function requestDomain(text, hasImage) {
  const normalized = typeof text === 'string' ? text.slice(0, DOMAIN_TEXT_LIMIT).normalize('NFKC').toLowerCase() : '';
  // PDFs and medical-record reviews have their own leaderboards; otherwise an
  // attached image is a stronger signal than keywords from the same request.
  for (const [domain, rule] of DOMAINS) {
    if (domain === 'vision' && hasImage) return domain;
    if (rule.test(normalized)) return domain;
  }
  return typeof text === 'string' && text.length >= DOMAIN_TEXT_LIMIT ? 'long_document' : 'general';
}

function domainId(value) { return DOMAIN_IDS.has(value) ? value : 'general'; }

function domainBenchmarks(id) {
  return id === 'general' ? [GENERAL] : LEADERBOARDS.get(id) ?? [];
}

function normalizeBenchmarkMinimums(domain, minimums) {
  if (!Array.isArray(minimums) || !minimums.length || minimums.length > MAX_BENCHMARK_MINIMUMS) return null;
  const seen = new Set();
  const allowed = domainBenchmarks(domain);
  const result = [];
  for (const entry of minimums) {
    if (!entry || Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'id') || !Object.hasOwn(entry, 'score')) return null;
    const { id, score } = entry;
    if (typeof id !== 'string' || !BENCHMARK_ID.test(id) || seen.has(id) || !Number.isFinite(score) ||
        !(allowed.includes(id) || (domain === 'general' && INTELLIGENCE_INDEX_ID.test(id))) ||
        ((PERCENT_BOARDS.has(id) || id === GENERAL) && (score < 0 || score > 100)) ||
        (id === 'aa-omniscience-v1.1' && (score < -100 || score > 100))) return null;
    seen.add(id);
    result.push({ id, score });
  }
  return result;
}

function legacyTier(difficulty) {
  return difficulty < 0.4 ? 'routine' : difficulty < 0.75 ? 'standard' : 'hard';
}

function normalizeTaskProfile(profile, fallbackDomain, fallbackDifficulty = 0.5) {
  if (profile == null && fallbackDomain !== undefined) {
    profile = { difficulty: fallbackDifficulty, domains: [{ id: domainId(fallbackDomain), weight: 1, essential: true }], source: 'heuristic' };
  }
  if (!profile || !Array.isArray(profile.domains) || profile.domains.length < 1 || profile.domains.length > 6) return null;
  const { difficulty } = profile;
  if (difficulty !== undefined && (!Number.isFinite(difficulty) || difficulty < 0 || difficulty > 1)) return null;
  const seen = new Set();
  const domains = [];
  let totalWeight = 0;
  for (const item of profile.domains) {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        !Object.keys(item).every(key => ['id', 'weight', 'essential', 'tier', 'requiredCapability', 'benchmarkMinimums'].includes(key)) ||
        !['id', 'weight', 'essential'].every(key => Object.hasOwn(item, key)) ||
        !DOMAIN_IDS.has(item.id) || seen.has(item.id) || !Number.isFinite(item.weight) ||
        item.weight <= 0 || item.weight > 100 || typeof item.essential !== 'boolean') return null;
    const tier = Object.hasOwn(item, 'tier') ? item.tier : difficulty === undefined ? null : legacyTier(difficulty);
    if (!TIERS.includes(tier)) return null;
    const requiredCapability = item.requiredCapability;
    if (Object.hasOwn(item, 'requiredCapability') &&
        (!Number.isFinite(requiredCapability) || requiredCapability < 0 || requiredCapability > 100)) return null;
    const benchmarkMinimums = Object.hasOwn(item, 'benchmarkMinimums') ? normalizeBenchmarkMinimums(item.id, item.benchmarkMinimums) : undefined;
    if (benchmarkMinimums === null) return null;
    seen.add(item.id);
    domains.push({ id: item.id, weight: item.weight, essential: item.essential, tier,
      ...(requiredCapability !== undefined && { requiredCapability }), ...(benchmarkMinimums && { benchmarkMinimums }) });
    totalWeight += item.weight;
  }
  if (!domains.some(item => item.essential) || (seen.has('general') && domains.length !== 1)) return null;
  const normalized = domains.map(item => ({ ...item, weight: Math.max(Number.MIN_VALUE, item.weight / totalWeight) }));
  return {
    difficulty: difficulty ?? normalized.reduce((sum, item) => sum + item.weight * TIER_DIFFICULTY[item.tier], 0),
    domains: normalized,
    ...(PROFILE_SOURCES.includes(profile.source) && { source: profile.source }),
  };
}

function benchmarkEntries(entries, label, withMetrics = false) {
  if (!Array.isArray(entries) || entries.length > 64) throw new TypeError(`${label} must be an array of at most 64 entries`);
  const seen = new Set();
  return Array.from(entries, entry => {
    if (!entry || typeof entry.id !== 'string' || !BENCHMARK_ID.test(entry.id) || !Number.isFinite(entry.score)) {
      throw new TypeError(`${label} requires lowercase benchmark ids and finite scores`);
    }
    const { id, score, taskSeconds, timingMetric, taskCostMicros } = entry;
    if (seen.has(id)) throw new TypeError(`duplicate benchmark: ${id}`);
    seen.add(id);
    const result = { id, score };
    if (!withMetrics) return result;
    if (taskSeconds !== undefined || timingMetric !== undefined) {
      if (!Number.isFinite(taskSeconds) || taskSeconds <= 0 || !TIMING_METRICS.includes(timingMetric) ||
          (timingMetric === 'aa-index-estimated') !== INTELLIGENCE_INDEX_ID.test(id)) {
        throw new TypeError(`benchmark ${id} requires positive taskSeconds with a matching timingMetric`);
      }
      Object.assign(result, { taskSeconds, timingMetric });
    }
    if ((entry.inputTokensPerTask === undefined) !== (entry.outputTokensPerTask === undefined)) {
      throw new TypeError(`benchmark ${id} requires both inputTokensPerTask and outputTokensPerTask`);
    }
    for (const key of ['inputTokensPerTask', 'outputTokensPerTask', 'turnsPerTask']) {
      const value = entry[key];
      if (value === undefined) continue;
      if (!Number.isFinite(value) || value < 0) throw new TypeError(`benchmark ${id} requires nonnegative ${key}`);
      result[key] = value;
    }
    if (taskCostMicros !== undefined) {
      if (!Number.isSafeInteger(taskCostMicros) || taskCostMicros < 0) throw new TypeError(`invalid taskCostMicros for benchmark ${id}`);
      result.taskCostMicros = taskCostMicros;
    }
    return result;
  }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function benchmarkFacts(config) {
  const facts = {};
  if (config.benchmarks !== undefined) facts.benchmarks = benchmarkEntries(config.benchmarks, 'candidate.benchmarks', true);
  if (config.outputTokensPerSecond !== undefined) {
    if (!Number.isFinite(config.outputTokensPerSecond) || config.outputTokensPerSecond <= 0) {
      throw new TypeError('candidate.outputTokensPerSecond must be a positive finite number');
    }
    facts.outputTokensPerSecond = config.outputTokensPerSecond;
  }
  return facts;
}

function normalizeBenchmarkPolicy(config) {
  const policy = {};
  if (config.qualityFloors !== undefined) policy.qualityFloors = benchmarkEntries(config.qualityFloors, 'ranking.qualityFloors');
  if (config.benchmarkScales !== undefined) {
    if (!Array.isArray(config.benchmarkScales) || config.benchmarkScales.length > 64) {
      throw new TypeError('ranking.benchmarkScales must be an array of at most 64 entries');
    }
    const seen = new Set();
    policy.benchmarkScales = Array.from(config.benchmarkScales, entry => {
      if (!entry || typeof entry.id !== 'string' || !BENCHMARK_ID.test(entry.id) || seen.has(entry.id) ||
          !Number.isFinite(entry.minScore) || !Number.isFinite(entry.maxScore) ||
          !Number.isFinite(entry.maxScore - entry.minScore) || entry.minScore >= entry.maxScore) {
        throw new TypeError('ranking.benchmarkScales requires unique lowercase benchmark ids and positive finite score spans');
      }
      seen.add(entry.id);
      return { id: entry.id, minScore: entry.minScore, maxScore: entry.maxScore };
    }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }
  if (config.benchmarkThresholds !== undefined) {
    const entries = config.benchmarkThresholds;
    if (!Array.isArray(entries) || entries.length > 64) {
      throw new TypeError('ranking.benchmarkThresholds must be an array of at most 64 entries');
    }
    const seen = new Set();
    policy.benchmarkThresholds = Array.from(entries, entry => {
      if (!entry || typeof entry.id !== 'string' || !BENCHMARK_ID.test(entry.id) || seen.has(entry.id) ||
          !TIERS.every(tier => Number.isFinite(entry[tier])) || entry.routine > entry.standard || entry.standard > entry.hard) {
        throw new TypeError('ranking.benchmarkThresholds requires unique lowercase benchmark ids and ascending finite scores');
      }
      const { id, routine, standard, hard } = entry;
      seen.add(id);
      return { id, routine, standard, hard };
    }).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  }
  return policy;
}

function observedScale(scores, configuredThresholds, floor) {
  if (!scores.length) return undefined;
  const anchors = scores.slice();
  if (configuredThresholds) anchors.push(...TIERS.map(tier => configuredThresholds[tier]));
  if (floor !== undefined) anchors.push(floor);
  const minScore = Math.min(...anchors);
  const maxScore = Math.max(...anchors);
  return Number.isFinite(maxScore - minScore) ? { minScore, maxScore, observed: true } : undefined;
}

function scaleScore(score, scale) {
  if (scale.minScore === scale.maxScore) return 1;
  const bounded = Math.min(scale.maxScore, Math.max(scale.minScore, score));
  return (bounded - scale.minScore) / (scale.maxScore - scale.minScore);
}

function capabilityFor(entry, scale) {
  if (!entry || !scale) return undefined;
  if (!scale.reference && (entry.score < scale.minScore || entry.score > scale.maxScore)) return undefined;
  return scaleScore(entry.score, scale);
}

function indexBoards(rows, ...settings) {
  const ids = new Set([GENERAL]);
  for (const row of rows) for (const id of row.benchmarks.keys()) if (INTELLIGENCE_INDEX_ID.test(id)) ids.add(id);
  for (const config of settings) for (const id of config.keys()) if (INTELLIGENCE_INDEX_ID.test(id)) ids.add(id);
  return [GENERAL, ...Array.from(ids).filter(id => id !== GENERAL).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))];
}

function chooseBoard(rows, ids, scales, floors, thresholds, domain) {
  const withFloors = ids.filter(id => floors.has(id));
  const calibrated = ids.filter(id => thresholds.has(id));
  const pinned = withFloors.length ? withFloors : calibrated;
  let selected;
  let mostCovered = -1;
  const modelMinimums = new Map(domain.benchmarkMinimums?.map(({ id, score }) => [id, score]));
  const boards = pinned.length ? pinned : modelMinimums.size ? ids.filter(id => modelMinimums.has(id)) : ids;
  for (const id of boards) {
    const measurements = rows.flatMap(row => {
      const score = row.benchmarks.get(id)?.score;
      return score === undefined ? [] : [score];
    });
    const modelMinimum = modelMinimums.get(id);
    const configured = thresholds.get(id);
    const floor = floors.get(id);
    const needsFixedScale = domain.requiredCapability !== undefined && modelMinimum === undefined && !configured && floor === undefined;
    let scale = scales.get(id);
    if (!scale && PERCENT_BOARDS.has(id)) scale = { minScore: 0, maxScore: 100 };
    if (!scale && modelMinimum !== undefined && id === 'aa-omniscience-v1.1') scale = { minScore: -100, maxScore: 100 };
    // Retain signed points from historical editions outside the reference range.
    if (!scale && INTELLIGENCE_INDEX_ID.test(id)) scale = { minScore: 0, maxScore: 100, reference: true };
    if (!scale && !needsFixedScale) {
      const activeMinimum = configured ? undefined : modelMinimum;
      const observedFloor = floor === undefined ? activeMinimum : Math.max(floor, activeMinimum ?? floor);
      scale = observedScale(measurements, configured, observedFloor);
    }
    if (!scale) continue;
    const coverage = measurements.filter(score => capabilityFor({ score }, scale) !== undefined).length;
    // Even if no score fits the scale, measured raw scores can disprove a minimum.
    const hasMinimum = configured || floor !== undefined || modelMinimum !== undefined || domain.requiredCapability !== undefined;
    if (!coverage && !(measurements.length && hasMinimum)) continue;
    if (coverage <= mostCovered) continue;
    selected = { id, scale };
    mostCovered = coverage;
    if (coverage === rows.length) break;
  }
  return selected;
}

function thresholdFor(board, domain, floors, thresholds) {
  if (!board) return undefined;
  let score = thresholds.get(board.id)?.[domain.tier];
  let source = 'configured';
  if (score === undefined) {
    const benchmarkMinimum = domain.benchmarkMinimums?.find(item => item.id === board.id);
    if (benchmarkMinimum) {
      score = benchmarkMinimum.score;
      source = 'model-benchmark';
    } else if (domain.requiredCapability !== undefined && !board.scale.observed && !domain.benchmarkMinimums &&
        !(domain.id === 'long_document' && board.id === 'gdp-pdf')) {
      const { minScore, maxScore } = board.scale;
      score = minScore === 0 && maxScore === 100 ? domain.requiredCapability
        : minScore + (maxScore - minScore) * (domain.requiredCapability / 100);
      source = 'model';
    }
  }
  const hardFloor = floors.get(board.id);
  if (hardFloor !== undefined && (score === undefined || hardFloor > score)) {
    return { score: hardFloor, source: 'quality-floor' };
  }
  return score === undefined ? undefined : { score, source };
}

function assessRow(row, domains, floors) {
  const evidence = [];
  let missingScore = false;
  let weightedLog = 0;
  let thresholdLog = 0;
  let totalWeight = 0;
  for (const { id, essential, weight, tier, board, threshold } of domains) {
    const entry = board && row.benchmarks.get(board.id);
    if (!entry) { missingScore = true; continue; }
    const hardFloor = floors.get(board.id);
    if ((essential && threshold && entry.score < threshold.score) || (hardFloor !== undefined && entry.score < hardFloor)) {
      return { reason: 'benchmark_quality_below_floor' };
    }
    const capability = capabilityFor(entry, board.scale);
    if (capability === undefined) { missingScore = true; continue; }
    weightedLog += weight * Math.log1p(capability);
    if (threshold) thresholdLog += weight * Math.log1p(scaleScore(threshold.score, board.scale));
    totalWeight += weight;
    evidence.push({ domain: id, benchmarkId: board.id, score: entry.score, capability: capability * 100, tier,
      ...(threshold && { threshold: threshold.score, thresholdSource: threshold.source }),
      ...(board.scale.observed && { scaleSource: 'eligible-pool' }),
      ...(entry.taskSeconds !== undefined && { taskSeconds: entry.taskSeconds }),
      ...(entry.turnsPerTask !== undefined && { turnsPerTask: entry.turnsPerTask }),
    });
  }
  if (missingScore) return { reason: 'benchmark_score_missing' };
  // Compare shifted geometric means so a domain minimum of zero retains the other requirements.
  if (weightedLog + Number.EPSILON < thresholdLog) return { reason: 'benchmark_quality_below_overall' };
  return {
    geometric: evidence.length === 1 ? evidence[0].capability : Math.min(100, 100 * Math.expm1(weightedLog / totalWeight)),
    required: Math.min(100, 100 * Math.expm1(thresholdLog / totalWeight)),
    evidence,
  };
}

function comparableTiming(rows, workloads) {
  for (const benchmarkId of new Set([...workloads, ...indexBoards(rows)])) {
    const metric = rows[0].benchmarks.get(benchmarkId)?.timingMetric;
    if (metric && rows.every(row => row.benchmarks.get(benchmarkId)?.timingMetric === metric)) {
      return { benchmarkId, metric };
    }
  }
  return null;
}

function diffCost(a, b) {
  return a === b ? 0 : a < b ? -1 : 1;
}

function rankByBenchmarks(rows, taskProfile, ranking, estimateTaskCosts, allowPublishedFallback = false) {
  if (!rows.length) return { rows, exclusions: [] };
  for (const row of rows) row.benchmarks = new Map(row.candidate.benchmarks?.map(entry => [entry.id, entry]));
  const floors = new Map(ranking.qualityFloors?.map(entry => [entry.id, entry.score]));
  const thresholds = new Map(ranking.benchmarkThresholds?.map(entry => [entry.id, entry]));
  const scales = new Map(ranking.benchmarkScales?.map(entry => [entry.id, entry]));
  const domains = taskProfile.domains.map(item => {
    let ids = item.id === 'general' ? indexBoards(rows, floors, thresholds, scales) : domainBenchmarks(item.id);
    if (item.id === 'long_document' && !item.benchmarkMinimums && !floors.has('gdp-pdf') && !thresholds.has('gdp-pdf')) {
      // A legacy capability number cannot be interpreted as a GDP.pdf all-pass rate.
      ids = ids.filter(id => id !== 'gdp-pdf');
    }
    const board = chooseBoard(rows, ids, scales, floors, thresholds, item);
    return { ...item, board, threshold: thresholdFor(board, item, floors, thresholds), ids };
  });
  const appliedMinimums = domains.flatMap(({ id: domain, board, threshold }) => threshold
    ? [{ domain, benchmarkId: board.id, threshold: threshold.score, thresholdSource: threshold.source }]
    : []);
  const hasApplicableFloor = domains.some(item => item.ids.some(id => floors.has(id) || thresholds.has(id)));
  if (allowPublishedFallback && domains.every(item => !item.board) && !hasApplicableFloor) {
    for (const row of rows) row.metrics = { quality: null, reasonCodes: ['benchmark_unavailable', 'published_order'] };
    return { rows, exclusions: [] };
  }

  const admitted = [], exclusions = [];
  for (const row of rows) {
    const result = assessRow(row, domains, floors);
    if (result.reason) exclusions.push({ id: row.candidate.id, reason: result.reason });
    else {
      row.assessment = result;
      admitted.push(row);
    }
  }
  if (!admitted.length) return { rows: admitted, exclusions, appliedMinimums };

  const workloads = domains.slice().sort((a, b) => b.weight - a.weight).map(item => item.board.id);
  const hasThreshold = domains.some(domain => domain.threshold !== undefined);
  const timing = comparableTiming(admitted, workloads);
  const costBenchmarks = new Set([...workloads, ...indexBoards(admitted)]);
  const { source: costSource, values: costs, benchmarkId: costBenchmarkId } = estimateTaskCosts(admitted, costBenchmarks);
  for (const [index, row] of admitted.entries()) {
    const taskSeconds = timing ? row.benchmarks.get(timing.benchmarkId).taskSeconds : null;
    const cost = costs[index];
    const { geometric, required, evidence } = row.assessment;
    const reasonCodes = [hasThreshold ? 'benchmark_quality_passed' : 'domain_benchmark'];
    if (!timing) reasonCodes.push('task_time_not_comparable');
    if (timing && INTELLIGENCE_INDEX_ID.test(timing.benchmarkId) && !workloads.includes(timing.benchmarkId)) reasonCodes.push('general_timing_proxy');
    if (!costSource) reasonCodes.push('ranking_price_not_comparable');
    row.estimatedTaskCost = cost;
    row.metrics = {
      quality: geometric, capabilityScore: geometric,
      ...(hasThreshold && { requiredCapability: required }),
      estimatedTaskSeconds: taskSeconds, timingMetric: timing?.metric, timingBenchmarkId: timing?.benchmarkId,
      estimatedTaskCostMicros: cost?.toString() ?? null, costSource: costSource ?? undefined,
      ...(costBenchmarkId && { costBenchmarkId }),
      benchmarkEvidence: evidence, geometricCapability: geometric, reasonCodes,
    };
  }
  admitted.sort((a, b) => (timing ? a.metrics.estimatedTaskSeconds - b.metrics.estimatedTaskSeconds : 0)
    || (costSource ? diffCost(a.estimatedTaskCost, b.estimatedTaskCost) : 0)
    || b.assessment.geometric - a.assessment.geometric);
  return { rows: admitted, exclusions, appliedMinimums };
}

module.exports = { STRATEGY, TASK_DOMAINS, domainBenchmarks, INTELLIGENCE_INDEX_ID, MAX_BENCHMARK_MINIMUMS, requestDomain, domainId,
  normalizeTaskProfile, benchmarkFacts, normalizeBenchmarkPolicy, rankByBenchmarks };
