'use strict';
const SketchColorPicker = (() => {
 const unit=value=>Math.min(1,Math.max(0,value));
 const turn=value=>(value%360+360)%360;
 const tau=Math.PI*2, discRadius=.37, ringRadius=.455;
 const rgbAtHue=h=>{
  const sector=turn(h)/60, second=1-Math.abs(sector%2-1);
  return [[1,second,0],[second,1,0],[0,1,second],[0,second,1],[second,0,1],[1,0,second]][Math.floor(sector)];
 };
 function readHex(hex,fallbackHue){
  const [r,g,b]=hex.slice(1).match(/../g).map(channel=>parseInt(channel,16)/255);
  const v=Math.max(r,g,b), span=v-Math.min(r,g,b);
  const h=!span?fallbackHue:60*(v===r?(g-b)/span:v===g?2+(b-r)/span:4+(r-g)/span);
  return {h:turn(h),s:v?span/v:0,v};
 }
 function toHex({h,s,v}){
  return '#'+rgbAtHue(h).map(channel=>Math.round(v*(1-s+s*channel)*255).toString(16).padStart(2,'0')).join('');
 }
 // Map the full HSV square to the disc so pure white, black and fully saturated colors are reachable.
 function discToSquare(x,y){
  const extent=Math.max(Math.abs(x),Math.abs(y)), radius=Math.min(1,Math.hypot(x,y));
  const scale=extent?radius/extent:0;
  return [unit((1+x*scale)/2),unit((1-y*scale)/2)];
 }
 function mark(element,x,y){
  element.style.left=(50+100*x)+'%';
  element.style.top=(50+100*y)+'%';
 }
 return class SketchColorPicker {
  constructor(dialog,apply){
   this.dialog=dialog;
   const q=selector=>dialog.querySelector(selector);
   this.wheel=q('.picker-wheel');this.ring=q('.picker-hue');this.disc=q('.picker-disc');
   this.ringMark=q('.hue-marker');this.discMark=q('.disc-marker');
   this.before=q('#color-before');this.after=q('#color-after');
   this.beforeCode=q('#color-before-code');this.afterCode=q('#color-after-code');
   this.input=q('#color-hex');this.apply=q('#color-apply');this.hue=0;
   this.wheel.addEventListener('pointerdown',event=>{
    if(this.drag||event.button!==0)return;
    const [x,y]=this.position(event),radius=Math.hypot(x,y);
    if(radius>.5)return;
    const kind=radius<=discRadius+.018?'disc':'ring';
    this.drag={id:event.pointerId,kind};
    this.wheel.setPointerCapture(event.pointerId);
    (kind==='ring'?this.ring:this.disc).focus({preventScroll:true});
    this.move(x,y,kind);
   });
   this.wheel.addEventListener('pointermove',event=>{
    if(this.drag?.id===event.pointerId)this.move(...this.position(event),this.drag.kind);
   });
   this.wheel.addEventListener('pointerup',event=>{
    if(this.drag?.id!==event.pointerId)return;
    this.move(...this.position(event),this.drag.kind);
    this.drag=null;
   });
   for(const type of ['pointercancel','lostpointercapture'])this.wheel.addEventListener(type,event=>{
    if(this.drag?.id===event.pointerId)this.drag=null;
   });
   this.ring.onkeydown=event=>this.adjustKey(event,true);
   this.disc.onkeydown=event=>this.adjustKey(event,false);
   this.input.oninput=()=>{
    const code=this.input.value.trim();
    const valid=/^#?[0-9a-f]{6}$/i.test(code);
    this.apply.disabled=!valid;
    this.input.setAttribute('aria-invalid',String(!valid));
    if(valid){
     this.value=readHex('#'+code.replace(/^#/,''),this.value.h);
     this.render(false);
    }
   };
   this.apply.onclick=()=>{
    if(this.apply.disabled)return;
    const hex=toHex(this.value);
    this.hue=this.value.h;
    this.dialog.close();apply(hex);
   };
   this.dialog.addEventListener('close',()=>{this.drag=null;});
  }
  reset(hex){
   this.value=readHex(hex,this.hue);
   this.before.style.backgroundColor=hex;this.beforeCode.value=hex;
   this.render();
  }
  position(event){
   const rect=this.wheel.getBoundingClientRect();
   return [(event.clientX-rect.left)/rect.width-.5,(event.clientY-rect.top)/rect.height-.5];
  }
  move(x,y,kind){
   if(kind==='ring'){
    if(Math.hypot(x,y)>.03)this.value.h=turn(Math.atan2(y,x)*360/tau);
   }else{
    [this.value.s,this.value.v]=discToSquare(x/discRadius,y/discRadius);
   }
   this.render();
  }
  adjustKey(event,ring){
   const dx=Number(event.key==='ArrowRight')-Number(event.key==='ArrowLeft');
   const dy=Number(event.key==='ArrowUp')-Number(event.key==='ArrowDown');
   if(!dx&&!dy)return;
   event.preventDefault();
   if(ring)this.value.h=turn(this.value.h+(dx||dy)*(event.shiftKey?15:1));
   else{
    const step=event.shiftKey?.1:.01;
    this.value.s=unit(this.value.s+dx*step);this.value.v=unit(this.value.v+dy*step);
   }
   this.render();
  }
  render(updateInput=true){
   const {h,s,v}=this.value, hex=toHex(this.value);
   this.paintDisc(Math.floor(h));
   const angle=h/360*tau;
   mark(this.ringMark,ringRadius*Math.cos(angle),ringRadius*Math.sin(angle));
   const x=2*s-1,y=1-2*v,length=Math.hypot(x,y);
   const scale=length?discRadius*Math.max(Math.abs(x),Math.abs(y))/length:0;
   mark(this.discMark,x*scale,y*scale);
   this.discMark.style.backgroundColor=hex;
   this.ring.setAttribute('aria-valuenow',String(Math.floor(h)));
   this.disc.setAttribute('aria-label','彩度 '+Math.round(s*100)+'%、明度 '+Math.round(v*100)+'%');
   this.after.style.backgroundColor=hex;this.afterCode.value=hex;
   if(updateInput){
    this.input.value=hex;this.input.removeAttribute('aria-invalid');this.apply.disabled=false;
   }
  }
  paintDisc(hue){
   if(hue===this.paintedHue)return;
   const {width,height}=this.disc,ctx=this.disc.getContext('2d');
   if(!this.discPixels){
    this.discPixels=ctx.createImageData(width,height);
    this.weights=new Float32Array(width*height*2);
    for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i+=2){
     const [s,v]=discToSquare(2*(x+.5)/width-1,2*(y+.5)/height-1);
     this.weights[i]=v*(1-s)*255;this.weights[i+1]=v*s*255;
    }
   }
   const [r,g,b]=rgbAtHue(hue),data=this.discPixels.data;
   for(let i=0,j=0;i<data.length;i+=4,j+=2){
    const base=this.weights[j],weight=this.weights[j+1];
    data[i]=base+r*weight;data[i+1]=base+g*weight;data[i+2]=base+b*weight;data[i+3]=255;
   }
   ctx.putImageData(this.discPixels,0,0);
   this.paintedHue=hue;
  }
 };
})();
