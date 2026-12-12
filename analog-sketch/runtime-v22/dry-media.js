'use strict';
const DryMedia=(()=>{
 const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
 const mix=(a,b,t)=>a+(b-a)*t;
 const paperTiles=new WeakMap();
 function grain(x,y,key){
  let hash=Math.imul(x+key*97,374761393)+Math.imul(y,668265263);
  hash=Math.imul(hash^(hash>>>13),1274126177);
  return ((hash^(hash>>>16))>>>0)/4294967296;
 }
 function field(x,y,scale,key){
  const u=x/scale,v=y/scale,a=Math.floor(u),b=Math.floor(v);
  return mix(mix(grain(a,b,key),grain(a+1,b,key),u-a),mix(grain(a,b+1,key),grain(a+1,b+1,key),u-a),v-b);
 }
 const rgb=color=>color.slice(1).match(/../g).map(channel=>parseInt(channel,16));

 function waxPattern(ctx,paper,color,level){
  let cache=paperTiles.get(paper);
  if(!cache||cache.values!==paper.values){
   cache={values:paper.values,patterns:new Map(),relief:new Float32Array(160*160*3)};
   const coupling=Math.sqrt(paper.settings.grain*paper.settings.impact)/100;
   for(let y=0,i=0;y<160;y++)for(let x=0;x<160;x++,i++){
    const tooth=(paper.values?.[i]??140)/255;
    const ridge=field(x,y,2.2,14),fibre=field(x,y,4.1,77);
    cache.relief[i*3]=ridge;
    cache.relief[i*3+1]=fibre;
    cache.relief[i*3+2]=.56*ridge+.21*fibre+.23*grain(x,y,28)+(tooth-.52)*coupling*.39;
   }
   paperTiles.set(paper,cache);
  }
  const key=color+level;
  if(cache.patterns.has(key))return cache.patterns.get(key);
  const tile=document.createElement('canvas');
  tile.width=tile.height=160;
  const surface=tile.getContext('2d'),pixels=surface.createImageData(tile.width,tile.height);
  const channels=rgb(color),pressure=level/7;
  for(let i=0,j=0;i<pixels.data.length;i+=4,j+=3){
   const ridge=cache.relief[j],fibre=cache.relief[j+1],relief=cache.relief[j+2];
   const coverage=clamp((relief-(.59-.41*pressure))*2.8);
   const contact=mix(.19+.18*pressure,1,coverage);
   const polish=Math.max(0,ridge-.58)*pressure*.22;
   for(let c=0;c<3;c++)pixels.data[i+c]=mix(channels[c]*(.91+.09*fibre),246,polish);
   pixels.data[i+3]=255*contact*(.66+.31*pressure);
  }
  surface.putImageData(pixels,0,0);
  const pattern=ctx.createPattern(tile,'repeat');
  cache.patterns.set(key,pattern);
  if(cache.patterns.size>32)cache.patterns.delete(cache.patterns.keys().next().value);
  return pattern;
 }
 function ellipse(ctx,x,y,rx,ry,angle){
  ctx.beginPath();ctx.ellipse(x,y,rx,ry,angle,0,Math.PI*2);ctx.fill();
 }
 function wax(ctx,paper,under,stroke,a,b,d){
  const angle=d>0?Math.atan2(b.y-a.y,b.x-a.x):0;
  const size=stroke.size,step=Math.max(.85,size*.16);
  stroke.waxTravel=(stroke.waxTravel||0)+d;
  if(stroke.waxTravel>=Math.max(22,size*.72)&&b.p>.36){
   stroke.waxTravel=0;
   const pixel=under.getImageData(Math.floor(b.x),Math.floor(b.y),1,1).data;
   if(pixel[3]>56)stroke.waxPickup={color:'rgb('+[...pixel.slice(0,3)].join(',')+')',amount:pixel[3]/255*.29*b.p};
  }
  let pos=stroke.last?stroke.carry:0;
  while(pos<=d){
   const t=d?pos/d:1,p=clamp(mix(a.p,b.p,t)),level=Math.round(p*7);
   const x=mix(a.x,b.x,t),y=mix(a.y,b.y,t),radius=Math.max(.46,size*(.24+.30*p));
   if(stroke.waxPickup?.amount>.012){
    ctx.fillStyle=stroke.waxPickup.color;ctx.globalAlpha=stroke.waxPickup.amount;
    ellipse(ctx,x,y,radius*.93,radius*.72,angle);
    stroke.waxPickup.amount*=Math.exp(-step/Math.max(8,size*.95));
   }
   ctx.fillStyle=waxPattern(ctx,paper,stroke.color,level);
   ctx.globalAlpha=.30+.65*p**.82;
   ellipse(ctx,x,y,radius*1.09,radius*.88,angle);
   pos+=step;
  }
  stroke.carry=pos-d;
 }
 return {wax};
})();
