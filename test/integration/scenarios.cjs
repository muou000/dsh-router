'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async function runScenarios({ evaluate, rpc, click, until, rows, scratch, suite, totals }) {
  const check = expression => evaluate(`Boolean(${expression})`);
  const bodyHas = value => `document.body.innerText.includes(${JSON.stringify(value)})`;
  const nativeTrigger = `document.querySelector('button[aria-haspopup="menu"][aria-busy]')`;
  const rowSelector = '[role=menuitemradio],button';
  const byText = value => `Array.from(document.querySelectorAll(${JSON.stringify(rowSelector)})).find(el=>el.offsetWidth && (el.title===${JSON.stringify(value)} || el.innerText.trim()===${JSON.stringify(value)}))`;
  async function manual(model) {
    const label = `Acceptance ${model}`;
    const before = rows().length;
    await click(nativeTrigger, 'native model menu');
    await until('model options', () => evaluate(`(()=>{if(${byText(label)})return true;const drill=document.querySelector('[role=menu] button[role=menuitem]');if(drill)drill.click();return false})()`));
    await click(byText(label), label);
    await until('manual choice', () => rows().slice(before).some(r => r.event === 'choice' && r.model === model));
    await until('manual selector settled', () => check(`(${nativeTrigger})?.textContent.includes(${JSON.stringify(label)}) && (${nativeTrigger})?.getAttribute('aria-expanded')==='false'`));
  }
  async function automatic() {
    const before = rows().length;
    const auto = '[role="menuitemradio"]:has([data-provider-id="dsh-router"][data-model-id="auto"])';
    await click(nativeTrigger, 'native model menu');
    assert.equal(await check('document.querySelector("[data-dsh-router-auto]")'), false, 'no standalone Auto control');
    await until('model list', () => evaluate(`(()=>{if(document.querySelector(${JSON.stringify(auto)}))return true;const drill=document.querySelector('[role=menu] button[role=menuitem]');if(drill)drill.click();return false})()`));
    await click(`document.querySelector(${JSON.stringify(auto)})`, 'Auto in the native model list');
    await until('durable automatic choice', () => rows().slice(before).some(r => r.event === 'choice' && r.provider === 'dsh-router' && r.model === 'auto'));
    await until('automatic selector settled', () => check(`(${nativeTrigger})?.querySelector('[data-provider-id="dsh-router"][data-model-id="auto"]') && (${nativeTrigger})?.getAttribute('aria-expanded')==='false'`));
  }
  async function send(id, prompt, expected, marker, options = {}) {
    fs.writeFileSync(path.join(scratch, 'scenario'), id);
    const start = rows().length;
    const began = performance.now();
    await until('composer', () => evaluate(`(()=>{const e=[...document.querySelectorAll('[contenteditable=true]')].find(x=>x.offsetWidth);if(!e)return false;e.focus();return document.activeElement===e})()`));
    await rpc('Input.insertText', { text: prompt });
    await until('entered message', () => check(`Array.from(document.querySelectorAll('[contenteditable=true]')).some(e => e.offsetWidth && e.innerText.includes(${JSON.stringify(prompt)}))`));
    await click(`document.querySelector('button[aria-label="发送消息"],button[aria-label="Send message"]')`, 'send');
    if (options.during) {
      await until('first transport call', () => rows().slice(start).some(r => r.event === 'call'));
      await options.during();
    }
    if (marker) await until(`${id}: ${marker}`, () => check(bodyHas(marker)));
    await until(`${id}: Host turn end`, () => rows().slice(start).some(r => r.event === 'end'));
    const events = rows().slice(start);
    const calls = events.filter(r => r.event === 'call');
    assert.deepEqual(calls.map(c => c.model), expected, `${id}: physical candidate order`);
    const reason = events.find(r => r.event === 'end').reason;
    if (options.reason) assert.equal(reason, options.reason, `${id}: Host terminal state`);
    totals.push({ suite, scenario: id, calls: expected, reason, observedMs: Math.round(performance.now()-began) });
    console.log('CASE', id, JSON.stringify({ calls: expected, reason }));
    return { events, calls };
  }
  // The profiles are created for this run and contain no prior welcome or session state.
  await click(`Array.from(document.querySelectorAll('button')).find(e=>['Continue','继续'].includes(e.innerText.trim()))`, 'first use');
  async function history() {
    const commandReads = () => rows().filter(row => row.event === 'history-command').length;
    const priorCommandReads = commandReads();
    const tab = labels => `Array.from(document.querySelectorAll('[data-conversation-tabs] [role=tab]')).find(el => ${JSON.stringify(labels)}.includes(el.innerText.trim()))`;
    const chat = tab(['聊天', 'Chat', '对话']);
    const trajectory = tab(['轨迹', 'Trajectory']);
    const routing = tab(['路由记录', 'Routing history']);
    const statistics = tab(['统计', 'Statistics', 'Stats']);
    const panel = `document.querySelector('[data-slot="conversation.view"] [data-dsh-router-history]')`;
    await until('routing history in the conversation tab bar', () => check(routing));
    assert.equal(await check(chat), true);
    assert.equal(await check(trajectory), true);
    if (suite === 'main') {
      await until('Statistics beside routing history', () => check(statistics));
      assert.equal(await check(`(${statistics}).compareDocumentPosition(${routing}) & Node.DOCUMENT_POSITION_FOLLOWING`), true);
    }
    await click(trajectory, 'native Trajectory tab');
    await until('native Trajectory ledger', () => check(`document.querySelector('[data-trajectory-scroll]')?.offsetWidth`));
    assert.equal(await check(`document.querySelector('[data-dsh-router-history]')`), false);
    await click(routing, 'native Routing history tab');
    await until('routing history finishes loading', () => check(`${panel}?.getAttribute('aria-busy') === 'false' && (${panel}?.querySelector('[role=list], [role=alert]') ||
      /No automatic routing records|还没有自动路由记录/.test(${panel}?.innerText ?? ''))`));
    assert.equal(await evaluate(`${panel}?.getAttribute('aria-busy')`), 'false', 'routing history must clear pending state');
    const error = await evaluate(`${panel}?.querySelector('[role=alert]')?.innerText ?? null`);
    assert.equal(error, null, 'routing history must render the read result');
    assert.equal(await evaluate(`(${routing}).getAttribute('aria-selected')`), 'true');
    const receipts = await evaluate(`Array.from(${panel}.querySelectorAll('[role=list] > li')).map(receipt => {
      const summary = receipt.innerText;
      const disclosure = receipt.querySelector('details');
      if (disclosure.open) throw Error('Routing details must start collapsed');
      disclosure.querySelector('summary').click();
      for (const nested of disclosure.querySelectorAll('details')) nested.open = true;
      const attempts = disclosure.querySelector('ol');
      return { summary, details: disclosure.innerText, attempts: attempts ? Array.from(attempts.children, item => item.innerText) : [] };
    })`);
    assert.equal(commandReads(), priorCommandReads, 'opening history does not execute a slash command');
    await click(chat, 'native Chat tab');
    await until('routing history leaves the conversation view', () => check(`!${panel}`));
    return receipts;
  }
  const simplePrompt='今天星期几？', complexPrompt='修改 a.rs 和 b.rs';
  await manual('regular');
  if(suite==='main') {
    await send('regular-simple',simplePrompt,['regular'],'ACCEPT_regular_regular-simple',{reason:'completed'});
    assert.deepEqual(await history(), [], 'a manual session has no automatic routing records');
    await send('regular-complex',complexPrompt,['regular'],'ACCEPT_regular_regular-complex',{reason:'completed'});
  }
  await automatic();
  if (require('./advanced.cjs').suites.includes(suite)) {
    await require('./advanced.cjs').scenarios({ suite, send, history });
    if (suite === 'three-questions') {
      await manual('primary');
      fs.writeFileSync(path.join(scratch, 'flush-on-choice'), '1');
      await automatic();
      await until('advanced receipts persisted', () => rows().some(e => e.event === 'flushed'));
    }
    return;
  }
  if (suite !== 'main') {
    if(suite==='missing') await until('configuration hint',()=>check(`/配置候选|publish a plan|configure.*plan/i.test(document.body.innerText)`));
    const marker = suite === 'missing' ? 'PLAN_MISSING' : 'NO_ELIGIBLE';
    await send(suite, '今天星期几？', [], marker, {reason:'error'});
    await manual('primary');
    await send('manual-after-'+suite, '今天星期几？', ['primary'], `ACCEPT_primary_manual-after-${suite}`, {reason:'completed'});
    return;
  }
  const first = await send('simple', '今天星期几？', ['regular'], 'ACCEPT_regular_simple', {reason:'completed'});
  assert.deepEqual(first.calls[0].deploymentDefault, { provider:'acceptance-models',model:'regular' });
  await rpc('Page.reload');
  await until('automatic restored in refreshed browser', () => check(`${nativeTrigger}?.querySelector('[data-provider-id="dsh-router"][data-model-id="auto"]')`));
  const [restored] = await history();
  assert.match(restored.summary, /regular[\s\S]*acceptance-models/);
  assert.match(restored.summary, /Succeeded|成功/);
  assert.doesNotMatch(restored.summary, /Request ID|请求 ID|Plan digest|方案摘要/);
  assert.match(restored.details, /Request ID|请求 ID/);
  assert.match(restored.details, /Planned candidate order|计划候选顺序/);
  await send('complex','修改 a.rs 和 b.rs', ['primary'], 'ACCEPT_primary_complex', {reason:'completed'});
  const early = await send('early','你好，早上好', ['regular'], 'RATE_LIMIT', {reason:'error'});
  const [nativeFailure] = await history();
  assert.equal(early.calls.length, 1, 'native AgentLoop does not relay after a provider error');
  assert.match(nativeFailure.details, /RATE_LIMIT/, 'native failure keeps the provider error in history');
  assert.doesNotMatch(nativeFailure.summary, /Fallback used|已使用回退/);
  const exhausted = await send('exhausted','你好呀', ['regular'], 'RATE_LIMIT', {reason:'error'});
  assert.equal(exhausted.calls.length, 1, 'candidate exhaustion is not synthesized by native AgentLoop');
  await send('late','你好，下午好', ['regular'], 'ACCEPT_PARTIAL', {reason:'error'});
  const tool = await send('tool','修改 a.rs 和 b.rs，先查看工作目录', ['primary','primary'], 'ACCEPT_primary_tool', {reason:'completed'});
  assert.equal(tool.events.filter(e => e.event === 'tool' && e.ok).length, 1);
  assert.equal(tool.calls[0].turn,tool.calls[1].turn);
  await send('cancel','今天是什么日子？',['regular'],null,{reason:'aborted',during:async()=>{
    await click(`Array.from(document.querySelectorAll('button')).find(e=>e.offsetWidth && /停止|终止|中止|取消当前|stop|interrupt|cancel run/i.test([e.getAttribute('aria-label'),e.title,e.innerText].join(' ')))`,'native stop');
  }});
  await send('switch','现在几点？',['regular'],'ACCEPT_regular_switch',{reason:'completed',during:async()=>{
    await manual('primary');
    fs.writeFileSync(path.join(scratch,'release'),'1');
  }});
  await send('manual','现在几点？',['primary'],'ACCEPT_primary_manual',{reason:'completed'});
  await send('primary-simple',simplePrompt,['primary'],'ACCEPT_primary_primary-simple',{reason:'completed'});
  await send('primary-complex',complexPrompt,['primary'],'ACCEPT_primary_primary-complex',{reason:'completed'});
  fs.writeFileSync(path.join(scratch,'flush-on-choice'),'1');
  await automatic();
  await until('disk flush', () => rows().some(e => e.event === 'flushed'));
};
