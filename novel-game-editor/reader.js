'use strict';

const NovelReader = (() => {
 const $=id=>document.getElementById(id), dialog=$('reader'), stage=$('reader-stage');
 const text=$('reader-text'), choices=$('reader-choices'), panel=$('reader-panel');
 const frame=stage.querySelector('.reader-frame'), transitionLayer=stage.querySelector('.reader-transition');
 const sound={bgm:new Audio(),se:new Audio()};
 sound.bgm.loop=true;
 const defaults={speed:0,bgm:.67,se:.75};
 const urls=new Map();
 const visualSlots=['background','left','center','right','cg'];
 const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ja',{granularity:'grapheme'}):null;
 let work,graph,assets,lookupAsset,saveKey,position,state,history,finished,onTitle,showing,session=0,renderVersion=0;
 let data,prefs,visited,audioAllowed,wanted={},face,facePromise,faceWork;
 let timer,typing,outgoing,automatic='',currentRead=false,visitsSinceMark=0;
 const node=(tag,s)=>Object.assign(document.createElement(tag),{textContent:s??''});
 const button=(s,action)=>Object.assign(node('button',s),{type:'button',onclick:action});
 const effectFor=cues=>cues.find(c=>c.type==='transition');
 const exists=pos=>!!graph.byScene.get(pos?.scene)?.pages.has(pos.page);
 const locator=pos=>graph.byScene.get(pos.scene);
 const pageAt=pos=>locator(pos).scene.pages[locator(pos).pages.get(pos.page)];
 const notice=s=>{$('reader-status').textContent=s;};
 function readData() {
  try {return JSON.parse(localStorage.getItem(saveKey))||{};}catch{return {};}
 }
 function writeData() {
  try {localStorage.setItem(saveKey,JSON.stringify({...data,read:[...visited],prefs}));}
  catch{notice('読書データを端末に保存できませんでした。');}
 }
 function snapshot() {return {position,state,history:[...history],date:Date.now()};}
 function saveContinue() {
  if(!exists(position))return;
  data.continue=snapshot();writeData();
 }
 function adopt(saved) {
  if(!exists(saved?.position))return false;
  cancelTransition();position=saved.position;state=saved.state??{};
  history=Array.isArray(saved.history)?saved.history.filter(item=>exists(item.position)):[];
  onTitle=false;finished=null;stopRun();render();return true;
 }
 function markRead() {
  if (!exists(position)||finished||visited.has(position.page))return;
  visited.add(position.page);
  if (++visitsSinceMark>=16){visitsSinceMark=0;writeData();}
 }
 function stopRun(){
  clearTimeout(timer);timer=null;automatic='';
  $('reader-auto').setAttribute('aria-pressed','false');
  $('reader-skip').setAttribute('aria-pressed','false');
 }
 function setRun(mode){
  const next=automatic===mode?'':mode;
  stopRun();automatic=next;
  $('reader-auto').setAttribute('aria-pressed',String(automatic==='auto'));
  $('reader-skip').setAttribute('aria-pressed',String(automatic==='skip'));
  schedule();
 }
 function schedule(){
  clearTimeout(timer);
  if(!automatic||!dialog.open||!showing||onTitle||finished||panel.open||outgoing)return;
  const transition=Novel.advance(graph,position);
  if (transition.type==='choice'||(automatic==='skip'&&!currentRead)){stopRun();return;}
  if (typing) {
   if (automatic==='skip') finishText();
   return;
  }
  const delay=automatic==='skip'?90:Math.min(12500,1000+Novel.count(pageAt(position).text)*42);
  timer=setTimeout(()=>move(transition),delay);
 }
 function grantAudio(){
  if(audioAllowed)return;
  audioAllowed=true;
  for(const element of Object.values(sound)) {
   if(element.getAttribute('src')) element.play().catch(()=>{});
  }
 }
 function setAudio(slot,id,version,restart=false){
  if(wanted[slot]===id&&!restart)return;
  wanted[slot]=id;
  const player=sound[slot], epoch=session;
  if(!id){player.pause();player.removeAttribute('src');player.load();return;}
  assetURL(id).then(url=>{
   if(!url||epoch!==session||wanted[slot]!==id||(slot==='se'&&version!==renderVersion))return;
   if(player.getAttribute('src')!==url)player.src=url;
   if(restart)player.currentTime=0;
   if(audioAllowed)player.play().catch(()=>{
    if(epoch!==session || !dialog.open || wanted[slot]!==id)return;
    audioAllowed=false;notice('音を出すには読み進めるか、再生設定で「音声を再生」を押してください。');
   });
  });
 }
 function assetURL(id){
  if(!assets.has(id))return Promise.resolve(null);
  if(!urls.has(id)){
   const epoch=session;
   urls.set(id,lookupAsset(id).then(blob=>{
    if(!blob||epoch!==session)return null;
    return URL.createObjectURL(blob);
   }).catch(()=>{
    if(epoch===session)notice('素材を読み込めませんでした。');
    return null;
   }));
  }
  return urls.get(id);
 }
 function trimURLs(keep){
  for(const [id,url] of urls)if(!keep.has(id)){
   urls.delete(id);url.then(value=>{if(value)URL.revokeObjectURL(value);});
  }
 }
 async function prepareVisuals(active){
  const ids=new Set(visualSlots.filter(slot=>{
   const current=$('reader-'+slot);
   return current.dataset.asset!==active[slot]||current.hidden;
  }).map(slot=>active[slot]).filter(Boolean));
  return new Map(await Promise.all([...ids].map(async id=>{
   const url=await assetURL(id);
   if(!url)return [id,null];
   const image=new Image();image.src=url;
   try{await image.decode();return [id,url];}
   catch{return [id,null];}
  })));
 }
 function trimMedia(){
  const active=onTitle?{background:work.titleScreen.background}:state;
  trimURLs(new Set([...Object.values(active),wanted.se,work.appearance.font].filter(Boolean)));
 }
 function paintMedia(version,playSE,cues,prepared){
  const active=onTitle?{background:work.titleScreen.background}:state;
  for(const slot of visualSlots){
   const image=$('reader-'+slot), id=active[slot];
   const apply=url=>{
    if(version!==renderVersion||!showing)return;
    image.hidden=!url;image.dataset.asset=url?id:'';
    if(url)image.src=url;else image.removeAttribute('src');
   };
   if(!id)apply(null);
   else if(image.dataset.asset!==id||image.hidden){
    if(prepared?.has(id))apply(prepared.get(id));
    else assetURL(id).then(apply);
   }
  }
  const se=playSE?cues.find(c=>c.type==='se')?.asset:'';
  setAudio('bgm',active.bgm||'',version);
  // Each effect plays only when the reader advances into the page.
  setAudio('se',se||'',version,true);
  if(!outgoing)trimMedia();
 }
 function appearance(){
  const a=work.appearance;
  stage.style.setProperty('--story-size',a.size+'px');
  stage.style.setProperty('--story-text',a.text);
  stage.style.setProperty('--story-window',a.window+Math.round(a.opacity*2.55).toString(16).padStart(2,'0'));
  stage.style.removeProperty('--story-font');
  if (!a.font)return;
  const epoch=session;
  if(!facePromise||faceWork!==work.id){
   faceWork=work.id;
   facePromise=assetURL(a.font).then(url=>url?new FontFace('TsuzuriCustom'+epoch,'url("'+url+'")').load():null).catch(()=>null);
  }
  facePromise.then(loaded=>{
   if(epoch!==session)return;
   if(loaded){face=loaded;document.fonts.add(loaded);stage.style.setProperty('--story-font',loaded.family);}
   else notice('自作フォントを読み込めなかったため、標準フォントで表示します。');
  });
 }
 function stopTyping() {
  if(typing){cancelAnimationFrame(typing.frame);typing=null;}
 }
 function finishText(){
  if(!typing)return;
  const value=typing.value;
  stopTyping();
  Novel.writeText(text,value);
  markRead();syncChoices();schedule();
 }
 function writeStory(value){
  stopTyping();
  if (!prefs.speed||!value||automatic==='skip'){
   Novel.writeText(text,value);markRead();return;
  }
  // Ruby annotations enter as one unit. Plain segments reveal grapheme by grapheme.
  const staging=document.createElement('div');Novel.writeText(staging,value);
  const units=[];
  for(const item of staging.childNodes){
   if(item.nodeType===Node.ELEMENT_NODE)units.push(item);
   else if(item.textContent){
    const chars=segmenter?Array.from(segmenter.segment(item.textContent),p=>p.segment):Array.from(item.textContent);
    for(const char of chars)units.push(char);
   }
  }
  text.replaceChildren();
  typing={value,frame:0};
  let last=0, consumed=0, plain;
  const reveal=time=>{
   if(!typing)return;
   if(!last)last=time;
   const amount=Math.min(units.length,Math.floor((time-last)/prefs.speed)+1);
   while(consumed<amount){
    const unit=units[consumed++];
    if(typeof unit==='string'){
     if(!plain){plain=document.createTextNode('');text.append(plain);}
     plain.appendData(unit);
    }else{plain=null;text.append(unit);}
   }
   if(consumed===units.length){finishText();return;}
   typing.frame=requestAnimationFrame(reveal);
  };
  typing.frame=requestAnimationFrame(reveal);
 }
 function syncChoices() {
  choices.hidden=!!typing||!position||onTitle||Boolean(finished)||Novel.advance(graph,position).type!=='choice';
  $('reader-next').disabled=onTitle||Boolean(finished)||(!typing&&!choices.hidden);
 }
 function render(entering=false,prepared) {
  const version=++renderVersion;
  stopTyping();
  const page=!onTitle&&exists(position)?pageAt(position):null;
  const cues=page?.cues??[];
  $('reader-title').textContent=work.title;
  $('reader-location').textContent=page?locator(position).scene.name+'　'+(locator(position).pages.get(position.page)+1)+' / '+locator(position).scene.pages.length:'タイトル画面';
  stage.dataset.layout=work.reading.layout;stage.dataset.direction=work.reading.direction;
  $('title-screen').hidden=!onTitle;
  $('reader-paper').hidden=onTitle;
  $('reader-navigation').hidden=onTitle;
  $('title-name').textContent=work.title;
  $('title-subtitle').textContent=work.titleScreen.subtitle;
  $('title-subtitle').hidden=!work.titleScreen.subtitle;
  $('title-continue').disabled=!exists(data.continue?.position);
  for(const id of ['reader-auto','reader-skip','reader-log'])$(id).disabled=onTitle;
  const speaker=$('reader-speaker');
  speaker.textContent=finished||!page?'':page.speaker;speaker.hidden=!speaker.textContent;
  currentRead=Boolean(page&&visited.has(position.page));
  const transition=page?Novel.advance(graph,position):null;
  if(finished)text.textContent=finished==='end'?'おわり':'移動先を開けません。編集画面で分岐を確認してください。';
  else if(page)writeStory(page.text);
  text.scrollTop=0;text.scrollLeft=0;
  choices.replaceChildren();
  if(transition?.type==='choice')for(const choice of transition.choices){
   const valid=choice.text.trim()&&graph.byScene.has(choice.target);
   const control=button((choice.text||'文章が未設定の選択肢')+(valid?'':'（設定を確認）'),()=>{
    grantAudio();move(Novel.advance(graph,position,choice.id));$('reader-title').focus();
   });
   control.disabled=!valid;choices.append(control);
  }
  $('reader-prev').disabled=!finished&&!history.length;
  $('reader-next').textContent=transition?.type==='end'?'読み終える':'次へ →';
  syncChoices();paintMedia(version,entering,cues,prepared);
  schedule();
 }
 function cancelTransition(){
  const active=outgoing;outgoing=null;
  active?.abort();
 }
 function enterPage(target,initial=false){
  const cues=pageAt(target).cues, cue=effectFor(cues);
  const active=NovelMedia.apply(initial?{}:state,cues);
  let changed=false;
  const change=prepared=>{
   changed=true;
   if(!initial)history.push({position,state});
   onTitle=false;position=target;state=active;
   saveContinue();render(true,prepared);
  };
  if(!cue||NovelTransitions.reducedMotion()){change();return;}
  const pending=new AbortController(), {signal}=pending;
  outgoing=pending;
  (async()=>{
   const prepared=await prepareVisuals(active);
   if(signal.aborted)return;
   await NovelTransitions.play(cue,frame,transitionLayer,()=>change(prepared),signal);
  })().catch(()=>{
   if(!signal.aborted&&!changed)change();
  }).finally(()=>{
   if(outgoing!==pending)return;
   outgoing=null;trimMedia();schedule();
  });
 }
 function move(next) {
  if (next.type==='choice'||outgoing) return;
  if (next.type!=='page') {finished=next.type;stopRun();saveContinue();render();return;}
  enterPage(next.position);
 }
 function next(){
  if(onTitle||finished||outgoing)return;
  grantAudio();
  if(typing){finishText();return;}
  move(Novel.advance(graph,position));
 }
 function start(){
  cancelTransition();grantAudio();stopRun();history=[];finished=null;
  enterPage(Novel.enter(graph.scenes[0]),true);
 }
 function showTitle(){
  if(!onTitle&&position)saveContinue();
  cancelTransition();onTitle=true;finished=null;stopRun();render();
 }
 function openPanel(title,content){
  clearTimeout(timer);
  $('reader-panel-title').textContent=title;
  $('reader-panel-body').replaceChildren(...content);
  if(!panel.open)panel.showModal();
 }
 function slots(){
  const content=[];
  for(let i=0;i<3;i++){
   const saved=data.slots[i],row=node('div');row.className='reader-slot';
   const meta=exists(saved?.position)?locator(saved.position).scene.name+' · '+new Date(saved.date).toLocaleString('ja-JP'):'空き';
   row.append(node('span','スロット '+(i+1)+'　'+meta));
   const save=button('保存',()=>{
    if (exists(saved?.position)&&!confirm('このスロットに上書きしますか？'))return;
    data.slots[i]=snapshot();writeData();slots();
   });
   save.disabled=onTitle;
   const load=button('ロード',()=>{if(adopt(saved)){saveContinue();panel.close();}});
   load.disabled=!exists(saved?.position);
   row.append(save,load);content.push(row);
  }
  openPanel('セーブ・ロード',content);
 }
 function backlog(limit=60){
  const items=[...history.map(entry=>entry.position),position].slice(-limit), rows=[];
  if(history.length+1>limit)rows.push(button('さらに前を表示',()=>backlog(limit+60)));
  for(const pos of items){
   const page=pageAt(pos), row=node('article');row.className='backlog-entry';
   if(page.speaker)row.append(node('strong',page.speaker));
   const prose=node('p');Novel.writeText(prose,page.text);
   row.append(prose);rows.push(row);
  }
  openPanel('バックログ',rows);
 }
 function settings(){
  const fields=[];
  const speed=node('select');
  for(const [ms,label] of [[0,'すぐに表示'],[18,'速い'],[36,'標準'],[65,'ゆっくり']])speed.add(new Option(label,ms));
  speed.value=prefs.speed;
  speed.onchange=()=>{prefs.speed=Number(speed.value);finishText();writeData();};
  fields.push(field('文字の表示速度',speed));
  for(const [slot,name] of [['bgm','BGM音量'],['se','効果音量']]){
   const input=node('input');input.type='range';input.min=0;input.max=100;input.value=prefs[slot]*100;
   input.oninput=()=>{prefs[slot]=Number(input.value)/100;sound[slot].volume=prefs[slot];};
   input.onchange=writeData;fields.push(field(name,input));
  }
  fields.push(button('音声を再生',()=>{grantAudio();notice('');}));
  openPanel('再生設定',fields);
 }
 function field(name,control){const label=node('label');label.append(name,control);return label;}
 $('reader-prev').onclick=()=>{
  cancelTransition();
  if(finished){finished=null;render();return;}
  if(history.length){const last=history.pop();position=last.position;state=last.state;stopRun();saveContinue();render();}
  else{trimMedia();schedule();}
 };
 $('reader-start').onclick=start;
 $('reader-next').onclick=next;
 $('reader-close').onclick=()=>dialog.close();
 $('title-start').onclick=start;
 $('title-continue').onclick=()=>{grantAudio();adopt(data.continue);};
 $('title-load').onclick=slots;
 $('reader-show-title').onclick=showTitle;
 $('reader-slots').onclick=slots;
 $('reader-log').onclick=()=>backlog();
 $('reader-auto').onclick=()=>{grantAudio();setRun('auto');};
 $('reader-skip').onclick=()=>{grantAudio();setRun('skip');};
 $('reader-settings').onclick=settings;
 $('reader-full').disabled=!dialog.requestFullscreen;
 $('reader-full').onclick=()=>{
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  else dialog.requestFullscreen().catch(()=>notice('このブラウザでは全画面を使えません。'));
 };
 $('reader-panel-close').onclick=()=>panel.close();
 panel.addEventListener('close',schedule);
 stage.onclick=event=>{
  if(!event.target.closest('button')&&!String(window.getSelection()))next();
 };
 dialog.addEventListener('keydown',event=>{
  if(event.key!=='ArrowRight'||event.target.closest('button, .reader-text'))return;
  event.preventDefault();next();
 });
 dialog.addEventListener('close',()=>{
  showing=false;++session;++renderVersion;cancelTransition();stopTyping();stopRun();
  if(!onTitle&&position)saveContinue();
  else writeData();
  for(const audio of Object.values(sound)){audio.pause();audio.removeAttribute('src');audio.load();}
  for(const slot of visualSlots){const img=$('reader-'+slot);img.removeAttribute('src');img.hidden=true;}
  trimURLs(new Set());
  if(face)document.fonts.delete(face);
  face=facePromise=null;
  if(document.fullscreenElement===dialog)document.exitFullscreen().catch(()=>{});
 });
 return {
  open(project,selected,options={}){
   work=NovelMedia.normalize(structuredClone(project));graph=Novel.index(work);
   assets=new Map(work.assets.map(a=>[a.id,a]));
   lookupAsset=options.asset??(id=>Manuscripts.asset(work.id,id));
   saveKey=options.standalone?'tsuzuri-game:'+new URL('.',location.href).pathname+':'+work.id:'tsuzuri-player:'+work.id;
   data=readData();data.slots=Array.isArray(data.slots)?data.slots:[];
   prefs={...defaults,...data.prefs};visited=new Set(Array.isArray(data.read)?data.read:[]);
   for(const [slot,audio] of Object.entries(sound))audio.volume=prefs[slot];
   audioAllowed=false;wanted={};++session;showing=true;visitsSinceMark=0;stopRun();notice('');
   onTitle=!selected;history=[];finished=null;
   position=selected??Novel.enter(graph.scenes[0]);state={};
   if(selected){
    const {scene,pages}=locator(position);
    // Editing preview builds the inherited display within the selected scene.
    for(const page of scene.pages.slice(0,pages.get(position.page)+1))state=NovelMedia.apply(state,page.cues);
   }
   dialog.showModal();appearance();render();$(options.standalone?'title-start':'reader-close').focus();
  }
 };
})();
