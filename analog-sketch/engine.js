'use strict';
const Sketch = (() => {
 const papers = {
  smooth:['滑らかな白い紙','#fffdf7',5,2,15], news:['さら紙','#f3efdf',27,3,45],
  sketch:['スケッチブック','#faf5e9',30,4,58], fine:['水彩紙・細目','#faf6e9',36,4,63],
  medium:['水彩紙・中目','#f9f3e4',43,7,72], rough:['水彩紙・粗目','#f9f0dc',52,11,83]
 };
 const modes={pencil:'鉛筆',marker:'マーカー',ink:'ミリペン',crayon:'クレヨン',water:'水彩','water-pen':'水筆',eraser:'消しゴム'};
 const limits={pixels:8_500_000,layerPixels:12_500_000,edge:4400,layers:6,history:32*1024*1024};
 // The selected color determines each channel's dye transmission. A stroke
 // lays down a translucent film, so a second dye filters the light left by the first.
 const markerDye=color=>'#'+color.slice(1).match(/../g).map(channel=>{
  const v=parseInt(channel,16)/255;
  return Math.round(255*(.018+.982*v**1.43)).toString(16).padStart(2,'0');
 }).join('');
 const aqueous=tool=>tool==='water'||tool==='water-pen';
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mix=(a,b,t)=>a+(b-a)*t;
 const seed=(x,y,k=0)=>{let h=Math.imul(x+501+k,0x45d9f3b)^Math.imul(y+931,0x119de1f3);h=Math.imul(h^(h>>>16),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967296;};
 function noise(x,y,k){
  const a=Math.floor(x),b=Math.floor(y),fx=x-a,fy=y-b;
  return mix(mix(seed(a,b,k),seed(a+1,b,k),fx),mix(seed(a,b+1,k),seed(a+1,b+1,k),fx),fy);
 }
 const paperPreset=id=>{const [,color,grain,size,impact]=papers[id];return {preset:id,color,grain,size,impact};};
 const validSize=(w,h,count=1)=>Number.isInteger(w)&&Number.isInteger(h)&&w>=32&&h>=32&&w<=limits.edge&&h<=limits.edge&&w*h<=limits.pixels&&w*h*count<=limits.layerPixels;
 const united=(a,b)=>!a?b:!b?a:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),r:Math.max(a.r,b.r),b:Math.max(a.b,b.b)};
 class Paper {
  constructor(target){this.target=target;this.settings=paperPreset('sketch');this.tile=canvas(160,160);this.values=null;this.texture=null;this.graphiteCache=new Map();}
  set(settings,texture=this.texture){
   this.settings=settings;this.texture=texture;this.graphiteCache.clear();const c=this.tile,x=c.getContext('2d',{willReadFrequently:true});
   const image=x.createImageData(c.width,c.height);this.values=new Uint8Array(c.width*c.height);
   let source;
   if(texture){
    const repeats=Math.max(1,Math.round(22/settings.size));
    const side=Math.ceil(c.width/repeats),unit=canvas(side,side);
    unit.getContext('2d').drawImage(texture,0,0,side,side);
    x.clearRect(0,0,c.width,c.height);x.fillStyle=x.createPattern(unit,'repeat');x.fillRect(0,0,c.width,c.height);
    source=x.getImageData(0,0,c.width,c.height).data;
   }
   for(let y=0,i=0;y<c.height;y++)for(let z=0;z<c.width;z++,i++){
    const style=settings.preset, j=i*4;
    let v=.55*noise(z/settings.size,y/settings.size,7)+.28*noise(z/(settings.size*.47),y/(settings.size*.47),19)+.17*seed(z,y,11);
    if(style==='news')v=.65*v+.35*noise(z/(settings.size*2),y/1.5,37);
    if(style==='rough')v=Math.pow(v,1.25);
    if(source)v=mix(.55,(source[j]*.2126+source[j+1]*.7152+source[j+2]*.0722)/255,source[j+3]/255);
    this.values[i]=Math.round(v*255);
    const t=v-.51, shade=t<0?39:255;
    image.data[j]=image.data[j+1]=image.data[j+2]=shade;image.data[j+3]=Math.round(Math.abs(t)*settings.grain*1.5);
   }
   x.putImageData(image,0,0);this.paint(this.target);
  }
  tooth(x,y,tool){
   if(!this.values||!this.settings.impact)return 1;
   const n=((Math.floor(y)%160+160)%160)*160+(Math.floor(x)%160+160)%160;
   const v=this.values[n]/255, influence=this.settings.impact*this.settings.grain/10000;
   const weight={pencil:1.6,crayon:2.1,water:.75,marker:.2,ink:.15}[tool]||0;
   return clamp(1-(1-v)*influence*weight,.16,1.05);
  }
  graphite(color,hardness,pressure){
   const bin=Math.round(clamp(pressure,0,1)*6),key=color+hardness+bin;
   if(this.graphiteCache.has(key))return this.graphiteCache.get(key);
   const p=bin/6,firm={HB:.75,'2B':1,'4B':1.14}[hardness]||1;
   const c=canvas(160,160),ctx=c.getContext('2d'),img=ctx.createImageData(160,160);
   const [r,g,b]=color.slice(1).match(/../g).map(x=>parseInt(x,16));
   const coupling=Math.sqrt(this.settings.grain*this.settings.impact)/100;
   const threshold=.77-.51*p-(firm-1)*.20;
   for(let y=0,i=0;y<160;y++)for(let x=0;x<160;x++,i++){
    const profile=(this.values?.[i]??137)/255;
    const grit=seed(x,y,63)*.74+noise(x/2.9,y/2.9,51)*.26;
    const surface=mix(grit,profile*.68+grit*.32,clamp(coupling*1.42,0,.88));
    const contact=clamp((surface-threshold+.095)/.22,0,1);
    const density=(.24+.57*p)*firm*(.017+.90*contact+(.03+.06*p)*grit);
    const o=i*4;
    img.data[o]=r;img.data[o+1]=g;img.data[o+2]=b;img.data[o+3]=Math.round(255*clamp(density,0,.89));
   }
   ctx.putImageData(img,0,0);
   const pattern=ctx.createPattern(c,'repeat');
   this.graphiteCache.set(key,pattern);
   if(this.graphiteCache.size>42)this.graphiteCache.delete(this.graphiteCache.keys().next().value);
   return pattern;
  }
  paint(c){
   const x=c.getContext('2d');x.fillStyle=this.settings.color;x.fillRect(0,0,c.width,c.height);
   if(this.values&&this.settings.grain){x.fillStyle=x.createPattern(this.tile,'repeat');x.fillRect(0,0,c.width,c.height);}
  }
 }
 const textures=new Map();
 function crayonStamp(color,variant){
  const key=color+variant;
  if(textures.has(key))return textures.get(key);
  const n=40,c=canvas(n,n),x=c.getContext('2d'),pix=x.createImageData(n,n);
  const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16));
  for(let py=0,i=0;py<n;py++)for(let px=0;px<n;px++,i+=4){
   const a=(px+.5)*2/n-1,b=(py+.5)*2/n-1,d=Math.hypot(a,b);
   const broad=noise(px/6,py/6,13+variant),fine=seed(px,py,variant+40);
   const edge=clamp((.95-d+(broad-.5)*.15)*7,0,1);
   const alpha=edge*(fine> .42+(1-broad)*.20?.9:.055)*(.45+.5*broad);
   pix.data[i]=rgb[0];pix.data[i+1]=rgb[1];pix.data[i+2]=rgb[2];pix.data[i+3]=Math.round(255*clamp(alpha,0,1));
  }
  x.putImageData(pix,0,0);textures.set(key,c);if(textures.size>84)textures.delete(textures.keys().next().value);
  return c;
 }
 function markerShape(ctx,start,end,width,nib,scale){
  const dx=end.x-start.x,dy=end.y-start.y,d=Math.hypot(dx,dy);
  const angle=nib==='chisel'?-.49:(d?Math.atan2(dy,dx):0);
  const pressure=s=>width*(nib==='chisel'?.46:.50*(.36+.64*Math.sqrt(s.p)))*scale;
  const a=pressure(start),b=pressure(end),aspect=nib==='chisel'?.48:.87;
  ctx.beginPath();
  if(d){
   const bx=-dy/d,by=dx/d;
   const normal=Math.hypot((bx*Math.cos(angle)+by*Math.sin(angle)),(by*Math.cos(angle)-bx*Math.sin(angle))*aspect);
   ctx.moveTo(start.x+bx*a*normal,start.y+by*a*normal);ctx.lineTo(start.x-bx*a*normal,start.y-by*a*normal);
   ctx.lineTo(end.x-bx*b*normal,end.y-by*b*normal);ctx.lineTo(end.x+bx*b*normal,end.y+by*b*normal);ctx.closePath();
  }
  if(nib==='chisel'){
   const c=Math.cos(angle),s=Math.sin(angle);
   for(const [i,[u,v]] of [[-1,-1],[1,-1],[1,1],[-1,1]].entries()){
    const x=end.x+b*(u*c-v*aspect*s),y=end.y+b*(u*s+v*aspect*c);
    if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
   }
   ctx.closePath();
  }else{
   ctx.moveTo(end.x+Math.cos(angle)*b,end.y+Math.sin(angle)*b);
   ctx.ellipse(end.x,end.y,Math.max(.2,b),Math.max(.2,b*aspect),angle,0,Math.PI*2);
  }
  ctx.fill();
 }
 function pencilMark(ctx,paper,s,x,y,p,tx,ty,first){
  const tilt=clamp(Math.hypot(tx,ty)/90,0,.88),angle=tilt>.04?Math.atan2(ty,tx):0;
  const firm={HB:.80,'2B':1,'4B':1.15}[s.hardness]||1;
  const r=Math.max(.7,s.size*(.17+.30*Math.sqrt(p))*firm*(first?.82:1));
  const rx=r*(1+tilt*1.23);
  ctx.fillStyle=paper.graphite(s.color,s.hardness,p);
  ctx.globalAlpha=.42;
  ctx.beginPath();ctx.ellipse(x,y,rx,r,angle,0,Math.PI*2);ctx.fill();
  ctx.globalAlpha=.79;
  ctx.beginPath();ctx.ellipse(x,y,rx*.82,r*.80,angle,0,Math.PI*2);ctx.fill();
 }
 class Drawing {
  constructor(art,paperCanvas){this.art=art;this.paperCanvas=paperCanvas;this.paper=new Paper(paperCanvas);this.layers=[];this.stroke=null;this.water=null;this.waterJournal=null;this.undo=[];this.redo=[];}
  reset(w,h,layers=[]){
   if(!validSize(w,h,Math.max(1,layers.length)))throw Error('この試作版のキャンバス容量を超えています。');
   this.width=w;this.height=h;this.layers=layers.length?layers:[this.layer('レイヤー 1',w,h)];this.active=this.layers.length-1;
   for(const c of [this.art,this.paperCanvas]){c.width=w;c.height=h;}
   this.overlay=canvas(w,h);this.markerCore=null;this.undo=[];this.redo=[];this.stroke=null;this.water=null;this.waterJournal=null;
   this.paper.paint(this.paperCanvas);this.paint();
  }
  layer(name,w=this.width,h=this.height){return {name,opacity:1,image:canvas(w,h)};}
  addLayer(name){
   if(this.layers.length>=limits.layers||!validSize(this.width,this.height,this.layers.length+1))throw Error('この用紙で追加できるレイヤー数の上限です。');
   this.layers.push(this.layer(name));this.active=this.layers.length-1;return this.layers.at(-1);
  }
  paint(rect={x:0,y:0,r:this.width,b:this.height}){
   if(!rect)return;
   const {x,y,r,b}=rect,w=r-x,h=b-y,ctx=this.art.getContext('2d');
   if(w<=0||h<=0)return;
   ctx.clearRect(x,y,w,h);
   for(const [i,layer] of this.layers.entries()){
    ctx.globalAlpha=layer.opacity;
    if(this.stroke?.tool==='marker'&&i===this.active){
     this.previewMarker(ctx,layer,x,y,w,h);continue;
    }
    ctx.drawImage(layer.image,x,y,w,h,x,y,w,h);
    if(this.stroke && this.stroke.tool!=='eraser' && !aqueous(this.stroke.tool) && i===this.active){
     ctx.globalAlpha=this.stroke.opacity*layer.opacity;ctx.drawImage(this.overlay,x,y,w,h,x,y,w,h);
    }
   }
   ctx.globalAlpha=1;
  }
  markerDeposit(ctx,x,y,w,h,left=x,top=y){
   // Two opaque coverage masks give a thin feather and a uniform dye film.
   // The film is applied once per pass, including in the live preview.
   ctx.globalCompositeOperation='multiply';
   ctx.globalAlpha=this.stroke.opacity*.19;
   ctx.drawImage(this.overlay,x,y,w,h,left,top,w,h);
   ctx.globalAlpha=this.stroke.opacity*.33;
   ctx.drawImage(this.markerCore,x,y,w,h,left,top,w,h);
   ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
  }
  previewMarker(ctx,layer,x,y,w,h){
   const c=this.markerScratch||=(canvas(128,128)),target=c.getContext('2d');
   for(let top=y;top<y+h;top+=128)for(let left=x;left<x+w;left+=128){
    const sw=Math.min(128,x+w-left),sh=Math.min(128,y+h-top);
    target.clearRect(0,0,sw,sh);target.drawImage(layer.image,left,top,sw,sh,0,0,sw,sh);
    this.markerDeposit(target,left,top,sw,sh,0,0);
    ctx.drawImage(c,0,0,sw,sh,left,top,sw,sh);
   }
  }
  bounds(x,y,r){return {x:clamp(Math.floor(x-r),0,this.width),y:clamp(Math.floor(y-r),0,this.height),r:clamp(Math.ceil(x+r),0,this.width),b:clamp(Math.ceil(y+r),0,this.height)};}
  collect(rect, capture){
   const {x,y,r,b}=rect,tiles=this.stroke.tiles,ctx=this.layers[this.active].image.getContext('2d'),side=128;
   for(let ty=Math.floor(y/side);ty<Math.ceil(b/side);ty++)for(let tx=Math.floor(x/side);tx<Math.ceil(r/side);tx++){
    const key=ty*4096+tx;if(tiles.has(key))continue;
    const left=tx*side,top=ty*side,w=Math.min(side,this.width-left),h=Math.min(side,this.height-top);
    tiles.set(key,{x:left,y:top,w,h,before:capture?ctx.getImageData(left,top,w,h):null});
   }
  }
  captureWater(tile){
   if(!this.waterJournal)this.waterJournal={layer:this.water.layer,tiles:new Map()};
   const journal=this.waterJournal.tiles;
   const {x,y,w,h}=tile,key=y*this.width+x;
   if(journal.has(key))return;
   journal.set(key,{x,y,w,h,before:this.water.ctx.getImageData(x,y,w,h)});
  }
  record(layer,tiles){
   const beforeBytes=tiles.reduce((n,t)=>n+t.before.data.byteLength*2,0);
   if(!tiles.length)return false;
   this.redo=[];
   if(beforeBytes>limits.history){this.undo=[];this.historySkipped=true;return true;}
   this.undo.push({layer,tiles,bytes:beforeBytes});
   let total=this.undo.reduce((n,entry)=>n+entry.bytes,0);
   while(total>limits.history)total-=this.undo.shift().bytes;
   return true;
  }
  closeWaterJournal(commit=true){
   const journal=this.waterJournal;
   if(!journal)return false;
   this.waterJournal=null;
   const ctx=journal.layer.image.getContext('2d'),tiles=[];
   for(const t of journal.tiles.values()){
    if(!commit){
     ctx.putImageData(t.before,t.x,t.y);
     this.paint({x:t.x,y:t.y,r:t.x+t.w,b:t.y+t.h});continue;
    }
    t.after=ctx.getImageData(t.x,t.y,t.w,t.h);
    if(t.after.data.some((value,i)=>value!==t.before.data[i]))tiles.push(t);
   }
   return commit&&this.record(journal.layer,tiles);
  }
  waterPulse(){
   if(!this.water)return false;
   this.water.step();
   const changed=this.water.render()>0;
   if(!this.water.running&&!this.stroke){
    this.closeWaterJournal();this.water=null;
   }
   return changed;
  }
  dry(){
   if(!this.water)return false;
   this.closeWaterJournal();
   this.water.step(true);this.water.render();
   const changed=this.closeWaterJournal();
   this.water=null;return changed;
  }
  moveWater(s,point,render){
   if(!this.water)this.water=new WaterField(this,this.layers[this.active]);
   const a=s.last||point,dx=point.x-a.x,dy=point.y-a.y,d=Math.hypot(dx,dy);
   const step=Math.max(this.water.stride*.70,s.size*.18);
   let v=s.last?s.carry:0;
   while(v<=d){
    const t=d?v/d:1,p={x:mix(a.x,point.x,t),y:mix(a.y,point.y,t),p:mix(a.p,point.p,t)};
    if(this.water.tiles.size>=this.water.capacity&&!this.water.tile(Math.floor(p.x/this.water.stride),Math.floor(p.y/this.water.stride))){
     // Settle this field before moving to a disjoint region of a large canvas.
     this.water.step(true);this.water.render();
     this.water=new WaterField(this,this.layers[this.active]);
    }
    this.water.seed(s,p);v+=step;
   }
   s.carry=v-d;s.last=point;
   if(render)this.water.render();
  }
  begin(settings,point){
   if(this.stroke)return;
   this.historySkipped=false;
   if(aqueous(settings.tool))this.closeWaterJournal();
   else if(this.water)this.dry();
   if(settings.tool==='marker'&&!this.markerCore)this.markerCore=canvas(this.width,this.height);
   this.stroke={...settings,dye:settings.tool==='marker'?markerDye(settings.color):null,tiles:new Map(),dirty:null,last:null,carry:0,index:0};
   this.append(point);
  }
  append(point,render=true){
   const s=this.stroke;if(!s)return;
   const a=s.last||point,d=Math.hypot(point.x-a.x,point.y-a.y);
   // Ignore a sudden move through the margins. A resumed input starts a new segment.
   if(point.x<0||point.x>=this.width||point.y<0||point.y>=this.height){s.last=null;s.carry=0;return;}
   const width=s.size,tool=s.tool;
   if(aqueous(tool)){this.moveWater(s,point,render);return;}
   const pad=width*(tool==='marker'?.65:tool==='pencil'?1.17:1.65)+4;
   const area=united(this.bounds(a.x,a.y,pad),this.bounds(point.x,point.y,pad));
   const ctx=(tool==='eraser'?this.layers[this.active].image:this.overlay).getContext('2d');
   ctx.globalAlpha=1;ctx.fillStyle=s.color;ctx.strokeStyle=s.color;
   this.collect(area,tool==='eraser');
   if(tool==='marker'){
    const core=this.markerCore.getContext('2d');
    ctx.fillStyle=core.fillStyle=s.dye;
    markerShape(ctx,a,point,width,s.nib,1.055);
    markerShape(core,a,point,width,s.nib,.937);
   }else if(tool==='pencil'){
    const step=Math.max(.85,width*.20);
    let v=s.last?s.carry:0;
    while(v<=d){
     const t=d?v/d:1;
     pencilMark(ctx,this.paper,s,mix(a.x,point.x,t),mix(a.y,point.y,t),mix(a.p,point.p,t),
      mix(a.tx||0,point.tx||0,t),mix(a.ty||0,point.ty||0,t),s.index++===0);
     v+=step;
    }
    s.carry=v-d;
   }else if(tool==='eraser'||tool==='ink'){
    ctx.globalCompositeOperation=tool==='eraser'?'destination-out':'source-over';
    ctx.globalAlpha=tool==='eraser'?s.opacity:tool==='ink'?this.paper.tooth(point.x,point.y,tool):1;
    const line=tool==='ink'?width:width*(.55+.45*point.p);
    ctx.lineWidth=line;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
    if(d){ctx.moveTo(a.x,a.y);ctx.lineTo(point.x,point.y);ctx.stroke();}
    else{ctx.arc(point.x,point.y,line/2,0,Math.PI*2);ctx.fill();}
   }else{
    const step=Math.max(1.25,width*.17);
    let v=s.last?s.carry:0;
    while(v<=d){
     const t=d?v/d:1,p=mix(a.p,point.p,t),x=mix(a.x,point.x,t),y=mix(a.y,point.y,t);
     const j=s.index++,tooth=this.paper.tooth(x,y,tool);
     if(seed(j,3,31)<.53+.44*p*tooth){
      const radius=width*(.31+.22*p),alpha=.32+.55*p;
      ctx.globalAlpha=clamp(alpha*tooth,0,1);
      const tile=crayonStamp(s.color,j%4);
      ctx.save();ctx.translate(x,y);
      ctx.drawImage(tile,-radius,-radius,radius*2,radius*2);ctx.restore();
     }
     v+=step;
    }
    s.carry=v-d;
   }
   ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
   s.last=point;s.dirty=united(s.dirty,area);
   if(render)this.paint(area);
   return area;
  }
  finish(commit=true){
   const s=this.stroke;if(!s)return false;
   if(aqueous(s.tool)){
    this.stroke=null;
    const result=this.closeWaterJournal(commit);
    if(!commit||!this.water?.running)this.water=null;
    return result;
   }
   const layer=this.layers[this.active],ctx=layer.image.getContext('2d');
   const tiles=[...s.tiles.values()];
   const bytes=tiles.reduce((n,t)=>n+t.w*t.h*8,0);
   this.historySkipped=commit&&bytes>limits.history;
   if(commit&&s.dirty&&s.tool!=='eraser'){
    ctx.globalAlpha=s.opacity;
    ctx.globalCompositeOperation='source-over';
    for(const t of tiles){
     const {x,y,w,h}=t;
     if(!this.historySkipped)t.before=ctx.getImageData(x,y,w,h);
     if(s.tool==='marker')this.markerDeposit(ctx,x,y,w,h);
     else ctx.drawImage(this.overlay,x,y,w,h,x,y,w,h);
    }
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
   }
   this.stroke=null;
   const overlay=this.overlay.getContext('2d');
   for(const {x,y,w,h,before} of tiles){
    if(s.tool!=='eraser')overlay.clearRect(x,y,w,h);
    if(s.tool==='marker')this.markerCore.getContext('2d').clearRect(x,y,w,h);
    if(s.tool==='eraser'&&!commit)ctx.putImageData(before,x,y);
    this.paint({x,y,r:x+w,b:y+h});
   }
   if(commit&&tiles.length){
    this.redo=[];
    if(this.historySkipped)this.undo=[];
    else{
     for(const t of tiles)t.after=ctx.getImageData(t.x,t.y,t.w,t.h);
     this.undo.push({layer,tiles,bytes});
     let total=this.undo.reduce((n,u)=>n+u.bytes,0);
     while(total>limits.history)total-=this.undo.shift().bytes;
    }
   }
   return !!(commit&&s.dirty);
  }
  history(reverse){
   if(this.water){this.closeWaterJournal();this.water=null;}
   const from=reverse?this.undo:this.redo,to=reverse?this.redo:this.undo,entry=from.pop();
   if(!entry)return false;
   const ctx=entry.layer.image.getContext('2d');let rect;
   for(const t of entry.tiles){const image=reverse?t.before:t.after;ctx.putImageData(image,t.x,t.y);rect=united(rect,{x:t.x,y:t.y,r:t.x+image.width,b:t.y+image.height});}
   this.active=this.layers.indexOf(entry.layer);to.push(entry);this.paint(rect);return true;
  }
  output(withPaper){
   const c=canvas(this.width,this.height),x=c.getContext('2d');if(withPaper)this.paper.paint(c);
   for(const layer of this.layers){x.globalAlpha=layer.opacity;x.drawImage(layer.image,0,0);}
   x.globalAlpha=1;return c;
  }
 }
 const warm=(tool,color,paper,hardness)=>{
  if(tool==='pencil'&&paper)for(let i=0;i<=6;i++)paper.graphite(color,hardness,i/6);
  if(tool==='crayon')for(let i=0;i<4;i++)crayonStamp(color,i);
 };
 return {Drawing,papers,modes,limits,canvas,clamp,paperPreset,validSize,warm,mergeBounds:united};
})();
