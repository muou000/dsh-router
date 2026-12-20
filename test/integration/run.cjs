'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const source = path.resolve(__dirname, '../..');
const install = process.env.DSH_INSTALL_DIR;
const exe = process.env.DSH_NODE_EXECUTABLE || process.execPath;
const browser = process.env.ROUTER_TEST_BROWSER || path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe');
if (!install) throw Error('Set DSH_INSTALL_DIR and DSH_NODE_EXECUTABLE to the installed CLI and runtime.');
const cli = path.join(install, 'lib', 'bin.js');
const pkg = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
assert.equal(pkg.name, '@muou000/dsh-router');
const totalResults = [];
const procs = new Set();
const roots = new Set();
const freshRoot = () => { const p=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-router-acceptance-')); roots.add(p); return p; };
function stop(p) {
  if (!p || !procs.delete(p) || p.exitCode !== null || p.signalCode || !p.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill',['/pid',String(p.pid),'/t','/f'],{stdio:'ignore',windowsHide:true});
  else p.kill('SIGTERM');
}
function cleanup() {
  for(const p of [...procs].reverse()) stop(p);
  for(const root of roots) {
    if (path.dirname(root) !== os.tmpdir() || !path.basename(root).startsWith('dsh-router-acceptance-')) throw Error('unexpected scratch path');
    const native = process.versions.electron ? require('original-fs') : fs;
    const actualRoot = native.realpathSync(root);
    function inspect(dir) {
      for (const name of native.readdirSync(dir)) {
        const entry = path.join(dir,name), stat=native.lstatSync(entry);
        if (stat.isSymbolicLink() || !native.realpathSync(entry).startsWith(actualRoot + path.sep)) throw Error('unexpected link in scratch profile; cleanup stopped');
        if(stat.isDirectory()) inspect(entry);
      }
    }
    inspect(root);
    native.rmSync(root,{recursive:true,force:true,maxRetries:12,retryDelay:100});
    roots.delete(root);
  }
}
async function until(label, f, ms=20000) {
  const end = Date.now()+ms;
  while(Date.now()<end) { const result=await f(); if(result)return result; await delay(70); }
  throw Error(`Timed out waiting for ${label}`);
}
async function freePort() {
  const sock=net.createServer(); sock.listen(0,'127.0.0.1'); await once(sock,'listening');
  const port=sock.address().port; await new Promise(resolve=>sock.close(resolve));return port;
}
function start(file,args,options) { const p=spawn(file,args,{...options,windowsHide:true}); procs.add(p); return p; }
function environment(root) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|windir|TEMP|TMP|ComSpec|ProgramFiles(\(x86\))?|PATH|PATHEXT|LOCALAPPDATA|APPDATA|USERPROFILE)$/i.test(k)));
  return {...env, DSH_HOME:path.join(root,'home'),ROUTER_ACCEPTANCE_ROOT:root,DSH_INSTALL_DIR:install,DSH_NODE_EXECUTABLE:exe,ELECTRON_RUN_AS_NODE:'1',NO_COLOR:'1',
    ...(process.env.ROUTER_TEST_SNAPSHOT_FILE ? { ROUTER_TEST_SNAPSHOT_FILE: process.env.ROUTER_TEST_SNAPSHOT_FILE } : {})};
}
function readRows(root) {
  const file=path.join(root,'observations.jsonl');
  return fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line)):[];
}
const advanced = require('./advanced.cjs');
function config(suite, endpoint) {
  if (advanced.suites.includes(suite)) return advanced.config(suite, endpoint);
  if (suite==='missing') return {};
  return {plan:{mode:'smart_saving', candidates:[['r','regular'],['p','primary']].map(([id,model])=>({
    id, model, provider:'acceptance-models', inputModalities:[suite === 'empty' ? 'image' : 'text'], contextWindow:100000,
  })),regular:['r'],primary:['p']}};
}
function prepare(root, env, suite, endpoint) {
  // The shipped launcher materializes its own version-matched default web profile.
  const boot=spawnSync(exe,[cli,'--profile','web','--dump-config'],{cwd:root,env,stdio:['ignore','ignore','pipe'],windowsHide:true});
  if(boot.status!==0)throw Error('Failed to seed scratch profile: '+boot.stderr);
  const profile=path.join(env.DSH_HOME,'profiles','web');
  const manifestPath=path.join(profile,'package.json');
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  manifest.dependencies[pkg.name]='file:./node_modules/'+pkg.name;
  manifest.dsh.profile.bundles.push(pkg.name);
  fs.writeFileSync(manifestPath,JSON.stringify(manifest));
  const local=path.join(profile,'node_modules',...pkg.name.split('/')); fs.mkdirSync(local,{recursive:true});
  for(const item of ['package.json',...pkg.files]) {
    // The source fixture copies the included directory; npm handles exclusions
    // separately when it builds the actual release tarball.
    if (item.startsWith('!')) continue;
    if(path.isAbsolute(item)||item.split(/[\\/]/).includes('..'))throw Error('invalid package file');
    const dest=path.join(local,item);fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.cpSync(path.join(source,item),dest,{recursive:true,dereference:true,
      filter: entry => path.relative(source,entry).replaceAll('\\','/') !== 'router/data'});
  }
  const fixture=path.join(root,'candidates.cjs');fs.copyFileSync(path.join(__dirname,'candidates.cjs'),fixture);
  fs.copyFileSync(path.join(__dirname,'advanced.cjs'),path.join(root,'advanced.cjs'));
  fs.writeFileSync(path.join(root,'suite'),suite);
  const patch=path.join(root,'fixture.yml');
  const routerOverride = suite === 'settings' ? '' : `- id: dsh-router\n  config: ${JSON.stringify(config(suite, endpoint))}\n`;
  if (suite === 'settings') {
    fs.copyFileSync(path.join(__dirname, 'settings.cjs'), path.join(root, 'settings.cjs'));
    const snapshotPath = path.join(root, 'aa-snapshot.json');
    fs.writeFileSync(snapshotPath, JSON.stringify({
      schemaVersion: 1, capturedAt: '2026-12-01T00:00:00.000Z', padding: 'x'.repeat(650000), models: ['low', 'high'].map((effort, index) => ({
        id: `acceptance-regular-${effort}`, modelIds: ['regular'], effort,
        benchmarks: [{ id: 'frontiercode-aa-2.0', score: 30 + index, taskSeconds: 10 + 50 * index, timingMetric: 'aa-benchmark-estimated' }],
      })),
    }));
  }
  const statisticsView = suite === 'main'
    ? '    - id: ui-stats\n      name: "@deepseek-ai/dsh-experimental-client-ui-stats"\n' : '';
  fs.writeFileSync(patch, `${routerOverride}- insert:\n    - id: acceptance-candidates\n      name: ${JSON.stringify(fixture.replaceAll('\\','/'))}\n${statisticsView}`);
  fs.writeFileSync(path.join(root,'scenario'),'startup');
  return patch;
}
async function host(root,env,patch,cold=false) {
  const port=await freePort(); const p=start(exe,[cli,'--profile','web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],{cwd:root,env:{...env,...(cold?{ROUTER_ACCEPTANCE_REOPEN:'1'}:{})},stdio:['ignore','pipe','pipe']});
  let log='';const capture=d=>{log=(log+d).slice(-65000);};p.stdout.on('data',capture);p.stderr.on('data',capture);
  let url;
  try {
    url=await until('isolated DSH startup',()=>{if(p.exitCode!==null)throw Error(`DSH exited ${p.exitCode}`);return log.match(/dsh web:\s*(http:\/\/127\.0\.0\.1:\d+\/[^\s\x1b]+)/)?.[1];},50000);
    assert.equal(new URL(url).port,String(port));
    await until('candidate fixture', () => {
      const rows = readRows(root);
      const failed = rows.find(row => row.event === 'settings-failed');
      if (failed) throw Error(failed.message);
      return rows.some(row => row.event === (cold ? 'cold' : 'ready'));
    });
  } catch(e) {
    console.error(log.split('\n').filter(s=>/error|unsupported|fail|router/i.test(s)).slice(-15).join('\n').replace(/https?:\/\/\S+/g,'[url]').replaceAll(root,'[scratch]')); throw e;
  }
  return {p,url};
}
async function newPage(root,url) {
  const port=await freePort();
  const p=start(browser,[`--user-data-dir=${path.join(root,'browser')}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--headless=new','--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run','--no-default-browser-check','--window-size=1440,1000','about:blank'],{stdio:'ignore'});
  const tab=await until('Chromium tab',async()=>{try{return (await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t=>t.type==='page');}catch{return false;}});
  const ws=new WebSocket(tab.webSocketDebuggerUrl);await once(ws,'open');let seq=0;const pending=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(Error(m.error.message)):resolve(m.result);}});
  const rpc=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++seq,{resolve,reject});ws.send(JSON.stringify({id:seq,method,params}));});
  const evaluate=async(expression)=>{const v=await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.exception?.description||v.exceptionDetails.text);return v.result.value;};
  const click=(expression,label)=>until(label,()=>evaluate(`(()=>{const e=(${expression});if(!e||!e.offsetWidth||e.disabled)return false;e.click();return true})()`));
  await rpc('Page.navigate',{url});await until('Web shell',()=>evaluate('document.readyState==="complete" && document.body.innerText.length>2'));
  return {rpc,evaluate,click,close(){ws.close();stop(p);}};
}
async function run(suite) {
  const root = freshRoot();
  const extension = suite === 'http-extension' ? await require('./extension-fixture.cjs').startExtension(root) : null;
  try { await runProfile(suite, root, extension?.endpoint); }
  finally { await extension?.close(); }
}
async function runProfile(suite, root, endpoint) {
  const env = environment(root), patch = prepare(root, env, suite, endpoint);
  const live=await host(root,env,patch);
  if (suite !== 'settings') {
    const defaults = readRows(root).find(row => row.event === 'defaults');
    assert.ok(defaults, 'a new root Agent reports the configured defaults');
    assert.equal(defaults.teamEnabled, true, 'new root Sessions enable Agent Teams');
    assert.deepEqual(defaults.model, { provider: 'dsh-router', model: 'auto' }, 'new root Agents use the router route');
  }
  if (suite === 'settings') {
    stop(live.p);
    const cold = await host(root,env,patch,true);
    stop(cold.p);
    console.log('SETTINGS', 'published, invalid and stale writes rejected, restored after Host restart');
    return;
  }
  const page=await newPage(root,live.url);
  try { await require('./scenarios.cjs')({...page,until,rows:()=>readRows(root),scratch:root,suite,totals:totalResults}); }
  catch(e) { console.error('Visible scratch-page tail:',(await page.evaluate('document.body.innerText')).slice(-1200).replaceAll(root,'[scratch]'));console.error('Observed events:',JSON.stringify(readRows(root).slice(-15)));throw e; }
  finally {page.close();stop(live.p);}
  if (suite === 'three-questions') {
    const before = readRows(root).length;
    const cold = await host(root,env,patch,true);
    const restored = readRows(root).slice(before);
    const row = restored.find(r => r.event === 'cold');
    assert.ok(row, 'new Host read back decision history');
    for (const [report, regular, primary] of [[row.at80, 2, 2], [row.at70, 3, 1]]) {
      for (const [field, count] of [['Included', 4], ['Regular', regular], ['Primary', primary], ['Protected', 1]]) {
        assert.match(report, new RegExp(`\\b${field}: ${count}\\b`), `${field}: ${report}`);
      }
    }
    assert.equal(restored.filter(r => ['call','judgment'].includes(r.event)).length, 0);
    console.log('REPLAY', JSON.stringify({at80: row.at80, at70: row.at70}));
    stop(cold.p);
  }
  if(suite==='main') {
    const cold=await host(root,env,patch,true);const row=readRows(root).find(r=>r.event==='cold');
    assert.deepEqual(row.selected,{provider:'dsh-router',model:'auto'});assert.deepEqual(row.lastChoice,row.selected);
    assert.deepEqual(row.deploymentDefault,{provider:'acceptance-models',model:'primary'});assert.equal(row.tools,1);
    assert.deepEqual(row.newSessionSelection,row.deploymentDefault);
    assert.match(row.isolatedNewHistory,/No automatic routing records/);
    const regularHistory = row.history.filter(r => r.group === 'regular');
    assert.ok(regularHistory.length > 0, 'cold history retains regular-group receipts');
    assert.ok(regularHistory.every(r => r.candidate === 'r'), 'native AgentLoop does not relay regular-group work to Primary');
    assert.ok(row.history.some(r=>r.status==='cancelled'));
    // rc.4 does not commit the partial text before the provider error, so late output remains Failed;
    // Interrupted requires native response-start evidence, while an explicit abort remains Cancelled.
    assert.ok(row.history.some(r => r.status === 'failed' && r.group === 'regular' && r.candidate === 'r'),
      'cold history retains the output-after-error failed receipt');
    console.log('REOPEN',JSON.stringify(row));stop(cold.p);
  }
}
async function main() {
  console.log('DSH',JSON.parse(fs.readFileSync(path.join(install,'package.json'),'utf8')).version,'Electron',process.versions.electron,pkg.name,pkg.version);
  const available = ['main', 'missing', 'empty', 'settings', ...advanced.suites];
  const selected = process.env.ROUTER_TEST_SUITES?.split(',') ?? available;
  if (selected.some(suite => suite !== 'settings') && !fs.existsSync(browser)) {
    throw Error('Set ROUTER_TEST_BROWSER to the Chromium executable for browser scenarios.');
  }
  for (const suite of selected) {
    assert.ok(available.includes(suite), `Unknown ROUTER_TEST_SUITES value: ${suite}`);
    await run(suite);
  }
  if (!selected.includes('main')) { console.log('PASS', JSON.stringify(totalResults)); return; }
  const sampleIds={fixedRegular:['regular-simple','regular-complex'],fixedPrimary:['primary-simple','primary-complex'],auto:['simple','complex']};
  const baseline=Object.fromEntries(Object.entries(sampleIds).map(([arm, ids])=>{
    const cases=totalResults.filter(r=>r.suite==='main' && ids.includes(r.scenario));
    assert.equal(cases.length,ids.length);
    const sorted=cases.map(r=>r.observedMs).sort((a,b)=>a-b);
    return [arm,{cases:cases.length,completed:cases.filter(r=>r.reason==='completed').length,calls:cases.map(r=>r.calls),p50Ms:sorted[Math.ceil(.5*sorted.length)-1],p95Ms:sorted[Math.ceil(.95*sorted.length)-1],providerCharges:0}];
  }));
  console.log('BASELINE',JSON.stringify(baseline));
  console.log('PASS',JSON.stringify(totalResults));
}
const timeout=setTimeout(()=>{cleanup();process.exit(2);},240000);
for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>{cleanup();process.exit(2);});
main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>{clearTimeout(timeout);cleanup();});
