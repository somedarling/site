'use strict';
const GraphiteTransfer=(()=>{
 // Ported from the style-5 graphite brush in 文字工房. The grain hash,
 // contact falloff, flake geometry and pressure curve are shared in shape.
 const flakeTips=new Map();
 let cachedPixels=0;
 const paperMasks=new WeakMap();
 const patchSize=128;
 let patch;
 const grades={HB:{width:.82,dose:.78},'2B':{width:1,dose:.98},'4B':{width:1.12,dose:1.13}};
function grain(x,y,seed) {
 let h = Math.imul(x ^ (seed * 257), 0x45d9f3b) ^ Math.imul(y + seed, 0x119de1f3);
 h = Math.imul(h ^ h >>> 16,0x45d9f3b);
 return ((h ^ h >>> 16) >>> 0) / 4294967296;
}
function field(x,y,scale,seed) {
 const a=Math.floor(x/scale), b=Math.floor(y/scale), fx=x/scale-a, fy=y/scale-b;
 const upper=grain(a,b,seed)*(1-fx)+grain(a+1,b,seed)*fx;
 const lower=grain(a,b+1,seed)*(1-fx)+grain(a+1,b+1,seed)*fx;
 return upper*(1-fy)+lower*fy;
}
function flakeTip(halfX,halfY,index,color,sideContact) {
 const variant=index%8;
 const key=halfX+':'+halfY+':'+variant+':'+color+':'+Number(sideContact);
 if(flakeTips.has(key))return flakeTips.get(key);
 const centerX=halfX+2, centerY=halfY+2;
 const tip=document.createElement('canvas');
 tip.width=centerX*2;
 tip.height=centerY*2;
 const ctx=tip.getContext('2d'), seed=variant+31;
 const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16)-48);
 const radius=Math.sqrt(halfX*halfY);
 const count=Math.min(3600,Math.max(18,Math.ceil(295*(radius/20)**1.42)));
 const falloff=sideContact?.38:.63;
 for(let j=0;j<count;j++){
  const angle=2*Math.PI*grain(j,3,seed);
  const distance=Math.sqrt(grain(j,15,seed)), rim=distance>.84;
  const x=centerX+Math.cos(angle)*halfX*distance, y=centerY+Math.sin(angle)*halfY*distance;
  const relief=.55*field(x,y,3.6,209)+.45*field(x,y,8.3,71);
  const contact=(1-distance*distance)**falloff;
  const chance=(.30+.84*relief)*(.32+.75*contact)*(1+.31*contact);
  if(grain(j,27,seed)>chance)continue;
  const size=(rim?.29:.38)+(rim?.38:.75)*grain(j,41,seed);
  const rotation=(grain(j,51,seed)-.5)*2.55;
  const tone=Math.round(11+relief*36+25*grain(j,60,seed));
  ctx.fillStyle='rgb('+rgb.map((channel,k)=>Math.max(0,Math.min(255,tone+channel+1-k))).join(',')+')';
  ctx.globalAlpha=(.44+.51*contact)*(.72+.26*grain(j,71,seed));
  ctx.beginPath();
  for(let k=0;k<6;k++){
   const theta=rotation+k*Math.PI/3;
   const length=size*(.63+.55*grain(j,k,seed+833));
   const xx=x+length*Math.cos(theta), yy=y+length*.82*Math.sin(theta);
   if(k===0)ctx.moveTo(xx,yy);else ctx.lineTo(xx,yy);
  }
  ctx.closePath();ctx.fill();
 }
 flakeTips.set(key,tip);
 cachedPixels+=tip.width*tip.height;
 while(cachedPixels>720000||flakeTips.size>128){
  const first=flakeTips.keys().next().value, old=flakeTips.get(first);
  cachedPixels-=old.width*old.height;
  flakeTips.delete(first);
 }
 return tip;
}

const mix=(a,b,t)=>a+(b-a)*t;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
function bucket(radius){
 const step=radius<=18?1:radius<=44?4:8;
 return Math.max(2,step*Math.round(radius/step));
}
function footprint(s,p,lay){
 const grade=grades[s.hardness]||grades['2B'];
 const point=.107+.156*p**.83, side=.19+.34*p**.77;
 return Math.max(.50,s.size*mix(point,side,lay)*grade.width);
}
function paint(ctx,paper,s,x,y,f,tx,ty,direction,first,index){
 const tilt=clamp(Math.hypot(tx,ty)/85,0,1);
 const lay=Math.max(tilt,s.pencilTip==='side'?.77:0);
 const angle=tilt>.04?Math.atan2(ty,tx):direction;
 const grade=grades[s.hardness]||grades['2B'];
 const radius=footprint(s,f,lay)*(first?.87:1);
 const rx=radius*(1+1.16*lay),ry=radius*(1+.16*lay);
 const hx=bucket(rx),hy=bucket(ry);
 const variant=Math.floor(grain(index,Math.floor(x+y),124)*(hx*hy>880?2:8));
 const ink=flakeTip(hx,hy,variant,s.color,lay>.48);
 const sx=rx/hx,sy=ry/hy;
 const tooth=paper.tooth(x,y,'pencil');
 const relief=field(x,y,8.3,71);
 const contact=(.12+.88*f**1.08)*(.91+.13*relief);
 ctx.save();
 ctx.translate(x,y);
 if(angle)ctx.rotate(angle);
 ctx.globalAlpha=clamp(contact*grade.dose*(1-.36*lay)*(.87+.13*tooth),0,1);
 ctx.drawImage(ink,-ink.width*sx/2,-ink.height*sy/2,ink.width*sx,ink.height*sy);
 ctx.restore();
}
function extend(ctx,paper,s,a,b,d){
 s.graphitePhase??=Math.round(a.x*23+a.y*47);
 s.graphiteSide??=s.pencilTip==='side'||Math.hypot(a.tx||0,a.ty||0)>24;
 const dx=b.x-a.x,dy=b.y-a.y;
 const angle=d?Math.atan2(dy,dx):0;
 const tilted=s.pencilTip==='side'||Math.hypot(a.tx||0,a.ty||0,b.tx||0,b.ty||0)>8;
 const spacing=tilted?Math.min(5.5,Math.max(.58,s.size*.076)):Math.min(2.85,Math.max(.57,s.size*.047));
 let distance=s.last?s.carry:0;
 while(distance<=d){
  const t=d?distance/d:1,index=s.index++;
  paint(ctx,paper,s,mix(a.x,b.x,t),mix(a.y,b.y,t),clamp(mix(a.p,b.p,t),0,1),
   mix(a.tx||0,b.tx||0,t),mix(a.ty||0,b.ty||0,t),angle,!s.last&&distance===0,index);
  // Carry a deterministic irregular spacing across pointer events. Equal
  // intervals along adjacent sweeps can otherwise leave aligned stripes.
  distance+=spacing*(.69+.62*grain(index,s.graphitePhase,137));
 }
 s.carry=distance-d;
}
function padding(s,a,b){
 const pressure=clamp(Math.max(a.p,b.p),0,1);
 const tilt=Math.max(Math.hypot(a.tx||0,a.ty||0),Math.hypot(b.tx||0,b.ty||0))/85;
 const lay=clamp(Math.max(tilt,s.pencilTip==='side'?.77:0),0,1);
 return footprint(s,pressure,lay)*(1+1.16*lay)+4;
}
// A fixed map of paper peaks and recesses modulates each completed transfer.
 // Even overlapping dabs in a single pass retain the same fine paper relief.
 // Subsequent strokes can darken the shallow recesses as graphite builds up.
function toothPattern(paper,ctx,sideContact){
 let cache=paperMasks.get(paper);
 if(!cache||cache.values!==paper.values||cache.settings!==paper.settings){
  cache={values:paper.values,settings:paper.settings,patterns:[]};
  paperMasks.set(paper,cache);
 }
 const mode=sideContact?1:0;
 if(cache.patterns[mode])return cache.patterns[mode];
 const side=160, tile=document.createElement('canvas');
 tile.width=tile.height=side;
 const mask=tile.getContext('2d'), pixels=mask.createImageData(side,side);
 const coupling=Math.sqrt(paper.settings.grain*paper.settings.impact)/100;
 for(let y=0,i=0;y<side;y++)for(let x=0;x<side;x++,i++){
  const fibre=.58*grain(x,y,619)+.29*field(x,y,2.4,234)+.13*field(x,y,5.2,781);
  const sheet=(paper.values?.[i]??146)/255;
  const tooth=clamp(fibre+(sheet-.57)*coupling*.43,0,1);
  const contact=clamp((tooth-.19)*1.62,0,1);
  const fraction=sideContact?.20+.76*contact:.51+.48*contact;
  pixels.data[i*4+3]=Math.round(255*fraction);
 }
 mask.putImageData(pixels,0,0);
 const pattern=ctx.createPattern(tile,'repeat');
 cache.patterns[mode]=pattern;
 return pattern;
}
function transfer(target,overlay,paper,stroke,x,y,w,h){
 if(!patch){
  patch=document.createElement('canvas');
  patch.width=patch.height=patchSize;
 }
 const ctx=patch.getContext('2d'), pattern=toothPattern(paper,ctx,stroke.graphiteSide);
 ctx.fillStyle=pattern;
 for(let v=y;v<y+h;v+=patchSize)for(let u=x;u<x+w;u+=patchSize){
  const width=Math.min(patchSize,x+w-u),height=Math.min(patchSize,y+h-v);
  ctx.globalCompositeOperation='source-over';
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(overlay,u,v,width,height,0,0,width,height);
  ctx.globalCompositeOperation='destination-in';
  ctx.setTransform(1,0,0,1,-u,-v);
  ctx.fillRect(u,v,width,height);
  ctx.setTransform(1,0,0,1,0,0);
  target.drawImage(patch,0,0,width,height,u,v,width,height);
 }
}
return {extend,padding,transfer};
})();
