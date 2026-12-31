// Runs inside the browser, never imported by the game. Keep imports relative to the dev server root.
export async function battleFixture({ count, size }) {
  const { createLanMatch } = await import('/js/simulation/civ/battle/lanMatch.js');
  const { CIV_BUILDINGS, CIV_UNIT_TYPES } = await import('/js/config/civ/civUnits.js');
  const { GAME_SPECIES, fillAnimalFields, CIV_GAME_MAX } = await import('/js/config/civ/wildlife.js');
  const { placeCivBuilding, spawnCivUnit, issueUnitOrder, allocCivId, computeFactionPopStats } = await import('/js/simulation/civ/units/civUnits.js');
  const { spawnWoodGroveNode, spawnResourceNode } = await import('/js/simulation/civ/world/civBootstrap.js');
  const app = window.__app, r = window.__renderer;
  app.setSpeed(0);
  const seats = Array.from({length: 8}, (_, i) => ({ factionId: i + 1 }));
  const game = createLanMatch({ seats, mapSize: size, unitsPerSeat: 800, seed: 1 });
  const s = game.state;
  // Use the actual LAN tick and conquest rules. Replace the normal ring spawn in this match only.
  s.civLan.unitsPerSeat = count;
  for (const t of s.map.tiles) if (t.terrain === 'forest') { t.terrain = 'grass'; t.trees = 0; }
  s.civUnits = []; s.civResources = []; s.civBuildings = []; s.civTrees = {};
  s.civTerritoryDirty = true;
  s.civNewAnimalsSeeded = true;
  const corners = [[48,48],[size-48,48],[size-48,size-48],[48,size-48]];
  const go = (i, zoom) => { r.camera.zoom = zoom; r.camera.centerOn(...corners[i], 0); };
  const ages = ['stone_age', 'bronze_age', 'iron_classical'];
  const units = CIV_UNIT_TYPES.filter(u => u.eraMin <= 2 && !u.battleLabOnly);
  const buildings = CIV_BUILDINGS.filter(b => ages.includes(b.eraId));
  const species = [...GAME_SPECIES];
  const combat = units.filter(u => u.domain === 'land' && u.role !== 'civilian');
  const jobs = [], wood = [], sites = [], armies = [];
  const reinforcements = new Map();
  let replacements = 0;
  // Replace casualties between ticks using the normal spawn and order paths. Corpses still expire normally.
  const replenish = () => {
    const n = s.civUnits.length;
    for (let i=0; i<n; i++) {
      const dead = s.civUnits[i];
      if (dead.action !== 'dead') continue;
      const spec = reinforcements.get(dead.id);
      if (!spec) continue;
      reinforcements.delete(dead.id);
      const u = spawnCivUnit(s,spec);
      if (!u) throw Error('reinforcement failed');
      reinforcements.set(u.id,spec);
      issueUnitOrder(s,[u.id],spec.order);
      replacements++;
    }
  };
  const install = () => {
    for (const [i,[cx,cy]] of corners.entries()) {
      // A lake on the northern edge of each front for fish and warships.
      for (let y = cy-26; y <= cy-18; y++) for (let x = cx-18; x <= cx+18; x++) {
        s.map.tiles[y*size+x].terrain = 'water';
      }
      for (let k=0; k<CIV_GAME_MAX/4; k++) {
        const n = s.civGame.length, kind = species[n % species.length];
        const x = cx+(k%9-4)*1.7, y = cy+(kind === 'fish' ? -23 : 17+2*Math.floor(k/9));
        s.civGame.push(fillAnimalFields({ id: allocCivId(s), species: kind, x, y, vx:0, vy:0, hp:80, maxHp:80,
          state:'graze', timer:10+k, homeX:x, homeY:y, targetX:x, targetY:y, herdId:i, fleeX:1, fleeY:0,
          dir:0, screenFace:1, walkDist:0, size:1, seed01:(n+1)/100, rng:12345+n, carcassResourceId:null }));
      }
      for (const side of [-1,1]) {
        const f = s.civFactions[2*i+(side===1?1:0)], factionId = f.id;
        f.eraIndex = [0,0,1,1,2,2,2,2][factionId-1]; f.eraId = ages[f.eraIndex];
        const bx = j => cx + side*(17+4*j) - 1;
        f.capitalX = bx(0); f.capitalY = cy-15;
        // Include all types legal through this age even when their tech normally takes hours to unlock.
        const roster = units.filter(u => u.eraMin <= f.eraIndex);
        const troops = combat.filter(u => u.eraMin <= f.eraIndex);
        const buildingsHere = buildings.filter(b => ages.indexOf(b.eraId) <= f.eraIndex);
        for (const [j,b] of buildingsHere.entries()) {
          placeCivBuilding(s,{factionId,typeId:b.id,x:bx(j%5),y:cy-15+4*Math.floor(j/5),completed:true});
        }
        const site = placeCivBuilding(s,{factionId,typeId:'mud_hut',x:bx(0),y:cy+14});
        sites.push(site);
        const trees = [];
        for (let k=0; k<64; k++) {
          const grove = spawnWoodGroveNode(s,cx+side*(10+k%16),cy+20+Math.floor(k/16));
          if (grove) trees.push(grove);
        }
        wood.push(...trees);
        const resources = ['food','gold','stone','iron'].map((t,j)=>spawnResourceNode(s,t,bx(j),cy+17,2000));
        const army = [], ships = [];
        for (let k=0; k<count; k++) {
          const def = k<24 ? units[0] : roster[k-24] || troops[(k-24) % troops.length];
          const sea = def.domain === 'naval';
          let x = cx + side*(0.4+(k%28)*0.49), y = cy + (Math.floor(k/28)-Math.floor(count/56))*0.63;
          if (sea) { x = cx+side*2; y = cy-20-ships.length*2; }
          if (k<24) { x = cx+side*(10+k%12); y = cy+(k<4?15:19); }
          const u = spawnCivUnit(s,{factionId,typeId:def.id,x,y});
          if (!u) throw Error('unit cap at '+k);
          reinforcements.set(u.id,{factionId,typeId:def.id,x:cx+side*(sea?10:14),y,
            order:{type:'attack_move',x:cx-side*5,y}});
          if (k<4) jobs.push([[u.id], {type:'build', buildingId:site.id}]);
          else if (k<24) jobs.push([[u.id], {type:'gather',resourceId:(k<20?trees[k%12]:resources[k-20]).id}]);
          else if (sea) ships.push(u.id);
          else army.push(u.id);
        }
        armies.push(army.length);
        jobs.push([army,{type:'attack_move',x:cx-side*7,y:cy}]);
        if (ships.length) jobs.push([ships,{type:'attack_move',x:cx-side*6,y:cy-21}]);
        computeFactionPopStats(s,factionId);
      }
    }
    for (const [ids, order] of jobs) if (issueUnitOrder(s,ids,order)!==ids.length) throw Error('order failed');
    for (const [list, key, required] of [[s.civUnits,'typeId',units.map(u=>u.id)], [s.civBuildings,'typeId',buildings.map(b=>b.id)], [s.civGame,'species',species]]) {
      const got = new Set(list.map(d=>d[key]));
      for (const type of required) if (!got.has(type)) throw Error('missing '+type);
    }
    app.setGame(game); app.setSpeed(0); r.overlay.timeOfDayOverride = 12; go(0,0.5);
  };
  const snapshot = () => {
    const alive = seats.map(()=>0), hurt = seats.map(()=>0), actions = {};
    for (const u of s.civUnits) {
      if (u.hp>0 && u.action!=='dead') alive[u.factionId-1]++;
      if (u.hp<u.maxHp) hurt[u.factionId-1]++;
      actions[u.action]=(actions[u.action]||0)+1;
    }
    return { tick:s.tick, replacements, alive, hurt, actions, animalsMoved:s.civGame.filter(a=>a.x!==a.homeX||a.y!==a.homeY).length,
      woodWork:wood.filter(w=>w.lastHarvestTick>0).length, buildingWork:sites.map(b=>b.buildProgress),
      projectiles:s.civProjectiles.length, gathered:s.civStats.resourcesGathered, buildings:s.civBuildings.length };
  };
  const samples = {render:[], step:[], replenish:[], overlay:[], world:[], instances:[], pages:[], visible:[], starved:[], commit:[]};
  let active = false;
  const render = r.render, step = game.step;
  const seen = {unit:new Set(),building:new Set(),wildlife:new Set(),tree:new Set()};
  window.battleSeen = (list,visible) => {
    window.battleVisible = visible;
    if (!window.sampleDrawList) return;
    window.sampleDrawList = false;
    for (const it of list) {
      if (it.isTree||it.kind==='tree') seen.tree.add(it.entity?.id||it.grove?.key);
      else seen[it.kind]?.add(it.entity?.typeId||it.animal?.kind);
    }
  };
  game.step = function(...args) {
    const t = performance.now(); const result = step.apply(this,args);
    const end = performance.now();
    replenish();
    if (active) {samples.step.push(end-t);samples.replenish.push(performance.now()-end);}
    return result;
  };
  r.render = function(...args) {
    if (app.game !== game) return render.apply(this,args);
    // Enable campaign art only while rendering: LAN normally suppresses wildlife entirely.
    const old = s.history10k;
    s.history10k = {enabled:true};
    const t = performance.now();
    try { return render.apply(this,args); }
    finally {
      s.history10k = old;
      if (active) {
        samples.render.push(performance.now()-t);
        samples.overlay.push(r.gpuTimes.overlay); samples.world.push(r.gpuTimes.world);
        const gi = r._worldGpu;
        samples.instances.push(gi.stats.instances); samples.pages.push(gi.stats.pages);
        samples.starved.push(+gi.atlas.starved); samples.visible.push(window.battleVisible);
      }
    }
  };
  // The battle in the game's simulation worker, as a LAN match runs it: the page only shows snapshots.
  let sim = null;
  const startWorker = async helpers => {
    const { createSimWorkerClient } = await import('/js/simworker/client.js');
    const draw = r.render;
    await new Promise((ready, fail) => {
      sim = createSimWorkerClient({ game, init:{save:game.serialize(),lan:{checkEvery:40},helpers}, onReady:ready, onError:fail, onCrash:fail, onFallback:m=>fail(Error(m)),
        createWorker:() => {
          const w = new Worker('/tools/bench/battle-worker.js',{type:'module'});
          w.postMessage({type:'specs',specs:reinforcements});
          w.addEventListener('message',({data:m}) => {
            if (m.type !== 'bench') return;
            replacements += m.replacements;
            if (active) {samples.step.push(...m.step);samples.replenish.push(...m.replenish);}
          });
          return w;
        } });
    });
    sim.turn([],1e9);
    game.step = () => {};
    r.render = function(...args) {
      if (app.game === game) {
        const t = performance.now(); sim.sync(app.speed);
        if (active) samples.commit.push(performance.now()-t);
      }
      return draw.apply(this,args);
    };
    return crossOriginIsolated;
  };
  const raf = () => new Promise(resolve => requestAnimationFrame(resolve));
  const measure = async ({corner,ms,zoom}) => {
    go(corner,zoom);
    window.sampleDrawList = true;
    await raf(); await raf();
    for (const a of Object.values(samples)) a.length = 0;
    const frame = [], start = performance.now(), tick = s.tick;
    let last = start;
    active = true;
    do { await raf(); const now = performance.now(); frame.push(now-last); last=now; } while (last-start < ms);
    active = false;
    const sec = (last-start)/1000;
    const stats = a => {
      if (!a.length && a === samples.commit) return null;
      if (!a.length || a.some(v=>!Number.isFinite(v))) throw Error('missing measurement');
      const sorted = a.slice().sort((a,b)=>a-b);
      const q = p => sorted[Math.ceil(p*sorted.length)-1];
      return {mean:+(a.reduce((n,v)=>n+v,0)/a.length).toFixed(2),p50:q(.5),p95:q(.95),max:q(1)};
    };
    const summary = Object.fromEntries(Object.entries({...samples,frame}).map(([k,a])=>[k,stats(a)]));
    return {corner,zoom:r.camera.zoom,sec,frames:samples.render.length,ticks:s.tick-tick,fps:+(samples.render.length/sec).toFixed(2),
      tps:+((s.tick-tick)/sec).toFixed(2),...summary,heapMiB:Math.round(performance.memory.usedJSHeapSize/1048576),helpers:sim?.stats.helpers,packMs:sim?.stats.packMs,snapshot:snapshot()};
  };
  window.battle = { install, startWorker, measure, snapshot, seen, stats: () => ({
    armies, types: units.map(u => u.id), buildingTypes: buildings.map(b => b.id), species,
    animals: s.civGame.length, groves: wood.length, resources: s.civResources.length,
    treeSpecies: [...new Set(wood.map(g => g.species))], trunks: wood.reduce((total, g) => total + g.trunkTotal, 0),
    ...snapshot(),
  }) };
}
