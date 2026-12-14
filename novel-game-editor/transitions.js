'use strict';

const NovelTransitions = (() => {
 const reducedMotion=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
 const overlaps=effect=>effect==='crossfade'||effect?.startsWith('wipe-')||effect?.startsWith('slide-');
 const directions={left:['inset(0 0 0 100%)','100%,0'],right:['inset(0 100% 0 0)','-100%,0'],
  up:['inset(100% 0 0 0)','0,100%'],down:['inset(0 0 100% 0)','0,-100%']};
 function snapshot(frame){
  const copy=frame.cloneNode(true);
  copy.classList.add('transition-previous');
  copy.inert=true;copy.setAttribute('aria-hidden','true');
  copy.querySelectorAll('[id]').forEach(element=>element.removeAttribute('id'));
  const scrollable=copy.querySelectorAll('.reader-text,.reader-choices');
  frame.querySelectorAll('.reader-text,.reader-choices').forEach((element,i)=>{
   // Scroll positions are applied once the snapshot is attached.
   const target=scrollable[i];
   target.dataset.scrollLeft=element.scrollLeft;target.dataset.scrollTop=element.scrollTop;
  });
  return copy;
 }
 async function animate(element,frames,options,signal){
  if(signal.aborted)return;
  const animation=element.animate(frames,options);
  const cancel=()=>animation.cancel();
  signal.addEventListener('abort',cancel,{once:true});
  try{await animation.finished;}
  catch(error){if(!signal.aborted)throw error;}
  finally{signal.removeEventListener('abort',cancel);animation.cancel();}
 }
 async function play(cue,frame,overlay,change,signal){
  const effect=cue?.effect;
  if(signal.aborted)return;
  if(!effect||reducedMotion()||!frame.animate){change();return;}
  const dissolve=['black','white','color'].includes(effect);
  const color=cue.color||(effect==='white'||effect==='flash'?'#fff':'#0b0807');
  const cover=frames=>animate(overlay,frames.map(opacity=>({opacity,backgroundColor:color})),
   {duration:frames.length===3?350:320,easing:'ease-in-out'},signal);
  const previous=overlaps(effect)?snapshot(frame):null;
  try{
   if(previous){
    frame.before(previous);
    for(const el of previous.querySelectorAll('[data-scroll-left]')){
     el.scrollLeft=Number(el.dataset.scrollLeft);el.scrollTop=Number(el.dataset.scrollTop);
    }
   }
   if(effect==='fade-out'||dissolve)await cover([0,1]);
   if(effect==='flash')await cover([0,.58,.46]);
   if(effect==='shake'){
    const shake=['0','-5px,2px','5px,-3px','-4px,2px','3px,0','0'];
    await animate(frame,shake.map(value=>({transform:'translate('+value+')'})),{duration:330,easing:'ease-out'},signal);
   }
   if(signal.aborted)return;
   change();
   if(effect==='fade-in'||dissolve)await cover([1,0]);
   if(effect==='flash')await cover([.46,0]);
   if(previous){
    let keys=[{opacity:0},{opacity:1}];
    const [kind,direction]=effect.split('-');
    if(kind==='wipe'){
     const [from]=directions[direction]??['circle(0% at 50% 50%)'];
     keys=[{clipPath:from},{clipPath:direction==='circle'?'circle(75% at 50% 50%)':'inset(0)'}];
    }
    if(kind==='slide')keys=[{transform:'translate('+directions[direction][1]+')'},{transform:'translate(0)'}];
    await animate(frame,keys,{duration:470,easing:'ease-in-out'},signal);
   }
  }finally{previous?.remove();}
 }
 return {play,reducedMotion};
})();
