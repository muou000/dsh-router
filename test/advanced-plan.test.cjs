'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compilePlan, freezeCandidates, selectedCandidateIds } = require('../router/plan.cjs');

const model = (id, fields = {}) => ({ id, provider: 'host', model: `model-${id}`, ...fields });
const fixed = (candidates, fields = {}) => ({ mode: 'fixed_model', candidates, regular: candidates.map(c => c.id), ...fields });
function run(plan, { group = 'regular', req = {}, facts = {}, context = {} } = {}) {
  const catalog = new Map(plan.candidates.map(c => [c.id, { available: true, ...facts[c.id] }]));
  return freezeCandidates(plan, group, req, catalog, context);
}
const ids = ledger => ledger.candidates.map(c => c.id);
const paths = ledger => ledger.positions.map(p => `${p.group}/${p.id}`);

function custom() {
  return { mode: 'custom_branches', candidates: [model('r'), model('p'), model('s')], defaultBranch: 'review',
    branches: [{ id: 'review', description: '代码审阅', regular: ['r'], primary: ['p'] },
      { id: 'write', description: '文章改写', regular: ['s'] }] };
}

test('032ba53 digest remains a valid identity after loading existing and explicit-default plans', () => {
  const raw = {mode:'smart_saving', regular:['r'], primary:['p'], candidates:[
    {id:'r',provider:'sub',model:'m',tools:true}, {id:'p',provider:'api',model:'m',contextWindow:8192}],
    complexPhrases:['月末结账'],budgetMicros:5};
  const digest = '7b11fe5fb1172d4e352f244159e69eba320963e6c4282b3d8e8e4973b86384ae';
  assert.equal(compilePlan(raw).digest, digest);
  assert.equal(compilePlan({...raw, ranking:{strategy:'manual',cacheAffinity:false}}).digest, digest);
});

test('new plan semantics participate in the digest and detach input arrays', () => {
  const raw = custom();
  const snap = compilePlan(raw);
  raw.branches[0].description = 'Changed';
  assert.notEqual(compilePlan(raw).digest, snap.digest);
  raw.branches[1].regular.length = 0;
  assert.deepEqual(snap.branches[1].regular, ['s']);
  const base = fixed([model('a', {quality:50})]);
  for (const changed of [{...base, ranking:{strategy:'quality_first'}},
    {...base, ranking:{strategy:'manual', cacheAffinity:true}}, fixed([model('a',{quality:51})]), fixed([model('a',{free:true, quality:50})])]) {
    assert.notEqual(compilePlan(base).digest, compilePlan(changed).digest);
  }
});

test('published decision configurations are validated, normalized and included in the digest', () => {
  const draft = custom();
  const decision = {type:'model', provider:'decision-provider', model:'judge'};
  const baseline = compilePlan(draft);
  const native = compilePlan({...draft, decision});
  assert.equal(native.decision.simpleThreshold, 0.8);
  assert.notEqual(native.digest, baseline.digest);
  assert.equal(native.digest, compilePlan({...draft, decision:{...decision, simpleThreshold:0.8, timeoutMs:5000}}).digest);
  assert.notEqual(native.digest, compilePlan({...draft, decision:{...decision, simpleThreshold:.81}}).digest);
  assert.throws(()=>compilePlan({...draft, decision:{...decision, provider:'dsh-router'}}));
  decision.model = 'different';
  assert.equal(native.decision.model,'judge');
});

test('branch path isolates same-branch fallback, exact Primary routing and single-group normalization', () => {
  const plan = compilePlan(custom());
  assert.deepEqual([...selectedCandidateIds(plan, 'regular', 'review')], ['r', 'p']);
  assert.deepEqual([...selectedCandidateIds(plan, 'primary', 'review')], ['p']);
  assert.deepEqual([...selectedCandidateIds(plan, 'primary', 'write')], ['s']);
  const regular = run(plan, {context:{category:'review'}});
  assert.deepEqual(paths(regular), ['regular/r','primary/p']);
  assert.deepEqual(paths(run(plan,{context:{category:'review'},group:'primary'})), ['primary/p']);
  const single = run(plan,{context:{category:'write'},group:'primary'});
  assert.equal(single.group, 'regular');
  assert.deepEqual(paths(single), ['regular/s']);
  assert.equal(run(plan,{context:{category:'unpublished'},group:'primary'}).category, 'review');
  assert.deepEqual(paths(run(plan,{group:'primary',facts:{p:{available:false}}})), []);
});

test('free-first uses explicit free eligibility and a separately ordered optional fallback group', () => {
  const raw = {mode:'free_first', candidates:[model('free',{free:true}), model('paid'), model('other',{free:true})], free:['free']};
  assert.deepEqual(paths(run(compilePlan(raw),{group:'free'})), ['free/free']);
  const plan = compilePlan({...raw, primary:['paid','free']});
  const ordered = run(plan);
  assert.deepEqual(paths(ordered), ['free/free','primary/paid']);
  assert.deepEqual(ordered.exclusions, [{id:'free',reason:'duplicate_candidate'}]);
  assert.deepEqual(paths(run(plan,{facts:{free:{available:false}}})), ['primary/paid']);
  assert.deepEqual(ids(run(plan,{req:{budgetMicros:0}})), []);
  assert.deepEqual(ids(run(plan,{req:{budgetMicros:0},facts:{free:{quoteMicros:0}}})), ['free']);
  assert.throws(() => compilePlan({...raw, free:['paid']}), /free: true/);
});

test('quality-first sorts within each group using quality, known quoted cost and publication order', () => {
  const plan = compilePlan({mode:'smart_saving', candidates:[model('unknown'), model('low',{quality:20,quoteMicros:0}),
    model('u',{quality:95}), model('a',{quality:95,quoteMicros:10}), model('b',{quality:95,quoteMicros:10}),
    model('higher',{quality:100,quoteMicros:1})], regular:['low','u','b','a','unknown'], primary:['higher'], ranking:{strategy:'quality_first'}});
  const ledger = run(plan);
  assert.deepEqual(paths(ledger), ['regular/b','regular/a','regular/u','regular/low','primary/higher']);
  assert.deepEqual(ledger.positions.map(p=>p.costMicros), ['10','10',null,'0','1']);
  assert.deepEqual(ledger.positions[2].reasonCodes, ['quality_first','cost_unknown']);
  assert.deepEqual(ledger.exclusions, [{id:'unknown',reason:'quality_unknown'}]);
  assert.doesNotThrow(() => JSON.stringify(ledger));
});

test('cheapest with guard admits an exact decimal floor, excludes low/unknown ratings and sorts known prices first', () => {
  const plan = compilePlan(fixed([model('anchor',{quality:.4}), model('floor',{quality:.3,quoteMicros:1}),
    model('under',{quality:.29999999,quoteMicros:0}),model('unknown',{quoteMicros:0}), model('peer',{quality:.35,quoteMicros:1})],
    {ranking:{strategy:'cheapest_with_rating_guard',anchor:'anchor',maxQualityGap:.1,cacheAffinity:true}}));
  const valid = run(plan,{context:{preferredCandidateId:'under',preferredGroup:'regular'}});
  assert.deepEqual(ids(valid), ['peer','floor','anchor']);
  assert.deepEqual(valid.exclusions.map(x=>x.reason),['quality_guard_excluded','quality_unknown']);
  assert.equal(valid.ranking.affinityApplied, false);
  const missing = compilePlan(fixed([model('anchor'),model('peer',{quality:100})],{ranking:{strategy:'cheapest_with_rating_guard',anchor:'anchor'}}));
  assert.deepEqual(run(missing).exclusions.map(x=>x.reason), ['quality_anchor_unavailable','quality_anchor_unavailable']);
});

test('computed quote ranking preserves one-microunit differences above Number.MAX_SAFE_INTEGER', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const raw = fixed([model('higher',{quality:100,inputPriceMicrosPerMillion:max,outputPriceMicrosPerMillion:1000000}),
    model('lower',{quality:100,inputPriceMicrosPerMillion:max,outputPriceMicrosPerMillion:0})],
    {ranking:{strategy:'cheapest_with_rating_guard',anchor:'higher'}});
  const ledger = run(compilePlan(raw),{req:{inputTokens:2000000,outputTokens:1}});
  assert.deepEqual(ids(ledger), ['lower','higher']);
  assert.deepEqual(ledger.positions.map(p=>p.costMicros),[String(2n*BigInt(max)),String(2n*BigInt(max)+1n)]);
});

test('cache affinity only reuses an eligible candidate in the selected group and category', () => {
  const raw = custom(); raw.branches[0].regular.push('s'); raw.ranking={strategy:'manual',cacheAffinity:true};
  const plan = compilePlan(raw);
  const ctx = { category:'review', preferredPlanDigest:plan.digest, preferredGroup:'regular',preferredCategory:'review',preferredCandidateId:'s' };
  const reused = run(plan,{context:ctx});
  assert.deepEqual(paths(reused), ['regular/s','regular/r','primary/p']);
  assert.deepEqual(reused.positions[0].reasonCodes,['manual','cache_affinity']);
  assert.equal(reused.ranking.affinityApplied,true);
  for(const delta of [{preferredGroup:'primary'},{preferredCandidateId:'p'},{preferredPlanDigest:'old'},{preferredCategory:'write'}]) {
    const ledger = run(plan,{context:{...ctx,...delta}});
    assert.deepEqual(paths(ledger), ['regular/r','regular/s','primary/p']);
    assert.equal(ledger.ranking.affinityApplied,false);
  }
  assert.equal(run(plan,{context:ctx,facts:{s:{available:false}}}).ranking.affinityApplied,false);
  assert.throws(() => reused.positions[0].reasonCodes.pop(),TypeError);
});

test('affinity breaks exact ties without overriding a quality or price advantage', () => {
  const context = { preferredCandidateId: 'prior', preferredGroup: 'regular' };
  for (const ranking of [{ strategy: 'quality_first' }, { strategy: 'cheapest_with_rating_guard', anchor: 'best', maxQualityGap: 55 }]) {
    const best = model('best', { quality: 95, quoteMicros: 1 });
    for (const [quality, quoteMicros, preferred] of [[40, 1, false], [95, 2, false], [95, undefined, false], [95, 1, true]]) {
      const plan = compilePlan(fixed([best, model('prior', { quality, quoteMicros })], { ranking: { ...ranking, cacheAffinity: true } }));
      const result = run(plan, { context });
      assert.equal(ids(result)[0], preferred ? 'prior' : 'best');
      assert.equal(result.ranking.affinityApplied, preferred);
    }
  }
});

test('published branch identifiers meet the HiRoute v1 category contract', () => {
  const base = custom();
  const withId = id => ({...base, branches: [base.branches[0], {...base.branches[1], id}]});
  assert.throws(() => compilePlan({...base, branches: [base.branches[0]]}), /2 to 16/);
  assert.throws(() => compilePlan(withId('smart_saving')), /branch.id/);
  assert.throws(() => compilePlan(withId('字'.repeat(129))), /128 Unicode/);
  assert.throws(() => compilePlan(withId('\ud800')), /128 Unicode/);
  const id = '📚'.repeat(128);
  assert.equal(compilePlan(withId(id)).branches[1].id, id);
});

test('smart-saving decisions reuse a successful eligible candidate in their canonical scope', async () => {
  const raw = { mode:'smart_saving', candidates:[model('a'), model('b'), model('p')], regular:['a','b'], primary:['p'],
    ranking:{strategy:'manual',cacheAffinity:true} };
  const plan = compilePlan(raw);
  const decision = await require('../router/decision.cjs').decide(plan,{text:'你好'});
  assert.equal(decision.category, 'smart_saving');
  const ledger = run(plan, {group:decision.group, context:{category:decision.category, preferredCandidateId:'b',
    preferredGroup:decision.group, preferredCategory:decision.category, preferredPlanDigest:decision.digest}});
  assert.equal(ledger.category, decision.category);
  assert.equal(ledger.ranking.affinityApplied, true);
  assert.deepEqual(paths(ledger), ['regular/b','regular/a','primary/p']);
});

test('missing benchmark evidence falls back only to eligible primary bindings in published order', () => {
  const taskProfile = { source: 'model', domains: [
    { id: 'long_document', weight: 1, essential: true, tier: 'hard', requiredCapability: 70 },
    { id: 'knowledge', weight: 1, essential: true, tier: 'hard', requiredCapability: 70 },
  ] };
  const candidates = ['r', 'shared', 'p'].map(id => model(id));
  const plan = compilePlan({ mode: 'smart_saving', candidates, regular: ['r', 'shared'],
    primary: ['p', 'shared'], ranking: { strategy: 'domain_balanced' } });
  const context = { taskProfile, taskProfileVerified: true };
  const ledger = run(plan, { context });
  assert.deepEqual(paths(ledger), ['primary/p', 'primary/shared']);
  for (const position of ledger.positions) {
    assert.ok(position.reasonCodes.includes('benchmark_primary_fallback'));
    assert.equal(position.capabilityScore, undefined);
    assert.equal(position.benchmarkEvidence, undefined);
  }
  assert.equal(ledger.ranking.taskProfile.domains[0].requiredCapability, 70);
  assert.deepEqual(paths(run(plan, { context: { ...context, restrictPrimary: true } })), paths(ledger));
  for (const [req, facts, reason] of [
    [{}, { p: { available: false } }, 'route_unavailable'],
    [{ tools: true }, { p: { tools: false } }, 'tools_unsupported'],
    [{ contextTokens: 20 }, { p: { contextWindow: 10 }, shared: { contextWindow: 100 } }, 'context_exceeded'],
    [{ budgetMicros: 1 }, { p: { quoteMicros: 2 }, shared: { quoteMicros: 0 } }, 'budget_exceeded'],
  ]) {
    const result = run(plan, { context, req, facts });
    assert.deepEqual(paths(result), ['primary/shared']);
    assert.ok(result.exclusions.some(row => row.id === 'p' && row.reason === reason));
  }
  for (const ranking of [
    { qualityFloors: [{ id: 'aa-lcr-v1.1', score: 60 }] },
    { benchmarkThresholds: [{ id: 'aa-lcr-v1.1', routine: 20, standard: 50, hard: 70 }] },
  ]) {
    const strict = compilePlan({ ...plan, ranking: { ...plan.ranking, ...ranking } });
    assert.deepEqual(ids(run(strict, { context })), []);
  }
});

test('benchmark fallback stays in the selected branch, retains variants and never replaces scored routes', () => {
  const taskProfile = { source: 'model', domains: [
    { id: 'instruction', weight: 1, essential: true, tier: 'standard', requiredCapability: 50 },
  ] };
  const context = { category: 'review', taskProfile, taskProfileVerified: true };
  const raw = { ...custom(), ranking: { strategy: 'domain_balanced' } };
  const plan = compilePlan(raw);
  const variant = { ...model('p-low'), reasoningEffort: 'low' };
  const facts = { p: { variants: [{ candidate: variant, facts: { available: true } }] } };
  const fallback = run(plan, { context, facts });
  assert.deepEqual(paths(fallback), ['primary/p', 'primary/p-low']);
  assert.ok(fallback.positions.every(p => !p.reasonCodes.includes('task_profile_compares_both_groups')));
  assert.deepEqual(ids(run(plan, { context: { ...context, category: 'write' } })), []);
  const scored = compilePlan({ ...raw, candidates: raw.candidates.map(c =>
    c.id === 'r' ? { ...c, benchmarks: [{ id: 'ifbench', score: 80 }] } : c) });
  const ranked = run(scored, { context, facts });
  assert.deepEqual(ids(ranked), ['r']);
  assert.ok(!ranked.positions[0].reasonCodes.includes('benchmark_primary_fallback'));
  const fixedPlan = compilePlan(fixed([model('p')], { ranking: raw.ranking }));
  assert.deepEqual(ids(run(fixedPlan, { context })), []);
  const freePlan = compilePlan({ mode: 'free_first', candidates: [model('r', { free: true }), model('p')],
    free: ['r'], primary: ['p'], ranking: raw.ranking });
  assert.deepEqual(ids(run(freePlan, { context })), []);
});

test('missing evidence cannot hide a known essential-domain failure regardless of domain order', () => {
  const candidates = ['r', 'p'].map(id => model(id, { benchmarks: [{ id: 'ifbench', score: 10 }] }));
  const plan = compilePlan({ mode: 'smart_saving', candidates, regular: ['r'], primary: ['p'],
    ranking: { strategy: 'domain_balanced' } });
  const domains = [
    { id: 'long_document', weight: 1, essential: true, tier: 'hard', requiredCapability: 70 },
    { id: 'instruction', weight: 1, essential: true, tier: 'standard', requiredCapability: 50 },
  ];
  for (const ordered of [domains, domains.slice().reverse()]) {
    const ledger = run(plan, { context: { taskProfileVerified: true, taskProfile: { source: 'model', domains: ordered } } });
    assert.deepEqual(ids(ledger), []);
    assert.ok(ledger.exclusions.every(row => row.reason === 'benchmark_quality_below_floor'));
  }
});

test('a known raw failure below the scoring scale is not missing primary evidence', () => {
  const id = 'ifbench';
  const taskProfile = { source: 'model', domains: [{ id: 'instruction', tier: 'standard', weight: 1,
    essential: true, benchmarkMinimums: [{ id, score: 70 }] }] };
  for (const regularScore of [50, 30]) {
    const plan = compilePlan({ mode: 'smart_saving', regular: ['r'], primary: ['p'],
      candidates: [model('r', { benchmarks: [{ id, score: regularScore }] }), model('p', { benchmarks: [{ id, score: 20 }] })],
      ranking: { strategy: 'domain_balanced', benchmarkScales: [{ id, minScore: 40, maxScore: 100 }] } });
    const ledger = run(plan, { context: { taskProfile, taskProfileVerified: true } });
    assert.deepEqual(ids(ledger), []);
    assert.deepEqual(ledger.exclusions.map(row => row.reason), ['benchmark_quality_below_floor', 'benchmark_quality_below_floor']);
  }
});

test('heuristic benchmark ranking uses available scores without setting an implicit minimum', () => {
  const id = 'frontiercode-aa-2.0';
  const plan = compilePlan(fixed([model('best', { benchmarks: [{ id, score: 49.1 }] }),
    model('low', { benchmarks: [{ id, score: 26 }] })], { ranking: { strategy: 'domain_balanced' } }));
  const result = run(plan, { context: { domain: 'coding' } });
  assert.deepEqual(ids(result), ['best', 'low']);
  assert.equal(result.positions[0].benchmarkEvidence[0].threshold, undefined);
});

test('model capability maps through a configured fixed scale and respects a published hard floor', () => {
  const id = 'aa-briefcase-v1.1';
  const entries = [model('strong', { benchmarks: [{ id, score: 1400 }] }), model('under', { benchmarks: [{ id, score: 1250 }] })];
  const taskProfile = { source: 'model', domains: [{ id: 'professional', weight: 1, essential: true,
    tier: 'standard', requiredCapability: 30 }] };
  const policy = { strategy: 'domain_balanced', benchmarkScales: [{ id, minScore: 1000, maxScore: 2000 }] };
  const context = { taskProfile, taskProfileVerified: true };
  const rank = ranking => run(compilePlan(fixed(entries, { ranking })), { context });
  const result = rank(policy);
  assert.deepEqual(ids(result), ['strong']);
  assert.equal(result.positions[0].benchmarkEvidence[0].threshold, 1300);
  assert.equal(result.positions[0].benchmarkEvidence[0].thresholdSource, 'model');
  const floor = rank({ ...policy, qualityFloors: [{ id, score: 1350 }] });
  assert.equal(floor.positions[0].benchmarkEvidence[0].threshold, 1350);
  assert.equal(floor.positions[0].benchmarkEvidence[0].thresholdSource, 'quality-floor');
  const legacy = rank({ strategy: 'domain_balanced', qualityFloors: [{ id, score: 1350 }] });
  assert.deepEqual(ids(legacy), ['strong']);
  assert.equal(legacy.positions[0].benchmarkEvidence[0].threshold, 1350);
  assert.equal(legacy.positions[0].benchmarkEvidence[0].thresholdSource, 'quality-floor');
  assert.deepEqual(ids(rank({ strategy: 'domain_balanced' })), []);
});

test('raw signed and Elo minimums use their own units and retain signed scores', () => {
  const candidates = [
    model('weak', { benchmarks: [{ id: 'aa-omniscience-v1.1', score: -8 }, { id: 'gdpval-aa-v2.1', score: 1550 }] }),
    model('strong', { benchmarks: [{ id: 'aa-omniscience-v1.1', score: -2 }, { id: 'gdpval-aa-v2.1', score: 1610 }] }),
  ];
  const plan = compilePlan(fixed(candidates, { ranking: { strategy: 'domain_balanced' } }));
  const taskProfile = { source: 'model', domains: [
    { id: 'knowledge', weight: 1, essential: true, tier: 'routine', benchmarkMinimums: [{ id: 'aa-omniscience-v1.1', score: -5 }] },
    { id: 'professional', weight: 1, essential: true, tier: 'standard', benchmarkMinimums: [{ id: 'gdpval-aa-v2.1', score: 1600 }] },
  ] };
  const ledger = run(plan, { context: { taskProfile, taskProfileVerified: true } });
  assert.deepEqual(ids(ledger), ['strong']);
  assert.deepEqual(ledger.positions[0].benchmarkEvidence.map(({ benchmarkId, score, threshold, thresholdSource }) =>
    [benchmarkId, score, threshold, thresholdSource]), [
    ['aa-omniscience-v1.1', -2, -5, 'model-benchmark'], ['gdpval-aa-v2.1', 1610, 1600, 'model-benchmark'],
  ]);
});

test('benchmark routing applies a difficulty floor across essential domains before speed and price', () => {
  const id = 'frontiercode-aa-2.0';
  const entry = (candidate, coding, math, taskSeconds, taskCostMicros) => model(candidate, {
    benchmarks: [{ id, score: coding, taskSeconds, taskCostMicros, timingMetric: 'aa-benchmark-estimated' },
      { id: 'aime-2025', score: math }],
  });
  const raw = fixed([entry('weak', 98, 70, 1, 0), entry('reference', 95, 91, 120, 10), entry('quick', 88, 84, 30, 500)], {
    ranking: { strategy: 'domain_balanced', benchmarkThresholds: [
      { id, routine: 55, standard: 80, hard: 90 },
      { id: 'aime-2025', routine: 72, standard: 80, hard: 90 },
    ] },
  });
  const taskProfile = { domains: [
    { id: 'coding', weight: 60, essential: true, tier: 'standard' },
    { id: 'math', weight: 40, essential: true, tier: 'routine' },
  ] };
  const plan = compilePlan(raw);
  const regularRoute = run(plan, { context: { taskProfile } });
  assert.deepEqual(ids(regularRoute), ['quick', 'reference']);
  assert.deepEqual(regularRoute.exclusions, [{ id: 'weak', reason: 'benchmark_quality_below_floor' }]);
  assert.equal(regularRoute.positions[0].estimatedTaskSeconds, 30);
  assert.equal(regularRoute.positions[0].estimatedTaskCostMicros, '500');
  assert.deepEqual(regularRoute.positions[0].benchmarkEvidence.map(({ tier, threshold, thresholdSource }) => ({ tier, threshold, thresholdSource })), [
    { tier: 'standard', threshold: 80, thresholdSource: 'configured' },
    { tier: 'routine', threshold: 72, thresholdSource: 'configured' },
  ]);
  const expertRoute = run(plan, { context: { taskProfile: { difficulty: 1, domains: [
    { id: 'coding', weight: 60, essential: true }, { id: 'math', weight: 40, essential: true },
  ] } } });
  assert.deepEqual(ids(expertRoute), ['reference']);
  assert.ok(expertRoute.positions[0].benchmarkEvidence.every(item => item.tier === 'hard' && item.threshold === 90));
});

test('the same candidate can pass or fail as the weight of a supporting domain changes', () => {
  const make = (id, code, math, taskSeconds) => model(id, { benchmarks: [
    { id: 'frontiercode-aa-2.0', score: code, taskSeconds, timingMetric: 'aa-benchmark-estimated' },
    { id: 'aime-2025', score: math },
  ] });
  const plan = compilePlan(fixed([make('fast', 95, 65, 10), make('balanced', 85, 85, 15)], {
    ranking: { strategy: 'domain_balanced', benchmarkThresholds: [
      { id: 'frontiercode-aa-2.0', routine: 60, standard: 80, hard: 90 },
      { id: 'aime-2025', routine: 60, standard: 80, hard: 90 },
    ] },
  }));
  const runWithWeights = (coding, math) => run(plan, { context: { taskProfile: { difficulty: 0.7, domains: [
    { id: 'coding', weight: coding, essential: true }, { id: 'math', weight: math, essential: false },
  ] } } });
  assert.equal(ids(runWithWeights(80, 20))[0], 'fast');
  const mathHeavy = runWithWeights(30, 70);
  assert.deepEqual(ids(mathHeavy), ['balanced']);
  assert.deepEqual(mathHeavy.exclusions, [{ id: 'fast', reason: 'benchmark_quality_below_overall' }]);
});

test('benchmark routing uses default or overridden token prices to break a time tie', () => {
  const id = 'frontiercode-aa-2.0';
  const timing = { id, score: 90, taskSeconds: 10, timingMetric: 'aa-benchmark-estimated', inputTokensPerTask: 100, outputTokensPerTask: 100 };
  const rates = { defaultInputPriceMicrosPerMillion: 200_000, defaultOutputPriceMicrosPerMillion: 100_000 };
  const plan = compilePlan(fixed([
    model('baseline', { ...rates, benchmarks: [timing] }),
    model('override', { ...rates, inputPriceMicrosPerMillion: 0, benchmarks: [timing] }),
  ], { ranking: { strategy: 'domain_balanced' } }));
  const ledger = run(plan, { context: { domain: 'coding' } });
  assert.deepEqual(ids(ledger), ['override', 'baseline']);
  assert.deepEqual(ledger.positions.map(p => p.estimatedTaskCostMicros), ['10', '30']);
});

test('AA domain task cost outranks a cheaper request quote even when timing uses the index', () => {
  const domain = 'frontiercode-aa-2.0', index = 'intelligence-index-v5.0.2';
  const candidate = (name, taskCostMicros, quoteMicros) => model(name, { quoteMicros, benchmarks: [
    { id: domain, score: 80, taskCostMicros },
    { id: index, score: 40, taskSeconds: 10, timingMetric: 'aa-index-estimated' },
  ] });
  const plan = compilePlan(fixed([candidate('cheap-request', 400, 30), candidate('cheap-task', 200, 300)], {
    ranking: { strategy: 'domain_balanced' }, providerPriceMultipliers: [{ provider: 'host', multiplier: 1.5 }],
  }));
  const context = { domain: 'coding' };
  const ledger = run(plan, { context });
  assert.deepEqual(ids(ledger), ['cheap-task', 'cheap-request']);
  assert.deepEqual(ledger.positions.map(p => [p.costSource, p.costBenchmarkId, p.estimatedTaskCostMicros, p.costMicros]), [
    ['benchmark', domain, '300', '450'], ['benchmark', domain, '600', '45'],
  ]);
  assert.equal(ledger.positions[0].timingBenchmarkId, index);
  assert.deepEqual(ids(run(plan, { context, req: { budgetMicros: 300 } })), ['cheap-request']);
});

test('AA cost uses a common index edition before reference rates, never mixes editions', () => {
  const domain = 'frontiercode-aa-2.0';
  const candidate = (name, version, taskCostMicros, domainCost) => model(name, {
    benchmarks: [{ id: domain, score: 80, ...(domainCost && { taskCostMicros: domainCost }) },
      { id: `intelligence-index-v${version}`, score: 40, taskCostMicros }],
  });
  const planOf = version => compilePlan(fixed([
    { ...candidate('cheapTokens', '5.0.2', 900, 50), defaultInputPriceMicrosPerMillion: 100_000, defaultOutputPriceMicrosPerMillion: 100_000 },
    { ...candidate('cheapTask', version, 100), defaultInputPriceMicrosPerMillion: 200_000, defaultOutputPriceMicrosPerMillion: 200_000 },
  ], { ranking: { strategy: 'domain_balanced' } }));
  const context = { domain: 'coding' };
  const shared = run(planOf('5.0.2'), { context });
  assert.deepEqual(ids(shared), ['cheapTask', 'cheapTokens']);
  assert.equal(shared.positions[0].costBenchmarkId, 'intelligence-index-v5.0.2');
  assert.equal(shared.positions[0].timingBenchmarkId, undefined);
  const mixed = run(planOf('5.0'), { context });
  assert.deepEqual(ids(mixed), ['cheapTokens', 'cheapTask']);
  assert.equal(mixed.positions[0].costSource, 'reference');
  assert.equal(mixed.positions[0].costBenchmarkId, undefined);
});

test('provider price multipliers scale request and per-task cost estimates', () => {
  const id = 'frontiercode-aa-2.0';
  const timing = { id, score: 90, taskSeconds: 10, timingMetric: 'aa-benchmark-estimated', inputTokensPerTask: 100, outputTokensPerTask: 100 };
  const plan = compilePlan(fixed([model('a', { defaultInputPriceMicrosPerMillion: 200_000, defaultOutputPriceMicrosPerMillion: 100_000, benchmarks: [timing] }),
    model('b', { defaultInputPriceMicrosPerMillion: 200_000, defaultOutputPriceMicrosPerMillion: 100_000, benchmarks: [timing] })], {
    ranking: { strategy: 'domain_balanced' }, providerPriceMultipliers: [{ provider: 'host', multiplier: 1.5 }],
  }));
  const ledger = run(plan, { context: { domain: 'coding' } });
  assert.deepEqual(ledger.positions.map(p => p.estimatedTaskCostMicros), ['45', '45']);
  assert.deepEqual(plan.providerPriceMultipliers, [{ provider: 'host', multiplier: 1.5 }]);
});

test('benchmark routing skips timing when admitted candidates have different timing methods', () => {
  const id = 'frontiercode-aa-2.0';
  const plan = compilePlan(fixed([
    model('fast', { outputTokensPerSecond: 900, benchmarks: [{ id, score: 99, taskSeconds: 1, timingMetric: 'aa-benchmark-wall-clock' }] }),
    model('strong', { outputTokensPerSecond: 20, benchmarks: [{ id, score: 100, taskSeconds: 200, timingMetric: 'aa-benchmark-estimated' }] }),
  ], { ranking: { strategy: 'domain_balanced', benchmarkThresholds: [{ id, routine: 80, standard: 90, hard: 95 }] } }));
  const ledger = run(plan, { context: { domain: 'coding' } });
  assert.deepEqual(ids(ledger), ['strong', 'fast']);
  assert.ok(ledger.positions[0].reasonCodes.includes('task_time_not_comparable'));
});

test('benchmark timing falls back to one shared index edition', () => {
  const id = 'frontiercode-aa-2.0';
  const candidate = (name, indexVersion, taskSeconds) => model(name, { benchmarks: [
    { id, score: 49.1 },
    { id: `intelligence-index-v${indexVersion}`, score: 40, taskSeconds, timingMetric: 'aa-index-estimated' },
  ] });
  const planOf = version => compilePlan(fixed([candidate('slow', '5.0', 60), candidate('fast', version, 15)], {
    ranking: { strategy: 'domain_balanced' },
  }));
  const context = { domain: 'coding' };
  const compare = run(planOf('5.0'), { context });
  assert.deepEqual(ids(compare), ['fast', 'slow']);
  assert.equal(compare.positions[0].timingBenchmarkId, 'intelligence-index-v5.0');
  const mixed = run(planOf('5.0.2'), { context });
  assert.deepEqual(ids(mixed), ['slow', 'fast']);
  assert.ok(mixed.positions[0].reasonCodes.includes('task_time_not_comparable'));
});

test('publication rejects invalid advanced fields and references', () => {
  const base = custom();
  for (const fields of [{defaultBranch:'other'},{branches:[]},{branches:Array(17).fill(base.branches[0])},
    {branches:[base.branches[0],base.branches[0]]},{branches:[{...base.branches[0],description:''}]},
    {branches:[{...base.branches[0],regular:[]}]},{branches:[{...base.branches[0],primary:['missing']}]},
    {ranking:{strategy:'unknown'}},{ranking:{strategy:'quality_first',cacheAffinity:'yes'}},
    {ranking:{strategy:'cheapest_with_rating_guard',anchor:'missing'}},
    {ranking:{strategy:'cheapest_with_rating_guard',anchor:'s',maxQualityGap:-1}},
    {ranking:{strategy:'manual',anchor:'s'}}]) assert.throws(()=>compilePlan({...base,...fields}),TypeError);
  const required = { id: 'frontiercode-aa-2.0', routine: 15, standard: 25, hard: 40 };
  for (const benchmarkThresholds of [[required, required], [{ ...required, hard: 20 }], [{ ...required, routine: Infinity }]]) {
    assert.throws(() => compilePlan(fixed([model('x')], { ranking: {strategy:'domain_balanced',benchmarkThresholds} })), /benchmarkThresholds/);
  }
  for(const q of [-1,101,NaN,'80']) assert.throws(()=>compilePlan(fixed([model('x',{quality:q})])),TypeError);
  assert.throws(()=>compilePlan(fixed([model('x',{free:1})])),TypeError);
  assert.throws(() => compilePlan(fixed([model('x')], { providerPriceMultipliers: [{ provider: 'host', multiplier: 1.0000001 }] })), /at most 6 decimal places/);
});
