'use strict';
const PaperStamp=(()=>{
  const {clamp,frame}=PaperEngine;
  function layout(w,h,s,max){
    const stamp=frame(w,h,s.ratio,s.stampWidth,Infinity);
    const short=Math.min(stamp.w,stamp.h);
    const power=s.stampShadow?s.stampOpacity/100:0;
    const blur=short*.025*power;
    const offset=short*.013*power;
    const padding=Math.ceil(blur*2+offset+(power?1:0));
    const outer=frame(stamp.w,stamp.h,s.ratio,padding/short*100,Infinity);
    const scale=Math.min(1,max/Math.max(outer.w,outer.h));
    const width=Math.max(1,Math.round(outer.w*scale)),height=Math.max(1,Math.round(outer.h*scale));
    const sw=Math.max(1,Math.round(stamp.w*scale)),sh=Math.max(1,Math.round(stamp.h*scale));
    const iw=Math.max(1,Math.round(w*scale)),ih=Math.max(1,Math.round(h*scale));
    const edge=Math.min((sw-iw)/2,(sh-ih)/2);
    const r=Math.max(0,Math.min(edge*.76,short*s.stampTooth/100*scale,Math.min(sw,sh)*.09));
    const corners=Math.max(0,Math.min(edge,short*s.stampRound/100*scale));
    return {w:width,h:height,sw,sh,iw,ih,edge,r,corners,blur:blur*scale,offset:offset*scale,power};
  }
  function outline(ctx,x,y,w,h,corner,r){
    function edge(x,y,dx,dy,length,angle){
      const guard=Math.max(corner+r*1.45,r*3.8);
      const count=r>=.45?Math.floor((length-2*guard)/(r*3.3))+1:0;
      if(count>0){
        const step=count===1?0:(length-2*guard)/(count-1);
        for(let i=0;i<count;i++){
          const p=count===1?length/2:guard+i*step,cx=x+dx*p,cy=y+dy*p;
          ctx.lineTo(cx-dx*r,cy-dy*r);
          ctx.arc(cx,cy,r,angle+Math.PI,angle,true);
        }
      }
      ctx.lineTo(x+dx*(length-corner),y+dy*(length-corner));
    }
    ctx.beginPath();
    ctx.moveTo(x+corner,y);
    edge(x,y,1,0,w,0);
    ctx.quadraticCurveTo(x+w,y,x+w,y+corner);
    edge(x+w,y,0,1,h,Math.PI/2);
    ctx.quadraticCurveTo(x+w,y+h,x+w-corner,y+h);
    edge(x+w,y+h,-1,0,w,Math.PI);
    ctx.quadraticCurveTo(x,y+h,x,y+h-corner);
    edge(x,y+h,0,-1,h,Math.PI*1.5);
    ctx.quadraticCurveTo(x,y,x+corner,y);ctx.closePath();
  }
  function color(pixels){
    const bins=new Map();
    let samples=0;
    for(let i=0;i<pixels.length;i+=4){
      const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      if(pixels[i+3]<220)continue;
      samples++;
      const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;
      if(delta<22||max<65||min>212||delta/max<.17)continue;
      const hue=max===r?(g-b)/delta:max===g?(b-r)/delta+2:(r-g)/delta+4;
      const key=Math.floor((hue+6.25)%6*2);
      if(!bins.has(key))bins.set(key,{count:0,sum:[0,0,0],score:0});
      const bin=bins.get(key);
      bin.count++;bin.sum[0]+=r;bin.sum[1]+=g;bin.sum[2]+=b;
      bin.score+=Math.sqrt(delta)*(.55+.45*delta/max);
    }
    const winner=[...bins.values()].sort((a,b)=>b.score-a.score)[0];
    if(!winner||winner.count<Math.max(2,samples*.015))return '#f1e9dc';
    const rgb=winner.sum.map(sum=>Math.round(clamp(sum/winner.count*.86+26)));
    return '#'+rgb.map(value=>value.toString(16).padStart(2,'0')).join('');
  }
  function draw(output,image,f,fill){
    output.width=f.w;output.height=f.h;
    const ctx=output.getContext('2d',{alpha:true}),x=(f.w-f.sw)/2,y=(f.h-f.sh)/2;
    ctx.clearRect(0,0,f.w,f.h);
    outline(ctx,x,y,f.sw,f.sh,f.corners,f.r);
    ctx.save();
    if(f.power){
      ctx.shadowColor='rgba(49,39,29,'+(.26*f.power)+')';
      ctx.shadowBlur=f.blur;ctx.shadowOffsetY=f.offset;
    }
    ctx.fillStyle=fill;ctx.fill();ctx.restore();
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,(f.w-f.iw)/2,(f.h-f.ih)/2,f.iw,f.ih);
    return f;
  }
  return {layout,outline,color,draw};
})();
