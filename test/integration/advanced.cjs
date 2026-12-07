'use strict';

const assert = require('node:assert/strict');

const provider = 'acceptance-models';
const suites = ['three-questions', 'free-first', 'guarded-price', 'quality-floor', 'http-extension'];
function candidate(id, model, quality, quoteMicros) {
  return { id, provider, model, quality, quoteMicros, tools: true, inputModalities: ['text'], contextWindow: 100000 };
}

function config(suite, endpoint) {
  const regular = candidate('r', 'regular', 85, 1);
  const primary = candidate('p', 'primary', 90, 10);
  const candidates = [regular, primary];
  if (suite === 'three-questions') {
    regular.quality = 95;
    return { plan: {
      mode: 'custom_branches', candidates, defaultBranch: 'review',
      branches: [
        { id: 'write', description: '编辑材料', regular: ['p', 'r'], primary: ['p'] },
        { id: 'review', description: '审阅材料', regular: ['p'] },
      ],
      ranking: { strategy: 'quality_first' },
      decision: { type: 'model', provider, model: 'judge' },
    } };
  }
  if (suite === 'http-extension') {
    return { plan: { mode: 'custom_branches', candidates, defaultBranch: 'review',
      branches: [
        { id: 'write', description: '写作', regular: ['r','p'] },
        { id: 'review', description: '审阅', regular: ['r'], primary: ['p'] },
      ], ranking: { strategy: 'manual', cacheAffinity: true }, decision: { type: 'extension', endpoint },
    } };
  }
  if (suite === 'free-first') {
    regular.free = true;
    primary.free = false;
    return { plan: { mode: 'free_first', candidates, free: ['r'], primary: ['p'] } };
  }
  if (suite === 'guarded-price' || suite === 'quality-floor') {
    return { plan: { mode: 'fixed_model', candidates, regular: ['p', 'r'], ranking: {
      strategy: 'cheapest_with_rating_guard', anchor: 'p', maxQualityGap: suite === 'guarded-price' ? 5 : 4,
    } } };
  }
  throw Error(`Unknown advanced suite: ${suite}`);
}

// These are upstream model answers. The production router alone evaluates thresholds,
// chooses a group, filters and ranks candidates, and owns the attempt/response stream.
const judgments = {
  'adv-seed': { category: 'write', pSimple: .9, competence: null, applicability: null },
  'adv-protect': { category: 'write', pSimple: .95, competence: .2, applicability: .95 },
  'adv-release': { category: 'write', pSimple: .92, competence: .2, applicability: .1 },
  'adv-review': { category: 'review', pSimple: .9, competence: .2, applicability: .95 },
  'adv-boundary': { category: 'write', pSimple: .75, competence: null, applicability: null },
};

async function scenarios({ suite, send, history }) {
  const check = async (id, prompt, expected) => {
    const model = expected.at(-1);
    const { events } = await send(id, prompt, expected, `ACCEPT_${model}_${id}`, { reason: 'completed' });
    const decisions = events.filter(r => r.event === 'judgment');
    assert.equal(decisions.length, suite === 'three-questions' ? 1 : 0, `${id}: number of decision model calls`);
    const expectedFields = ['history_partial', 'latest_user', 'preceding_stage', 'route', 'visible_conversation'];
    if (suite === 'http-extension') {
      const requests = events.filter(r => r.event === 'http-decision');
      assert.equal(requests.length, 1);
      assert.deepEqual(requests[0].fields, expectedFields);
      assert.deepEqual(requests[0].categories, ['write','review']);
      assert.equal(requests[0].latestUser, prompt);
      assert.equal(requests[0].method, 'POST');
    }
    if (decisions.length) {
      const d = decisions[0];
      assert.deepEqual(d.fields, expectedFields);
      assert.equal(d.toolCount, 0, 'decision call has no execution tools');
      assert.deepEqual(d.roles, ['user'], 'decision call receives only its bounded projection');
      assert.equal(d.latestUser, prompt, `${id}: current input`);
      assert.equal(d.predecessorComplete, id !== 'adv-seed', `${id}: actual preceding completed stage`);
      assert.ok(events.indexOf(d) < events.findIndex(r => r.event === 'call'), 'judgment precedes execution');
    }
  };
  if (suite === 'three-questions') {
    await check('adv-seed', '请整理这份表格。', ['regular']);
    await check('adv-protect', '结果仍包含停用账号，请继续生成同一份表格。', ['primary']);
    await check('adv-release', '换个独立任务，请写出新表的列名。', ['regular']);
    await check('adv-review', '请审阅已经写好的材料。', ['primary']);
    await check('adv-boundary', '请更新另外一份清单。', ['primary']);
  } else if (suite === 'http-extension') {
    await check('ext-relay', '生成第一份材料。', ['regular','primary']);
    await check('ext-reuse', '继续编写第二份材料。', ['primary']);
    await check('ext-select', '审阅这份材料。', ['regular']);
    await check('ext-fallback', '在扩展短暂离线时继续。', ['primary']);
  } else if (suite === 'free-first') {
    await check('free-ok', '免费模型可用。', ['regular']);
    await check('free-relay', '免费候选限流。', ['regular','primary']);
  } else if (suite === 'guarded-price') {
    await check('guarded-price', '在满足评分要求的候选中按价格选择。', ['regular']);
  } else if (suite === 'quality-floor') {
    await check('quality-floor', '仅允许评分差距在四分以内的候选。', ['primary']);
  }
  // The UI reads the production session sidecar. Check newest-first rows in
  // execution order so an earlier success cannot satisfy the wrong turn.
  const receipts = (await history()).reverse();
  const evidence = {
    'three-questions': [ [/quality_first/, /(?:Simple-task probability|简单任务概率)\s+0\.9/, /r \(regular\)/],
      [/low_competence/, /(?:Competence|胜任度)\s+0\.2/, /(?:Applicability|适用度)\s+0\.95/],
      [/simple_task/, /(?:Applicability|适用度)\s+0\.1/], [/single_group/, /review/], [/complex_task/, /(?:Simple-task probability|简单任务概率)\s+0\.75/] ],
    'http-extension': [ [/extension/, /RATE_LIMIT/], [/cache_affinity/, /extension/], [/extension/, /review/], [/fallback/, /decision_unavailable/, /review/] ],
    'free-first': [ [/free_first/, /r \(free\)/], [/free_first/, /RATE_LIMIT/, /p \(primary\)/] ],
    'guarded-price': [ [/cheapest_with_rating_guard/, /(?:Quality|质量评分): 85/, /(?:Quote \(microunits\)|报价（微单位）): 1/] ],
    'quality-floor': [ [/cheapest_with_rating_guard/, /(?:Quality|质量评分): 90/, /(?:Excluded candidates|已排除候选)\s+r —/] ],
  }[suite];
  assert.equal(receipts.length, evidence.length, `${suite}: receipt count`);
  evidence.forEach((parts, index) => {
    for (const part of parts) assert.match(receipts[index].details, part, `${suite} receipt ${index + 1}`);
  });
}

module.exports = { suites, config, judgments, scenarios };
