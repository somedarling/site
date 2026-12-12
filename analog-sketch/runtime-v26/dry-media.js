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
    const ridge=field(x,y,3.3,14),fibre=field(x,y,7.2,77);
    cache.relief[i*3]=ridge;
    cache.relief[i*3+1]=fibre;
    cache.relief[i*3+2]=.57*ridge+.26*fibre+.17*grain(x,y,28)+(tooth-.52)*coupling*.53;
   }
   paperTiles.set(paper,cache);
  }
  const key=color+level;
  if(cache.patterns.has(key))return cache.patterns.get(key);
  const tile=document.createElement('canvas');
  tile.width=tile.height=160;
  const surface=tile.getContext('2d'),pixels=surface.createImageData(tile.width,tile.height);
  const channels=rgb(color),pressure=level/4;
  for(let i=0,j=0;i<pixels.data.length;i+=4,j+=3){
   const ridge=cache.relief[j],fibre=cache.relief[j+1],relief=cache.relief[j+2];
   const coverage=clamp((relief-(.60-.40*pressure))*3.3);
   const contact=mix(.17+.24*pressure,1,coverage);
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
 function contactPath(ctx,tip,previous){
  const {x,y,dx,dy,left,right,heel}=tip,nx=-dy,ny=dx;
  ctx.beginPath();
  if(previous){
   ctx.moveTo(previous.x-previous.dy*previous.left,previous.y+previous.dx*previous.left);
   ctx.lineTo(x+nx*left,y+ny*left);
  }else{
   ctx.moveTo(x+nx*left*.46-dx*heel,y+ny*left*.46-dy*heel);
   ctx.lineTo(x+nx*left,y+ny*left);
  }
  ctx.lineTo(x+nx*left*.66+dx*heel*.69,y+ny*left*.66+dy*heel*.69);
  ctx.lineTo(x-nx*right*.55+dx*heel*.83,y-ny*right*.55+dy*heel*.83);
  ctx.lineTo(x-nx*right,y-ny*right);
  if(previous)ctx.lineTo(previous.x+previous.dy*previous.right,previous.y-previous.dx*previous.right);
  else ctx.lineTo(x-nx*right*.39-dx*heel*.82,y-ny*right*.39-dy*heel*.82);
  ctx.closePath();
 }
 function dragWax(ctx,under,tip,pressure){
  const {x,y,dx,dy,left,right}=tip;
  const reach=Math.ceil(Math.max(left,right)*1.6+4);
  const distance=Math.min(10,Math.max(1.5,(left+right)*.22));
  const sx=Math.floor(x-reach-dx*distance),sy=Math.floor(y-reach-dy*distance);
  const fromX=Math.max(0,sx),fromY=Math.max(0,sy);
  const w=Math.min(under.width,sx+2*reach)-fromX,h=Math.min(under.height,sy+2*reach)-fromY;
  if(w<=0||h<=0)return;
  // Copy a little of the previous contact's color forward without reading pixels back to JavaScript.
  ctx.save();ctx.clip();ctx.globalAlpha=.17*pressure;
  ctx.drawImage(under,fromX,fromY,w,h,fromX+dx*distance,fromY+dy*distance,w,h);
  ctx.restore();
 }
 function wax(ctx,paper,under,stroke,a,b,d){
  if(!stroke.last)stroke.waxTip=null;
  const previous=stroke.waxTip;
  const dx=d>0?(b.x-a.x)/d:previous?.dx??1,dy=d>0?(b.y-a.y)/d:previous?.dy??0;
  const size=stroke.size,step=Math.max(.8,Math.min(5,size*.15));
  let pos=stroke.last?stroke.carry:0;
  while(pos<=d){
   const t=d?pos/d:1,p=clamp(mix(a.p,b.p,t)),level=Math.round(p*4);
   const x=mix(a.x,b.x,t),y=mix(a.y,b.y,t);
   const radius=Math.max(.54,size*(.23+.28*p)),rugged=Math.min(radius*.30,3.2)*(1-.33*p);
   const left=radius+(field(x,y,5.5,177)-.40)*rugged;
   const right=radius+(field(x,y,6.3,231)-.51)*rugged;
   const tip={x,y,dx,dy,left,right,heel:Math.max(.5,radius*.30)};
   contactPath(ctx,tip,stroke.waxTip);
   const index=stroke.index++;
   if(stroke.waxTip&&p>.48&&size>7&&grain(index,31,159)>.47)dragWax(ctx,under,tip,p);
   ctx.fillStyle=waxPattern(ctx,paper,stroke.color,level);
   ctx.globalAlpha=.35+.60*p**.76;
   ctx.fill();
   stroke.waxTip=tip;
   pos+=step*(.70+.60*grain(index,47,193));
  }
  stroke.carry=pos-d;
 }
 return {wax};
})();
