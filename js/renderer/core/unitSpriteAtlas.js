/**
 * Runtime atlas for unit types without a final SPRITE/raster sheet.
 * Never serves Stone SPRITE-covered ids in Stone era (villager/clubman/spearman/
 * stone_age_archer/oldman/shaman/chieftain) — those keep their SPRITE sheets.
 * Assets are offline sprite sheets under assets/sprites/units/ (see that folder's manifest). Team colour baked
 * magenta; retint cached per sheet+team with a strict LRU bound (see stats).
 * Splash/fallback: getAtlasUnitSprite is SYNC after preload (canvas already decoded).
 */
const STONE_COVERED = new Set(['villager','clubman','spearman','stone_age_archer','oldman','shaman','chieftain']);
const MAX_TINTED_FRAMES = 4096; const MAX_TINT_BYTES = 192*1024*1024; const MAX_TEAM_COLORS = 16;
let tintBytes=0;
let manifest=null, manifestUrl=null, loadPromise=null, loadError=null;
const sheets=new Map(); // key -> {entry,img(Image|canvas),canvas}
const tinted=new Map(); // key|color -> canvas (LRU, bounded)
const teamColorsSeen=new Set();
// The build copies the manifest beside its PNGs, not into Vite's hashed asset directory.
function defaultManifestUrl() { return new URL('assets/sprites/units/manifest.json', document.baseURI).href; }
function assetUrl(file) { return new URL(file, manifestUrl).href; }
function eraBucket(era){ if(typeof era==='string'){const s=era.toLowerCase(); if(s.includes('med')||s.includes('feud'))return'@medieval'; if(s.includes('bron')||s.includes('iron')||s.includes('class'))return'@bronze'; const n=Number(s); return eraBucket(n);} const n=Number(era??0); return n>=3?'@medieval':n>=1?'@bronze':''; }
function isStoneEra(era){ return era===undefined||era===null||era===0||era==='stone_age'; }
export function hasUnitSprite(typeId, eraIndex){ if(!manifest||!typeId)return false; if(STONE_COVERED.has(typeId)&&isStoneEra(eraIndex))return false; if(manifest.types[typeId])return true; const b=eraBucket(eraIndex); if(b&&manifest.types[typeId+b])return true; return Object.keys(manifest.types).some(k=>k.startsWith(typeId+'@')); }
function keyFor(typeId,era){ if(!manifest||!typeId)return null; if(STONE_COVERED.has(typeId)&&isStoneEra(era))return null; if(manifest.types[typeId])return typeId; const b=eraBucket(era); if(b&&manifest.types[typeId+b])return typeId+b; return Object.keys(manifest.types).find(k=>k.startsWith(typeId+'@'))||null; }
const hexRgb=(c)=>{const m=/^#?([0-9a-f]{6})$/i.exec(String(c||'')); if(!m)return[59,130,246]; const n=parseInt(m[1],16); return[n>>16&255,n>>8&255,n&255];};
function tintFrame(img,key,fr,entry,tc){
  // cache per (sheet,team,frame-rect): small cropped canvas 128/192px, getImageData once per combo
  const ck=key+'|'+tc+'|'+fr.x+','+fr.y;
  const hit=tinted.get(ck); if(hit){tinted.delete(ck);tinted.set(ck,hit);return hit;}
  // magenta marker present? cheap scan of cropped region via getImageData on crop canvas
  const c=document.createElement('canvas'); c.width=entry.cellW; c.height=entry.cellH;
  const x=c.getContext('2d',{willReadFrequently:true}); x.drawImage(img,fr.x,fr.y,entry.cellW,entry.cellH,0,0,entry.cellW,entry.cellH);
  const d=x.getImageData(0,0,c.width,c.height),px=d.data,[tr,tg,tb]=hexRgb(tc);
  for(let i=0;i<px.length;i+=4){const r=px[i],g=px[i+1],b=px[i+2]; if(px[i+3]&&r>60&&b>60&&g<r*.75&&g<b*.75&&Math.abs(r-b)<90){const f=Math.min(1,((r+b)/2)/255); px[i]=Math.round(tr*f+r*.08);px[i+1]=Math.round(tg*f);px[i+2]=Math.round(tb*f+b*.08);}}
  x.putImageData(d,0,0);
  tinted.set(ck,c); tintBytes+=c.width*c.height*4;
  while(tinted.size>MAX_TINTED_FRAMES||tintBytes>MAX_TINT_BYTES){const k=tinted.keys().next().value; const v=tinted.get(k); tinted.delete(k); if(v){tintBytes-=v.width*v.height*4; v.width=0;v.height=0;}}
  return c;
}
function loadImg(url){return new Promise((res,rej)=>{const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=url;});}
export async function loadUnitSpriteAtlas(opts={}){
  const wantKeys = opts.keys || opts.types || null;
  if(loadPromise&&!opts.force&&!wantKeys) return loadPromise;
  if(opts.force){tinted.clear();tintBytes=0;sheets.clear();manifest=null;loadPromise=null;loadError=null;}
  manifestUrl=opts.manifestUrl||opts.url||manifestUrl||defaultManifestUrl();
  const run=(async()=>{
    try{
      if(!manifest){
        const response = await fetch(manifestUrl);
        if (!response.ok) throw new Error('manifest ' + response.status + ' ' + manifestUrl);
        manifest = await response.json();
      }
      let keys=Object.keys(manifest.types||{});
      if(wantKeys){
        const wanted=new Set();
        for(const w of wantKeys){ wanted.add(w); /* type id may map to bucket keys */ for(const k of keys) if(k===w||k.startsWith(w+'@')) wanted.add(k); }
        keys=keys.filter(k=>wanted.has(k));
      }
      const missing=[];
      await Promise.all(keys.map(async k=>{ if(sheets.has(k))return; const e=manifest.types[k]; try{const img=await loadImg(assetUrl(e.file)); sheets.set(k,{entry:e,img,canvas:img});}catch{missing.push(k);}}));
      loadError=missing.length?('missing:'+missing.join(',')):null;
      return {ok:missing.length===0,missing:missing.length?missing:undefined,error:loadError||undefined,loaded:sheets.size,total:Object.keys(manifest.types||{}).length,selective:!!wantKeys};
    }catch(e){loadError=String(e&&e.message||e); return {ok:false,error:loadError};}
  })();
  if(!wantKeys) loadPromise=run;
  return run;
}
const ACTION_ALIAS={dead:'death',heal:'attack',convert:'attack',haul:'walk',move:'walk',flee:'walk',patrol:'walk',charge:'walk',attack_move:'attack',riding:'idle',sleep:'idle',hit:'idle'};
function pick(entry, action) {
  const clips = entry.frames[entry.dirs[0]];
  let pose = ACTION_ALIAS[action] || action || 'idle';
  if (!clips[pose] && ['chop','mine','build','forage','gather'].includes(pose)) pose = clips.gather ? 'gather' : 'attack';
  if (!clips[pose]) pose = clips.idle ? 'idle' : Object.keys(clips)[0];
  return { list: clips[pose], action: pose };
}
function spriteFor(typeId,era,opts){
  const key=keyFor(typeId,era); if(!key)return null;
  const sh=sheets.get(key); if(!sh)return null;
  const entry=sh.entry; const pk=pick(entry,opts.action||opts.pose);
  const frames=pk.list; const fi=((Math.round(Number(opts.frame)||0)%frames.length)+frames.length)%frames.length; const fr=frames[fi];
  const tc=String(opts.teamColor||'#3b82f6').toLowerCase();
  if(teamColorsSeen.size<MAX_TEAM_COLORS)teamColorsSeen.add(tc);
  const cropped = tc!=='#ff00ff'; const img=cropped?tintFrame(sh.img,key,fr,entry,tc):sh.img;
  const isVector=entry.kind==='vector';
  const worldW=isVector?34.56:entry.cellW/2, worldH=isVector?34.56:entry.cellH/2;
  const pivotX=isVector?17.28:entry.pivotX/2, pivotY=isVector?29.16:entry.pivotY/2;
  const frameKey = 'us:' + key + '|' + tc + '|' + fr.x + ',' + fr.y;
  return {frameKey,canvas:img,image:img,kind:entry.kind,sx:cropped?0:fr.x,sy:cropped?0:fr.y,sw:entry.cellW,sh:entry.cellH,worldW,worldH,pivotX,pivotY,width:worldW,height:worldH,action:pk.action,key,cellW:entry.cellW,cellH:entry.cellH};
}
/** Sync lookup (requires loadUnitSpriteAtlas first). Returns null if not ready/entry missing. */
export function getAtlasUnitSprite(typeId,eraIndex,opts={}){ return spriteFor(typeId,eraIndex,opts); } // null if sheet not loaded
