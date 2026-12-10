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

 const absorbency={smooth:.32,news:.69,sketch:.49,fine:.66,medium:.75,rough:.82,washi:1};
 const bundles=[-1,-.64,-.33,-.06,.22,.52,.83];
 const fineBundles=[-.56,0,.56];
 function ribbon(ctx,from,to,amount){
  ctx.globalAlpha=clamp(amount);
  // A small tangent overlap closes sub-pixel joins without stamping a cap at every sample.
  const dx=to.x-from.x,dy=to.y-from.y,length=Math.hypot(dx,dy)||1;
  const ex=dx/length*.38,ey=dy/length*.38;
  ctx.beginPath();
  ctx.moveTo(from.x+from.nx*from.width-ex,from.y+from.ny*from.width-ey);
  ctx.lineTo(to.x+to.nx*to.width+ex,to.y+to.ny*to.width+ey);
  ctx.lineTo(to.x-to.nx*to.width+ex,to.y-to.ny*to.width+ey);
  ctx.lineTo(from.x-from.nx*from.width-ex,from.y-from.ny*from.width-ey);
  ctx.closePath();ctx.fill();
 }
 function brush(ctx,paper,s,a,b,d){
  const softness=(s.brushSoftness??65)/100,water=(s.brushWater??28)/100;
  const load=(s.brushLoad??72)/100,ink=(s.brushInk??81)/100;
  const uptake=absorbency[paper.settings.preset]??.5;
  const heading=d?Math.atan2(b.y-a.y,b.x-a.x):s.inkAngle??0;
  const bend=s.inkAngle===undefined?0:Math.atan2(Math.sin(s.inkAngle-heading),Math.cos(s.inkAngle-heading));
  s.inkAngle=heading+bend*.22;
  const vx=Math.cos(s.inkAngle),vy=Math.sin(s.inkAngle);
  const elapsed=Math.max(1,b.time-a.time);
  const speed=d/elapsed;
  const step=clamp(s.size*.11,.86,7);
  const fibres=s.size<13?fineBundles:bundles;
  s.inkRemaining??=load;
  let pos=s.last?s.carry:0;
  if(!s.last)s.inkNib=null;
  while(pos<=d){
   const t=d?pos/d:0,p=clamp(mix(a.p,b.p,t)),first=!s.inkNib;
   const x=mix(a.x,b.x,t),y=mix(a.y,b.y,t);
   const aperture=p**mix(1.37,.68,softness);
   const width=Math.max(.36,s.size*(.045+.53*aperture)/(1+.23*speed)*(first?.47:1));
   const tooth=paper.tooth(x,y,'brush'),remaining=s.inkRemaining;
   const depletion=step*(.28+.65*p)*(1+.48*uptake-.43*water)/Math.max(38,s.size*(11+21*load));
   const strength=ink*remaining*(.49+.51*p)**.74*(1-.33*water);
   const spread=water**1.8*uptake*strength;
   const splitting=(1-water)*(.36+.64*(1-remaining));
   const nib=[];
   for(const [i,lane] of fibres.entries()){
    const seed=field(x,y,4.2,93+i), fibre=field(x,y,2.6,210+i);
    const offset=lane*width*(.79+.29*splitting*seed);
    const cx=x-vy*offset,cy=y+vx*offset;
    const strand={x:cx,y:cy,nx:-vy,ny:vx,width:Math.max(.25,width*(.22-.052*Math.abs(lane))*
     (.63+.37*tooth+.26*water-.43*splitting*(1-fibre)))};
    const prev=s.inkNib?.[i];
    const contact=clamp(1-splitting*(1-seed)**2*(1.62+.75*Math.abs(lane)));
    const tip=s.brushTwoTone?(1-Math.abs(lane))**2*.4*remaining*Math.max(0,1-ink):0;
    if(spread>.023){
     const creep=(.32+width*.26)*spread*(.55+seed);
     const wet={...strand,x:cx+(seed-.5)*creep*2,y:cy+(fibre-.5)*creep*2,width:strand.width+creep};
     if(prev)ribbon(ctx,prev,wet,spread*.26);
    }
    const amount=clamp((strength+tip)*contact*(.63+.37*tooth));
    if(prev)ribbon(ctx,prev,strand,amount);
    else{
     ctx.globalAlpha=amount;
     ellipse(ctx,cx,cy,Math.max(.29,width*.33),strand.width,Math.atan2(vy,vx));
    }
    nib.push(strand);
   }
   s.inkNib=nib;
   s.inkRemaining=Math.max(0,remaining-depletion);
   pos+=step;
  }
  s.carry=pos-d;
 }
 return {wax,brush};
})();
