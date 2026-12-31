// Fake AudioContext harness: import sfx AFTER installing globals (unlockAudio creates ctx).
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

const assert=(c,m)=>{ if(!c) throw new Error('FAIL: '+m); };
const sfx = await import('../../js/audio/sfx.js');
const spatial = await import('../../js/audio/spatial.js');
const W = await import('../../js/audio/wildlifeSfx.js');

assert(typeof W.playWildlifeSound==='function' && typeof W.playWildlifeActivity==='function','exports');
assert(W.WILDLIFE_COOLDOWNS_MS.attack>W.WILDLIFE_COOLDOWNS_MS.flee,'cooldown ordering');

// no context yet -> false, silent
assert(W.playWildlifeSound({species:'deer',activity:'flee',id:1,x:5,y:5},{now:0})===false,'no ctx silent');

await sfx.unlockAudio();
assert(sfx.getAudioContext(),'ctx unlocked via existing API');

// paused (e.g. game paused / pan burst safety)
assert(W.playWildlifeSound({species:'deer',activity:'flee',id:1,paused:true},{now:1000})===false,'paused silent');
assert(W.playWildlifeSound({species:'deer',activity:'flee',id:1},{now:1000,paused:true})===false,'opts paused silent');
assert(oscCount===0,'no nodes when paused/no-ctx');

// basic play + global cooldown (different animal same instant blocked)
assert(W.playWildlifeSound({species:'deer',activity:'flee',id:1,x:5,y:5},{now:2000})===true,'deer flee plays');
const afterFirst=oscCount+srcCount; assert(afterFirst>0,'nodes scheduled');
assert(W.playWildlifeSound({species:'lion',activity:'attack',id:2,x:5,y:5},{now:2100})===false,'global cooldown blocks');
assert(oscCount+srcCount===afterFirst,'no nodes on global block');

// per-animal cooldown: same id after global gap but within flee cd blocked; other id allowed
assert(W.playWildlifeSound({species:'deer',activity:'flee',id:1,x:5,y:5},{now:3000})===false,'per-animal flee cd');
assert(W.playWildlifeSound({species:'lion',activity:'attack',id:2,x:5,y:5},{now:3000})===true,'other animal allowed');
assert(W.playWildlifeSound({species:'lion',activity:'attack',id:2},{now:3000+W.WILDLIFE_COOLDOWNS_MS.attack-1})===false,'attack cd not extended/expired early');
assert(W.playWildlifeSound({species:'lion',activity:'attack',id:2},{now:3000+W.WILDLIFE_COOLDOWNS_MS.attack})===true,'attack cd expiry allows');

// muted via existing API -> silent, and does not consume cooldown
W.resetWildlifeSounds(); sfx.setMuted(true);
assert(W.playWildlifeSound({species:'tiger',activity:'attack',id:9},{now:100000})===false,'muted silent');
sfx.setMuted(false);
assert(W.playWildlifeSound({species:'tiger',activity:'attack',id:9},{now:100100})===true,'unmute plays immediately (muted call consumed no cd)');

// peacock dance + occasional bird call + aliases + unknown species fallback
W.resetWildlifeSounds();
assert(W.playWildlifeSound({species:'peacock',activity:'dance',id:'pk1'},{now:200000})===true,'peacock dance');
assert(W.playWildlifeSound({species:'parrot',activity:'chirp',id:'pr1'},{now:201000})===true,'parrot chirp alias->call');
assert(W.playWildlifeActivity('mystery','meow',{x:1,y:1},'mx1',{now:202000})===true,'unknown species/activity fallback plays quietly');
assert(sfx.getAudioContext()===FakeCtx.last,'uses shared context (no second ctx)');
assert(sfx.getMasterGain(),'uses shared master gain (mute/volume apply)');

// invalid inputs never throw
assert(W.playWildlifeSound(null)===false && W.playWildlifeSound('x')===false,'invalid ev false');
assert(W.wildlifeSoundForState({state:'attack'})==='attack','state attack map');
assert(W.wildlifeSoundForState({state:'flee'})==='flee','state flee map');
assert(W.wildlifeSoundForState({state:'dance'})==='dance','state dance map');
assert(W.wildlifeSoundForState({state:'graze'})===null,'graze silent map');
assert(W.wildlifeSoundForState(null)===null,'null map');

// off-screen culling with camera: far tile silent + no cooldown consumed
W.resetWildlifeSounds();
spatial.setAudioCamera({x:0,y:0,zoom:1,viewW:800,viewH:600});
const sp = spatial.computeSpatial({x:10000,y:10000});
const beforeNodes=oscCount+srcCount;
if(!sp.audible){
  assert(W.playWildlifeSound({species:'deer',activity:'flee',id:77,x:10000,y:10000},{now:300000})===false,'offscreen culled');
  assert(oscCount+srcCount===beforeNodes,'offscreen creates no nodes');
  // same animal on-screen right after must still play (cd not consumed)
  assert(W.playWildlifeSound({species:'deer',activity:'flee',id:77,x:0,y:0},{now:300100})===true,'offscreen consumed no cooldown');
} else console.log('NOTE camera still audible far tile (gain',sp.gain,') skipped cull assert');
spatial.setAudioCamera(null);
// rapid-fire spam (pan storm): 100 calls same ms -> at most 1
W.resetWildlifeSounds(); let played=0;
for(let i=0;i<100;i++) if(W.playWildlifeSound({species:'deer',activity:'flee',id:i,x:0,y:0},{now:400000})) played++;
assert(played===1,'spam storm capped at 1, got '+played);

console.log('wildlife-sounds.test.js OK');
