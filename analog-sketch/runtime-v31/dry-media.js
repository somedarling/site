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

 function waxRelief(paper){
  const previous=paperTiles.get(paper);
  if(previous?.values===paper.values)return previous;
  const coupling=Math.sqrt(paper.settings.grain*paper.settings.impact)/100;
  const relief=new Float32Array(160*160);
  for(let y=0,i=0;y<160;y++)for(let x=0;x<160;x++,i++){
   const sheet=(paper.values?.[i]??140)/255;
   const peaks=.64*field(x,y,2.5,14)+.26*field(x,y,5.7,77)+.10*grain(x,y,28);
   relief[i]=mix(peaks*.72+.18,.61*sheet+.39*peaks,coupling);
  }
  const result={values:paper.values,relief,coupling};paperTiles.set(paper,result);return result;
 }
 function wax(ctx,paper,stroke,a,b,d){
  const {relief,coupling}=waxRelief(paper);
  const channels=stroke.waxColor??=rgb(stroke.color);
  const radius=p=>Math.max(.65,stroke.size*(.24+.28*p));
  // Each continuous segment evaluates the contact of the wax face with the
  // same paper coordinates. A pass keeps the strongest contact per pixel.
  // Overlapping segments therefore cannot print darker seams.
  const reach=Math.ceil(radius(Math.max(a.p,b.p))*1.24+2);
  const left=Math.max(0,Math.floor(Math.min(a.x,b.x)-reach));
  const top=Math.max(0,Math.floor(Math.min(a.y,b.y)-reach));
  const w=Math.min(ctx.canvas.width,Math.ceil(Math.max(a.x,b.x)+reach))-left;
  const h=Math.min(ctx.canvas.height,Math.ceil(Math.max(a.y,b.y)+reach))-top;
  if(w<=0||h<=0)return;
  const patch=ctx.getImageData(left,top,w,h),data=patch.data;
  const dx=b.x-a.x,dy=b.y-a.y,length2=d*d;
  let changed=false;
  for(let j=0,i=0;j<h;j++)for(let k=0;k<w;k++,i+=4){
   const x=left+k,y=top+j,px=x+.5-a.x,py=y+.5-a.y;
   const t=length2?clamp((px*dx+py*dy)/length2):1;
   const pressure=clamp(mix(a.p,b.p,t)),r=radius(pressure);
   const distance=Math.hypot(px-t*dx,py-t*dy);
   if(distance>r*1.23+1)continue;
   const tooth=relief[(y%160)*160+x%160];
   const uneven=field(x,y,9.1,46)-.5;
   const rim=r+(tooth-.47)*Math.min(8,r*.49)+uneven*Math.min(5,r*.26);
   const contact=clamp((rim-distance)/Math.max(1,r*.30));
   if(!contact)continue;
   const load=pressure*(.74+.26*contact);
   const valley=.53-.54*load-(1-coupling)*.095;
   const attached=clamp((tooth+uneven*.13-valley)*8.5);
   const dose=Math.round(255*contact*(.018+.982*attached)*(.60+.40*pressure**.7)*(.91+.09*tooth));
   if(dose<=data[i+3])continue;
   const waxBody=.83+.17*tooth;
   for(let c=0;c<3;c++)data[i+c]=channels[c]*waxBody;
   data[i+3]=dose;changed=true;
  }
  if(changed)ctx.putImageData(patch,left,top);
 }
 // Sample premultiplied pigment from a local patch. No paper pixels are read.
 function rub(ctx,paper,stroke,a,b,d,alphaLock,capture,mask){
  if(!d)return;
  const dx=(b.x-a.x)/d,dy=(b.y-a.y)/d;
  const finger=stroke.tool==='smudge', step=Math.max(2,stroke.size*.23);
  let dirty=false,offset=stroke.last?stroke.carry:0;
  while(offset<=d){
   const t=offset/d,p=mix(a.p,b.p,t),r=Math.max(1.5,stroke.size*(.28+.22*p));
   const x=Math.round(mix(a.x,b.x,t)),y=Math.round(mix(a.y,b.y,t));
   const reach=Math.max(1,Math.round(r*(finger?.38:.19)));
   const gap=Math.ceil(r)+reach+2;
   const l=Math.max(0,x-gap),u=Math.max(0,y-gap);
   const w=Math.min(ctx.canvas.width,x+gap+1)-l,h=Math.min(ctx.canvas.height,y+gap+1)-u;
   if(w>0&&h>0){
    const input=ctx.getImageData(l,u,w,h),out=ctx.createImageData(w,h);
    out.data.set(input.data);
    const src=input.data,dest=out.data;
    const backX=Math.round(dx*reach),backY=Math.round(dy*reach);
    const offsets=finger?[[-backX,-backY,.80],[0,0,.20]]:
     [[-backX,-backY,.40],[reach,0,.15],[-reach,0,.15],[0,reach,.15],[0,-reach,.15]];
    let changed=false;
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
     const xx=l+i,yy=u+j,q=((xx-x)**2+(yy-y)**2)/(r*r);
     if(q>=1)continue;
     const index=(j*w+i)*4,alpha=src[index+3]/255;
     if(alphaLock&&!alpha)continue;
     const tooth=(paper.values?.[(yy%160)*160+xx%160]??140)/255;
     const grip=1-(1-tooth)*paper.settings.grain*paper.settings.impact/17000;
     const amount=(1-q)**.7*grip*stroke.opacity*(.28+.72*p)*(finger?.77:.49);
     let weight=0,red=0,green=0,blue=0;
     for(const [sx,sy,fraction] of offsets){
      const v=(clamp(j+sy,0,h-1)*w+clamp(i+sx,0,w-1))*4;
      const sample=src[v+3]/255*fraction;
      weight+=sample;red+=src[v]*sample;green+=src[v+1]*sample;blue+=src[v+2]*sample;
     }
     const next=mix(alpha,weight,amount);
     if(next>0){
      dest[index]=mix(src[index]*alpha,red,amount)/next;
      dest[index+1]=mix(src[index+1]*alpha,green,amount)/next;
      dest[index+2]=mix(src[index+2]*alpha,blue,amount)/next;
     }
     if(!alphaLock)dest[index+3]=next*255;
     changed||=dest[index]!==src[index]||dest[index+1]!==src[index+1]||dest[index+2]!==src[index+2]||dest[index+3]!==src[index+3];
    }
    if(changed){capture({x:l,y:u,r:l+w,b:u+h});ctx.putImageData(out,l,u);Selection.preserveOutside(ctx,input,l,u,mask);dirty=true;}
   }
   offset+=step;
  }
  stroke.carry=offset-d;
  return dirty;
 }
 return {wax,rub};
})();
