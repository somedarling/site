'use strict';
const PaperEngine = (() => {
  const clamp = (n, a=0, b=255) => Math.min(b,Math.max(a,n));
  const luma = (r,g,b) => .2126*r+.7152*g+.0722*b;
  const full = () => [[0,0],[1,0],[1,1],[0,1]];
  function valid(q) {
    if(q.length!==4||q.some(p=>p.some(v=>!Number.isFinite(v)||v<0||v>1)))return false;
    return q.every((a,i)=>{
      const b=q[(i+1)%4],c=q[(i+2)%4];
      return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>.003;
    });
  }
  function dimensions(q,w,h) {
    const d=(a,b)=>Math.hypot((a[0]-b[0])*w,(a[1]-b[1])*h);
    return [Math.max(d(q[0],q[1]),d(q[2],q[3])),Math.max(d(q[0],q[3]),d(q[1],q[2]))];
  }
  function matrix(q) {
    const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=q;
    const dx1=x1-x2,dx2=x3-x2,dy1=y1-y2,dy2=y3-y2;
    const sx=x0-x1+x2-x3,sy=y0-y1+y2-y3;
    const den=dx1*dy2-dx2*dy1;
    const g=(sx*dy2-dx2*sy)/den,h=(dx1*sy-sx*dy1)/den;
    return [x1-x0+g*x1,x3-x0+h*x3,x0,y1-y0+g*y1,y3-y0+h*y3,y0,g,h];
  }
  function warp(src,sw,sh,out,dw,dh,q) {
    const [a,b,c,d,e,f,g,h]=matrix(q);
    for(let y=0,k=0;y<dh;y++){
      const v=(y+.5)/dh;
      for(let x=0;x<dw;x++,k+=4){
        const u=(x+.5)/dw, inv=1/(g*u+h*v+1);
        const sx=clamp((a*u+b*v+c)*inv*sw-.5,0,sw-1),sy=clamp((d*u+e*v+f)*inv*sh-.5,0,sh-1);
        const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;
        const p=(iy*sw+ix)*4, right=ix<sw-1?4:0, down=iy<sh-1?sw*4:0;
        for(let n=0;n<4;n++)out[k+n]=(src[p+n]*(1-fx)+src[p+right+n]*fx)*(1-fy)+(src[p+down+n]*(1-fx)+src[p+down+right+n]*fx)*fy;
      }
    }
  }
  function detect(data,w,h) {
    const points=[],lum=[];
    for(let i=0;i<data.length;i+=4)lum.push(luma(data[i],data[i+1],data[i+2]));
    const sorted=[...lum].sort((a,b)=>a-b), light=sorted[Math.floor(sorted.length*.85)];
    if(light<122||light-sorted[Math.floor(sorted.length*.2)]<27)return null;
    const threshold=Math.max(108,light-50);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const i=y*w+x,p=i*4;
      if(data[p+3]>220&&lum[i]>=threshold&&Math.max(data[p],data[p+1],data[p+2])-Math.min(data[p],data[p+1],data[p+2])<60)points.push(i);
    }
    const mask=new Uint8Array(w*h);
    for(const i of points)mask[i]=1;
    let largest=[];
    for(const start of points){
      if(mask[start]!==1)continue;
      const component=[start]; mask[start]=0;
      for(let j=0;j<component.length;j++){
        const i=component[j];
        for(const next of [i%w?i-1:-1,i%w<w-1?i+1:-1,i-w,i+w]){
          if(mask[next]!==1)continue;
          mask[next]=0;component.push(next);
        }
      }
      if(component.length>largest.length)largest=component;
    }
    if(largest.length<w*h*.24||largest.length>w*h*.94)return null;
    // Diagonal extrema estimate the four paper corners on a small analysis image.
    const corners=[null,null,null,null],scores=[Infinity,Infinity,Infinity,Infinity];
    for(const i of largest){
      const x=(i%w+.5)/w,y=(Math.floor(i/w)+.5)/h;
      [x+y,1-x+y,2-x-y,x+1-y].forEach((score,k)=>{
        if(score<scores[k]){scores[k]=score;corners[k]=[x,y]}
      });
    }
    if(!valid(corners))return null;
    const area=corners.reduce((sum,p,i)=>sum+p[0]*corners[(i+1)%4][1]-p[1]*corners[(i+1)%4][0],0)/2;
    if(area<.23||area>.95||largest.length/(w*h*area)<.76)return null;
    return corners;
  }
  function paper(data,w,h) {
    const grid=6,cells=Array.from({length:grid*grid},()=>[]),samples=[];
    const step=Math.max(1,Math.floor(Math.min(w,h)/100));
    for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
      const i=(y*w+x)*4,r=data[i],g=data[i+1],b=data[i+2],light=luma(r,g,b);
      if(light<85||Math.max(r,g,b)-Math.min(r,g,b)>54||data[i+3]<220)continue;
      const sample=[light,r,g,b];
      samples.push(sample);cells[Math.floor(y*grid/h)*grid+Math.floor(x*grid/w)].push(sample);
    }
    if(samples.length<30)return null;
    const rank=(list,p)=>list.sort((a,b)=>a[0]-b[0])[Math.floor((list.length-1)*p)];
    const base=rank(samples,.84),gain=[1,2,3].map(i=>clamp(base[0]/Math.max(1,base[i]),.86,1.17));
    return {grid,gain,white:base[0],map:cells.map(cell=>cell.length>=5?rank(cell,.82)[0]:base[0])};
  }
  function shade(p,x,y) {
    const u=clamp(x*p.grid-.5,0,p.grid-1),v=clamp(y*p.grid-.5,0,p.grid-1);
    const i=Math.floor(u),j=Math.floor(v),r=Math.min(i+1,p.grid-1),b=Math.min(j+1,p.grid-1);
    const a=p.map[j*p.grid+i]*(1-u+i)+p.map[j*p.grid+r]*(u-i);
    const c=p.map[b*p.grid+i]*(1-u+i)+p.map[b*p.grid+r]*(u-i);
    return clamp(p.white-a*(1-v+j)-c*(v-j),0,65);
  }
  // The lift is deliberately smaller for ink and rolls off on bright paper.
  const tonePoints=[[0,0],[36,3],[75,13],[120,23],[168,31],[205,32],[225,27],[241,15],[255,0]];
  const naturalLift=Float32Array.from({length:256},(_,level)=>{
    const end=tonePoints.findIndex(([x])=>x>=level);
    if(end<=0)return 0;
    const [x0,y0]=tonePoints[end-1],[x1,y1]=tonePoints[end];
    return y0+(y1-y0)*(level-x0)/(x1-x0);
  });
  const hueBand=(hue,center,width)=>clamp(1-Math.min(Math.abs(hue-center),360-Math.abs(hue-center))/width,0,1);
  function naturalColor(r,g,b,chroma,light,amount,out){
    const max=Math.max(r,g,b);
    const rawHue=max===r?(g-b)/chroma:max===g?2+(b-r)/chroma:4+(r-g)/chroma;
    const hue=((rawHue+6)%6)*60;
    const blue=hueBand(hue,217,40),teal=hueBand(hue,170,31),pink=hueBand(hue,344,31);
    const wash=hueBand(hue,30,29)*clamp((light-104)/65,0,1);
    const pigmented=clamp((chroma-12)/38,0,1);
    const redInk=hueBand(hue,332,42)*clamp((175-light)/65,0,1);
    const colorGain=.035+.15*teal+.36*blue+.15*pink+.10*wash+.12*redInk;
    const boost=1+pigmented*colorGain*clamp((255-chroma)/100,0,1)*amount;
    const angle=(hue-pigmented*(7*blue+4*teal+3*pink+7*wash-4*redInk)*amount+360)%360;
    const part=angle/60,side=chroma*(1-Math.abs(part%2-1));
    let rr=0,gg=0,bb=0;
    switch(Math.floor(part)){
      case 0: rr=chroma;gg=side;break;
      case 1: rr=side;gg=chroma;break;
      case 2: gg=chroma;bb=side;break;
      case 3: gg=side;bb=chroma;break;
      case 4: rr=side;bb=chroma;break;
      case 5: rr=chroma;bb=side;break;
    }
    const neutral=luma(rr,gg,bb);
    out[0]=(rr-neutral)*boost;out[1]=(gg-neutral)*boost;out[2]=(bb-neutral)*boost;
    return (1-pigmented*(.17+.45*blue))*naturalLift[Math.round(light)]*amount;
  }
  const looks={
    natural:{white:2.8,mid:3.2,ink:.30,rose:.075}, morning:{white:5,mid:11,contrast:-.05,saturation:.07,warm:5,ink:-.40},
    clear:{white:11,mid:0,contrast:.07,saturation:-.035,warm:-1.4,ink:.65},
    line:{white:1,mid:-2,contrast:.16,saturation:-.10,ink:1},
    copic:{white:2,mid:2,contrast:.035,saturation:.30,warm:.7,ink:.18},
    soft:{white:2,mid:15,contrast:-.13,saturation:-.16,warm:1.5,ink:-.65},
  };
  function tone(data,w,h,settings,profile=paper(data,w,h),grainScale=1) {
    const s=settings, amount=s.strength/100;
    if(!amount)return;
    const natural=settings.naturalProfile===true, color=[0,0,0];
    const look=s.layered?(looks[s.preset]||looks.natural):looks.natural;
    const lookMix=s.layered?clamp(s.lookStrength/100,0,1)*amount:0;
    const whiteStyle=(look.white||0)*lookMix, midStyle=(look.mid||0)*lookMix;
    const contrastStyle=(look.contrast||0)*lookMix, warmthStyle=(look.warm||0)*lookMix;
    const colorStyle=(look.saturation||0)*lookMix, roseStyle=(look.rose||0)*lookMix;
    const grayPaper=profile?clamp((235-profile.white)/29,0,1):.5;
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i+=4){
      const r=data[i],g=data[i+1],b=data[i+2],light=luma(r,g,b),chroma=Math.max(r,g,b)-Math.min(r,g,b);
      const neutral=clamp(1-chroma/65,0,1);
      const local=profile&&s.shadow?shade(profile,x/w,y/h)*s.shadow*.011:0;
      let lift=(s.brightness*.63+(light-130)*s.contrast*.006)*amount;
      lift+=(local*(.25+.75*neutral)*clamp((light-25)/105,0,1)
        +(profile?clamp(243-profile.white,0,115)*neutral*clamp((light-95)/95,0,1)*s.whiten*.009:0))*amount;
      if(lift>0)lift*=clamp((250-light)/62,0,1);
      const bal=profile?s.balance*.01*amount*(.37+.63*neutral):0, warm=s.temperature*.26*amount;
      // Lift midtones without flattening dark ink or clipping bright paper.
      const headroom=255-light;
      const exposure=(s.exposure||0)*.011*amount*Math.sqrt(light*headroom)
        *clamp((light-15)/70,0,1)*headroom/(headroom+16);
      let cr=r-light,cg=g-light,cb=b-light;
      if(natural){
        if(chroma>12){
          lift+=naturalColor(r,g,b,chroma,light,amount,color);
          [cr,cg,cb]=color;
        }else lift+=naturalLift[Math.round(light)]*amount;
        // Lift gray paper and midtones without changing white balance or deep inks.
        const mid=2.8*clamp((light-65)/70,0,1)*clamp((238-light)/36,0,1);
        const paper=7.2*neutral*neutral*clamp((light-115)/70,0,1);
        const shoulder=clamp((250-light-lift-exposure)/14,0,1);
        lift+=(mid+paper)*grayPaper*shoulder*amount;
      }
      // Share Natural's highlight roll-off while leaving the other
      // presets' color corrections and contrast independent.
      if(s.paperLift)lift+=naturalLift[Math.round(light)]*s.paperLift*.01*amount*(.79+.21*neutral);
      // Style operates on the corrected luminance. Its shoulder leaves
      // room for pigment and keeps bright highlights from flattening to white.
      const base=light+lift+exposure;
      const shoulder=clamp((253-base)/32,0,1);
      const style=(whiteStyle*neutral*clamp((base-145)/74,0,1)
        +midStyle*clamp((base-45)/80,0,1)*clamp((245-base)/75,0,1)
        +contrastStyle*(base-174))*shoulder*clamp((base-22)/48,0,1);
      const adjustment=lift+exposure+style;
      const target=light+((s.paperLift||s.layered)?Math.min(adjustment,headroom*.86,Math.max(0,headroom-.51)):adjustment);
      const vibrance=(s.vibrance||0)*.021*clamp(chroma/13,0,1)*clamp(1-chroma/215,0,1);
      // Red-purple and pink both have red and blue above green.
      const rose=roseStyle?clamp((r-g-12)/32,0,1)*clamp((b-g-3)/15,0,1):0;
      const sat=1+(s.saturation*.009+vibrance)*amount+colorStyle*clamp(chroma/23,0,1)+roseStyle*rose;
      // Add a little warmth to light, low-chroma paper while preserving luminance.
      const paperWarm=(natural?(s.layered?2:1.75)*amount*neutral*clamp((light-115)/72,0,1)
        *clamp((252-target)/18,0,1):0)
        +warmthStyle*clamp((base-40)/125,0,1)*clamp((253-target)/24,0,1);
      const dr=cr*sat+r*(profile?profile.gain[0]-1:0)*bal+warm+paperWarm;
      const dg=cg*sat+g*(profile?profile.gain[1]-1:0)*bal;
      const db=cb*sat+b*(profile?profile.gain[2]-1:0)*bal-warm-2.945*paperWarm;
      const hi=Math.max(dr,dg,db),lo=Math.min(dr,dg,db);
      const center=clamp(target,0,255);
      const gamut=Math.min(1,hi>0?(255-center)/hi:1,lo<0?center/-lo:1);
      data[i]=center+dr*gamut;data[i+1]=center+dg*gamut;data[i+2]=center+db*gamut;
    }
    texture(data,w,h,s,amount,grainScale,(look.ink||0)*lookMix);
  }
  // Two low-pass levels separate the finest grain and its slightly wider
  // shoulders from medium-scale washes and everything larger.
  function lowPass(input,temp,output,w,h,radius){
    for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++){
      const left=k-Math.min(radius,x),right=k+Math.min(radius,w-1-x);
      temp[k]=(input[left]+2*input[k]+input[right])*.25;
    }
    const stride=w*radius;
    for(let y=0,k=0;y<h;y++){
      const above=Math.min(stride,y*w),below=Math.min(stride,(h-1-y)*w);
      for(let x=0;x<w;x++,k++)output[k]=(temp[k-above]+2*temp[k]+temp[k+below])*.25;
    }
  }
  function meanPass(input,output,lines,length,lineStride,pixelStride,radius){
    const width=radius*2+1;
    for(let line=0;line<lines;line++){
      const start=line*lineStride;
      let sum=input[start]*(radius+1);
      for(let d=1;d<=radius;d++)sum+=input[start+Math.min(length-1,d)*pixelStride];
      for(let x=0;x<length;x++){
        output[start+x*pixelStride]=Math.round(sum/width);
        sum+=input[start+Math.min(length-1,x+radius+1)*pixelStride]
          -input[start+Math.max(0,x-radius)*pixelStride];
      }
    }
  }
  function grainBands(light,w,h,radius){
    const temp=new Uint8Array(light.length),fine=new Uint8Array(light.length),medium=new Uint8Array(light.length);
    lowPass(light,temp,fine,w,h,1);
    const reach=Math.max(2,2*radius-1);
    meanPass(fine,temp,h,w,w,1,reach);
    meanPass(temp,medium,w,h,1,w,reach);
    return {fine,medium};
  }
  function grainCorrection(data,light,bands,k,x,y,w,h,reach,across){
    const p=k*4;
    across[0]=k-Math.min(x,reach);
    across[1]=k+Math.min(w-1-x,reach);
    across[2]=k-w*Math.min(y,reach);
    across[3]=k+w*Math.min(h-1-y,reach);
    const r=data[p],g=data[p+1],b=data[p+2],rg=r-g,bg=b-g,alpha=data[p+3];
    let colorEdge=0;
    for(const j of across){
      const q=j*4;
      if(data[q+3]!==alpha)return 0;
      colorEdge=Math.max(colorEdge,Math.abs(data[q]-data[q+1]-rg),Math.abs(data[q+2]-data[q+1]-bg));
    }
    const {fine,medium}=bands;
    const edge=Math.max(Math.abs(fine[across[0]]-fine[across[1]]),Math.abs(fine[across[2]]-fine[across[3]]));
    const grain=light[k]-fine[k],shoulder=fine[k]-medium[k];
    const structure=Math.max(clamp((colorEdge-9)/27,0,1),clamp((edge-22)/50,0,1),
      clamp((Math.abs(grain)-30)/43,0,1));
    // The medium image is the retained base. Color-edge masking protects
    // fine colored strokes and large luminance transitions.
    return -(grain+shoulder*.86)*(1-structure*.96);
  }
  // Darken the center of a narrow line only when it continues in one
  // direction and both sides are lighter. Bright edges get no overshoot.
  function lineStrength(light,data,k,alpha,across,along){
    const center=light[k];
    if(data[(k-across)*4+3]!==alpha||data[(k+across)*4+3]!==alpha||
       data[(k-along)*4+3]!==alpha||data[(k+along)*4+3]!==alpha)return 0;
    const depth=Math.min(light[k-across],light[k+across])-center;
    if(depth<=9)return 0;
    const continuity=Math.max(Math.abs(light[k-along]-center),Math.abs(light[k+along]-center));
    return clamp((depth-9)/20,0,1)*clamp(1-continuity/16,0,1);
  }
  function texture(data,w,h,s,amount,grainScale=1,inkStyle=0){
    const grain=(s.grain||0)/100, noise=(s.noise||0)/100, sharp=(s.sharp||0)/65;
    const natural=s.naturalProfile===true;
    if(!(grain||noise||sharp||natural)||w<3||h<3)return;
    const light=new Uint8Array(w*h);
    for(let k=0,p=0;k<light.length;k++,p+=4)light[k]=Math.round(luma(data[p],data[p+1],data[p+2]));
    const radius=Math.max(1,Math.round(Math.max(w,h)*grainScale/740));
    const bands=grain?grainBands(light,w,h,radius):null;
    const grainMix=Math.pow(grain,1.45)*Math.pow(amount,.16);
    const neighbors=[-1,1,-w,w], across=[0,0,0,0];
    const lineRadius=clamp(Math.round(Math.max(w,h)*grainScale/1000),1,3);
    const inkGain=(s.layered?5.8:5.2)*amount+4*inkStyle;
    const directions=[[lineRadius,w],[w*lineRadius,1],[(w+1)*lineRadius,w-1],[(w-1)*lineRadius,w+1]];
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const k=y*w+x,p=k*4,alpha=data[p+3];
      if(!alpha)continue;
      const center=light[k],r=data[p],g=data[p+1],b=data[p+2],rg=r-g,bg=b-g;
      // Small luminance variations are averaged only with like-colored neighbors.
      // RGB receives the same bounded offset, keeping pigment color and alpha.
      let sum=0,weights=0;
      if(noise)for(const offset of neighbors){
        const j=k+offset,q=j*4,d=light[j]-center;
        if(data[q+3]!==alpha||Math.abs(d)>=21)continue;
        const colorDiff=Math.max(Math.abs(data[q]-data[q+1]-rg),Math.abs(data[q+2]-data[q+1]-bg));
        const weight=(1-Math.abs(d)/21)*clamp(1-colorDiff/16,0,1);
        sum+=d*weight;
        weights+=weight;
      }
      const soft=noise*.27*sum/(weights+.5);
      const paper=bands?grainCorrection(data,light,bands,k,x,y,w,h,radius*2,across)*grainMix:0;
      // Sharpen coherent edges, not isolated bumps or alternating paper grain.
      const edge=Math.max(Math.abs(light[k-1]-light[k+1]),Math.abs(light[k-w]-light[k+w]));
      const detail=center-(light[k-1]+light[k+1]+light[k-w]+light[k+w])/4;
      const crisp=clamp((edge-25)/39,0,1)*clamp(detail,-20,20)*sharp*.27*(1-grain*.65);
      let ink=0;
      if(natural&&x>=lineRadius&&y>=lineRadius&&x<w-lineRadius&&y<h-lineRadius&&center>28){
        for(const [cross,along] of directions)ink=Math.max(ink,lineStrength(light,data,k,alpha,cross,along));
      }
      const shift=Math.round(clamp(paper+(soft+crisp)*amount-inkGain*ink,-Math.min(r,g,b),255-Math.max(r,g,b)));
      data[p]=r+shift;data[p+1]=g+shift;data[p+2]=b+shift;
    }
  }
  function frame(w,h,ratio,border,max) {
    const r={'square':1,'portrait':4/5,'story':9/16,'landscape':4/3}[ratio];
    const pad=Math.min(w,h)*border/100;
    let fw=w+2*pad,fh=h+2*pad;
    if(r){if(fw/fh<r)fw=fh*r;else fh=fw/r;}
    const scale=Math.min(1,max/Math.max(fw,fh));
    return {w:Math.max(1,Math.round(fw*scale)),h:Math.max(1,Math.round(fh*scale)),iw:Math.max(1,Math.round(w*scale)),ih:Math.max(1,Math.round(h*scale))};
  }
  return {clamp,full,valid,dimensions,matrix,warp,detect,paper,tone,texture,frame};
})();
if(typeof module!=='undefined')module.exports=PaperEngine;
