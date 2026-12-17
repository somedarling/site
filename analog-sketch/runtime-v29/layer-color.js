'use strict';

const LayerColor = (() => {
 const controls=[
  ['hue','色相','°',180],['saturation','彩度','%',100],['lightness','明度','%',100],
  ['contrast','コントラスト','%',100],['temperature','色温度（青 ↔ 黄）','',100],
  ['red','シアン ↔ 赤','',100],['green','マゼンタ ↔ 緑','',100],['blue','黄 ↔ 青','',100]
 ];
 const clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value));
 const adjusted=values=>controls.some(([name])=>values[name]!==0);
 function correct(data,values){
  const hueOffset=values.hue/60,satMultiplier=1+values.saturation/100,lightness=values.lightness/100;
  const contrast=2**(values.contrast/100),warmth=values.temperature*.35;
  const offsets=[values.red*.50+warmth,values.green*.50+warmth*.12,values.blue*.50-warmth];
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
 return {controls,adjusted,correct};
})();
