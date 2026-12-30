#!/usr/bin/env bun
/** Sequential grove felling: chop 40 -> fall 36 -> collect trunk share -> next trunk. Run: bun tests/grove-felling.test.mjs */
import { Game } from '../js/simulation/core/game.js';
import { tickCivGathering } from '../js/simulation/civ/economy/civGathering.js';
import { getTreeGrove, materializeTreeResource, CHOP_TICKS_PER_TRUNK, FALL_TICKS, groveIsShore } from '../js/simulation/civ/economy/civTrees.js';
import { tickCivTreeRegrowth, TREE_REGROW_REST_TICKS } from '../js/simulation/civ/economy/civMining.js';
import { stateChecksum } from '../js/simulation/core/save/stateChecksum.js';
import { groveTrunkCount } from '../js/simulation/civ/economy/groveTrunks.js';
import { spawnCivUnit } from '../js/simulation/civ/units/civUnits.js';

let pass=0, fail=0;
const ok=(c,m)=>{ if(c){pass++;console.log('  ok -',m);} else {fail++;console.log('  FAIL -',m);} };

function world(seed=42) {
  const game = Game.create({ scenario:'human_history_10k', seed });
  const st = game.state;
  st.civGame=[]; st.civGameSeeded=false; st.civUnits=st.civUnits||[]; st.civResources=st.civResources||[];
  // find a forest tile
  const m=st.map;
  let fx=-1,fy=-1;
  outer: for (let y = 1; y < m.height - 1; y++) for (let x = 1; x < m.width - 1; x++) {
    if (m.tiles[y * m.width + x].terrain !== 'forest') continue;
    const g = getTreeGrove(st, x, y);
    if (!g || (seed === 42 && groveTrunkCount(g.species, g.seed, groveIsShore(st, x, y)) !== 3)) continue;
    fx = x; fy = y; break outer;
  }
  if(fx<0) throw new Error('no forest tile');
  // clear neighbours that might be buildings etc: ensure grove tile itself clean
  m.tiles[fy*m.width+fx].building=null; m.tiles[fy*m.width+fx].road=null; m.tiles[fy*m.width+fx].rail=null;
  const g0=getTreeGrove(st,fx,fy);
  const shore=groveIsShore(st,fx,fy);
  const total=groveTrunkCount(g0.species,g0.seed,shore);
  // villager NW of tree: u.x-u.y < tx-ty? place at fx-0.5,fy+0.5 -> screenDiff=(fx-fy)-((fx-.5)-(fy+.5))=1 -> dir +1
  const u=spawnCivUnit(st,{factionId:1,typeId:'villager',x:fx-0.4,y:fy+0.4});
  u.playerOrdered=false;
  const res=materializeTreeResource(st,fx,fy);
  // Isolate harvesting: bank each increment in the test instead of waiting for a round trip.
  st.civUnits = [u];
  return {st,u,res,total};
}

console.log('chop/fall/collect sequence');
{
  const {st,u,res,total}=world(42);
  ok(!!res,'materialized');
  ok(res.trunkTotal===total && total>=1 && total<=3,'res trunkTotal matches groveTrunkCount('+total+')');
  ok(res.cut && res.cut.remaining===total && res.cut.hits===0 && res.cut.fallTick===null,'fresh cut remaining=total');
  const g1=getTreeGrove(st,res.treeTileX,res.treeTileY);
  ok(g1.cut && g1.cut.remaining===total,'grove cut mirrors res');
  u.targetResourceId=res.id; u.action='walk'; u.carryAmt=0;
  const amt0=res.amount, maxA=res.maxAmount;
  let banked=0, sawFalling=false, sawLogs3=false, chops=0, falls=0, prevFall=null, firstFellAt=-1, ticks=0;
  let dirOk=true, hitsRange=true, remainingIncludesCurrent=true;
  const TICKCAP=200000;
  while(res.amount>0 && ticks<TICKCAP){
    st.tick++;
    if(u.carryAmt>0){ banked+=u.carryAmt; u.carryAmt=0; }
    if(u.targetResourceId==null && res.amount>0){ u.targetResourceId=res.id; u.action='walk'; }
    if(u.action==='haul' && u.carryAmt===0) u.action='walk';
    tickCivGathering(st);
    if (res.cut.fallTick === st.tick) {
      res.cut = JSON.parse(JSON.stringify(res.cut));
      st.civTrees = JSON.parse(JSON.stringify(st.civTrees));
    }
    ticks++;
    if(res.cut){
      if(!(res.cut.hits>=0 && res.cut.hits<=1)) hitsRange=false;
      if(res.cut.fallTick!=null && prevFall===null){ falls++; if(firstFellAt<0) firstFellAt=ticks; }
      if(res.cut.fallTick!=null) sawFalling=true;
      if(res.cut.logs===3) sawLogs3=true;
      if(res.cut.fallTick!=null && res.cut.dir!==1) dirOk=false; // cutter NW -> dir +1
      if(res.amount>0 && res.cut.remaining<1) remainingIncludesCurrent=false;
    }
    prevFall=res.cut?res.cut.fallTick:null;
    if(u.action==='chop') chops++;
  }
  banked+=u.carryAmt; u.carryAmt=0;
  ok(ticks<TICKCAP,'depleted within cap ('+ticks+' ticks)');
  ok(Math.abs(banked-amt0)<0.01,'banked equals grove amount ('+banked.toFixed(2)+' vs '+amt0+')');
  ok(chops>0,'chop ticks happened');
  ok(sawFalling && falls===total && firstFellAt===CHOP_TICKS_PER_TRUNK,'fall phase observed ('+falls+' falls, first at tick '+firstFellAt+')');
  ok(sawLogs3,'logs reached 3');
  ok(dirOk,'dir +1 (away from NW cutter, screen x-y)');
  ok(hitsRange,'hits stayed 0..1');
  ok(remainingIncludesCurrent,'remaining>=1 while amount>0 (includes current)');
  ok(res.cut.remaining===0,'remaining 0 when depleted');
  console.log('  info trunkTotal='+total+' maxAmount='+maxA+' chopTicksPerTrunk~'+(chops/Math.max(1,total)).toFixed(1));
}

console.log('chop 40: no wood before first fall');
{
  const {st,u,res}=world(7);
  u.targetResourceId=res.id; u.action='walk'; u.carryAmt=0;
  const amt0=res.amount;
  // step one tick at a time until fallTick set or carry>0
  let fellTick=null;
  for(let i=0;i<500 && fellTick==null;i++){ st.tick++; tickCivGathering(st); if(res.cut.fallTick!=null) fellTick=st.tick; if(u.carryAmt>0) break; u.carryAmt=0; }
  ok(fellTick!=null,'fell within 500 ticks (fallTick='+fellTick+')');
  ok(res.amount===amt0,'no wood collected during chop');
  ok(Number.isInteger(res.cut.fallTick),'fallTick integer');
  // falling 36 ticks: no wood
  const ft=res.cut.fallTick;
  let woodDuringFall=false;
  for(let t=ft+1;t<ft+FALL_TICKS;t++){ st.tick=t; u.carryAmt=0; tickCivGathering(st); if(res.amount!==amt0) woodDuringFall=true; }
  ok(!woodDuringFall,'no wood during 36 falling ticks');
  ok(res.cut.logs===0,'logs 0 while falling');
  st.tick=ft+FALL_TICKS; u.carryAmt=0; tickCivGathering(st);
  ok(res.cut.logs>=1 && res.cut.logs<=3,'logs 1..3 at fallTick+36 (logs='+res.cut.logs+')');
}

console.log('untouched virtual grove omits cut; old-save record handled');
{
  const {st}=world(3);
  // fresh grove tile: find another forest without record
  const m=st.map; let tx=-1,ty=-1;
  outer2: for(let y=0;y<m.height;y++) for(let x=0;x<m.width;x++){ const t=m.tiles[y*m.width+x]; if(t&&t.terrain==='forest'){ const g=getTreeGrove(st,x,y); if(g && !(st.civTrees&&st.civTrees[x+','+y])){tx=x;ty=y;break outer2;} } }
  const g=getTreeGrove(st,tx,ty);
  ok(g && g.cut===undefined && g.trunkTotal===undefined,'untouched grove omits cut/trunkTotal');
  // legacy record without cut
  st.civTrees={...(st.civTrees||{}),[tx+','+ty]:{amount:Math.floor(g.maxAmount/2),maxAmount:g.maxAmount,stage:2,trees:2,materializedId:null}}; // new store obj -> index rebuilds (as on save load)
  const g2=getTreeGrove(st,tx,ty);
  ok(g2.cut && g2.cut.remaining>=1 && g2.cut.hits===0 && g2.cut.fallTick===null,'legacy rec -> cut derived, remaining>=1 ('+(g2.cut&&g2.cut.remaining)+')');
}

console.log('mid-chop save/reload preserves lastHarvestTick and rest window');
{
  const { st, u, res } = world(42);
  u.targetResourceId = res.id; u.action = 'walk'; u.carryAmt = 0;
  for (let i = 0; i < 120; i++) {
    st.tick++;
    if (u.carryAmt > 0) u.carryAmt = 0;
    tickCivGathering(st);
  }
  const key = res.treeTileX + ',' + res.treeTileY;
  const savedAt = st.tick;
  const amtAtSave = res.amount;
  const liveRec = st.civTrees[key];
  ok(liveRec && liveRec.lastHarvestTick > 0, 'civTrees stores lastHarvestTick mid-chop (' + (liveRec && liveRec.lastHarvestTick) + ')');

  // Save and reload mid-chop; both games must agree before and after stepping past the rest window.
  const reloaded = Game.deserialize(JSON.stringify(st)).state;
  const reRes = reloaded.civResources.find((r) => r && r.isTreeGrove && r.treeTileX === res.treeTileX && r.treeTileY === res.treeTileY);
  ok(reRes && reRes.lastHarvestTick === res.lastHarvestTick, 'reloaded resource keeps lastHarvestTick');
  ok(reloaded.civTrees[key]?.lastHarvestTick === liveRec.lastHarvestTick, 'reloaded civTrees keeps lastHarvestTick');
  ok(stateChecksum(st) === stateChecksum(reloaded), 'live and reloaded checksums match mid-chop');

  // While within TREE_REGROW_REST_TICKS, regrowth is skipped on both.
  st.tick = savedAt + TREE_REGROW_REST_TICKS - 1;
  reloaded.tick = st.tick;
  tickCivTreeRegrowth(st);
  tickCivTreeRegrowth(reloaded);
  ok(res.amount === amtAtSave && reRes.amount === amtAtSave, 'no regrowth during rest window');

  // Unmaterialized grove record retains lastHarvestTick and skips regrowth until rested.
  reRes.amount = 0;
  const unmat = reloaded.civTrees[key];
  unmat.amount = 40;
  unmat.materializedId = null;
  unmat.lastHarvestTick = savedAt;
  reloaded.civResources = reloaded.civResources.filter((r) => r !== reRes);
  reloaded.tick = savedAt + TREE_REGROW_REST_TICKS - 1;
  tickCivTreeRegrowth(reloaded);
  ok(reloaded.civTrees[key].amount === 40 && reloaded.civTrees[key].lastHarvestTick === savedAt, 'unmaterialized grove keeps lastHarvestTick and waits');
  reloaded.tick = savedAt + TREE_REGROW_REST_TICKS;
  tickCivTreeRegrowth(reloaded);
  ok(reloaded.civTrees[key].amount > 40, 'unmaterialized grove regrows after rest window (' + reloaded.civTrees[key].amount + ')');

  // Old save record without lastHarvestTick still regrows immediately.
  delete reloaded.civTrees[key].lastHarvestTick;
  const amtBefore = reloaded.civTrees[key].amount;
  tickCivTreeRegrowth(reloaded);
  ok(reloaded.civTrees[key].amount > amtBefore, 'legacy record without lastHarvestTick still regrows');
}

console.log(pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
