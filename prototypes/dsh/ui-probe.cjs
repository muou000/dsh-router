const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
module.exports = async ({evaluate,rpc,click,until,readTrace,scratch}) => {
  await click(`Array.from(document.querySelectorAll('button')).find(el=>['继续','Continue'].includes(el.innerText.trim()))`, 'first-use notice');
  const trigger = `Array.from(document.querySelectorAll('button[aria-haspopup=menu]')).find(el => el.hasAttribute('aria-busy') || /请选择模型|select model|选择模型/i.test(el.getAttribute('aria-label')||''))`;
  async function choose(label) {
    await click(trigger,'model menu');
    await until('model options or drill-in',()=>evaluate(`(()=>{const m=Array.from(document.querySelectorAll('[role=menuitemradio],button')).find(el=>el.offsetWidth && (el.title===${JSON.stringify(label)} || el.innerText.trim()===${JSON.stringify(label)}));if(m)return true;const d=document.querySelector('[role=menu] button[role=menuitem]');if(d)d.click();return false})()`));
    await click(`Array.from(document.querySelectorAll('[role=menuitemradio],button')).find(el=>el.offsetWidth && (el.title===${JSON.stringify(label)} || el.innerText.trim()===${JSON.stringify(label)}))`,label);
    await until('menu selection '+label,()=>evaluate(`(${trigger})?.innerText.includes(${JSON.stringify(label)})`));
  }
  async function send(scenario, expectedModels) {
    const planFile = path.join(scratch,'published.json');
    const plan = JSON.parse(fs.readFileSync(path.join(__dirname,'published-plan.json'),'utf8'));
    if (scenario === 'empty') plan.candidates.forEach(c => { c.eligible = false; });
    if (scenario === 'missing') {
      if (path.dirname(planFile) !== scratch) throw Error('expected scratch plan');
      fs.rmSync(planFile,{force:true});
    } else fs.writeFileSync(planFile,JSON.stringify(plan));
    fs.writeFileSync(path.join(scratch,'scenario'),scenario);
    const start=readTrace().length;
    await until('composer',()=>evaluate(`(()=>{const el=[...document.querySelectorAll('[contenteditable=true]')].find(e=>e.offsetWidth);if(!el)return false;el.click();el.focus();return document.activeElement===el})()`));
    await rpc('Input.insertText',{text:'probe '+scenario});
    await until('entered prompt',()=>evaluate(`document.activeElement.innerText.includes(${JSON.stringify('probe '+scenario)})`));
    await click(`document.querySelector('button[aria-label="发送消息"],button[aria-label="Send message"]')`,'send');
    if (scenario === 'switch') {
      await until('in-flight A',()=>readTrace().slice(start).some(r=>r.event==='transport' && r.model==='A'));
      const locked = await evaluate(`(${trigger})?.disabled`);
      if (!locked) await choose('Probe B');
      console.log('IN_FLIGHT menuLocked='+locked+' currentRequest=A');
      fs.writeFileSync(path.join(scratch,'release-in-flight'),'1');
    }
    const visible = {early:'PROBE_OK_B_early',late:'PROBE_PARTIAL_A',missing:'PLAN_MISSING',empty:'NO_ELIGIBLE',tool:'PROBE_OK_A_tool',switch:'PROBE_OK_A_switch',manual:'PROBE_OK_B_manual'}[scenario];
    await until('visible '+visible,()=>evaluate(`document.body.innerText.includes(${JSON.stringify(visible)})`));
    await until('turn end '+scenario,()=>readTrace().slice(start).some(r=>r.event==='end'));
    const rows=readTrace().slice(start);
    console.log('CASE',scenario,JSON.stringify(rows));
    assert.deepEqual(rows.filter(r=>r.event==='transport').map(r=>r.model),expectedModels);
    return rows;
  }
  await choose('自动');
  await send('early',['A','B']);
  await rpc('Page.reload');
  await until('auto after refresh',()=>evaluate(`(${trigger})?.innerText.includes('自动')`));
  console.log('REFRESH selected=auto');
  await send('late',['A']);
  await send('missing',[]);
  await send('empty',[]);
  const toolRows = await send('tool',['A','A']);
  const toolRoutes = toolRows.filter(r => r.event === 'route' && r.selected === 'auto');
  assert.equal(toolRoutes.length,2);
  assert.equal(toolRoutes[0].turn,toolRoutes[1].turn);
  assert.equal(toolRoutes[1].inherited,'A');
  assert.equal(toolRows.filter(r => r.event === 'toolResult' && r.ok).length,1);
  await send('switch',['A']);
  if (!(await evaluate(`(${trigger})?.innerText.includes('Probe B')`))) await choose('Probe B');
  await send('manual',['B']);
  fs.writeFileSync(path.join(scratch,'save-for-restart'),'1');
  await choose('自动');
  await until('durable selection',()=>readTrace().some(r=>r.event==='flushedForRestart'));
};
