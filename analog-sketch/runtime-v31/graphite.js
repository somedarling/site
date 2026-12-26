'use strict';
const GraphiteTransfer=(()=>{
 // Ported from the style-5 graphite brush in 文字工房. The grain hash,
 // contact falloff, flake geometry and pressure curve are shared in shape.
 const flakeTips=new Map();
 let cachedPixels=0;
 const paperMasks=new WeakMap();
 const patchSize=128;
 let patch;
 const grades={HB:{width:.84,dose:.72},'2B':{width:1,dose:.94},'4B':{width:1.10,dose:1.28},'6B':{width:1.14,dose:1.56}};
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
 const variant=index;
 const key=halfX+':'+halfY+':'+variant+':'+color+':'+Number(sideContact);
 if(flakeTips.has(key))return flakeTips.get(key);
 const centerX=halfX+2, centerY=halfY+2;
 const tip=document.createElement('canvas');
 tip.width=centerX*2;
 tip.height=centerY*2;
 const ctx=tip.getContext('2d'), seed=variant+31;
 const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16)-48);
 const radius=Math.sqrt(halfX*halfY);
 const count=Math.min(1550,Math.max(23,Math.ceil((sideContact?337:290)*(radius/20)**1.35)));
 for(let j=0;j<count;j++){
  const angle=2*Math.PI*grain(j,3,seed),radial=Math.sqrt(grain(j,15,seed));
  const u=sideContact?2*grain(j,3,seed)-1:Math.cos(angle)*radial;
  const v=sideContact?2*grain(j,15,seed)-1:Math.sin(angle)*radial;
  const x=centerX+halfX*u,y=centerY+halfY*v;
  const relief=.63*field(x,y,2.5,209)+.37*field(x,y,5.3,71);
  // Side contact is a flattened face, with a pressure ridge on one side of the lead.
  const face=Math.abs(u)**5+((v+.19*u+.12)/(.88+.10*u))**2;
  const edge=sideContact?face:radial*radial;
  if(edge>=1)continue;
  const contact=(1-edge)**(sideContact?.55:.46);
  const ridge=sideContact?1-.47*Math.abs(v+.30):1;
  const chance=(.39+.63*relief)*(.24+.87*contact)*ridge;
  if(grain(j,27,seed)>chance)continue;
  const rim=edge>.72;
  const size=(rim?.28:.38)+(rim?.32:.57)*grain(j,41,seed);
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
const tipRadii=[2,4,7,11,17,26,39,58,82];
function bucket(radius){
 return tipRadii.find(n=>n>=radius*.87)??tipRadii.at(-1);
}
function laidAmount(s,tx,ty){
 const tilt=clamp(Math.hypot(tx,ty)/78,0,1);
 const broad=s.hardness==='6B'?clamp((s.size-45)/100,0,.60):0;
 return Math.max(tilt,s.pencilTip==='side'?.88:broad);
}
function contactSize(s,p,lay){
 const grade=grades[s.hardness]||grades['2B'];
 const radius=Math.max(.58,s.size*(.076+.143*p**.66)*grade.width);
 return [mix(radius,s.size*(.34+.44*p)*grade.width,lay),
  mix(radius,s.size*(.088+.14*p)*grade.width,lay)];
}
function paint(ctx,s,x,y,f,tx,ty,direction,first,index){
 const lay=laidAmount(s,tx,ty),side=lay>.48;
 const angle=side?(Math.hypot(tx,ty)>10?Math.atan2(ty,tx):direction+Math.PI/2):0;
 const grade=grades[s.hardness]||grades['2B'];
 const [rx,ry]=contactSize(s,f,lay).map(radius=>radius*(first?.9:1));
 const hx=bucket(rx),hy=bucket(ry);
 const variant=(index+(s.graphitePhase&1))%(side?2:3);
 const ink=flakeTip(hx,hy,variant,s.color,side);
 const sx=rx/hx,sy=ry/hy;
 const relief=field(x,y,6.1,71);
 const contact=(s.hardness==='6B'?(.31+.69*f**.7):(.19+.81*f**.81))*(.87+.13*relief);
 ctx.save();
 ctx.translate(x,y);
 if(angle)ctx.rotate(angle);
 ctx.globalAlpha=clamp(contact*grade.dose*(1-.48*lay),0,1)*(.95+.05*relief);
 ctx.drawImage(ink,-ink.width*sx/2,-ink.height*sy/2,ink.width*sx,ink.height*sy);
 ctx.restore();
}
function extend(ctx,s,a,b,d){
 s.graphitePhase??=Math.round(a.x*23+a.y*47);
 s.graphiteSide??=s.pencilTip==='side'||Math.hypot(a.tx||0,a.ty||0)>24||(s.hardness==='6B'&&laidAmount(s,0,0)>.48);
 const dx=b.x-a.x,dy=b.y-a.y;
 const angle=d?Math.atan2(dy,dx):0;
 const tilted=(s.hardness==='6B'&&s.graphiteSide)||s.pencilTip==='side'||Math.hypot(a.tx||0,a.ty||0,b.tx||0,b.ty||0)>8;
 const spacing=tilted?Math.min(4.5,Math.max(.55,s.size*.072)):Math.min(2.45,Math.max(.54,s.size*.045));
 let distance=s.last?s.carry:0;
 while(distance<=d){
  const t=d?distance/d:1,index=s.index++;
  paint(ctx,s,mix(a.x,b.x,t),mix(a.y,b.y,t),clamp(mix(a.p,b.p,t),0,1),
   mix(a.tx||0,b.tx||0,t),mix(a.ty||0,b.ty||0,t),angle,!s.last&&distance===0,index);
  // Carry a deterministic irregular spacing across pointer events. Equal
  // intervals along adjacent sweeps can otherwise leave aligned stripes.
  distance+=spacing*(.69+.62*grain(index,s.graphitePhase,137));
 }
 s.carry=distance-d;
}
function padding(s,a,b){
 const pressure=clamp(Math.max(a.p,b.p),0,1);
 const lay=Math.max(laidAmount(s,a.tx||0,a.ty||0),laidAmount(s,b.tx||0,b.ty||0));
 return Math.max(...contactSize(s,pressure,lay))*1.18+3;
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
  const fraction=sideContact?.14+.81*contact:.62+.37*contact;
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
