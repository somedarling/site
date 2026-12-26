'use strict';

const LayerColor = (() => {
 const controls=[
  ['hue','色相','°',180],['saturation','彩度','%',100],['lightness','明度','%',100],
  ['brightness','明るさ','%',100],['contrast','コントラスト','%',100],['temperature','色温度（青 ↔ 黄）','',100],
  ['tint','色かぶり（緑 ↔ マゼンタ）','',100],['red','シアン ↔ 赤','',100],['green','マゼンタ ↔ 緑','',100],['blue','黄 ↔ 青','',100]
 ];
 const clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value));
 const adjusted=values=>controls.some(([name])=>(values[name]??0)!==0);
 function correct(data,values){
  const hueOffset=values.hue/60,satMultiplier=1+values.saturation/100,lightness=values.lightness/100;
  const contrast=2**(values.contrast/100),warmth=values.temperature*.35;
  const tint=(values.tint??0)*.38, brightness=(values.brightness??0)*1.27;
  const offsets=[values.red*.50+warmth+tint+brightness,values.green*.50+warmth*.12-tint+brightness,values.blue*.50-warmth+tint+brightness];
  const useHsl=hueOffset!==0||satMultiplier!==1||lightness!==0;
  for(let i=0;i<data.length;i+=4){
   if(data[i+3]===0)continue;
   let r=data[i],g=data[i+1],b=data[i+2];
   if(useHsl){
    r/=255;g/=255;b/=255;
    const high=Math.max(r,g,b),low=Math.min(r,g,b),range=high-low;
    let h=0,s=0,l=(high+low)/2;
    if(range){
     h=high===r?(g-b)/range:high===g?2+(b-r)/range:4+(r-g)/range;
     s=range/(1-Math.abs(2*l-1));
    }
    h=((h+hueOffset)%6+6)%6;
    s=clamp(s*satMultiplier);
    l=lightness>=0?l+(1-l)*lightness:l*(1+lightness);
    const chroma=(1-Math.abs(2*l-1))*s,mid=chroma*(1-Math.abs(h%2-1)),base=l-chroma/2;
    switch(Math.floor(h)){
     case 0:r=chroma;g=mid;b=0;break;
     case 1:r=mid;g=chroma;b=0;break;
     case 2:r=0;g=chroma;b=mid;break;
     case 3:r=0;g=mid;b=chroma;break;
     case 4:r=mid;g=0;b=chroma;break;
     default:r=chroma;g=0;b=mid;
    }
    r=(r+base)*255;g=(g+base)*255;b=(b+base)*255;
   }
   data[i]=(r-127.5)*contrast+127.5+offsets[0];
   data[i+1]=(g-127.5)*contrast+127.5+offsets[1];
   data[i+2]=(b-127.5)*contrast+127.5+offsets[2];
  }
 }
 const rgb=hex=>hex.slice(1).match(/../g).map(value=>parseInt(value,16));
 function filter(data,settings){
  const {mode,strength}=settings;
  const color=rgb(settings.color),table=mode==='gradient'?settings.table??SketchGradient.table(settings.points,settings.space):null;
  for(let i=0;i<data.length;i+=4){
   const a=data[i+3]/255;
   if(!a)continue;
   const luma=(data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722)/255;
   if(mode==='white'){
    const white=Math.min(data[i],data[i+1],data[i+2])/255*strength,ink=1-white;
    data[i+3]=a*ink*255;
    for(let c=0;c<3;c++)data[i+c]=ink?(data[i+c]-white*255)/ink:0;
    continue;
   }
   let target=color,amount=strength;
   if(mode==='mono')target=color.map(channel=>channel+(255-channel)*luma);
   if(table){
    target=table[Math.round((settings.reverse?1-luma:luma)*255)];
    amount*=target[3];
   }
   for(let c=0;c<3;c++)data[i+c]+=(target[c]-data[i+c])*amount;
  }
 }
 // Three separable box passes approximate a Gaussian. Work in premultiplied
 // color, sample transparent pixels at the canvas edge, then unpremultiply.
 async function gaussian(source,result,radius,alive){
  const w=source.width,h=source.height,n=w*h,ctx=result.getContext('2d');
  const input=source.getContext('2d').getImageData(0,0,w,h),out=ctx.createImageData(w,h);
  const a=new Float32Array(n),b=new Float32Array(n);
  const spread=Math.max(1,Math.round(radius*.7)),diameter=2*spread+1;
  let deadline=performance.now()+12;
  for(const c of [3,0,1,2]){
   for(let i=0;i<n;i++)a[i]=c===3?input.data[4*i+3]:input.data[4*i+c]*input.data[4*i+3]/255;
   for(let pass=0;pass<6;pass++){
    const horizontal=pass%2===0,from=horizontal?a:b,to=horizontal?b:a;
    const length=horizontal?w:h,lines=horizontal?h:w,step=horizontal?1:w;
    for(let line=0;line<lines;line++){
     const start=horizontal?line*w:line;
     let sum=0;
     for(let j=0;j<=Math.min(spread,length-1);j++)sum+=from[start+j*step];
     for(let j=0;j<length;j++){
      to[start+j*step]=sum/diameter;
      if(j+spread+1<length)sum+=from[start+(j+spread+1)*step];
      if(j>=spread)sum-=from[start+(j-spread)*step];
     }
     if(line%16===0&&performance.now()>deadline){
      await new Promise(requestAnimationFrame);
      if(!alive())return false;
      deadline=performance.now()+12;
     }
    }
   }
   for(let i=0;i<n;i++){
    if(c===3)out.data[4*i+3]=a[i];
    else if(out.data[4*i+3])out.data[4*i+c]=a[i]*255/out.data[4*i+3];
   }
  }
  if(!alive())return false;
  ctx.putImageData(out,0,0);return true;
 }
 return {controls,adjusted,correct,filter,gaussian};
})();
