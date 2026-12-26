'use strict';
const Sketch = (() => {
 const papers = {
  smooth:['滑らかな白い紙','#fffdf7',5,2,15], news:['さら紙','#f3efdf',27,3,45],
  sketch:['スケッチブック','#faf5e9',30,4,58], fine:['水彩紙・細目','#faf6e9',36,4,63],
  medium:['水彩紙・中目','#f9f3e4',43,7,72], rough:['水彩紙・粗目','#f9f0dc',52,11,83],
  washi:['和紙','#fbf7e9',29,7,74]
 };
 const modes={pencil:'鉛筆',marker:'マーカー',ink:'ミリペン',simple:'シンプルペン',crayon:'クレヨン',water:'水彩','water-pen':'水筆',blur:'ぼかし（擦筆）',smudge:'指先',eraser:'消しゴム'};
 const blends={normal:'source-over',multiply:'multiply',overlay:'overlay',glow:'lighter'};
 const limits={pixels:8_500_000,rasterPixels:24_000_000,edge:4400,history:32*1024*1024};
 const rubbing=tool=>tool==='blur'||tool==='smudge';
 const wetKind=tool=>tool==='marker'?'marker':tool==='water'||tool==='water-pen'?'water':null;
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
 const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const mix=(a,b,t)=>a+(b-a)*t;
 const seed=(x,y,k=0)=>{let h=Math.imul(x+501+k,0x45d9f3b)^Math.imul(y+931,0x119de1f3);h=Math.imul(h^(h>>>16),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967296;};
 function noise(x,y,k){
  const a=Math.floor(x),b=Math.floor(y),fx=x-a,fy=y-b;
  return mix(mix(seed(a,b,k),seed(a+1,b,k),fx),mix(seed(a,b+1,k),seed(a+1,b+1,k),fx),fy);
 }
 const paperPreset=id=>{const [,color,grain,size,impact]=papers[id];return {preset:id,color,grain,size,impact};};
 const validSize=(w,h)=>Number.isInteger(w)&&Number.isInteger(h)&&w>=32&&h>=32&&w<=limits.edge&&h<=limits.edge&&w*h<=limits.pixels;
 const revisions=new WeakMap();
 const rasterVersion=image=>revisions.get(image)??0;
 const touchRaster=image=>revisions.set(image,rasterVersion(image)+1);
 function layerCanvas(w,h){
  const image=canvas(w,h);
  if(!image.getContext('2d'))throw Error('端末のメモリが不足しているため、レイヤー画像を確保できません。');
  return image;
 }
 const united=(a,b)=>!a?b:!b?a:{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),r:Math.max(a.r,b.r),b:Math.max(a.b,b.b)};
 function contentCenter(image){
  const {width,height}=image,ctx=image.getContext('2d');
  let left=width,top=height,right=0,bottom=0;
  for(let y=0;y<height;y+=64){
   const rows=Math.min(64,height-y),pixels=ctx.getImageData(0,y,width,rows).data;
   for(let r=0,i=3;r<rows;r++)for(let x=0;x<width;x++,i+=4){
    if(!pixels[i])continue;
    left=Math.min(left,x);right=Math.max(right,x+1);
    top=Math.min(top,y+r);bottom=Math.max(bottom,y+r+1);
   }
  }
  return left>=right?{x:width/2,y:height/2}:{x:(left+right)/2,y:(top+bottom)/2};
 }
 function drawTransform(ctx,image,origin,{x,y,scale,scaleY=scale,angle,flipX,flipY}){
  ctx.save();
  ctx.translate(origin.x+x,origin.y+y);
  ctx.rotate(angle*Math.PI/180);
  ctx.scale(scale*(flipX?-1:1),scaleY*(flipY?-1:1));
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,-origin.x,-origin.y);
  ctx.restore();
 }
 class Paper {
  constructor(target){this.target=target;this.settings=paperPreset('sketch');this.tile=canvas(160,160);this.values=null;this.texture=null;}
  set(settings,texture=this.texture){
   this.settings=settings;this.texture=texture;const c=this.tile,x=c.getContext('2d',{willReadFrequently:true});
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
    if(style==='washi')v=mix(v,noise(z/12,y/2,57),.44);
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
  paint(c){
   const x=c.getContext('2d');x.fillStyle=this.settings.color;x.fillRect(0,0,c.width,c.height);
   if(this.values&&this.settings.grain){x.fillStyle=x.createPattern(this.tile,'repeat');x.fillRect(0,0,c.width,c.height);}
  }
 }
 class Drawing {
  constructor(art,paperCanvas){this.art=art;this.paperCanvas=paperCanvas;this.paper=new Paper(paperCanvas);this.showPaper=true;this.layers=[];this.stroke=null;this.wetField=null;this.wetJournal=null;this.undo=[];this.redo=[];}
  reset(w,h,layers=[]){
   if(!validSize(w,h))throw Error('この試作版のキャンバス容量を超えています。');
   this.width=w;this.height=h;this.layers=layers.length?layers:[this.layer('レイヤー 1')];this.composition=null;this.colorPreview=null;this.active=this.layers.length-1;
   for(const c of [this.art,this.paperCanvas]){c.width=w;c.height=h;}
   this.selection=null;this.overlay=canvas(w,h);this.undo=[];this.redo=[];this.stroke=null;this.wetField=null;this.wetJournal=null;
   this.paper.paint(this.paperCanvas);this.paint();
  }
  layer(name,image=null){
   return {name,opacity:1,blend:'normal',visible:true,clipped:false,alphaLock:false,image};
  }
  layerRasters(layer){
   return layer.parts?layer.parts.flatMap(part=>part.image?[part.image]:[]):layer.image?[layer.image]:[];
  }
  canAllocateRaster(extra=1){
   const count=this.layers.reduce((number,layer)=>number+this.layerRasters(layer).length,0);
   return this.width*this.height*(count+extra)<=limits.rasterPixels;
  }
  newRaster(){
   if(!this.canAllocateRaster())throw Error('描画済みレイヤーの画像容量に達しました。結合や消去で空きを作れます。');
   return layerCanvas(this.width,this.height);
  }
  changeLayers(change,bytes=0){
   const before={layers:this.layers,active:this.active,selection:this.selection};
   this.layers=[...this.layers];
   change();
   this.composition=null;
   const after={layers:this.layers,active:this.active,selection:this.selection};
   this.pushHistory({before,after,bytes});
  }
  select(mask){
   if(mask===this.selection)return;
   this.changeLayers(()=>{this.selection=mask;},mask?this.width*this.height*4:0);
  }
  editSelected(action,color){
   const index=this.active,layer=this.layers[index],source=layer.image,mask=this.selection;
   if(!mask||layer.parts)return;
   if(action==='clear'&&!source)return;
   if(action==='clear'&&layer.alphaLock)throw Error('透明度ロック中は消去できません。');
   if(!source&&!this.canAllocateRaster())throw Error('レイヤー画像の容量上限に達しました。');
   const image=action==='clear'?Selection.maskImage(source,mask,true):layerCanvas(this.width,this.height);
   if(action==='fill'){
    const fill=canvas(this.width,this.height),ctx=fill.getContext('2d');
    ctx.fillStyle=color;ctx.fillRect(0,0,this.width,this.height);ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);
    const target=image.getContext('2d');
    if(source)target.drawImage(source,0,0);
    if(layer.alphaLock)target.globalCompositeOperation='source-atop';
    target.drawImage(fill,0,0);target.globalCompositeOperation='source-over';
   }
   this.patchLayer(index,{image,freshRaster:false},this.rasterBytes(image));
  }
  pasteSelection(image,cut=false){
   if(!this.canAllocateRaster())throw Error('レイヤー画像の容量上限に達しました。');
   const original=this.layers[this.active];
   if(cut&&(original.parts||original.alphaLock))throw Error('透明度ロックまたは外観保持を解除してください。');
   this.changeLayers(()=>{
    if(cut)this.layers[this.active]={...original,image:Selection.maskImage(original.image,this.selection,true),freshRaster:false};
    this.layers.splice(this.active+1,0,this.layer(original.name+' の選択範囲',image));
    this.active++;
   },this.rasterBytes(image)*(cut?2:1));
  }
  addLayer(name,image=null){
   const layer=this.layer(name,image);
   this.changeLayers(()=>{this.layers.push(layer);this.active=this.layers.length-1;},this.rasterBytes(image));
   return layer;
  }
  rasterBytes(image){
   return image?this.width*this.height*4:0;
  }
  duplicateLayer(index){
   const original=this.layers[index],count=this.layerRasters(original).length;
   if(!this.canAllocateRaster(count))throw Error('描画済みレイヤーの画像容量に達しました。');
   const copy=layer=>{
    const image=layer.image?layerCanvas(this.width,this.height):null;
    if(image)image.getContext('2d').drawImage(layer.image,0,0);
    return {...layer,image,freshRaster:false};
   };
   const duplicate={...copy(original),name:original.name.slice(0,34)+' の複製'};
   if(original.parts)duplicate.parts=original.parts.map(copy);
   this.changeLayers(()=>{
    this.layers.splice(index+1,0,duplicate);this.active=index+1;
   },count*this.width*this.height*4);
  }
  patchLayer(index,patch,bytes=0,select=true){
   const layer=this.layers[index];
   if(Object.keys(patch).every(key=>layer[key]===patch[key]))return false;
   this.changeLayers(()=>{this.layers[index]={...layer,...patch};if(select)this.active=index;},bytes);
   return true;
  }
  removeLayer(index){
   if(this.layers.length<2)return;
   this.changeLayers(()=>{
    this.layers.splice(index,1);this.active=Math.min(index,this.layers.length-1);
   },this.layerRasters(this.layers[index]).length*this.width*this.height*4);
  }
  moveLayer(from,to){
   if(to<0||to>=this.layers.length)return;
   this.changeLayers(()=>{
    const [layer]=this.layers.splice(from,1);
    this.layers.splice(to,0,layer);this.active=to;
   });
  }
  clearLayer(index){
   const layer=this.layers[index],count=this.layerRasters(layer).length;
   if(count||layer.parts)this.patchLayer(index,{image:null,parts:undefined,freshRaster:false},count*this.width*this.height*4);
  }
  transformLayer(index,origin,values){
   const source=this.layers[index].image;
   if(!source)return;
   const image=layerCanvas(this.width,this.height);
   drawTransform(image.getContext('2d'),source,origin,values);
   this.patchLayer(index,{image,freshRaster:false},this.rasterBytes(image));
  }
  transformSelection(origin,values,frameOnly){
   const mask=this.selection,index=this.active,layer=this.layers[index];
   if(!mask)return;
   if(!frameOnly&&(layer.parts||layer.alphaLock))throw Error('透明度ロックまたは外観保持を解除してください。');
   const transformed=canvas(this.width,this.height);
   drawTransform(transformed.getContext('2d'),mask,origin,values);
   let image;
   if(!frameOnly&&layer.image){
    image=Selection.maskImage(layer.image,mask,true);
    const selected=Selection.maskImage(layer.image,mask);
    const ctx=image.getContext('2d');
    ctx.globalCompositeOperation='source-over';
    drawTransform(ctx,selected,origin,values);
    selected.width=0;
   }
   this.changeLayers(()=>{
    this.selection=transformed;
    if(image)this.layers[index]={...layer,image,freshRaster:false};
   },(image?2:1)*this.width*this.height*4);
  }
  transformCanvas(origin,values){
   const replacements=new Map();
   for(const source of this.layers.flatMap(layer=>this.layerRasters(layer))){
    const image=layerCanvas(this.width,this.height);
    drawTransform(image.getContext('2d'),source,origin,values);
    replacements.set(source,image);
   }
   const replace=part=>replacements.has(part.image)?{...part,image:replacements.get(part.image),freshRaster:false}:part;
   this.changeLayers(()=>{
    this.layers=this.layers.map(layer=>layer.parts?{...layer,parts:layer.parts.map(replace)}:replace(layer));
   },replacements.size*this.width*this.height*4);
  }
  mergeLayer(index){
   if(index<1)return;
   const lower=this.layers[index-1],upper=this.layers[index];
   if(!lower.visible||!upper.visible)return;
   const merged=this.layer(lower.name);
   const simple=!lower.parts&&!upper.parts&&!lower.clipped&&!upper.clipped&&!this.layers[index+1]?.clipped;
   const sameMode=lower.blend===upper.blend&&['normal','glow'].includes(lower.blend);
   if(simple&&sameMode){
    merged.blend=lower.blend;
    if(lower.image||upper.image){
     merged.image=layerCanvas(this.width,this.height);
     const pair=this.compositionLayers([lower,upper]);
     this.compose(merged.image.getContext('2d'),{x:0,y:0,r:this.width,b:this.height},false,pair);
     const candidate=[...this.layers];
     candidate.splice(index-1,2,merged);
     if(!this.matchesComposition(candidate)){merged.image.width=0;merged.image=null;}
    }
   }
   if(!merged.image&&(!simple||!sameMode||lower.image||upper.image)){
    // Preserve original blend operations at their original positions in the stack.
    merged.parts=[...(lower.parts??[lower]),...(upper.parts??[upper])];
   }
   const bytes=merged.parts?0:(this.layerRasters(lower).length+this.layerRasters(upper).length)*this.width*this.height*4;
   this.changeLayers(()=>{
    this.layers.splice(index-1,2,merged);this.active=index-1;
   },bytes);
  }
  matchesComposition(candidate){
   const side=256,a=canvas(side,side).getContext('2d',{willReadFrequently:true}),b=canvas(side,side).getContext('2d',{willReadFrequently:true});
   const original=this.compositionLayers(),replacement=this.compositionLayers(candidate);
   for(const withPaper of [this.showPaper,!this.showPaper]){
    for(let y=0;y<this.height;y+=side)for(let x=0;x<this.width;x+=side){
     const w=Math.min(side,this.width-x),h=Math.min(side,this.height-y),rect={x,y,r:x+w,b:y+h};
     a.setTransform(1,0,0,1,-x,-y);b.setTransform(1,0,0,1,-x,-y);
     this.compose(a,rect,withPaper,original);this.compose(b,rect,withPaper,replacement);
     const before=new Uint32Array(a.getImageData(0,0,w,h).data.buffer);
     const after=new Uint32Array(b.getImageData(0,0,w,h).data.buffer);
     if(before.some((pixel,i)=>pixel!==after[i]))return false;
    }
   }
   return true;
  }
  unmergeLayer(index){
   const layer=this.layers[index];
   if(!layer.parts)return;
   this.changeLayers(()=>{
    const parts=layer.visible?layer.parts:layer.parts.map(part=>({...part,visible:false}));
    this.layers.splice(index,1,...parts);this.active=index+parts.length-1;
   });
  }
  applyLayerColors(index,replacements){
   const layer=this.layers[index];
   const recolor=part=>replacements.has(part.image)?{...part,image:replacements.get(part.image),freshRaster:false}:part;
   const patch=layer.parts?{parts:layer.parts.map(recolor)}:recolor(layer);
   this.patchLayer(index,patch,replacements.size*this.width*this.height*4);
  }
  setPaper(settings,texture){
   this.paper.set(settings,texture);this.paint();
  }
  previewPaper(withPaper){
   this.showPaper=withPaper;this.paint();
  }
  paint(rect={x:0,y:0,r:this.width,b:this.height}){
   if(rect)this.compose(this.art.getContext('2d'),rect,this.showPaper);
  }
  compose(ctx,{x,y,r,b},withPaper,entries=this.composition??=this.compositionLayers()){
   const w=r-x,h=b-y;
   if(w<=0||h<=0)return;
   ctx.globalAlpha=1;ctx.globalCompositeOperation=blends.normal;
   ctx.clearRect(x,y,w,h);
   if(withPaper)ctx.drawImage(this.paperCanvas,x,y,w,h,x,y,w,h);
   for(const {layer,visible,mask} of entries){
    if(!visible||!layer.opacity||layer.clipped&&(!mask?.layer.image||!mask.visible||!mask.layer.opacity))continue;
    ctx.globalCompositeOperation=blends[layer.blend]||blends.normal;
    ctx.globalAlpha=layer.opacity;
    if(mask||this.liveStroke(layer))this.compositeLayerTiles(ctx,layer,mask?.layer,x,y,r,b);
    else ctx.drawImage(this.previewImage(layer),x,y,w,h,x,y,w,h);
   }
   ctx.globalAlpha=1;ctx.globalCompositeOperation=blends.normal;
  }
  compositionLayers(layers=this.layers){
   const result=[];
   let base=null;
   for(const row of layers)for(const layer of row.parts??[row]){
    const entry={layer,visible:row.visible&&layer.visible,mask:layer.clipped?base:null};
    if(!layer.clipped)base=entry;
    if(layer.image)result.push(entry);
   }
   return result;
  }
  previewImage(layer){return this.colorPreview?.get(layer.image)??layer.image;}
  liveStroke(layer){
   return this.stroke&&layer===this.layers[this.active]&&!this.stroke.direct&&!this.stroke.kind;
  }
  paintTile(tile,layer,x,y,w,h){
   const ctx=tile.getContext('2d');
   ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
   ctx.clearRect(0,0,w,h);ctx.drawImage(this.previewImage(layer),x,y,w,h,0,0,w,h);
   if(this.liveStroke(layer)){
    ctx.setTransform(1,0,0,1,-x,-y);ctx.globalAlpha=this.stroke.opacity;
    if(layer.alphaLock)ctx.globalCompositeOperation='source-atop';
    this.compositeStroke(ctx,x,y,w,h);
    ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;
   }
   return ctx;
  }
  compositeLayerTiles(target,layer,base,x,y,r,b){
   const size=256;
   this.previewTile??=canvas(size,size);
   const tile=this.previewTile;
   for(let v=y;v<b;v+=size)for(let u=x;u<r;u+=size){
    const w=Math.min(size,r-u),h=Math.min(size,b-v);
    const ctx=this.paintTile(tile,layer,u,v,w,h);
    if(base){
     ctx.globalCompositeOperation='destination-in';ctx.globalAlpha=base.opacity;
     if(this.liveStroke(base)){
      this.clipTile??=canvas(size,size);
      this.paintTile(this.clipTile,base,u,v,w,h);
      ctx.drawImage(this.clipTile,0,0,w,h,0,0,w,h);
     }else ctx.drawImage(this.previewImage(base),u,v,w,h,0,0,w,h);
    }
    target.drawImage(tile,0,0,w,h,u,v,w,h);
   }
  }
  compositeStroke(ctx,x,y,w,h){
   const apply=target=>{
    if(this.stroke.tool==='pencil')GraphiteTransfer.transfer(target,this.overlay,this.paper,this.stroke,x,y,w,h);
    else target.drawImage(this.overlay,x,y,w,h,x,y,w,h);
   };
   if(!this.selection){apply(ctx);return;}
   this.selectionPatch??=canvas(1,1);
   const patch=this.selectionPatch;patch.width=w;patch.height=h;
   const masked=patch.getContext('2d');masked.translate(-x,-y);apply(masked);
   masked.globalCompositeOperation='destination-in';
   masked.drawImage(this.selection,x,y,w,h,x,y,w,h);
   ctx.drawImage(patch,x,y);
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
  captureWet(tile){
   if(!this.wetJournal)this.wetJournal={layer:this.wetField.layer,tiles:new Map()};
   const journal=this.wetJournal.tiles;
   const {x,y,w,h}=tile,key=y*this.width+x;
   if(journal.has(key))return;
   journal.set(key,{x,y,w,h,before:this.wetField.ctx.getImageData(x,y,w,h)});
  }
  record(layer,tiles){
   const beforeBytes=tiles.reduce((n,t)=>n+t.before.data.byteLength*2,0);
   if(!tiles.length)return false;
   this.redo=[];
   if(beforeBytes>limits.history){this.undo=[];layer.freshRaster=false;this.historySkipped=true;return true;}
   this.recordRaster(layer,tiles,beforeBytes);
   return true;
  }
  recordRaster(layer,tiles,bytes){
   const firstImage=layer.freshRaster?layer.image:null;
   layer.freshRaster=false;
   this.pushHistory({layer,tiles,bytes,firstImage});
  }
  pushHistory(entry){
   this.redo=[];
   this.undo.push(entry);
   let total=this.undo.reduce((n,item)=>n+item.bytes,0);
   // Keep the most recent command even if a maximal canvas exceeds the history budget.
   while(this.undo.length>1&&(total>limits.history||this.undo.length>100))total-=this.undo.shift().bytes;
  }
  closeWetJournal(commit=true){
   const journal=this.wetJournal;
   if(!journal)return false;
   this.wetJournal=null;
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
  wetPulse(now,ms=Infinity){
   const field=this.wetField;
   if(!field)return false;
   const start=performance.now(),pending=field.painted.size>0;
   const s=this.stroke,point=s?.last;
   if(s?.kind==='marker'&&Number.isFinite(now)&&Number.isFinite(point?.time)&&now-point.time>110){
    const hold=clamp((now-point.time-110)/440,0,1);
    if(hold>s.hold){
     s.hold=hold;
     this.wetField.seedMarker(s,{...point,angle:s.angle,load:.59+.54*hold});
    }
   }
   if(!pending)field.step();
   const changed=field.render(Math.max(2,ms-(performance.now()-start)))>0;
   if(!field.running&&!field.painted.size&&!this.stroke){
    this.closeWetJournal();this.wetField=null;
   }
   return changed;
  }
  freezeWet(){
   const changed=this.closeWetJournal();
   this.wetField=null;
   return changed;
  }
  dry(){
   if(!this.wetField)return false;
   this.closeWetJournal();
   this.wetField.step(true);this.wetField.render();
   const changed=this.closeWetJournal();
   this.wetField=null;return changed;
  }
  moveWet(s,point,render){
   const marker=s.kind==='marker',layer=this.layers[this.active];
   if(!this.wetField)this.wetField=new WetField(this,layer,s.tool,s.size);
   const mixing=clamp((s.mixStrength??60)/100,0,1);
   this.wetField.mixStrength=mixing;
   const a=s.last||point,dx=point.x-a.x,dy=point.y-a.y,d=Math.hypot(dx,dy);
   let load;
   if(marker){
    if(d>.1){
     const elapsed=point.time-a.time;
     const instant=elapsed>0?1000*d/(Math.max(.5,elapsed)*Math.max(8,s.size)):9;
     // Smooth velocity in time instead of by event count.
     const weight=Number.isFinite(elapsed)?1-Math.exp(-Math.max(4,elapsed)/32):1;
     s.speed=mix(s.speed??instant,instant,weight);
     if(s.nib!=='chisel')s.angle=Math.atan2(dy,dx);
     s.hold=0;
    }
    load=.31+.74/(1+(s.speed??9)/6.2);
   }
   const step=Math.max(this.wetField.stride*.70,s.size*(marker?.13:.086));
   let v=s.last?s.carry:0;
   while(v<=d){
    const t=d?v/d:1,p={x:mix(a.x,point.x,t),y:mix(a.y,point.y,t),p:mix(a.p,point.p,t)};
    if(this.wetField.tiles.size>=this.wetField.capacity&&!this.wetField.tile(Math.floor(p.x/this.wetField.stride),Math.floor(p.y/this.wetField.stride))){
     // Settle the earlier area when a stroke exceeds the active tile budget.
     this.wetField.step(true);this.wetField.render();
     this.wetField=new WetField(this,layer,s.tool,s.size);
     this.wetField.mixStrength=mixing;
    }
    if(marker)this.wetField.seedMarker(s,{...p,load,angle:s.angle});
    else this.wetField.seed(s,s.tool==='water-pen'&&d>0?{...p,dx:dx/d,dy:dy/d}:p);
    v+=step;
   }
   s.carry=v-d;
   // Identical-position events should not restart the stationary-contact clock.
   if(!marker||!s.last||d>.1)s.last=point;
   if(render)this.wetField.render();
  }
  begin(settings,point){
   const layer=this.layers[this.active],wasEmpty=!layer.image;
   if(this.stroke||layer.parts||(settings.tool==='eraser'&&(wasEmpty||layer.alphaLock))||(rubbing(settings.tool)&&wasEmpty)||wasEmpty&&layer.alphaLock)return;
   if(wasEmpty){
    layer.image=this.newRaster();layer.freshRaster=true;this.composition=null;
   }
   this.historySkipped=false;
   const kind=wetKind(settings.tool);
   if(this.wetField && (!kind || this.wetField.marker!==(kind==='marker')))this.dry();
   else if(this.wetField)this.closeWetJournal();
   this.stroke={...settings,kind,direct:settings.tool==='eraser'||rubbing(settings.tool),wasEmpty,tiles:new Map(),dirty:null,last:null,carry:0,index:0,
    ...(kind?{pass:Symbol()}:{}),
    ...(['ink','simple','pencil','crayon'].includes(settings.tool)&&(settings.taperIn||settings.taperOut)?{taperParts:[],taperDistance:0}:{}),
    ...(kind==='marker'?{hold:0,angle:settings.nib==='chisel'?-.49:0}:{})};
   this.append(point);
  }
  onPaper(point){
   return point&&point.x>=0&&point.x<this.width&&point.y>=0&&point.y<this.height;
  }
  atPaperEdge(inside,outside){
   const x=this.width-.0001,y=this.height-.0001;
   const t=Math.max(0,Math.min(1,
    outside.x<0?inside.x/(inside.x-outside.x):outside.x>x?(x-inside.x)/(outside.x-inside.x):1,
    outside.y<0?inside.y/(inside.y-outside.y):outside.y>y?(y-inside.y)/(outside.y-inside.y):1));
   return {x:clamp(mix(inside.x,outside.x,t),0,x),y:clamp(mix(inside.y,outside.y,t),0,y),
    p:mix(inside.p,outside.p,t),time:mix(inside.time,outside.time,t),
    tx:mix(inside.tx||0,outside.tx||0,t),ty:mix(inside.ty||0,outside.ty||0,t)};
  }
  append(point,render=true){
   const s=this.stroke;if(!s)return;
   const previous=s.input;
   s.input=point;
   // Finish the segment at the paper edge and start a new one on re-entry.
   // Two outside samples never create a line across the paper.
   if(!this.onPaper(point)){
    const area=this.onPaper(previous)?this.appendInside(s,this.atPaperEdge(previous,point),render):undefined;
    s.last=null;s.carry=0;
    return area;
   }
   const entry=previous&&!this.onPaper(previous)
    ?this.appendInside(s,this.atPaperEdge(point,previous),render):undefined;
   return united(entry,this.appendInside(s,point,render));
  }
  taperSegment(s,a,b,begin,end,oldSize){
   const distance=Math.hypot(b.x-a.x,b.y-a.y);
   const steps=Math.max(1,Math.ceil(distance/Math.max(2,Math.min(8,oldSize*.3))));
   let area;
   for(let i=1;i<=steps;i++){
    const t=i/steps,at=begin+distance*t;
    const entering=s.taperIn?clamp(at/s.taperIn,0,1):1;
    const leaving=s.taperOut&&end!=null?clamp((end-at)/s.taperOut,0,1):1;
    s.size=oldSize*Math.max(.12,Math.sqrt(Math.min(entering,leaving)));
    const point={x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),p:mix(a.p,b.p,t),
     tx:mix(a.tx||0,b.tx||0,t),ty:mix(a.ty||0,b.ty||0,t)};
    area=united(area,this.appendInside(s,point,false,true));
   }
   return area;
  }
  taperAppend(s,point,render){
   const oldSize=s.size;
   let area;
   if(!s.last){
    s.taperParts.push([point]);s.taperDistance=0;
    s.size=oldSize*(s.taperIn?.12:1);
    area=this.appendInside(s,point,false,true);
   }else{
    const a=s.taperParts.at(-1).at(-1),distance=Math.hypot(point.x-a.x,point.y-a.y);
    if(!distance)return;
    s.taperParts.at(-1).push(point);
    area=this.taperSegment(s,a,point,s.taperDistance,null,oldSize);
    s.taperDistance+=distance;
   }
   s.size=oldSize;
   if(render)this.paint(area);
   return area;
  }
  taperFinish(s){
   if(!s.taperOut||!s.dirty||!s.taperParts.some(part=>part.length>1))return;
   const ctx=this.overlay.getContext('2d'),{x,y,r,b}=s.dirty,oldSize=s.size;
   ctx.clearRect(x,y,r-x,b-y);s.graphitePhase=undefined;s.graphiteSide=undefined;s.index=0;
   for(const part of s.taperParts){
    let total=0,begin=0;
    for(let i=1;i<part.length;i++)total+=Math.hypot(part[i].x-part[i-1].x,part[i].y-part[i-1].y);
    s.last=null;s.carry=0;s.size=oldSize*(s.taperIn?.12:1);
    this.appendInside(s,part[0],false,true);
    for(let i=1;i<part.length;i++){
     this.taperSegment(s,part[i-1],part[i],begin,total,oldSize);
     begin+=Math.hypot(part[i].x-part[i-1].x,part[i].y-part[i-1].y);
    }
   }
   s.size=oldSize;
  }
  appendInside(s,point,render,tapered=false){
   if(s.taperParts&&!tapered)return this.taperAppend(s,point,render);
   const a=s.last||point,d=Math.hypot(point.x-a.x,point.y-a.y);
   const width=s.size,tool=s.tool;
   if(s.kind){this.moveWet(s,point,render);return;}
   if(rubbing(tool)){
    const layer=this.layers[this.active],ctx=layer.image.getContext('2d');
    let area;
    const changed=DryMedia.rub(ctx,this.paper,s,a,point,d,layer.alphaLock,rect=>{
     this.collect(rect,true);area=united(area,rect);
    },this.selection);
    s.last=point;
    if(changed){s.dirty=united(s.dirty,area);if(render)this.paint(area);}
    return area;
   }
   const pad=tool==='pencil'?GraphiteTransfer.padding(s,a,point):tool==='simple'?width/2+2:width*1.65+4;
   const area=united(this.bounds(a.x,a.y,pad),this.bounds(point.x,point.y,pad));
   const ctx=(tool==='eraser'?this.layers[this.active].image:this.overlay).getContext('2d');
   ctx.globalAlpha=1;ctx.fillStyle=s.color;ctx.strokeStyle=s.color;
   this.collect(area,tool==='eraser');
   const before=tool==='eraser'&&this.selection?ctx.getImageData(area.x,area.y,area.r-area.x,area.b-area.y):null;
   if(tool==='pencil'){
    GraphiteTransfer.extend(ctx,s,a,point,d);
   }else if(tool==='eraser'||tool==='ink'||tool==='simple'){
    ctx.globalCompositeOperation=tool==='eraser'?'destination-out':'source-over';
    ctx.globalAlpha=tool==='eraser'?s.opacity:tool==='ink'?this.paper.tooth(point.x,point.y,tool):1;
    const line=tool==='eraser'?width*(.55+.45*point.p):width;
    ctx.lineWidth=line;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath();
    if(d){ctx.moveTo(a.x,a.y);ctx.lineTo(point.x,point.y);ctx.stroke();}
    else{ctx.arc(point.x,point.y,line/2,0,Math.PI*2);ctx.fill();}
   }else if(tool==='crayon'){
    DryMedia.wax(ctx,this.paper,s,a,point,d);
   }
   ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
   if(before)Selection.preserveOutside(ctx,before,area.x,area.y,this.selection);
   s.last=point;s.dirty=united(s.dirty,area);
   if(render)this.paint(area);
   return area;
  }
  finish(commit=true){
   const s=this.stroke;if(!s)return false;
   if(s.kind){
    this.wetField?.render();
    this.stroke=null;
    const result=this.closeWetJournal(commit);
    if(!commit||!this.wetField?.running)this.wetField=null;
    if(!commit&&s.wasEmpty)this.emptyRaster(this.layers[this.active]);
    return result;
   }
   const layer=this.layers[this.active],ctx=layer.image.getContext('2d');
   if(commit&&s.taperParts)this.taperFinish(s);
   const tiles=[...s.tiles.values()];
   const bytes=tiles.reduce((n,t)=>n+t.w*t.h*8,0);
   this.historySkipped=commit&&bytes>limits.history;
   if(commit&&s.dirty&&!s.direct){
    ctx.globalAlpha=s.opacity;
    ctx.globalCompositeOperation=layer.alphaLock?'source-atop':'source-over';
    for(const t of tiles){
     const {x,y,w,h}=t;
     if(!this.historySkipped)t.before=ctx.getImageData(x,y,w,h);
     this.compositeStroke(ctx,x,y,w,h);
    }
    ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
   }
   this.stroke=null;
   const overlay=this.overlay.getContext('2d');
   for(const {x,y,w,h,before} of tiles){
    if(!s.direct)overlay.clearRect(x,y,w,h);
    if(s.direct&&!commit)ctx.putImageData(before,x,y);
    this.paint({x,y,r:x+w,b:y+h});
   }
   if(!commit&&s.wasEmpty)this.emptyRaster(layer);
   if(commit&&tiles.length){
    touchRaster(layer.image);this.redo=[];
    if(this.historySkipped){this.undo=[];layer.freshRaster=false;}
    else{
     for(const t of tiles)t.after=ctx.getImageData(t.x,t.y,t.w,t.h);
     this.recordRaster(layer,tiles,bytes);
    }
   }
   return !!(commit&&s.dirty);
  }
  emptyRaster(layer){
   layer.image=null;layer.freshRaster=false;this.composition=null;
  }
  history(reverse){
   if(this.wetField)this.freezeWet();
   const from=reverse?this.undo:this.redo,to=reverse?this.redo:this.undo,entry=from.pop();
   if(!entry)return false;
   if(entry.before){
    const state=reverse?entry.before:entry.after;
    this.layers=[...state.layers];this.active=state.active;this.selection=state.selection??null;this.composition=null;to.push(entry);this.paint();return true;
   }
   const layer=entry.layer;
   if(entry.firstImage&&!reverse){layer.image=entry.firstImage;this.composition=null;}
   const ctx=layer.image.getContext('2d');let rect;
   for(const t of entry.tiles){const image=reverse?t.before:t.after;ctx.putImageData(image,t.x,t.y);rect=united(rect,{x:t.x,y:t.y,r:t.x+image.width,b:t.y+image.height});}
   touchRaster(layer.image);
   if(entry.firstImage&&reverse)this.emptyRaster(layer);
   this.active=this.layers.indexOf(layer);to.push(entry);this.paint(rect);return true;
  }
  output(withPaper){
   const c=canvas(this.width,this.height);
   this.compose(c.getContext('2d'),{x:0,y:0,r:this.width,b:this.height},withPaper);
   return c;
  }
 }
 return {Drawing,papers,modes,blends,limits,canvas,clamp,paperPreset,validSize,layerCanvas,rasterVersion,touchRaster,mergeBounds:united,contentCenter,drawTransform};
})();
