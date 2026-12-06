'use strict';
const WaterField=(()=>{
 const side=12, cells=side*side, fields=10, maxTiles=84;
 // Per-cell water, mobile pigment (mass and three color moments), settled pigment, and lifted coverage.
 const W=0,M=1,R=2,G=3,B=4,S=5,SR=6,SG=7,SB=8,L=9;
 const edges=[[1,0],[-1,0],[0,1],[0,-1]];
 const flows=[...edges.map(([x,y])=>[x,y,1]),[1,1,.34],[1,-1,.34],[-1,1,.34],[-1,-1,.34]];
 const reflectance=channel=>(channel/255)**2;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 class Field{
  constructor(board,layer){
   this.board=board;this.layer=layer;this.ctx=layer.image.getContext('2d');
   this.stride=board.width*board.height>4e6?6:4;this.span=side*this.stride;
   this.cols=Math.ceil(board.width/this.stride);this.rows=Math.ceil(board.height/this.stride);
   this.tiles=new Map();this.capacity=maxTiles-7;this.active=new Set();this.painted=new Set();this.running=false;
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
     next:new Float32Array(cells*fields),paper:new Float32Array(cells),sample:null};
    const paper=this.board.paper,coupling=Math.sqrt(paper.settings.grain*paper.settings.impact)/100;
    for(let j=0;j<side;j++)for(let i=0;i<side;i++){
     const xx=x+i*this.stride,yy=y+j*this.stride;
     const profile=(paper.values?.[((yy+Math.floor(this.stride/2))%160)*160+(xx+Math.floor(this.stride/2))%160]??145)/255;
     t.paper[j*side+i]=.57+(profile-.57)*coupling;
    }
    this.tiles.set(key,t);
   }
   return t;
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
  seed(s,p){
   const wet=(s.wet??56)/100,waterOnly=s.tool==='water-pen',r=Math.max(this.stride*.9,s.size*(.29+.23*wet)*(.65+.35*p.p));
   const px=p.x/this.stride,py=p.y/this.stride,reach=Math.ceil(r/this.stride+.6);
   const [red,green,blue]=s.waterRGB||=(s.color.slice(1).match(/../g).map(x=>reflectance(parseInt(x,16))));
   for(let y=Math.floor(py)-reach;y<=py+reach;y++)for(let x=Math.floor(px)-reach;x<=px+reach;x++){
    const q=Math.hypot((x+.5-px)*this.stride,(y+.5-py)*this.stride)/r;
    if(q>1.25)continue;
    const t=this.tile(x,y,true);
    if(!t)continue;
    const o=this.offset(x,y),d=t.data,tooth=t.paper[o/fields];
    const roughness=(.57-tooth)*(.3+.39*wet);
    const moisture=clamp((1.19-q+roughness)*3.3,0,1);
    const fall=clamp((1.02+.06*wet-q+roughness)*(7.0-3.8*wet),0,1);
    if(!moisture&&!fall)continue;
    d[o+W]=Math.min(1.53,Math.max(d[o+W],(.064+1.17*wet)*moisture)+wet*.13*moisture);
    if(waterOnly){
     const sample=this.sampleBase(t),i=o/fields*4;
     const lifted=Math.min(.82-d[o+L],(.14+.28*wet)*fall*(1-d[o+L]));
     if(sample[i+3]>0&&lifted>0){
      const mass=-Math.log(1-Math.min(.96,sample[i+3]/255))*.78*lifted;
      d[o+L]+=lifted;
      d[o+M]+=mass;d[o+R]+=mass*reflectance(sample[i]);d[o+G]+=mass*reflectance(sample[i+1]);d[o+B]+=mass*reflectance(sample[i+2]);
     }
     const mobile=d[o+S]*fall*(.10+.34*wet);
     if(mobile){
      const fraction=mobile/d[o+S];
      for(let k=0;k<4;k++){const amount=d[o+S+k]*fraction;d[o+S+k]-=amount;d[o+M+k]+=amount;}
     }
    }else{
     const mass=((s.pigment??66)/100)*s.opacity*(.20+.40*p.p)*fall*(1-.32*wet)*(.71+.27*tooth);
     d[o+M]+=mass;d[o+R]+=mass*red;d[o+G]+=mass*green;d[o+B]+=mass*blue;
    }
    this.active.add(t);this.painted.add(t);
   }
   this.running=!!this.active.size;
  }
  step(force=false){
   if(!this.running)return false;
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
     const origin=t.paper[o/fields];
     for(const [dx,dy,weight] of flows){
      const n=this.tile(x+dx,y+dy);
      if(!n||!working.has(n))continue;
      const q=this.offset(x+dx,y+dy),tooth=n.paper[q/fields],other=n.data[q+W];
      // Capillary flow fills lower paper channels. Pigment also diffuses between
      // equally wet cells, so a pre-wetted wash can carry color in both directions.
      const direction=Math.sin((x+dx*.5)*.47+(y+dy*.5)*.31+(dx?0:1.9));
      const fibre=clamp(.84+(.57-(origin+tooth)*.5)*2.4+.31*direction,.34,1.52);
      const flow=Math.min(w*.17,Math.max(0,w-other-.014)*(.106+.039*Math.min(1,w))*fibre)*weight;
      if(flow>.0005){t.next[o+W]-=flow;n.next[q+W]+=flow;}
      const bridge=clamp((Math.min(w,other)-.08)*1.2,0,1);
      const motion=Math.min(.17*weight,flow/w*(1.05+.28*fibre)+bridge*.16*weight*fibre);
      if(d[o+M]<.0004||motion<.002)continue;
      for(let k=M;k<=B;k++){
       const send=d[o+k]*motion;t.next[o+k]-=send;n.next[q+k]+=send;
      }
     }
    }
   }
   this.active.clear();
   for(const t of working){
    const n=t.next;
    let wet=false,changed=false;
    const l=this.tile(t.tx*side-1,t.ty*side),r=this.tile((t.tx+1)*side,t.ty*side);
    const u=this.tile(t.tx*side,t.ty*side-1),b=this.tile(t.tx*side,(t.ty+1)*side);
    for(let j=0;j<side;j++)for(let i=0;i<side;i++){
     const o=(j*side+i)*fields,water=n[o+W],mass=n[o+M];
     if(water<.001&&mass<.0005)continue;
     const tooth=t.paper[o/fields];
     const left=i?t.data[o-fields+W]:l?.data[(j*side+side-1)*fields+W]??0;
     const right=i+1<side?t.data[o+fields+W]:r?.data[(j*side)*fields+W]??0;
     const top=j?t.data[o-side*fields+W]:u?.data[((side-1)*side+i)*fields+W]??0;
     const bottom=j+1<side?t.data[o+side*fields+W]:b?.data[i*fields+W]??0;
     const rim=clamp((Math.max(left,right,top,bottom)-t.data[o+W])*2.15,0,1);
     const after=force?0:Math.max(0,(water-.020-(tooth-.41)*.024)*.983);
     const valley=clamp((.67-tooth)*2.6,0,.72);
     const drop=force||after<.035?1:clamp(.022+.14*valley+.59*rim*(1-clamp(water,0,1)),0,.77);
     for(let k=0;k<4;k++){const settled=n[o+M+k]*drop;n[o+M+k]-=settled;n[o+S+k]+=settled;}
     n[o+W]=after<.032?0:after;
     wet ||= n[o+W]>0;changed=true;
    }
    if(wet)this.active.add(t);
    if(changed)this.painted.add(t);
   }
   for(const t of working)[t.data,t.next]=[t.next,t.data];
   this.running=this.active.size>0;
   return !!this.painted.size;
  }
  render(){
   const tiles=[...this.painted];this.painted.clear();
   const bands=new Map();
   for(const t of tiles){
    const {x,y,w,h,data}=t;
    let lift=false,pigment=false;
    for(let o=0;o<data.length;o+=fields){
     lift ||= data[o+L]>.001;
     pigment ||= data[o+M]+data[o+S]>.002;
    }
    if(!t.visible&&!lift&&!pigment)continue;
    this.board.captureWater(t);
    t.visible=lift||pigment;
    this.ctx.putImageData(t.base,x,y);
    if(lift)this.renderPass(t,true);
    if(pigment)this.renderPass(t,false);
    const band=bands.get(y)||[];band.push({x,y,r:x+w,b:y+h});bands.set(y,band);
   }
   if(!bands.size)return 0;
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
    const tile=this.tile(x,y);
    image.data[i+3]=0;
    if(!tile)continue;
    const {data:d,paper}=tile,o=this.offset(x,y);
    if(lift){image.data[i]=image.data[i+1]=image.data[i+2]=0;image.data[i+3]=Math.round(255*d[o+L]);continue;}
    const mass=d[o+M]+d[o+S];
    if(mass<=.002)continue;
    for(let k=0;k<3;k++)image.data[i+k]=Math.round(255*Math.sqrt(clamp((d[o+R+k]+d[o+SR+k])/mass,0,1)));
    const valley=.57-paper[o/fields];
    const deposited=d[o+S]*clamp(1.07+valley*3.1,.57,1.64);
    image.data[i+3]=Math.round(255*(1-Math.exp(-d[o+M]*.92-deposited)));
   }
   this.pctx.putImageData(image,0,0);
   const ctx=this.ctx,pitch=this.stride;
   // Clip the destination after scaling a one-cell halo, so both sides of a
   // tile boundary sample the same neighboring cells.
   ctx.save();
   ctx.beginPath();ctx.rect(t.x,t.y,t.w,t.h);ctx.clip();
   ctx.globalCompositeOperation=lift?'destination-out':'multiply';
   ctx.drawImage(this.patch,t.x-pitch,t.y-pitch,n*pitch,n*pitch);
   ctx.restore();
  }
 }
 return Field;
})();
