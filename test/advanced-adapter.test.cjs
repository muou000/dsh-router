'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createAdapter } = require('../router/adapter.cjs');
const { compilePlan } = require('../router/plan.cjs');
const finish = { type:'finish', reason:{kind:'stop'} };
const limited = {type:'finish',reason:{kind:'error',failure:{code:'RATE_LIMIT',message:'transport body'}}};
const data = (text) => ({type:'text-delta',index:0,text});
const candidate = id => ({id,provider:'fixtures',model:id,tools:true,inputModalities:['text'],contextWindow:100000});
const smart = (extra={})=>({mode:'smart_saving',regular:['r','backup'],primary:['p'],candidates:['r','backup','p'].map(candidate),decision:{type:'model',provider:'classifier',model:'judge'},...extra});
const answer = {pSimple:.9, competence:.15, applicability:.8};
function lab({plan=smart(), judge=()=>answer, execute=async function*(){yield data('visible');yield finish;},deadlineMs}={}) {
  let snapshot=compilePlan(plan); const handlers=new Map(), receipts=[], decisions=[], executions=[], sessions=new Map();
  const catalog=[],prepared=[];
  const llm={listModels: async provider=>{ catalog.push(provider);return provider==='classifier'? [{id:'judge',provider}] : snapshot.candidates.filter(c=>c.provider===provider).map(c=>({id:c.model,provider})); },
    prepareCall:async config=>{prepared.push(config.model);return {config, stream(opts){
      if(config.provider==='classifier') return (async function*(){
        assert.deepEqual(opts.tools,[]);assert.equal(opts.sessionId,undefined);
        const body=JSON.parse(opts.messages[0].content[0].text);decisions.push(body);
        yield data(JSON.stringify(await judge(body,opts.signal)));yield finish;
      })();
      executions.push(config.model);return execute(opts);
    }};}};
  const adapter=createAdapter({llm,on:(n,f)=>handlers.set(n,f)}, {getPlan:()=>snapshot,record:async(s,x)=>receipts.push({sessionId:s,...structuredClone(x)}),deadlineMs}, {LlmAdapter:class{},resolveRetryPolicy:c=>c});
  function session(id='s'){
    if(sessions.has(id))return sessions.get(id);
    const log=[], messages=[];let number=0,step=0;
    const host={id,eventAt:i=>log[i]};
    function emit(type,fields) {const event={type,seq:log.length,data:fields};log.push(event);handlers.get('session/event')(host,event);return event.seq;}
    function nextStep(){step++;emit('step/start',{turn:number,step});}
    function start(text='hello') {number++;step=0;const seq=emit('turn/start',{turn:number});nextStep();const user={id:`u${number}`,role:'user',source:{kind:'user'},content:[{type:'text',text}]};messages.push(user);emit('user/message',user);return seq;}
    function accepted({content=[{type:'text',text:'Host accepted distinct text'}],interrupted=false,model='auto',corruptTurn=false}={}) {
      const m={id:`a${number}-${step}`,role:'assistant',source:{kind:'model',provider:'dsh-router',model},content};messages.push(m);
      emit('assistant/message',{turn:number+(corruptTurn?1:0),step,message:m,interrupted});
    }
    function result(id='call') {const m={role:'tool',id:`t${number}-${step}`,source:{kind:'tool',callId:id},toolCallId:id,content:[{type:'text',text:'MUST OMIT tool output'}]};messages.push(m);emit('tool/result',{turn:number,step,message:m});}
    function done(reason='completed'){emit('step/end',{turn:number,step});emit('turn/end',{turn:number,reason:{kind:reason}});}
    const api={start,accepted,done,nextStep,result,emit,messages,dispose(){handlers.get('session/disposed')(host);},closeStep(){emit('step/end',{turn:number,step});},
      send(extra={}){return Array.fromAsync(adapter.stream({provider:'dsh-router',model:'auto',sessionId:id,messages, ...extra}));}};
    sessions.set(id,api);return api;
  }
  return {session,decisions,executions,receipts,catalog,prepared,setPlan:p=>{snapshot=compilePlan(p);}};
}

test('assessment binds a committed adjacent assistant message to its actual candidate and plan',async()=>{
  const env=lab(), s=env.session(); const first=s.start('old verified user'); await s.send();s.accepted();s.done();
  s.start('new verified user');await s.send();
  assert.deepEqual(env.executions,['r','p']);
  const [a,b]=env.receipts; assert.equal(a.decision.assessmentEligible,false);assert.equal(b.decision.targetTurn,first);
  assert.equal(b.decision.protection,true);assert.equal(b.actualGroup,'primary');
  assert.match(JSON.stringify(env.decisions[1]),/Host accepted distinct text/);
  assert.ok(!JSON.stringify(env.decisions[1]).includes('"visible"'));
  s.accepted();s.done();s.start();await s.send();
  assert.equal(env.decisions[2].history_partial,true);assert.equal(env.decisions[2].preceding_stage.complete,true);
  assert.doesNotMatch(JSON.stringify(env.receipts),/Host accepted distinct text|old verified user/);
});
for(const guard of ['unsettled transport','aborted turn','interrupted assistant','manual assistant','wrong turn','different plan','different session','surface clipped','manual interposed']) {
  test(`ineligible previous execution: ${guard}`,async()=>{
    const env=lab(), s=env.session();s.start();await s.send();
    if(guard!=='unsettled transport')s.accepted({interrupted:guard==='interrupted assistant',model:guard==='manual assistant'?'r':'auto',corruptTurn:guard==='wrong turn'});
    s.done(guard==='aborted turn'?'aborted':'completed');
    if(guard==='different plan')env.setPlan(smart({complexPhrases:['new publication']}));
    if(guard==='manual interposed'){s.start('manual task');s.accepted({model:'r'});s.done();}
    if(guard==='surface clipped')s.messages.splice(1,1);
    const next=guard==='different session'?env.session('another'):s;
    next.start();await next.send();const r=env.receipts.at(-1);
    assert.equal(env.decisions.at(-1).preceding_stage,null);assert.equal(r.decision.assessmentEligible,false);
    assert.equal(r.decision.protection,false);assert.equal(r.actualCandidate,'r');
  });
}

test('disposing a session clears both active and completed turn evidence for that ID', async () => {
  const env = lab(), active = env.session('active'), completed = env.session('completed');
  active.start();
  completed.start(); await completed.send(); completed.accepted(); completed.done();
  completed.dispose(); active.dispose();
  await active.send();
  assert.equal(env.receipts.at(-1).turn, null);
  assert.equal(env.receipts.at(-1).step, null);
  completed.start(); await completed.send();
  assert.equal(env.decisions.at(-1).preceding_stage, null);
  assert.equal(env.receipts.at(-1).decision.protection, false);
});

test('accepted tool continuation inherits group and prefers the previously successful fallback binding',async()=>{
  const env=lab({plan:smart({ranking:{strategy:'manual',cacheAffinity:true}}),execute:async function*(opts){if(opts.model==='r')yield limited;else yield finish;}}),s=env.session();
  s.start();await s.send();s.accepted({content:[{type:'tool-call',id:'call',name:'lookup',arguments:'SECRET ARGUMENT'}]});s.result();s.closeStep();s.nextStep();await s.send();
  assert.deepEqual(env.executions,['r','backup','backup']);assert.equal(env.decisions.length,1);
  assert.equal(env.receipts[1].decision.inherited,true);assert.equal(env.receipts[1].ranking.affinityApplied,true);
  s.accepted();s.done();s.start();await s.send();
  assert.equal(env.decisions[1].preceding_stage.group,'regular');assert.match(JSON.stringify(env.decisions[1]),/lookup/);
  assert.doesNotMatch(JSON.stringify(env.decisions[1]),/SECRET ARGUMENT|MUST OMIT/);
});

test('a change of actual candidate between accepted steps makes the stage ambiguous',async()=>{
  let count=0;
  const env=lab({execute:async function*(opts){if(++count===2 && opts.model==='r')yield limited;else yield finish;}}),s=env.session();
  s.start();await s.send();s.accepted({content:[{type:'tool-call',id:'call',name:'lookup',arguments:'{}'}]});s.result();s.closeStep();s.nextStep();await s.send();s.accepted();s.done();
  s.start();await s.send();assert.equal(env.decisions[1].preceding_stage,null);assert.equal(env.receipts.at(-1).decision.assessmentEligible,false);
});

test('unknown current input and auxiliary calls do not dispatch a classifier',async()=>{
  const env=lab(),s=env.session();s.start();await s.send({purpose:'session-title'});assert.equal(env.decisions.length,0);
  await s.send({messages:[{role:'user',id:'synthetic',source:{kind:'runtime-context'},content:[{type:'text',text:'private injected instruction'}]}]});
  assert.equal(env.decisions.length,0);assert.equal(env.receipts.at(-1).decision.fallback,true);
});

test('decision failure applies local fallback; parent cancellation does not start execution',async()=>{
  const willAbort = new AbortController(); const env=lab({judge:()=>{willAbort.abort();throw Error('PRIVATE');}}),s=env.session();s.start();await s.send({signal:willAbort.signal});
  assert.equal(env.receipts[0].status,'cancelled');assert.deepEqual(env.executions,[]);
  const fail=lab({judge:()=>{throw Error('PRIVATE');}}), f=fail.session();f.start();await f.send();assert.equal(fail.receipts[0].decision.fallback,true);assert.equal(fail.executions[0],'r');assert.doesNotMatch(JSON.stringify(fail.receipts),/PRIVATE/);
});

test('custom category change isolates history and limits discovery to the selected route path',async()=>{
  let category='write', p=.9;
  const env=lab({plan:smart({mode:'custom_branches', defaultBranch:'review', branches:[
    {id:'write',description:'writing',regular:['r'],primary:['p']},
    {id:'review',description:'review',regular:['backup'],primary:['p']},
  ], candidates:['r','backup','p'].map(id=>({...candidate(id),provider:id+'-binding'}))}), judge:()=>({...answer,pSimple:p,category})}),s=env.session();
  s.start();await s.send();s.accepted();s.done();assert.deepEqual(env.executions,['r']);
  assert.ok(!env.catalog.includes('backup-binding'));
  env.prepared.length=0;env.catalog.length=0;category='review';s.start();await s.send();s.accepted();s.done();
  const second=env.receipts[1];assert.equal(second.actualCandidate,'backup');assert.equal(second.decision.assessmentEligible,false);assert.equal(second.decision.category,'review');
  assert.deepEqual(env.prepared.sort(),['backup','judge','p']);assert.ok(!env.catalog.includes('r-binding'));
  env.prepared.length=0;env.catalog.length=0;p=.3;s.start();await s.send();assert.deepEqual(env.prepared,['judge','p']);assert.deepEqual(env.catalog,['classifier','p-binding']);
});

test('Auto uses the model’s minimum score for a greeting regardless of the eligible candidate pool', async () => {
  const scored = (id, score, taskSeconds) => ({ ...candidate(id), benchmarks: [
    { id: 'intelligence-index-v5.0.2', score, taskSeconds, timingMetric: 'aa-index-estimated' },
  ] });
  const candidates = [scored('hydrogen', 50.99, 10), scored('neon', 59.82, 20), scored('carbon', 60.13, 30)];
  const published = (extra = []) => smart({ candidates: [...candidates, ...extra], regular: ['hydrogen'],
    primary: ['neon', 'carbon', ...extra.map(c => c.id)], ranking: { strategy: 'domain_balanced' } });
  let requiredCapability = 10;
  const env = lab({ plan: published(), judge: body => {
    assert.ok(body.task_profile_domains.includes('general'));
    return { pSimple: 1, domains: [{ id: 'general', weight: 1, essential: true, tier: 'routine', requiredCapability }] };
  } });
  const session = env.session();
  for (const extra of [[], [scored('stronger', 80, 40)]]) {
    env.setPlan(published(extra));
    session.start('你好');
    await session.send();
    const receipt = env.receipts.at(-1);
    assert.equal(receipt.actualCandidate, 'hydrogen');
    assert.equal(receipt.ranking.taskProfile.domains[0].requiredCapability, 10);
    const [evidence] = receipt.ranking.positions[0].benchmarkEvidence;
    assert.equal(evidence.threshold, 10);
    assert.equal(evidence.thresholdSource, 'model');
    session.accepted();
    session.done();
  }
  requiredCapability = 60;
  session.start('用明确假设比较这两种方案');
  await session.send();
  const receipt = env.receipts.at(-1);
  assert.equal(receipt.actualCandidate, 'carbon');
  assert.equal(receipt.ranking.positions[0].benchmarkEvidence[0].threshold, 60);
  assert.ok(receipt.exclusions.some(row => row.id === 'hydrogen' && row.reason === 'benchmark_quality_below_floor'));
});

test('Auto uses one semantic profile for the turn and dispatches a fast model that passes both domains', async () => {
  const domainProfile = { domains: [
    { id: 'coding', weight: 6, essential: true, tier: 'routine', requiredCapability: 20 },
    { id: 'math', weight: 4, essential: true, tier: 'hard', requiredCapability: 60 },
  ] };
  const candidates = [
    ['r', 49.1, 70, 1], ['backup', 42, 81, 10], ['p', 48, 94, 30],
  ].map(([id, coding, math, taskSeconds]) => ({ ...candidate(id), benchmarks: [
    { id: 'frontiercode-aa-2.0', score: coding, taskSeconds, timingMetric: 'aa-benchmark-estimated' },
    { id: 'aime-2025', score: math },
  ] }));
  const env = lab({ plan: smart({ candidates, ranking: { strategy: 'domain_balanced', benchmarkThresholds: [
    { id: 'frontiercode-aa-2.0', routine: 40, standard: 45, hard: 48 },
    { id: 'aime-2025', routine: 60, standard: 70, hard: 80 },
  ] } }),
    judge: body => {
      assert.ok(body.task_profile_domains.includes('math'));
      return { pSimple: 0.1, ...domainProfile };
    } });
  const s = env.session();
  s.start('实现一个数学求解器并验证边界条件');
  await s.send();
  s.accepted({ content: [{ type: 'tool-call', id: 'call', name: 'read', arguments: '{}' }] });
  s.result();
  s.closeStep();
  s.nextStep();
  await s.send();
  assert.deepEqual(env.executions, ['backup', 'backup']);
  assert.equal(env.decisions.length, 1);
  assert.equal(env.receipts[0].actualGroup, 'regular');
  assert.equal(env.receipts[0].ranking.taskProfile.source, 'model');
  assert.equal(env.receipts[1].ranking.taskProfile.source, 'inherited');
  assert.equal(env.receipts[0].ranking.taskProfile.domains[0].weight, 0.6);
  assert.deepEqual(env.receipts[1].ranking.taskProfile.domains.map(d => [d.tier, d.requiredCapability]), [['routine', 20], ['hard', 60]]);
  assert.deepEqual(env.receipts[0].ranking.positions[0].benchmarkEvidence.map(item => [item.threshold, item.thresholdSource]),
    [[40, 'configured'], [80, 'configured']]);
  assert.ok(env.receipts[0].exclusions.some(row => row.id === 'r' && row.reason === 'benchmark_quality_below_floor'));
});

test('Auto uses each long-document benchmark’s own minimum and honors a published override', async () => {
  const candidates = [
    { ...candidate('r'), benchmarks: [{ id: 'gdp-pdf', score: 27 }] },
    { ...candidate('p'), benchmarks: [{ id: 'gdp-pdf', score: 30 }] },
  ];
  const raw = smart({ candidates, regular: ['r'], primary: ['p'], ranking: { strategy: 'domain_balanced' } });
  const domain = { id: 'long_document', weight: 1, essential: true, tier: 'hard' };
  let output = { ...domain, benchmarkMinimums: [{ id: 'aa-lcr-v1.1', score: 70 }, { id: 'gdp-pdf', score: 28 }] };
  const env = lab({ plan: raw, judge: () => ({ domains: [output] }) });
  const session = env.session();
  session.start('Reconcile conflicting figures across the long documents');
  assert.deepEqual(await session.send(), [data('visible'), finish]);
  const row = env.receipts.at(-1);
  assert.equal(row.actualCandidate, 'p');
  assert.deepEqual(row.exclusions, [{ id: 'r', reason: 'benchmark_quality_below_floor' }]);
  const [evidence] = row.ranking.positions[0].benchmarkEvidence;
  assert.equal(evidence.benchmarkId, 'gdp-pdf');
  assert.equal(evidence.threshold, 28);
  assert.equal(evidence.thresholdSource, 'model-benchmark');

  env.setPlan({ ...raw, ranking: { ...raw.ranking,
    benchmarkThresholds: [{ id: 'gdp-pdf', routine: 20, standard: 25, hard: 26 }],
    qualityFloors: [{ id: 'gdp-pdf', score: 29 }],
  } });
  session.start('Verify the figures again under the published floor');
  await session.send();
  const [overridden] = env.receipts.at(-1).ranking.positions[0].benchmarkEvidence;
  assert.equal(overridden.threshold, 29);
  assert.equal(overridden.thresholdSource, 'quality-floor');

  env.setPlan({ ...raw, ranking: { ...raw.ranking, qualityFloors: [{ id: 'gdp-pdf', score: 31 }] } });
  session.start('Verify the figures under a stricter published floor');
  const rejected = await session.send();
  assert.equal(rejected.at(-1).reason.failure.code, 'NO_ELIGIBLE');
  assert.deepEqual(env.receipts.at(-1).ranking.appliedMinimums, [{ domain: 'long_document', benchmarkId: 'gdp-pdf',
    threshold: 31, thresholdSource: 'quality-floor' }]);

  env.setPlan(raw);
  output = { ...domain, requiredCapability: 70 };
  session.start('Recheck the document with a legacy decision');
  await session.send();
  assert.equal(env.receipts.at(-1).actualCandidate, 'p');
  assert.ok(env.receipts.at(-1).ranking.positions[0].reasonCodes.includes('benchmark_primary_fallback'));
});

test('Auto uses the published primary path when a classified domain has no benchmark coverage', async () => {
  const env = lab({
    plan: smart({
      regular: ['p'], primary: ['p'],
      candidates: [{ ...candidate('p'), benchmarks: [{ id: 'frontiercode-aa-2.0', score: 80 }] }],
      ranking: { strategy: 'domain_balanced' },
    }),
    judge: () => ({ domains: [
      { id: 'coding', weight: 1, essential: true, tier: 'routine', requiredCapability: 20 },
      { id: 'science', weight: 1, essential: true, tier: 'routine', requiredCapability: 20 },
    ] }),
  });
  const session = env.session();
  session.start('Implement a solver and explain its scientific assumptions');
  assert.deepEqual(await session.send(), [data('visible'), finish]);
  assert.deepEqual(env.executions, ['p']);
  assert.equal(env.receipts[0].actualGroup, 'primary');
  assert.ok(env.receipts[0].ranking.positions[0].reasonCodes.includes('benchmark_primary_fallback'));
  session.accepted({ content: [{ type: 'tool-call', id: 'call', name: 'read', arguments: '{}' }] });
  session.result();
  session.closeStep();
  session.nextStep();
  await session.send();
  assert.deepEqual(env.executions, ['p', 'p']);
  assert.equal(env.decisions.length, 1);
  assert.equal(env.receipts[1].ranking.taskProfile.source, 'inherited');
});

test('Auto uses the published primary path when the configured task classifier returns invalid domains', async () => {
  const env = lab({ plan: smart({ ranking: { strategy: 'domain_balanced' } }),
    judge: () => ({ difficulty: 0.3, domains: [{ id: 'unknown', weight: 1, essential: true }] }) });
  const s = env.session();
  s.start('please implement this');
  await s.send();
  assert.deepEqual(env.executions, ['p']);
  assert.equal(env.receipts[0].decision.fallback, true);
  assert.ok(env.receipts[0].ranking.positions[0].reasonCodes.includes('task_profile_unavailable'));
});

test('request deadline during classification terminates the user request without executing fallback',async()=>{
  const keep=setInterval(()=>{},500);try {
    const env=lab({deadlineMs:15,judge:()=>new Promise(()=>{})}),s=env.session();s.start();const frames=await s.send();
    assert.equal(env.receipts[0].status,'timed_out');assert.equal(frames.at(-1).reason.failure.code,'ROUTE_DEADLINE');assert.deepEqual(env.executions,[]);
  } finally {clearInterval(keep);}
});
