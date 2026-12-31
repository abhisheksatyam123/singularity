// Large-battle browser benchmark with isolated local server.
// SIM=main steps on the page's thread; HELPERS=n sets the helper threads (default: as the game does).
// bun tools/bench/bench-battle.mjs [output.json] [seconds per corner] [units per faction] [map edge] [zoom]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { battleFixture } from './battle-fixture.mjs';
const [file='battle.json',seconds='30',amount='1250',edge='512',z='0.5'] = process.argv.slice(2);
const opts = { count:Number(amount), size:Number(edge), ms:Number(seconds)*1000, zoom:Number(z) };
if (!(Number.isInteger(opts.size) && Number.isInteger(opts.count) && Number.isFinite(opts.ms) && Number.isFinite(opts.zoom) && opts.ms>0 && opts.size>=192 && opts.size<=512 && opts.count>=50 && opts.count<=1400 && opts.zoom>0)) throw Error('invalid settings');
const result = { opts, cpu:cpus()[0].model, viewport:{width:1600,height:1000}, memory:[], phases:[], errors:[] };
const save = () => writeFileSync(file, JSON.stringify(result,null,2)+'\n');
const port = await new Promise(resolve=>{const srv=createServer();srv.listen(0,'127.0.0.1',()=>{const p=srv.address().port;srv.close(()=>resolve(p));});});
const base = 'http://127.0.0.1:'+port;
const child = spawn(process.execPath,['server.js'],{env:{...process.env,TT_HOST:'127.0.0.1',PORT:String(port)},stdio:'ignore'});
// Linux DRM fdinfo is driver accounting, not extra RSS: integrated GPUs may share pages with the CPU.
function graphicsMemory(pid) {
  const dir = '/proc/' + pid + '/fdinfo/';
  const clients = new Set();
  let resident = 0, shared = 0;
  for (const fd of readdirSync(dir)) {
    let text;
    try { text = readFileSync(dir + fd, 'utf8'); } catch { continue; }
    const id = text.match(/^drm-client-id:\s+(\d+)/m)?.[1];
    if (!id || clients.has(id)) continue;
    clients.add(id);
    for (const [, kind, n, unit] of text.matchAll(/^drm-(resident|shared)-[\w-]+:\s*(\d+) *(KiB|MiB|bytes)?/gm)) {
      const kib = Number(n) * (unit === 'MiB' ? 1024 : unit === 'bytes' ? 1/1024 : 1);
      if (kind === 'resident') resident += kib;
      else shared += kib;
    }
  }
  return clients.size ? {residentMiB:Math.round(resident/1024), sharedMiB:Math.round(shared/1024)} : null;
}
let browser, timer;
try {
  const args=['--js-flags=--expose-gc','--enable-precise-memory-info','--enable-unsafe-webgpu','--enable-features=Vulkan,WebGPU','--use-vulkan','--use-angle=vulkan','--ignore-gpu-blocklist'];
  browser=await chromium.launch({channel:'chromium',args});
  const root=await browser.newBrowserCDPSession();
  const page=await browser.newPage({viewport:result.viewport});
  const session=await page.context().newCDPSession(page);
  let stage='boot', busy=false;
  async function memory() {
    if (busy) return;
    busy=true;
    try {
      // Linux PSS proportions shared pages instead of double-counting browser and GPU-process RSS.
      const {processInfo}=await root.send('SystemInfo.getProcessInfo');
      let total=0, drm=null; const byType={};
      for (const p of processInfo) {
        let info;
        try {info=readFileSync('/proc/'+p.id+'/smaps_rollup','utf8');} catch {continue;}
        if (p.type === 'GPU') drm = graphicsMemory(p.id);
        const kib=Number(info.match(/^Pss:\s+(\d+)/m)[1]);
        total+=kib; byType[p.type]=(byType[p.type]||0)+Math.round(kib/1024);
      }
      result.memory.push({stage,pssMiB:Math.round(total/1024),byType,drm});
    } finally {busy=false;}
  }
  page.on('pageerror',e=>{result.errors.push(e.message); console.error(e.stack);});
  page.on('console',m=>{if (m.type()==='error') { console.error(m.text().slice(0,220)); result.errors.push(m.text().slice(0,220)); }});
  // Pass the render queue by reference; inspect its contents only once per camera position.
  await page.route('**/civWorldLayer.js*', async route=>{
    const response=await route.fetch();
    const text=await response.text();
    const hook='drawList = sortDrawList(drawList);';
    if (!text.includes(hook)) throw Error('draw list hook moved');
    await route.fulfill({response,body:text.replace(hook,hook+' window.battleSeen?.(drawList,visibleUnitCount);')});
  });
  for (let i=0;i<50;i++) {try {if ((await fetch(base)).ok) break;}catch {} await Bun.sleep(100);}
  await page.goto(base+'/?notitle=1&simworker=0',{waitUntil:'load'});
  await page.waitForFunction(()=>window.__app && window.__renderer?.gpuUsable,null,{timeout:60000});
  result.adapter=await page.evaluate(async()=>{const a=await navigator.gpu.requestAdapter();return [a.info.vendor,a.info.architecture,a.info.isFallbackAdapter];});
  if (result.adapter[2]) throw Error('software GPU: aborting hardware benchmark');
  const checkpoint=async label=>{
    stage=label;
    await page.evaluate(()=>{window.gc(); window.gc();});
    result[label]=await session.send('Runtime.getHeapUsage');
    await memory();console.log(label,result.memory.at(-1),Math.round(result[label].usedSize/1048576));save();
  };
  await checkpoint('boot');
  await page.evaluate(battleFixture,opts);
  await checkpoint('map');
  stage='setup';
  result.initial=await page.evaluate(()=>{window.battle.install();return window.battle.stats();});
  console.log('counts',result.initial.alive,result.initial.types.length,result.initial.buildingTypes.length,result.initial.groves,result.adapter);
  if (!result.initial.alive.every(n=>n===opts.count)) throw Error('incorrect army sizes');
  await checkpoint('loaded');
  timer=setInterval(()=>memory().catch(console.error),1000);
  stage='warmup';
  if (process.env.SIM !== 'main') result.isolated=await page.evaluate(h=>window.battle.startWorker(h), process.env.HELPERS === undefined ? undefined : Number(process.env.HELPERS));
  await page.evaluate(()=>window.__app.setSpeed(1));
  await page.waitForFunction(()=>window.battle.snapshot().tick>=6,null,{timeout:60000});
  console.log('warm',await page.evaluate(()=>window.battle.snapshot()));
  for (const corner of [0,1,2,3]) {
    stage='view'+corner;
    const phase=await page.evaluate(o=>window.battle.measure(o),{...opts,corner});
    if (!phase.snapshot.alive.every(n=>n===opts.count)) throw Error('reinforcements failed');
    result.phases.push(phase);
    console.log(stage,phase.fps,phase.tps,'step',phase.step.mean,'render',phase.render.mean,'commit',phase.commit?.mean,'helpers',phase.helpers,'p95',phase.frame.p95,'visible',phase.visible.mean,'PSS',result.memory.at(-1).pssMiB,'tick',phase.snapshot.tick,'alive',phase.snapshot.alive);
    save();
  }
  result.seen=await page.evaluate(()=>Object.fromEntries(Object.entries(window.battle.seen).map(([k,v])=>[k,k==='tree'?v.size:[...v]])));
  console.log('seen',result.seen);
  if (process.env.PROFILE==='1') {
    stage='profile';
    await session.send('Profiler.enable'); await session.send('Profiler.start');
    await Bun.sleep(6500);
    const {profile}=await session.send('Profiler.stop');
    writeFileSync(file+'.cpuprofile',JSON.stringify(profile));
    const hits={};
    for (const {callFrame:f,hitCount} of profile.nodes) {
      const id=[f.functionName,f.url.split('/').pop(),f.lineNumber+1].join(':');hits[id]=(hits[id]||0)+hitCount;
    }
    result.hot=Object.entries(hits).sort((a,b)=>b[1]-a[1]).slice(0,30);
    console.log(result.hot.slice(0,15));
  }
  clearInterval(timer);
  await page.evaluate(()=>window.__app.setSpeed(0));
  await checkpoint('end');
  const phases = result.phases;
  const live = result.memory.filter(m=>m.stage.startsWith('view'));
  const meanRate = key => +(phases.reduce((n,p)=>n+p[key],0)/phases.reduce((n,p)=>n+p.sec,0)).toFixed(2);
  const meanMs = (metric, weight) => {
    const total = phases.reduce((n, p) => n + p[metric].mean * p[weight], 0);
    return +(total / phases.reduce((n, p) => n + p[weight], 0)).toFixed(2);
  };
  if (!live.length || live.some(m => !m.pssMiB)) throw Error('No Linux process memory data');
  const summary = result.summary = {
    fps: meanRate('frames'), tps: meanRate('ticks'), helpers: phases.at(-1).helpers,
    simulationMs: meanMs('step', 'ticks'), reinforcementMs: meanMs('replenish', 'ticks'),
    renderMs: meanMs('render', 'frames'), overlayMs: meanMs('overlay', 'frames'),
    atlasPages: Math.max(...phases.map(p => p.pages.max)), starved: phases.some(p => p.starved.max > 0),
    avgPssMiB:Math.round(live.reduce((n,m)=>n+m.pssMiB,0)/live.length), peakPssMiB:Math.max(...live.map(m=>m.pssMiB)),
    peakDrmMiB:Math.max(...live.map(m=>m.drm?.residentMiB || 0)) || null,
    missingUnitTypes:result.initial.types.filter(t=>!result.seen.unit.includes(t)),
    missingBuildingTypes:result.initial.buildingTypes.filter(t=>!result.seen.building.includes(t)),
    missingSpecies:result.initial.species.filter(t=>!result.seen.wildlife.includes(t))};
  console.log(summary);
  if (result.errors.length) throw Error('page errors, inspect output');
} finally {
  clearInterval(timer);
  try { save(); } finally {
    try { await browser?.close(); } finally { child.kill(); }
  }
}
