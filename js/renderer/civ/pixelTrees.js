// Native half-grid campaign trees. Coordinates are pixels, with the last row at ground level.
const palette = {};
function ramp(keys, colors) {
  colors.split(' ').forEach((hex, i) => { palette[keys[i]] = '#' + hex; });
  return keys;
}
const oak = ramp('0123456', '192f22 294729 42612c 628338 88a444 b5c961 dce997');
const jade = ramp('ABCDEFG', '12352c 1b5035 29703d 459246 72b64e a2d967 d6ed8b');
const fir = ramp('HIJKLMN', '122c2c 194038 245843 357454 509060 80b477 b6d28b');
const gold = ramp('OPQRSTU', '622d21 984421 be6320 df9226 f5b638 ffdb63 fff19f');
const maple = ramp('VWXYZab', '521d29 81242c a72e28 d04126 eb602d ff8d3c ffc865');
const rose = ramp('cdefghi', '672f49 984861 c86486 e987a5 ffaec3 ffd6d7 fff4ec');
const bark = ramp('jklmno', '38231e 553524 74492e 966339 bc8750 e3b876');
const ash = ramp('pqrstu', '382c2b 55423b 765f50 978273 bba790 e5d0ae');
const white = ramp('vwxyz!', '463939 766859 a99f8c cfc6ad ece6cf fff8e6');
const ice = ramp('@#$%^', '547397 82a6c8 accfe2 dcebf2 fffefa');
export const TREE_PALETTE = Object.freeze(palette);
const { sin, cos, round, abs, floor, PI } = Math;
const shade = (r, n) => r[Math.max(0, Math.min(r.length - 1, round(n)))];

function tree(w, h, seed, draw) {
  const grid = Array.from({length:h}, () => Array(w).fill('.'));
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const jitter = n => (2 * rand() - 1) * n;
  function dot(x, y, key) {
    x = round(x); y = round(y);
    if (x >= 0 && x < w && y >= 0 && y < h) grid[y][x] = key;
  }
  function line(x, y, u, v, key) {
    const steps = Math.ceil(Math.max(abs(u-x), abs(v-y))) || 1;
    for (let i=0; i<=steps; i++) dot(x+(u-x)*i/steps, y+(v-y)*i/steps, key);
  }
  // Knots are [x,y,radius]. Carry grain along each stroke, breaking it at bends.
  function limb(points, wood=bark) {
    for (let i=1; i<points.length; i++) {
      const [x,y,r] = points[i-1], [u,v,s] = points[i];
      const len = Math.hypot(u-x,v-y) || 1, phase = jitter(6);
      for (let k=0; k<=Math.ceil(len); k++) {
        const t = k/Math.ceil(len), radius = r+(s-r)*t;
        const cx=x+(u-x)*t, cy=y+(v-y)*t;
        for (let a=-floor(radius); a<=radius; a++) {
          const b = a/Math.max(1,radius);
          const grain = sin(a*2.3+phase+k*.13) + .5*cos(a*4-k*.18);
          const l = 2.3-1.65*b-1.35*b*b + (radius>2 ? grain*.78 : 0);
          const dx = a*(y-v)/len, dy = a*(u-x)/len;
          line(cx+dx,cy+dy,cx+dx+(u-x)/len,cy+dy+(v-y)/len,shade(wood,l));
        }
      }
    }
  }
  const x=w/2, y=h-1;
  function roots(size, wood=bark) {
    for (const d of [-1,1,-.56,.62,-.16,.23]) {
      limb([[x,y-size*1.6,size*.54],[x+d*size,y-size*.56,size*.39],
        [x+d*size*1.75,y-2,size*.22],[x+d*size*2.38,y-1+rand(),.4]],wood);
    }
    line(x-size*.48,y,x+size*.48,y,wood[0]);
  }
  // Overlapping sprays of scalloped leaf masses, then paired flecks along the lit rim.
  function cloud(cx,cy,rx,ry,r,light=0,airy=false) {
    const count = round(rx*ry/(airy ? 5 : 8));
    const sprays=[];
    for (let i=0; i<count; i++) {
      const a=rand()*2*PI, d=Math.sqrt(rand());
      const u=cos(a)*d, v=sin(a)*d;
      sprays.push({u,v,z:-v-.48*u+jitter(.38)});
    }
    sprays.sort((a,b)=>a.z-b.z);
    for (const {u,v,z} of sprays) {
      const sx=cx+u*rx*.87, sy=cy+v*ry*.82;
      const radius=(airy?1.4:2.8)+rand()*(airy?2:3.5);
      const tone=2.15+light+z*1.42+jitter(.42);
      for (let j=-floor(radius*.8);j<=radius*.8;j++) {
        const span=Math.sqrt(Math.max(0,radius**2-(j*1.2)**2));
        for (let i=-floor(span); i<=span; i++) {
          if (rand() < (airy?.18:.05)) continue;
          const l=tone-(j+.5*i)/radius + jitter(.42);
          dot(sx+i,sy+j,shade(r,l));
          if (rand()<.09) line(sx+i-1,sy+j,sx+i,sy+j-1,shade(r,l+1.25));
        }
      }
    }
  }
  draw({x,y,w,h,dot,line,limb,roots,cloud,rand,jitter});
  return Object.freeze(grid.map(row=>row.join('')));
}

function broad(w,h,r,seed,variant=1) {
  return tree(w,h,seed,({x,y,limb,roots,cloud,jitter})=>{
    const blossom=r===rose, radius=w*(blossom?.064:.084), bend=variant*5;
    const wood=blossom?ash:bark;
    const base=h*(blossom?.69:.73);
    limb([[x,y-2,radius*1.2],[x-bend,y-18,radius*.84],[x+bend,base,radius*.78],
      [x-bend,h*.53,radius*.68],[x+4,20,2]],wood);
    roots(radius,wood);
    // Staggered scaffold opens windows through the lower crown.
    for (const d of [-1,1]) for (let i=0;i<3;i++) {
      const by=base-i*15+jitter(5), tip=x+d*(w*.39-i*5);
      const elbow=x+d*(20+jitter(4));
      limb([[x+bend*(1-i),by,radius*.61],[elbow,by-10,4],
        [tip-d*7,by-15,2.7],[tip,by-34,.5]],wood);
      limb([[elbow,by-10,3],[elbow-d*3,by-22,2],[elbow+d*6,by-34,.5]],wood);
    }
    const tiers = [[.49,3,.24],[.52,4,.33],[.36,4,.31],[.23,3,.24],[.13,2,.11]];
    for (const [level,n,spread] of tiers) for(let i=n-1;i>=0;i--) {
      const t=2*i/(n-1)-1;
      const cy=h*level+jitter(5)+t*variant*4;
      cloud(x+t*w*spread+jitter(2),cy,w*.155,h*(r===maple?.093:.116),r,
        .48-level*1.7-t*.35);
    }
    for (const d of [-1,1]) cloud(x+d*w*.28,h*.59+jitter(4),w*.105,10,r,-.38);
    cloud(x-bend*1.8,h*.43,w*.17,h*.11,r,.25);
  });
}

function birch(w,h,seed,d) {
  return tree(w,h,seed,({x,y,limb,roots,line,cloud,jitter,rand})=>{
    const r=h>130?oak:jade;
    for(let i=0;i<8;i++) cloud(x+jitter(21),30+rand()*46,11,13,r,-.9,true);
    const trunk=t=>x+d*(t*10+4*sin(t*7));
    const path=[];
    for(let i=0;i<=14;i++) path.push([trunk(i/14),y-2-(h-17)*i/14,3.6-i*.2]);
    limb(path,white); roots(3.8,white);
    for(let i=3;i<h-25;i+=3+floor(rand()*5)) {
      const cx=trunk(i/(h-17)), width=3-i*.018;
      const side=rand()<.5?-1:1;
      line(cx+side*width,y-i,cx+side*width*jitter(.8),y-i,white[rand()<.5?0:1]);
    }
    const tips=[];
    for(let i=0;i<10;i++) {
      const side=i%2?d:-d, [cx,cy]=path[4+i%8];
      const tx=x+side*(18+rand()*7), ty=Math.max(16,cy-29+jitter(7));
      const mid=(cx+tx)*.5;
      limb([[cx,cy,2],[mid,cy-12,1.4],[tx,ty,.5]],white);
      limb([[mid,cy-12,1],[mid+side*3,ty-6,.5]],ash);
      tips.push({tx,ty,mid,side});
    }
    for(const {tx,ty,mid,side} of tips) {
      cloud(tx,ty,10,13,r,-side*.48,true);
      cloud(mid,ty-4,9,11,r,.35,true);
      cloud(tx+side*3,ty+14,5,9,r,-.2,true);
    }
    cloud(x+d*9,14,13,14,r,.5,true);
  });
}

function pine(w,h,seed,snow=false) {
  return tree(w,h,seed,({x,y,line,limb,roots,jitter,rand})=>{
    limb([[x,y-2,6],[x-1,h*.7,4],[x+1,h*.35,2],[x,3,.5]]); roots(5);
    const tiers=h===148?13:11;
    for(let i=tiers;i>=0;i--) {
      const t=i/tiers, length=(w*.44-5)*t**.79+5;
      const top=2+h*.68*t;
      for (const side of [1,-1]) for (const scale of [1,.66,.32]) {
        const span=length*scale*(1+jitter(.07));
        const start=top+(1-scale)*9+jitter(2);
        const fall=(7+14*t)*(.65+.35*scale)+jitter(3);
        const arch=3+rand()*4;
        for(let k=0;k<=span;k++) {
          const u=k/span, px=x+k*side, py=start+fall*u+sin(u*PI)*arch;
          const depth=(1-u*.68)*(9+9*t)+jitter(2);
          const tone=2.55-side*.54+jitter(.52)+scale*.36;
          for(let n=round(depth);n>=-2;n--) {
            const l=tone-n/depth*2.8+(n<1?1:0)+jitter(.6);
            const needle=1+rand()*3;
            line(px,py+n,px+side*needle,py+n+needle*(n>2?1.25:-.65),shade(fir,l));
          }
        }
        if(snow) for(let k=0;k<=span;k++) {
          const u=k/span, px=x+k*side, py=start+fall*u+sin(u*PI)*arch;
          const thick=(1-u*.6)*(6+1.5*cos(k*.5));
          for(let n=-round(thick); n<=4; n++) line(px,py+n,px+side,py+n+1,
            shade(ice,3.2-n*.5-side*.52));
        }
      }
    }
    line(x,0,x,9,snow?ice[3]:fir[4]);
  });
}

function willow() {
  return tree(118,128,73,({x,y,cloud,line,limb,roots,rand,jitter})=>{
    function curtain(cx,cy,len,light) {
      const drift=jitter(4);
      for(let k=-4;k<=4;k++) {
        const end=len*(.67+rand()*.33), phase=jitter(4);
        for(let j=0;j<end;j++) {
          const px=cx+k+drift*j/end+sin(j/10+phase)*1.3;
          if(rand()<.16) continue;
          line(px,cy+j,px+(j%4<2?1:-1),cy+j+2,shade(oak,light-k*.19+sin(j*.26+phase)*.65+jitter(.6)));
        }
      }
    }
    for(let i=-6;i<=6;i++) curtain(x+i*7,35,65+jitter(15),1.4);
    limb([[x,y-2,12],[x+6,104,9],[x-6,79,8],[x-2,37,4]]); roots(10);
    for(const d of [-1,1]) limb([[x-5,82,6],[x+d*21,64,5],[x+d*33,32,2]]);
    for(let i=7;i>=-7;i--) {
      const cx=x+i*7, cy=18+abs(i)*4+jitter(5);
      cloud(cx,cy,11,14,oak,-i*.12);
      curtain(cx,cy+5,24+abs(i)*6+jitter(9),3-i*.13);
    }
    for(let i=2;i>=-2;i--) cloud(x+i*13,15+abs(i)*6,15,14,oak,.35);
  });
}

function palm(w,h,seed,cycad=false) {
  return tree(w,h,seed,({x,y,line,limb,roots,jitter,rand,cloud})=>{
    const cy=cycad?34:39, cx=x+(cycad?0:6), radius=cycad?10:5;
    const center=t=>x+(cx-x)*t-(cycad?0:13*sin(t*PI));
    for(let j=0;j<y-cy;j++) {
      const t=j/(y-cy), r=radius*(1.25-.48*t), u=center(t);
      for(let k=-floor(r);k<=r;k++) {
        const groove=cycad?(j+abs(k%6-3))%6===0:(j+round(k*k/13))%7===0;
        line(u+k,y-j,u+k,y-j-1,shade(bark,2.7-1.7*k/r+jitter(.65)-(groove?2:0)));
      }
    }
    roots(radius);
    if(!cycad) for(const d of [-1,1,0]) cloud(cx+d*5,cy+9,3,4,bark,.3);
    const r=cycad?fir:jade;
    for(let i=0;i<(cycad?10:6);i++) for(const side of [1,-1]) {
      const t=i/(cycad?9:5), span=(side===1?w-cx:cx)*(.14+.8*sin(t*2.55));
      const dy=-cy+8+t*(cy+27)+jitter(3), rise=10+rand()*8;
      const point=u=>[cx+side*span*u,cy+dy*u-rise*sin(PI*u)];
      for(let k=1;k<=span;k++) {
        const u=k/span,[px,py]=point(u),[a,b]=point(u-1/span);
        const length=(cycad?7:12)*sin(PI*u)**.65*(1+jitter(.24));
        const tone=3.8-t*2-side*.42+jitter(.52);
        for(const d of [-1,1]) {
          const dx=length*(.55-d*dy/Math.hypot(span,dy)*.55), end=py+length*(d*.78+.44);
          line(px,py,px+side*dx,end,shade(r,tone-d*.88));
        }
        line(a,b,px,py,shade(r,tone+1));
      }
    }
  });
}

function snag(w,h,seed,d) {
  return tree(w,h,seed,({x,y,limb,roots,jitter,line})=>{
    const branch=points=>limb(points.map(([a,b,r])=>[x+d*a*w/88,b*h/114,r*w/88]),ash);
    branch([[0,112,10],[-5,92,8],[5,72,7],[1,58,6],[9,37,4],[-2,22,3],[1,5,2]]);
    roots(9,ash);
    branch([[4,73,5],[-12,60,4],[-26,57,3],[-32,39,2],[-29,22,.5]]);
    branch([[-26,56,2],[-41,46,1],[-42,37,.4]]);
    branch([[-32,39,1],[-39,29,.4]]);
    branch([[-12,60,3],[-16,44,2],[-13,34,1]]);
    branch([[4,53,4],[22,44,3],[28,24,2],[37,14,.4]]);
    branch([[23,42,2],[39,36,1],[42,26,.4]]);
    branch([[28,25,1],[25,14,.5]]);
    branch([[7,34,2],[14,22,1.5],[11,8,.5],[16,2,.4]]);
    branch([[-1,23,2],[-15,18,1],[-20,8,.5]]);
    branch([[-13,18,1],[-12,12,.4]]);
    branch([[-4,91,4],[13,80,3],[19,66,2]]);
    branch([[15,77,2],[29,72,.8]]);
    for(let i=0;i<9;i++) {
      const cx=x-d*4+jitter(4), cy=y-18+jitter(6);
      line(cx,cy,cx+d*3,cy-9,ash[i%3]);
    }
  });
}

const frames = (...sprites) => Object.freeze(sprites);
export const PIXEL_TREES = Object.freeze({
  ancient_oak_tree: frames(broad(124,146,oak,19), broad(124,146,oak,70,-1)),
  lush_emerald_oak: frames(broad(110,132,jade,35), broad(110,132,jade,63,-1)),
  tall_pine_conifer: frames(pine(82,168,15), pine(82,168,83)),
  deep_green_pine: frames(pine(86,148,55), pine(86,148,27)),
  birch_tree: frames(birch(76,138,61,1), birch(76,138,24,-1)),
  pale_silver_birch: frames(birch(70,126,38,-1), birch(70,126,32,1)),
  golden_autumn_oak: frames(broad(116,138,gold,40)),
  crimson_red_maple: frames(broad(108,130,maple,85,-1)),
  pink_cherry_blossom: frames(broad(112,126,rose,90)),
  drooping_willow: frames(willow()),
  frosted_snow_pine: frames(pine(86,154,51,true)),
  tropical_palm: frames(palm(106,144,84)),
  primeval_cycad_palm: frames(palm(84,82,18,true)),
  dead_gnarled_tree: frames(snag(88,114,21,1)),
  twisted_dead_tree: frames(snag(76,96,69,-1)),
});
