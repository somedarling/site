'use strict';
const SketchGradient=(()=>{
 const clamp=(x,low=0,high=1)=>Math.min(high,Math.max(low,x));
 const mix=(a,b,t)=>a+(b-a)*t;
 const rgb=hex=>hex.slice(1).match(/../g).map(n=>parseInt(n,16)/255);
 const hex=rgb=>'#'+rgb.map(n=>Math.round(clamp(n)*255).toString(16).padStart(2,'0')).join('');
 function hsl(h,s,l){
  const f=n=>{
   const k=(n+h/30+24)%12;
   return l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1));
  };
  return hex([f(0),f(8),f(4)]);
 }
 function hue(color){
  const [r,g,b]=rgb(color),max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
  if(!delta)return null;
  return (360+60*(max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4))%360;
 }
 const palettes=[[0,13,26,40,55],[0,14,0,170,185],[0,119,139,239,0],[0,0,0,0,0]];
 function generate(mode,values,locks){
  const anchor=values.find((_,i)=>locks[i]);
  const base=(anchor?hue(anchor):null)??Math.random()*360;
  const offsets=palettes[Math.floor(Math.random()*palettes.length)];
  const tone=[.29,.43,.56,.70,.84],saturation=.42+Math.random()*.31;
  return values.map((value,i)=>{
   if(locks[i])return value;
   const j=Math.round(i*4/Math.max(1,values.length-1));
   return mode==='random'?hsl(Math.random()*360,.20+Math.random()*.76,.16+Math.random()*.73):
    hsl(base+offsets[j]+(Math.random()-.5)*9,clamp(saturation+(Math.random()-.5)*.23),clamp(tone[j]+(Math.random()-.5)*.09));
  });
 }
 const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
 const encode=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
 function toLab(color){
  const [r,g,b]=color.map(linear);
  const l=Math.cbrt(.4122214708*r+.5363325363*g+.0514459929*b);
  const m=Math.cbrt(.2119034982*r+.6806995451*g+.1073969566*b);
  const s=Math.cbrt(.0883024619*r+.2817188376*g+.6299787005*b);
  return [.2104542553*l+.793617785*m-.0040720468*s,1.9779984951*l-2.428592205*m+.4505937099*s,.0259040371*l+.7827717662*m-.808675766*s];
 }
 function fromLab([L,A,B]){
  const l=(L+.3963377774*A+.2158037573*B)**3;
  const m=(L-.1055613458*A-.0638541728*B)**3;
  const s=(L-.0894841775*A-1.291485548*B)**3;
  return [4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s].map(v=>clamp(encode(v)));
 }
 function table(points,space='oklab',count=256){
  const stops=[...points].sort((a,b)=>a.at-b.at).map(p=>({...p,channels:space==='oklab'?toLab(rgb(p.color)):rgb(p.color)}));
  let slot=0;
  return Array.from({length:count},(_,i)=>{
   const at=i*100/(count-1);
   while(slot<stops.length-2&&at>=stops[slot+1].at)slot++;
   const a=stops[slot],b=stops[slot+1],t=at<a.at?0:a.at===b.at?1:clamp((at-a.at)/(b.at-a.at));
   const channel=a.channels.map((c,k)=>mix(c,b.channels[k],t));
   return [...(space==='oklab'?fromLab(channel):channel).map(n=>Math.round(n*255)),mix(a.opacity??100,b.opacity??100,t)/100];
  });
 }
 const css=rgba=>'rgba('+rgba.join(',')+')';
 return {generate,table,css};
})();
