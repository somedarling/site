'use strict';
const WetField=(()=>{
 const side=12, cells=side*side, fields=13, maxTiles=84;
 // Per-cell water, mobile pigment (mass and three color moments), settled pigment, lifted coverage, and fresh water moving through a damp wash.
 const W=0,M=1,R=2,G=3,B=4,S=5,SR=6,SG=7,SB=8,L=9,F=10,MG=11,SGR=12;
 const edges=[[1,0],[-1,0],[0,1],[0,-1]];
 const flows=[...edges.map(([x,y])=>[x,y,1]),[1,1,.34],[1,-1,.34],[-1,1,.34],[-1,-1,.34]];
 const absorption=channel=>-Math.log(.022+.978*(channel/255)**1.43);
 const absorbency={smooth:.78,news:1.34,sketch:1.11,fine:.96,medium:.92,rough:.88,washi:1.26};
 // Fine staining pigments leave a smooth wash. Mineral and earth pigments
 // leave more sediment. Store the trait with each pigment charge so it can mix.
 const pigments={smooth:.07,granulating:.85};
 const paletteSediment={'#6d4132':.54,'#765849':.54,'#3f667e':.58,'#59758e':.58,'#62618c':.66,'#79748b':.66,'#bab6a7':.42,'#b9ad98':.42,'#285eaa':.57};
 const granulation=(color,paint)=>pigments[paint]??paletteSediment[color.toLowerCase()]??.13;
 // Two low-frequency capillary variations stay anchored to the paper.
 // They change transport and uptake, independent of pigment granulation.
 const pore=(a,b)=>{let h=Math.imul(a+671,0x45d9f3b)^Math.imul(b+387,0x119de1f3);h=Math.imul(h^(h>>>16),0x45d9f3b);return ((h^(h>>>16))>>>0)/4294967296;};
 function capillary(x,y,scale){
  const a=Math.floor(x/scale),b=Math.floor(y/scale);
  const u=x/scale-a,v=y/scale-b;
  return (pore(a,b)*(1-u)+pore(a+1,b)*u)*(1-v)+(pore(a,b+1)*(1-u)+pore(a+1,b+1)*u)*v;
 }
 const scatteringFloor=.68;
 const pigmentDensity=channel=>-Math.log(scatteringFloor+(1-scatteringFloor)*(channel/255)**2);
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 function remobilize(data,offset,fraction,grains){
  for(let k=0;k<4;k++){
   const amount=data[offset+S+k]*fraction;
   data[offset+S+k]-=amount;data[offset+M+k]+=amount;
  }
  if(grains){
   const amount=data[offset+SGR]*fraction;
   data[offset+SGR]-=amount;data[offset+MG]+=amount;
  }
 }
 class Field{
  constructor(board,layer,tool,size){
   this.board=board;this.layer=layer;this.ctx=layer.image.getContext('2d');
   this.marker=tool==='marker';
   this.mixStrength=.6;
   this.absorbency=absorbency[board.paper.settings.preset]??1;
   const large=board.width*board.height>4e6;
   this.stride=this.marker?(size<=8?1:size<=20?2:large?4:3):(large?6:size<58?3:4);this.span=side*this.stride;
   this.cols=Math.ceil(board.width/this.stride);this.rows=Math.ceil(board.height/this.stride);
   this.tiles=new Map();this.capacity=maxTiles-7;this.active=new Set();this.painted=new Set();this.immediate=new Set();this.running=false;
   this.patch=document.createElement('canvas');this.patch.width=this.patch.height=side+2;
   this.pctx=this.patch.getContext('2d');this.image=this.pctx.createImageData(side+2,side+2);
   this.sample=document.createElement('canvas');this.sample.width=this.sample.height=side;
   this.sampleCtx=this.sample.getContext('2d',{willReadFrequently:true});
   this.baseCanvas=document.createElement('canvas');this.baseCanvas.width=this.baseCanvas.height=this.span;
  }
  tile(gx,gy,create=false){
   if(gx<0||gy<0||gx>=this.cols||gy>=this.rows)return null;
   const tx=Math.floor(gx/side),ty=Math.floor(gy/side),key=ty*4096+tx;
   let t=this.tiles.get(key);
   if(!t&&create&&this.tiles.size<maxTiles){
    const x=tx*this.span,y=ty*this.span,w=Math.min(this.span,this.board.width-x),h=Math.min(this.span,this.board.height-y);
    t={tx,ty,x,y,w,h,base:this.ctx.getImageData(x,y,w,h),data:new Float32Array(cells*fields),
     next:new Float32Array(cells*fields),paper:new Float32Array(cells),
     wick:new Float32Array(cells),dose:new Float32Array(cells),sample:null};
    t.contact=new Float32Array(cells);
    if(this.marker)t.underlay=new Float32Array(cells);
    else t.moisture=new Float32Array(cells);
    this.sampleTooth(t);
    this.tiles.set(key,t);
   }
   return t;
  }
  sampleTooth(t){
    const {x,y,tx,ty}=t;
    const paper=this.board.paper,coupling=Math.sqrt(paper.settings.grain*paper.settings.impact)/100;
    for(let j=0;j<side;j++)for(let i=0;i<side;i++){
     const xx=x+i*this.stride,yy=y+j*this.stride;
     const profile=(paper.values?.[((yy+Math.floor(this.stride/2))%160)*160+(xx+Math.floor(this.stride/2))%160]??145)/255;
     const cell=j*side+i;
     t.paper[cell]=.57+(profile-.57)*coupling;
     t.wick[cell]=(capillary(xx,yy,39)-.5)*.68+(capillary(xx+97,yy+31,15)-.5)*.32;
    }
  }
  offset(x,y){return ((y%side)*side+(x%side))*fields;}
  sampleBase(t){
   if(t.sample)return t.sample;
   this.sampleCtx.clearRect(0,0,side,side);
   this.baseCanvas.getContext('2d').putImageData(t.base,0,0);
   this.sampleCtx.drawImage(this.baseCanvas,0,0,t.w,t.h,0,0,t.w/this.stride,t.h/this.stride);
   t.sample=this.sampleCtx.getImageData(0,0,side,side).data;
   return t.sample;
  }
  seedMarker(s,p){
   const step=this.stride,pressure=p.p;
   const radius=s.size*(s.nib==='chisel'?.49:.26+.24*Math.sqrt(pressure));
   const major=Math.max(step*.63,radius),minor=major*(s.nib==='chisel'?.48:.85);
   const px=p.x/step,py=p.y/step,reach=Math.ceil(major/step+1);
   const [red,green,blue]=s.dye||=(s.color.slice(1).match(/../g).map(x=>absorption(parseInt(x,16))));
   const cs=Math.cos(p.angle),sn=Math.sin(p.angle);
   for(let y=Math.floor(py)-reach;y<=py+reach;y++)for(let x=Math.floor(px)-reach;x<=px+reach;x++){
    const dx=(x+.5-px)*step,dy=(y+.5-py)*step;
    const u=(dx*cs+dy*sn)/major,v=(dy*cs-dx*sn)/minor;
    const q=s.nib==='chisel'?Math.max(Math.abs(u),Math.abs(v),.75*Math.hypot(u,v)):Math.hypot(u,v);
    const feather=(.018+.68*step/minor)*.5;
    const coverage=clamp((1+feather-q)/(2*feather),0,1);
    const cover=coverage*coverage*(3-2*coverage);
    if(cover<=0)continue;
    const t=this.tile(x,y,true);
    if(!t)continue;
    const o=this.offset(x,y),i=o/fields,d=t.data;
    if(t.pass!==s.pass){t.pass=s.pass;t.dose.fill(0);t.contact.fill(-1);}
    // Within one pass a cell takes only the largest dose. Retracing at a
    // constant speed keeps the passage translucent even with dense input events.
    const fibre=t.paper[i]-.57,wick=t.wick[i];
    if(t.contact[i]<0){
     t.contact[i]=d[o+W];
     t.underlay[i]=clamp((d[o+M]+d[o+S])/.67,0,1);
    }
    const alreadyWet=clamp(t.contact[i]-.14,0,.78);
    // Ink laid by the shoulder of the nib is slightly thinner. Adjacent
    // passes keep that variation when their edges overlap on the paper.
    const shoulder=1-.21*clamp((Math.abs(v)-.33)*1.8,0,1);
    const uptake=1+(.36*wick-.23*fibre)*(1-alreadyWet*.85);
    // A solvent-filled underlayer takes up less new dye. The remaining
    // dye is carried across the wet join by the transport step.
    const wetJoin=alreadyWet*t.underlay[i];
    const amount=p.load*cover*s.opacity*(.81+.34*pressure)*shoulder*uptake*(1-(.32+.26*this.mixStrength)*wetJoin);
    const added=amount-t.dose[i];
    if(added<.003)continue;
    t.dose[i]=amount;
    const solvent=clamp((.30+amount*.83)*cover/(this.absorbency*(1+.24*wick)),0,1.34);
    d[o+W]=Math.max(d[o+W],solvent)+added*.11+wetJoin*added*(.16+.24*this.mixStrength);
    if(wetJoin>.025&&d[o+S]>.01&&this.mixStrength>0){
     const release=clamp(added*wetJoin*(.98+wick)*this.mixStrength**1.5,0,.21);
     remobilize(d,o,release,false);
    }
    // Some of a fresh mark soaks into the fibers immediately. In a
    // wet overlap more of the new dye is available to move with solvent.
    const fixed=added*clamp(.24+.76*wick-.42*alreadyWet,0,.58),mobile=added-fixed;
    d[o+M]+=mobile;d[o+R]+=mobile*red;d[o+G]+=mobile*green;d[o+B]+=mobile*blue;
    d[o+S]+=fixed;d[o+SR]+=fixed*red;d[o+SG]+=fixed*green;d[o+SB]+=fixed*blue;
    this.active.add(t);this.painted.add(t);this.immediate.add(t);
   }
   this.running=this.active.size>0;
  }
  seed(s,p){
   const wet=(s.wet??56)/100,waterOnly=s.tool==='water-pen',r=Math.max(this.stride*.9,s.size*(.29+.23*wet)*(.65+.35*p.p));
   if(waterOnly&&!wet)return;
   const dragX=Math.sign(Math.round((p.dx??0)*1.5)),dragY=Math.sign(Math.round((p.dy??0)*1.5));
   const px=p.x/this.stride,py=p.y/this.stride;
   const sediment=s.sediment??=(waterOnly?.13:granulation(s.color,s.waterPaint));
   const [red,green,blue]=s.waterRGB||=(s.color.slice(1).match(/../g).map(x=>pigmentDensity(parseInt(x,16))));
   const edge=Math.min(.36,this.stride/r*.85);
   const cutoff=(waterOnly?1.34:1.17)+edge,reach=Math.ceil(r*cutoff/this.stride);
   for(let y=Math.floor(py)-reach;y<=py+reach;y++)for(let x=Math.floor(px)-reach;x<=px+reach;x++){
    const q=Math.hypot((x+.5-px)*this.stride,(y+.5-py)*this.stride)/r;
    if(q>cutoff)continue;
    const t=this.tile(x,y,true);
    if(!t)continue;
    const o=this.offset(x,y),i=o/fields,d=t.data,tooth=t.paper[i],wick=t.wick[i];
    const was=d[o+W];
    if(t.pass!==s.pass){t.pass=s.pass;t.dose.fill(0);t.moisture.fill(0);t.contact.fill(-1);}
    if(t.contact[i]<0)t.contact[i]=was;
    const initial=t.contact[i],prewet=clamp((initial-.12)*1.9,0,1);
    const wash=d[o+M]+d[o+S];
    const channel=wick*(.73+.72*prewet)+prewet*.06;
    const contour=(.57-tooth)*.025+(wet*.12+.018)*wick;
    // The front of added water follows both the damp wash and connected
    // absorptive channels. A puddle can spread beyond its contact shape.
    const waterFront=waterOnly ? wet*(channel*.44+clamp(wash,0,.85)*.11) : 0;
    const coverage=clamp((1+edge*.52-q+contour)/edge,0,1);
    const moisture=clamp((1+wet*.09+edge*.53-q+contour+waterFront)/(edge*(waterOnly?1.7:1.13)),0,1);
    if(!moisture&&!coverage)continue;
    const fall=waterOnly?clamp((1.06-q+waterFront)*3.9,0,1):coverage;
    const capacity=(.079+1.17*wet)*(1+wick*(waterOnly?.64:.34))*moisture/Math.sqrt(this.absorbency);
    const extra=Math.max(0,capacity-t.moisture[i]);
    t.moisture[i]+=extra;
    d[o+W]=Math.min(1.53,was+extra*(1-initial*.31));
    if(waterOnly){
     const sample=this.sampleBase(t),i=o/fields*4;
     const lifted=Math.min(.82-d[o+L],(.14+.28*wet)*fall*(1-d[o+L]));
     if(sample[i+3]>0&&lifted>0){
      const mass=-Math.log(1-Math.min(.96,sample[i+3]/255))*.78*lifted;
      d[o+L]+=lifted;
      const target=(dragX||dragY)?this.tile(x+dragX,y+dragY,true):null;
      const carried=target?mass*wet*.34:0;
      const color=[pigmentDensity(sample[i]),pigmentDensity(sample[i+1]),pigmentDensity(sample[i+2])];
      const deposit=(data,index,amount)=>{
       data[index+M]+=amount;data[index+MG]+=amount*sediment;
       for(let k=0;k<3;k++)data[index+R+k]+=amount*color[k];
      };
      deposit(d,o,mass-carried);
      if(carried){
       const q=this.offset(x+dragX,y+dragY);
       deposit(target.data,q,carried);
       target.data[q+W]=Math.max(target.data[q+W],wet*.22);
       this.active.add(target);this.painted.add(target);this.immediate.add(target);
      }
     }
     // New water dislodges more pigment from a wash that has started to set.
     // The moisture front moves that pigment outwards over the next pulses.
     const damp=clamp((was-.045)*5,0,1)*clamp((.91-was)*4,0,1);
     const pulse=damp*wet*fall*(.88+.63*channel);
     if(extra>.005&&initial>.055)d[o+F]=Math.max(d[o+F],pulse*1.42);
     const mobile=d[o+S]*fall*(.10+.34*wet+.30*pulse);
     if(mobile)remobilize(d,o,mobile/d[o+S],true);
    }else{
     const amount=((s.pigment??66)/100)*s.opacity*(.69+.47*p.p)*fall*(1-.46*wet)*(1-wet*.23*wick)*
      (1+.045*prewet*this.mixStrength);
     const added=Math.max(0,amount-t.dose[i]);
     if(added>0){
      t.dose[i]=amount;
      // Relatively dry fibers take up part of the pigment at contact. On
      // damp paper the same pigment remains mobile in the surrounding water.
      const lift=clamp(added*wet*prewet*(.74+wick)*this.mixStrength**1.6,0,.19);
      if(lift>.001&&d[o+S]>.01)remobilize(d,o,lift,true);
      const anchoring=clamp((.59-tooth)*.42-wick*.09,0,.13);
      const wetLayer=wash>.035?prewet*(1-this.mixStrength)**2.2*.58:0;
      const pinned=clamp((1-prewet)*(.79-.68*wet)+anchoring*prewet+wetLayer,0,1);
      const mobile=added*(1-pinned),fixed=added-mobile;
      d[o+M]+=mobile;d[o+R]+=mobile*red;d[o+G]+=mobile*green;d[o+B]+=mobile*blue;d[o+MG]+=mobile*sediment;
      d[o+S]+=fixed;d[o+SR]+=fixed*red;d[o+SG]+=fixed*green;d[o+SB]+=fixed*blue;d[o+SGR]+=fixed*sediment;
     }
    }
    this.active.add(t);this.painted.add(t);this.immediate.add(t);
   }
   this.running=!!this.active.size;
  }
  step(force=false){
   if(!this.running)return false;
   const marker=this.marker,absorb=this.absorbency,neighbors=marker?edges.length:flows.length;
   const mixing=this.mixStrength,exchange=mixing**1.45,advection=.35+.83*(1-(1-mixing)**1.7);
   const donors=[...this.active];
   const working=new Set(donors);
   if(!force)for(const t of donors)for(const [dx,dy] of edges){
    const x=(t.tx+dx)*side,y=(t.ty+dy)*side;
    if(x<0||y<0||x>=this.cols||y>=this.rows)continue;
    const border=dx===1||dy===1?side-1:0;
    let feeds=false;
    for(let i=0;i<side;i++)if(t.data[(dx?(i*side+border):(border*side+i))*fields+W]>.075){feeds=true;break;}
    if(feeds){const n=this.tile(x,y,true);if(n)working.add(n);}
   }
   // Two buffers keep the flux calculation independent of traversal order.
   for(const t of working)t.next.set(t.data);
   if(!force)for(const t of donors){
    for(let j=0;j<side;j++)for(let i=0;i<side;i++){
     const x=t.tx*side+i,y=t.ty*side+j,o=(j*side+i)*fields,d=t.data,w=d[o+W];
     if(w<.05||x>=this.cols||y>=this.rows)continue;
     const cell=j*side+i,wick=t.wick[cell],surge=marker?0:Math.min(1,d[o+F]);
     const flowRate=marker?.084:(.106+.039*Math.min(1,w))*(1+.54*surge);
     for(let k=0;k<neighbors;k++){
      const [dx,dy,weight]=flows[k];
      const tx=x+dx,ty=y+dy;
      if(tx<0||ty<0||tx>=this.cols||ty>=this.rows)continue;
      const local=i+dx>=0&&i+dx<side&&j+dy>=0&&j+dy<side;
      const n=local?t:this.tile(tx,ty);
      if(!n||(!local&&!working.has(n)))continue;
      const q=local?o+(dy*side+dx)*fields:this.offset(tx,ty);
      const target=q/fields,other=n.data[q+W];
      // Capillary flow fills lower paper channels. Pigment also diffuses between
      // equally wet cells, so a pre-wetted wash can carry color in both directions.
      const fibre=1+(wick+n.wick[target])*(marker?.10:.43)+(marker?0:(.57-n.paper[target])*.22+surge*(n.wick[target]*.69+(n.wick[target]-wick)*.34));
      const dryFront=marker?1:clamp((w-.29)*.59+other*2.5+surge*.6,.10,1);
      const flow=Math.min(w*.17,Math.max(0,w-other-.014)*flowRate*fibre*dryFront)*weight;
      if(flow>.0005){t.next[o+W]-=flow;n.next[q+W]+=flow;}
      if(d[o+M]<.0004&&surge<=.02)continue;
      const bridge=clamp((Math.min(w,other)-(marker?.08:.18))*(marker?1.2:1.43),0,1);
      const push=.17*surge*clamp(w-other-.052,0,1)*weight;
      const dryingEdge=marker?0:.042*clamp((.77-other)*1.7,0,1)*
       clamp(other*8,0,1)*clamp((w-other-.045)*3.5,0,1)*weight;
      // Dye still moves where two ink passes meet, while the solvent can
      // move further than the color at the edge of a single stroke.
      const pigmentNearby=n.data[q+M]+n.data[q+S]>.022;
      // Pigment can spread freely into clear water. At colored joins the
      // slider changes how readily two wet deposits exchange pigment.
      const motion=marker
       ? (pigmentNearby
         ? Math.min(.18*weight,flow/w*(.13+.16*mixing)+bridge*(.009+.38*exchange)*weight)
         : flow/w*.075)
       : Math.min(.17*weight,flow/w*(.53+.63*dryFront+.60*surge)*
         (pigmentNearby?advection:1)+bridge*(pigmentNearby?.015+.42*exchange:.195)*weight*fibre+push+dryingEdge);
      if(surge>.02&&flow>.002){
       const front=surge*motion*.51;
       t.next[o+F]-=front;n.next[q+F]+=front;
      }
      if(d[o+M]<.0004||motion<.002)continue;
      // The thin film at the advancing water edge filters and retains
      // some of the arriving pigment as the rest continues downstream.
      const pinned=marker?0:clamp((w-other-.04)*2.8,0,1)*
       clamp((.43-other)*5.4,0,.90)*clamp((other-.032)*15,0,1)*(.57+.39*surge);
      for(let k=M;k<=B;k++){
       const send=d[o+k]*motion,locked=send*pinned;
       t.next[o+k]-=send;n.next[q+k]+=send-locked;
       if(!marker)n.next[q+k+S-M]+=locked;
      }
      if(!marker){
       const grains=d[o+MG]*motion,locked=grains*pinned;
       t.next[o+MG]-=grains;n.next[q+MG]+=grains-locked;n.next[q+SGR]+=locked;
      }
     }
    }
   }
   this.active.clear();
   for(const t of working){
    const n=t.next;
    let wet=false,changed=false;
    const l=!marker&&this.tile(t.tx*side-1,t.ty*side),r=!marker&&this.tile((t.tx+1)*side,t.ty*side);
    const u=!marker&&this.tile(t.tx*side,t.ty*side-1),b=!marker&&this.tile(t.tx*side,(t.ty+1)*side);
    for(let j=0;j<side;j++)for(let i=0;i<side;i++){
     const o=(j*side+i)*fields,water=n[o+W],mass=n[o+M];
     if(water<.001&&mass<.0005)continue;
     let after=force?0:Math.max(0,(water-(marker?.072:.022)*absorb)*.983);
     let drop=marker?.12+.12*clamp((.53-water)*2.5,0,1):0;
     if(!force&&!marker){
      const tooth=t.paper[o/fields];
      const left=i?t.data[o-fields+W]:l?.data[(j*side+side-1)*fields+W]??0;
      const right=i+1<side?t.data[o+fields+W]:r?.data[(j*side)*fields+W]??0;
      const top=j?t.data[o-side*fields+W]:u?.data[((side-1)*side+i)*fields+W]??0;
      const bottom=j+1<side?t.data[o+side*fields+W]:b?.data[i*fields+W]??0;
      const rim=clamp((Math.max(left,right,top,bottom)-t.data[o+W])*2.15,0,1);
      const front=clamp(n[o+F],0,1)*rim*clamp((.75-water)*2.3,0,1);
      const valley=clamp((.64-tooth)*1.6,0,.55);
      const pigment=mass>.0005?clamp(n[o+MG]/mass,0,1):0;
      after=Math.max(0,after-(t.wick[o/fields]*.017+(tooth-.57)*.004)*absorb);
      const receding=clamp((.79-water)*2.4,0,1);
      drop=clamp(.027+.09*valley*pigment+.82*rim*receding+.58*front,0,.89);
     }
     if(force||after<.035)drop=1;
     for(let k=0;k<4;k++){const settled=n[o+M+k]*drop;n[o+M+k]-=settled;n[o+S+k]+=settled;}
     if(!marker){const grains=n[o+MG]*drop;n[o+MG]-=grains;n[o+SGR]+=grains;}
     n[o+W]=after<.032?0:after;
     n[o+F]=n[o+W]?n[o+F]*.84:0;
     wet ||= n[o+W]>0;changed=true;
    }
    if(wet)this.active.add(t);
    if(changed)this.painted.add(t);
   }
   for(const t of working)[t.data,t.next]=[t.next,t.data];
   this.running=this.active.size>0;
   return !!this.painted.size;
  }
  render(ms=Infinity){
   const started=performance.now();
   const tiles=[...this.immediate,...this.painted];
   const bands=new Map();
   let rendered=0;
   for(const t of tiles){
    if(!this.painted.delete(t))continue;
    this.immediate.delete(t);
    const {x,y,w,h,data}=t;
    let lift=false,pigment=false;
    for(let o=0;o<data.length;o+=fields){
     lift ||= data[o+L]>.001;
     pigment ||= data[o+M]+data[o+S]>.002;
    }
    if(!t.visible&&!lift&&!pigment)continue;
    this.board.captureWet(t);
    t.visible=lift||pigment;
    this.ctx.putImageData(t.base,x,y);
    if(lift)this.renderPass(t,true);
    if(pigment)this.renderPass(t,false);
    Selection.preserveOutside(this.ctx,t.base,x,y,this.board.selection);
    if(this.layer.alphaLock){
     const result=this.ctx.getImageData(x,y,w,h);
     for(let i=3;i<result.data.length;i+=4){
      if(!result.data[i]&&t.base.data[i]){
       result.data[i-3]=t.base.data[i-3];result.data[i-2]=t.base.data[i-2];result.data[i-1]=t.base.data[i-1];
      }
      result.data[i]=t.base.data[i];
     }
     this.ctx.putImageData(result,x,y);
    }
    if(this.layer.visible!==false){const band=bands.get(y)||[];band.push({x,y,r:x+w,b:y+h});bands.set(y,band);}
    // Leave any late tiles queued. New pen contact gets priority on the next pass.
    if((++rendered>=10&&ms!==Infinity)||performance.now()-started>=ms)break;
   }
   if(rendered)Sketch.touchRaster(this.layer.image);
   if(!bands.size)return rendered;
   const boxes=[...bands.values()].flat(),size=boxes.reduce((n,r)=>n+(r.r-r.x)*(r.b-r.y),0);
   const bounds=boxes.reduce((r,p)=>({x:Math.min(r.x,p.x),y:Math.min(r.y,p.y),r:Math.max(r.r,p.r),b:Math.max(r.b,p.b)}));
   if((bounds.r-bounds.x)*(bounds.b-bounds.y)<=size*2.4)this.board.paint(bounds);
   else for(const band of bands.values()){
    band.sort((a,b)=>a.x-b.x);
    let r=band[0];
    for(const next of band.slice(1)){
     if(next.x>r.r+this.span){this.board.paint(r);r=next;}
     else r.r=next.r;
    }
    this.board.paint(r);
   }
   return boxes.length;
  }
  renderPass(t,lift){
   const image=this.image,n=side+2;
   for(let j=0,i=0;j<n;j++)for(let z=0;z<n;z++,i+=4){
    const x=t.tx*side+z-1,y=t.ty*side+j-1;
    const tile=z>0&&z<=side&&j>0&&j<=side?t:this.tile(x,y);
    image.data[i+3]=0;
    if(!tile)continue;
    const {data:d,paper}=tile,o=this.offset(x,y);
    if(lift){image.data[i]=image.data[i+1]=image.data[i+2]=0;image.data[i+3]=Math.round(255*d[o+L]);continue;}
    const mass=d[o+M]+d[o+S];
    if(mass<=.002)continue;
    if(this.marker){
     for(let k=0;k<3;k++)image.data[i+k]=Math.round(255*Math.exp(-(d[o+R+k]+d[o+SR+k])/mass));
     image.data[i+3]=Math.round(255*(1-Math.exp(-d[o+M]*.91-d[o+S]*.98)));
    }else{
     // Interpolate absorption in the wet pigment. Mix its reflected light with
     // settled deposits so local pigment islands remain visible as the wash dries.
     for(let k=0;k<3;k++){
      const mobile=d[o+M],fixed=d[o+S];
      const reflected=(mobile>.0001?mobile*Math.exp(-d[o+R+k]/mobile):0)+
       (fixed>.0001?fixed*Math.exp(-d[o+SR+k]/fixed):0);
      image.data[i+k]=Math.round(255*Math.sqrt(clamp((reflected/mass-scatteringFloor)/(1-scatteringFloor),0,1)));
     }
     const valley=.57-paper[o/fields];
     const deposited=d[o+S]*1.02+d[o+SGR]*clamp(valley*1.55,-.28,.34);
     image.data[i+3]=Math.round(255*(1-Math.exp(-d[o+M]*.92-deposited)));
    }
   }
   this.pctx.putImageData(image,0,0);
   const pitch=this.stride;
   // Clip after scaling the halo so tiles meet at the same cell samples.
   const ctx=this.ctx;
   ctx.save();ctx.beginPath();ctx.rect(t.x,t.y,t.w,t.h);ctx.clip();
   ctx.globalCompositeOperation=lift?'destination-out':'multiply';
   ctx.drawImage(this.patch,t.x-pitch,t.y-pitch,n*pitch,n*pitch);
   ctx.restore();
  }
 }
 return Field;
})();
