// Isolated fake AudioContext harness verifying 100% unit x pose & animal x clip sound coverage,
// frame-locked triggers, cooldowns, pause/mute/off-screen culling, and SOUND_GROUPS validity.
class Param { constructor(v=0){this.value=v;} setValueAtTime(v){this.value=v;} exponentialRampToValueAtTime(v){this.value=v;} }
class Node { connect(){return this;} disconnect(){} }
class Osc extends Node { constructor(){super(); this.type=''; this.frequency=new Param();} start(){this.started=true;} stop(){} }
class Gain extends Node { constructor(){super(); this.gain=new Param(1);} }
class Filter extends Node { constructor(){super(); this.frequency=new Param(); this.Q=new Param(); this.type='';} }
class Panner extends Node { constructor(){super(); this.pan=new Param();} }
class BufSrc extends Node { start(){this.started=true;} stop(){} }
let oscCount=0, srcCount=0;
class FakeCtx {
  constructor(){ this.state='running'; this.currentTime=0; this.sampleRate=44100; this.destination=new Node(); FakeCtx.last=this; }
  createGain(){return new Gain();} createOscillator(){oscCount++; return new Osc();}
  createStereoPanner(){return new Panner();} createDynamicsCompressor(){return new Node();}
  createBiquadFilter(){return new Filter();}
  createBuffer(c,len){ const d=new Float32Array(len); return {getChannelData:()=>d}; }
  createBufferSource(){srcCount++; return new BufSrc();}
  resume(){return Promise.resolve();}
}
globalThis.AudioContext = FakeCtx;
globalThis.window = globalThis;
globalThis.localStorage = { _m:new Map(), getItem(k){return this._m.get(k)??null;}, setItem(k,v){this._m.set(k,String(v));} };

const assert = (c, m) => { if (!c) throw new Error('FAIL: ' + m); };

const { CIV_UNIT_BY_ID } = await import('../../js/config/civ/civUnits.js');
const { UNIT_ACTIONS } = await import('../../js/renderer/civ/unitStates.js');
const { WILDLIFE_CLIPS } = await import('../../js/renderer/civ/wildlifeClips.js');
const { SOUND_GROUPS } = await import('../../js/audio/soundGroups.js');
const sfx = await import('../../js/audio/sfx.js');
const spatial = await import('../../js/audio/spatial.js');
const U = await import('../../js/audio/unitAnimSfx.js');
const W = await import('../../js/audio/wildlifeSfx.js');

// 1. Complete coverage: all 65 units x all 18 canonical poses + all 23 UNIT_ACTIONS
const unitIds = Object.keys(CIV_UNIT_BY_ID);
assert(unitIds.length >= 65, 'expected >= 65 units, got ' + unitIds.length);
const missingUnits = unitIds.filter(id => !U.UNIT_SOUND_PROFILES[id]);
assert(missingUnits.length === 0, 'missing unit sound profiles: ' + missingUnits.join(','));

const seenAtkSigs = new Set();
for (const id of unitIds) {
  for (const pose of U.UNIT_SOUND_POSES) {
    const d = U.describeUnitAnimSound(id, pose, pose === 'mine' ? 'iron' : pose === 'build' ? 'stone' : null);
    assert(d && d.synthId && d.cooldownMs > 0, 'invalid unit desc for ' + id + ':' + pose);
    if (d.sampleGroup) assert(SOUND_GROUPS[d.sampleGroup], 'unknown sampleGroup ' + d.sampleGroup + ' for ' + id + ':' + pose);
    if (pose === 'attack') seenAtkSigs.add(d.atk);
  }
  for (const act of UNIT_ACTIONS) {
    const d = U.describeUnitAnimSound(id, act);
    assert(U.UNIT_SOUND_POSES.includes(d.pose), 'unmapped action ' + act + ' -> ' + d.pose);
  }
}
assert(seenAtkSigs.size >= 30, 'expected rich distinct weapon signatures, got ' + seenAtkSigs.size);

// 2. Complete coverage: all 29 WILDLIFE_CLIPS species (187 clips) + 5 garden creatures
const clipSpecies = Object.keys(WILDLIFE_CLIPS);
const gardenSpecies = ['peacock', 'squirrel', 'parrot', 'butterfly', 'firefly'];
const allSpecies = [...new Set([...clipSpecies, ...gardenSpecies])];
let clipTotal = 0;
const seenBaseHz = new Set();
for (const sp of allSpecies) {
  assert(W.ANIMAL_SOUND_SPECIES.includes(sp), 'missing animal sound profile: ' + sp);
  const clips = WILDLIFE_CLIPS[sp] ? Object.keys(WILDLIFE_CLIPS[sp]) : ['idle', 'walk', 'fly', 'dance', 'call'];
  for (const clip of clips) {
    clipTotal++;
    const act = W.wildlifeClipSoundActivity({ clip });
    assert(act && W.ANIMAL_SOUND_ACTIVITIES.includes(act), 'unmapped animal clip ' + sp + ':' + clip + ' -> ' + act);
    const d = W.describeAnimalSound(sp, clip);
    assert(d && d.synthId && d.cooldownMs > 0, 'invalid animal desc ' + sp + ':' + clip);
    if (d.sampleGroup) assert(SOUND_GROUPS[d.sampleGroup], 'unknown animal sampleGroup ' + d.sampleGroup + ' for ' + sp + ':' + clip);
    seenBaseHz.add(d.baseHz);
  }
}
assert(clipTotal >= 187, 'expected >= 187 animal clips, got ' + clipTotal);
assert(seenBaseHz.size >= 25, 'expected distinct species pitch DNA, got ' + seenBaseHz.size);

// 3. No context -> silent
assert(U.playUnitAnimSound({ id: 1, typeId: 'spearman', pose: 'death', frame: 0 }, { now: 0 }) === false, 'no ctx silent');

await sfx.unlockAudio();

// 4. Paused & muted -> silent, no nodes, no cooldown consumed
U.resetUnitAnimSounds();
assert(U.playUnitAnimSound({ id: 1, typeId: 'spearman', pose: 'death', frame: 0, paused: true }, { now: 1000 }) === false, 'paused silent');
sfx.setMuted(true);
assert(U.playUnitAnimSound({ id: 1, typeId: 'spearman', pose: 'death', frame: 0 }, { now: 1000 }) === false, 'muted silent');
assert(oscCount + srcCount === 0, 'no nodes while paused/muted');
sfx.setMuted(false);
assert(U.playUnitAnimSound({ id: 1, typeId: 'spearman', pose: 'death', frame: 0 }, { now: 1100 }) === true, 'unmuted death plays');
assert(oscCount + srcCount > 0, 'nodes created');

// 5. Off-screen culling consumes NO cooldown
U.resetUnitAnimSounds();
spatial.setAudioCamera({ x: 0, y: 0, zoom: 1, viewW: 800, viewH: 600 });
const spFar = spatial.computeSpatial({ x: 10000, y: 10000 });
const beforeOff = oscCount + srcCount;
if (!spFar.audible) {
  assert(U.playUnitAnimSound({ id: 5, typeId: 'battle_tank', pose: 'ground_slam', frame: 0, x: 10000, y: 10000 }, { now: 5000 }) === false, 'offscreen culled');
  assert(oscCount + srcCount === beforeOff, 'offscreen no nodes');
  assert(U.playUnitAnimSound({ id: 5, typeId: 'battle_tank', pose: 'ground_slam', frame: 0, x: 0, y: 0 }, { now: 5100 }) === true, 'offscreen no cd consumed');
}
spatial.setAudioCamera(null);

// 6. Frame-locked triggers: walk on frames 2/6, attack on atkFrame, hit/death once on entry
U.resetUnitAnimSounds();
// First sight of walk frame 0 does NOT burst
assert(U.playUnitAnimSound({ id: 10, typeId: 'cavalry', pose: 'walk', frame: 0 }, { now: 10000 }) === false, 'first sight walk quiet');
assert(U.playUnitAnimSound({ id: 10, typeId: 'cavalry', pose: 'walk', frame: 1 }, { now: 10100 }) === false, 'walk f1 quiet');
assert(U.playUnitAnimSound({ id: 10, typeId: 'cavalry', pose: 'walk', frame: 2 }, { now: 10200 }) === true, 'walk f2 plays stride');
assert(U.playUnitAnimSound({ id: 10, typeId: 'cavalry', pose: 'walk', frame: 2 }, { now: 11000 }) === false, 'same frame does not repeat');
assert(U.playUnitAnimSound({ id: 10, typeId: 'cavalry', pose: 'walk', frame: 6 }, { now: 11100 }) === true, 'walk f6 plays stride');

// Attack fires on archer atkFrame=3, not 0/1/2
U.resetUnitAnimSounds();
assert(U.playUnitAnimSound({ id: 20, typeId: 'archer', pose: 'attack', frame: 0 }, { now: 20000 }) === false, 'atk f0 quiet');
assert(U.playUnitAnimSound({ id: 20, typeId: 'archer', pose: 'attack', frame: 1 }, { now: 20100 }) === false, 'atk f1 quiet');
assert(U.playUnitAnimSound({ id: 20, typeId: 'archer', pose: 'attack', frame: 3 }, { now: 20200 }) === true, 'atk f3 release plays');
// Hit triggers once on pose entry, not on next frame
assert(U.playUnitAnimSound({ id: 20, typeId: 'archer', pose: 'hit', frame: 0 }, { now: 21000 }) === true, 'hit entry plays');
assert(U.playUnitAnimSound({ id: 20, typeId: 'archer', pose: 'hit', frame: 1 }, { now: 21500 }) === false, 'hit repeat frame quiet');

// 7. Play EVERY unit x EVERY pose with force=true to prove zero runtime errors across all 1,170 combos
U.resetUnitAnimSounds();
let t = 50000;
for (const id of unitIds) {
  for (const pose of U.UNIT_SOUND_POSES) {
    assert(U.playUnitAnimSound({ id: 'u_' + id, typeId: id, pose, frame: 0, force: true, carry: pose === 'mine' ? 'metal' : pose === 'build' ? 'stone' : null }, { now: t }) === true, 'play failed for ' + id + ':' + pose);
    t += 20;
  }
}

// 8. Play EVERY animal species x EVERY canonical activity to prove zero runtime errors across all 748 combos
W.resetWildlifeSounds();
t = 100000;
for (const sp of allSpecies) {
  for (const act of W.ANIMAL_SOUND_ACTIVITIES) {
    assert(W.playWildlifeSound({ id: sp + '_' + act, species: sp, activity: act }, { now: t }) === true, 'animal play failed for ' + sp + ':' + act);
    t += W.WILDLIFE_GLOBAL_COOLDOWN_MS + 10;
  }
}

console.log('unit-anim-sounds.test.js OK (' + unitIds.length + ' units x ' + U.UNIT_SOUND_POSES.length + ' poses, ' + allSpecies.length + ' species x ' + W.ANIMAL_SOUND_ACTIVITIES.length + ' activities)');
