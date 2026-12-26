'use strict';
const Selection=(()=>{
 const make=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 const context=c=>c.getContext('2d',{willReadFrequently:true});
 function shape(w,h,kind,points){
  const mask=make(w,h),ctx=context(mask),a=points[0],b=points.at(-1);
  ctx.beginPath();
  if(kind==='rectangle')ctx.rect(Math.min(a.x,b.x),Math.min(a.y,b.y),Math.abs(b.x-a.x),Math.abs(b.y-a.y));
  if(kind==='ellipse'&&a.x!==b.x&&a.y!==b.y)ctx.ellipse((a.x+b.x)/2,(a.y+b.y)/2,Math.abs(b.x-a.x)/2,Math.abs(b.y-a.y)/2,0,0,2*Math.PI);
  if(kind==='lasso'){ctx.moveTo(a.x,a.y);for(const p of points)ctx.lineTo(p.x,p.y);ctx.closePath();}
  ctx.fill();return mask;
 }
 function byColor(source,w,h,x,y,tolerance,contiguous){
  const mask=make(w,h),ctx=context(mask),output=ctx.createImageData(w,h);
  const data=source?context(source).getImageData(0,0,w,h).data:null;
  const index=Math.floor(y)*w+Math.floor(x),ref=index*4,a=data?.[ref+3]??0;
  const threshold=tolerance*2.55;
  const match=i=>{
   if(!data)return true;
   const p=i*4,alpha=data[p+3];
   if(Math.abs(alpha-a)>threshold)return false;
   for(let c=0;c<3;c++)if(Math.abs(data[p+c]*alpha-data[ref+c]*a)>threshold*255)return false;
   return true;
  };
  const selected=output.data;
  if(contiguous){
   const queue=new Int32Array(w*h);
   let head=0,end=0;
   const visit=i=>{const p=i*4+3;if(selected[p]||!match(i))return;selected[p]=255;queue[end++]=i;};
   visit(index);
   while(head<end){
    const i=queue[head++];
    if(i%w)visit(i-1);
    if(i%w<w-1)visit(i+1);
    if(i>=w)visit(i-w);
    if(i<w*(h-1))visit(i+w);
   }
  }else for(let i=0;i<w*h;i++)if(match(i))selected[i*4+3]=255;
  ctx.putImageData(output,0,0);return mask;
 }
 function combine(old,added,mode){
  if(mode==='replace')return added;
  const result=make(added.width,added.height),ctx=context(result);
  if(old)ctx.drawImage(old,0,0);
  ctx.globalCompositeOperation=mode==='subtract'?'destination-out':'source-over';
  ctx.drawImage(added,0,0);return result;
 }
 function all(w,h){
  const result=make(w,h);context(result).fillRect(0,0,w,h);return result;
 }
 function maskImage(image,mask,erase=false){
  const out=make(mask.width,mask.height),ctx=context(out);
  if(image)ctx.drawImage(image,0,0);
  ctx.globalCompositeOperation=erase?'destination-out':'destination-in';
  ctx.drawImage(mask,0,0);return out;
 }
 function preserveOutside(ctx,before,x,y,mask){
  if(!mask)return;
  const {width:w,height:h}=before;
  const coverage=context(mask).getImageData(x,y,w,h).data;
  if(!coverage.some((v,i)=>i%4===3&&v!==255))return;
  const after=ctx.getImageData(x,y,w,h),a=before.data,b=after.data;
  for(let i=0;i<b.length;i+=4){
   const f=coverage[i+3]/255;
   if(f===1)continue;
   if(f===0){for(let c=0;c<4;c++)b[i+c]=a[i+c];continue;}
   const alphaA=a[i+3]*(1-f),alphaB=b[i+3]*f,total=alphaA+alphaB;
   for(let c=0;c<3;c++)b[i+c]=total?(a[i+c]*alphaA+b[i+c]*alphaB)/total:0;
   b[i+3]=total;
  }
  ctx.putImageData(after,x,y);
 }
 function outline(target,mask){
  const ctx=context(target),{width:w,height:h}=target;ctx.clearRect(0,0,w,h);
  if(!mask)return;
  const source=context(mask).getImageData(0,0,w,h).data,out=ctx.createImageData(w,h);
  const has=(x,y)=>x>=0&&x<w&&y>=0&&y<h&&source[(y*w+x)*4+3]>=128;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   if(!has(x,y)||has(x-1,y)&&has(x+1,y)&&has(x,y-1)&&has(x,y+1))continue;
   const i=(y*w+x)*4;out.data[i]=out.data[i+1]=out.data[i+2]=(x+y)%10<5?255:28;out.data[i+3]=255;
  }
  ctx.putImageData(out,0,0);
 }
 function resize(mask,radius,shrink){
  if(!radius)return mask;
  const {width:w,height:h}=mask,d=context(mask).getImageData(0,0,w,h).data;
  const buffer=new Uint8Array(w*h),result=make(w,h),ctx=context(result),out=ctx.createImageData(w,h);
  // Square morphology with a streaming maximum/minimum on each axis.
  function pass(lines,length,read,write){
   const deque=new Int32Array(length);
   for(let line=0;line<lines;line++){
    let head=0,tail=0,added=-1;
    for(let i=0;i<length;i++){
     while(added<Math.min(length-1,i+radius)){
      added++;
      const value=read(line,added);
      while(tail>head&&(shrink?read(line,deque[tail-1])>=value:read(line,deque[tail-1])<=value))tail--;
      deque[tail++]=added;
     }
     while(deque[head]<i-radius)head++;
     write(line,i,shrink&&(i-radius<0||i+radius>=length)?0:read(line,deque[head]));
    }
   }
  }
  pass(h,w,(y,x)=>d[(y*w+x)*4+3],(y,x,v)=>{buffer[y*w+x]=v;});
  pass(w,h,(x,y)=>buffer[y*w+x],(x,y,v)=>{out.data[(y*w+x)*4+3]=v;});
  ctx.putImageData(out,0,0);return result;
 }
 return {shape,byColor,combine,all,maskImage,preserveOutside,outline,resize};
})();
