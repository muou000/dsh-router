// Disposable integration runner. Uses the shipped CLI, a private DSH_HOME, and a fresh browser profile.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const net = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const install = process.env.DSH_INSTALL_DIR;
const exe = process.env.DSH_NODE_EXECUTABLE || process.execPath;
const browser = process.env.ROUTER_PROBE_BROWSER || path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe');
if (!install || !fs.existsSync(browser)) throw Error('Set DSH_INSTALL_DIR, DSH_NODE_EXECUTABLE and ROUTER_PROBE_BROWSER to the installed CLI directory, runtime and Chromium executable.');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-router-isolated-'));
const procs = [];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(SystemRoot|windir|TEMP|TMP|ComSpec|ProgramFiles(\(x86\))?|PATH|PATHEXT|LOCALAPPDATA|APPDATA|USERPROFILE)$/i.test(k)));
Object.assign(env, { DSH_HOME:path.join(scratch,'home'), ROUTER_PROBE_ROOT:scratch, DSH_INSTALL_DIR:install, DSH_NODE_EXECUTABLE:exe, ELECTRON_RUN_AS_NODE:'1', NO_COLOR:'1' });
function stop(p) {
  if (!p || p.exitCode !== null || p.signalCode) return;
  if (process.platform === 'win32') spawnSync('taskkill',['/pid',String(p.pid),'/t','/f'],{stdio:'ignore',windowsHide:true});
  else p.kill('SIGTERM');
}
async function until(label, f, ms=20000) {
  const end = Date.now()+ms;
  while (Date.now()<end) { const value=await f(); if (value) return value; await delay(100); }
  throw Error('timeout: '+label);
}
async function freePort() { const s=net.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port; }
function launch(file,args,options) {const p=spawn(file,args,{...options,windowsHide:true});procs.push(p);return p;}
function readTrace() { const f=path.join(scratch,'trace.jsonl');return fs.existsSync(f)?fs.readFileSync(f,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[]; }
async function main() {
  const version = JSON.parse(fs.readFileSync(path.join(install,'package.json'))).version;
  console.log('DSH',version,'Electron',process.versions.electron);
  const port = await freePort();
  const patch = path.join(scratch,'probe.yml');
  fs.writeFileSync(patch, `- insert:\n    - id: router-probe-fixture\n      name: ${JSON.stringify(path.join(__dirname, 'fixture.cjs').replaceAll('\\','/'))}\n`);
  fs.writeFileSync(path.join(scratch,'scenario'),'early');
  const cli = launch(exe,[path.join(install,'lib','bin.js'),'--profile','web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(port)],{env,cwd:scratch,stdio:['ignore','pipe','pipe']});
  let log=''; const capture=d=>{log=(log+d).slice(-100000);};cli.stdout.on('data',capture);cli.stderr.on('data',capture);
  const url=await until('isolated Web startup',()=>{
    if(cli.exitCode!==null) throw Error('isolated DSH exited '+cli.exitCode+' '+log.slice(-3300).replaceAll(scratch,'<scratch>').replace(/https?:\/\/\S+/g,'[url]'));
    return log.match(/dsh web:\s*(http:\/\/127\.0\.0\.1:\d+\/[^\s\x1b]+)/)?.[1];
  },50000);
  assert.equal(new URL(url).port,String(port)); console.log('isolated web ready');
  if (!readTrace().some(r => r.event === 'ready')) { const diagnostics = log.split('\n').filter(line => /router-probe|fixture.cjs|unresolved|Error:|Cannot /.test(line)).slice(-10).map(line => line.replaceAll(scratch,'<scratch>').replace(/https?:\/\/\S+/g,'[url]')); throw Error('fixture boot: '+diagnostics.join('\n')); }
  const debugPort=await freePort();
  const b=launch(browser,[`--user-data-dir=${path.join(scratch,'browser')}`,`--remote-debugging-port=${debugPort}`,'--remote-debugging-address=127.0.0.1','--headless=new','--disable-background-networking','--disable-sync','--disable-extensions','--no-first-run','--no-default-browser-check','--window-size=1440,1000','about:blank'],{stdio:'ignore'});
  const tab=await until('new browser tab',async()=>{try{return(await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(t=>t.type==='page');}catch{return false;}});
  const ws=new WebSocket(tab.webSocketDebuggerUrl);await once(ws,'open');let id=0; const pending=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(pending.has(m.id)){const {resolve,reject}=pending.get(m.id);pending.delete(m.id);m.error?reject(Error(m.error.message)):resolve(m.result);}});
  const rpc=(method,params={})=>new Promise((resolve,reject)=>{pending.set(++id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async(expression)=>{const r=await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);return r.result.value;};
  const click=async(expression,label)=>until(label,()=>evaluate(`(()=>{const el=(${expression});if(!el||el.disabled)return false;el.click();return true})()`));
  await rpc('Page.navigate',{url});
  await until('shell',()=>evaluate('document.readyState==="complete" && document.body.innerText.length>2'));
  await require('./ui-probe.cjs')({evaluate,rpc,click,until,readTrace,scratch});
  ws.close();stop(b);stop(cli);
  const coldPort=await freePort();
  const cold=launch(exe,[path.join(install,'lib','bin.js'),'--profile','web','--patch',patch,'--no-open','--host','127.0.0.1','--port',String(coldPort)],{env:{...env,ROUTER_PROBE_COLD:'1'},cwd:scratch,stdio:['ignore','ignore','pipe']});
  let coldDiagnostics='';cold.stderr.on('data',d=>{coldDiagnostics=(coldDiagnostics+d).slice(-5000);});
  const recovered=await until('cold reopen',()=>{
    if(cold.exitCode!==null)throw Error('cold host exited '+cold.exitCode);
    if(coldDiagnostics.includes('router-probe-fixture') && coldDiagnostics.includes('failed to apply'))throw Error('cold Host fixture failed to apply');
    return readTrace().find(r=>r.event==='cold');
  },30000);
  assert.deepEqual(recovered.selected,{provider:'router-probe',model:'auto'});
  assert.deepEqual(recovered.lastChoice,recovered.selected);
  assert.equal(recovered.headers.at(-1),'B');assert.ok(recovered.tools>=1);
  console.log('REOPEN',JSON.stringify(recovered));stop(cold);
}
function cleanup() {
  for (const p of procs.splice(0).reverse()) stop(p);
  if (path.dirname(scratch) === os.tmpdir() && path.basename(scratch).startsWith('dsh-router-isolated-')) {
    try {fs.rmSync(scratch,{recursive:true,force:true,maxRetries:12,retryDelay:100});} catch {console.error('temporary test directory cleanup incomplete');process.exitCode=1;}
  }
}
function terminate() {cleanup();process.exit(2);}
process.once('SIGINT',terminate);process.once('SIGTERM',terminate);
const limit=setTimeout(terminate,150000);
main().catch(e=>{console.error(e.message.replaceAll(scratch,'<scratch>').replace(/[A-Za-z]:[^\n]*?\\Users\\[^\\\s]+/gi,'<user>'));process.exitCode=1;}).finally(()=>{clearTimeout(limit);cleanup();});
