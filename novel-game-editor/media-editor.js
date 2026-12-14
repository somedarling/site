'use strict';

const MediaEditor = (() => {
 const $=id=>document.getElementById(id), dialog=$('media-dialog');
 const {types,slots,effects,effectLabels,coloredEffects}=NovelMedia;
 const node=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text??''});
 const choice=(value,label)=>new Option(label,value);
 const names={background:'背景',cg:'イベントCG',left:'立ち絵・左',center:'立ち絵・中央',right:'立ち絵・右',bgm:'BGM',se:'効果音'};
 const displayName=a=>a.type==='sprite'?[a.character,a.expression].filter(Boolean).join('／')||a.name:a.name;
 let current, commit, form, pending=false;
 function mediaSelect(work,type,value,inherit=false) {
  const control=node('select');
  if (inherit) control.add(choice('inherit',type==='se'?'再生しない':'そのまま引き継ぐ'));
  if (type!=='se'||!inherit) control.add(choice('',type==='bgm'?'停止':type==='font'?'標準':'非表示'));
  const entries=work.assets.filter(a=>a.type===type);
  const groups=new Map();
  if(type==='sprite')for(const a of entries){
   const label=a.character||'キャラクター名なし';
   let group=groups.get(label);
   if(!group){group=node('optgroup');group.label=label;groups.set(label,group);control.append(group);}
   group.append(choice(a.id,a.expression||a.name));
  }else for(const a of entries)control.add(choice(a.id,displayName(a)));
  control.value=value;
  return control;
 }
 function label(text,input) {const field=node('label');field.append(text,input);return field;}
 function input(type,value){const field=node('input');field.type=type;field.value=value;return field;}
 function controls(on) {
  pending=on;
  $('media-pick').disabled=on;
  $('media-type').disabled=on;
  $('media-close').disabled=on;
 }
 function render(){
  const {work}=current(), type=$('media-type').value, used=NovelMedia.used(work);
  const items=work.assets.filter(a=>a.type===type&&(!$('media-unused').checked||!used.has(a.id)));
  $('media-list').replaceChildren(...items.map(a=>{
   const card=node('article');card.className='asset-row';
   const title=node('strong',displayName(a));
   const data=node('small',(used.has(a.id)?'使用中':'未使用')+' · '+(a.size/1024).toFixed(a.size<10240?1:0)+' KB');
   const options=node('div');
   const edit=node('button','名前・分類');edit.type='button';edit.disabled=pending;
   edit.onclick=()=>{
    const name=input('text',a.name), character=input('text',a.character), expression=input('text',a.expression);
    name.required=true;
    const fields=[label('素材名',name)];
    if(type==='sprite')fields.push(label('キャラクター名',character),label('表情',expression));
    dialog.close();
    form('素材の名前と分類',fields,()=>{
     if(!name.value.trim())return false;
     a.name=name.value.trim();a.character=character.value.trim();a.expression=expression.value.trim();commit();
    },'保存',[],()=>{dialog.showModal();render();});
   };
   const remove=node('button','削除');remove.type='button';remove.className='danger';remove.disabled=pending||used.has(a.id);
   remove.onclick=async()=>{
    if(pending||NovelMedia.used(work).has(a.id)||!confirm('「'+a.name+'」を削除しますか？'))return;
    controls(true);render();
    const next=work.assets.filter(item=>item!==a);
    try {await Manuscripts.updateMedia({...work,assets:next},[],[a.id]);work.assets=next;commit();notice('素材を削除しました。');}
    catch{notice('素材を削除できませんでした。');}
    finally{controls(false);render();}
   };
   options.append(edit,remove);card.append(title,data,options);return card;
  }));
  if(!items.length)$('media-list').append(node('p',$('media-unused').checked?'この種類の未使用素材はありません。':'この種類の素材はまだありません。'));
 }
 function notice(text){$('media-status').textContent=text;}
 $('media-open').onclick=()=>{notice('');render();dialog.showModal();};
 $('media-close').onclick=()=>dialog.close();
 dialog.addEventListener('cancel',event=>{if(pending)event.preventDefault();});
 $('media-type').onchange=render;
 $('media-unused').onchange=render;
 $('media-pick').onclick=()=>{
  $('media-files').accept=types[$('media-type').value].join(',')+($('media-type').value==='font'?',.ttf,.otf,.woff,.woff2':'');
  $('media-files').click();
 };
 $('media-files').onchange=async event=>{
  const files=Array.from(event.target.files);event.target.value='';
  if(!files.length||pending)return;
  const {work}=current(), type=$('media-type').value, accepted=[];
  for(const file of files){
   const mime=NovelMedia.mime(file,type);
   if(!mime||!file.size)continue;
   const asset={id:Novel.id(),type,mime,size:file.size,name:file.name,character:'',expression:''};
   accepted.push({asset,blob:file.slice(0,file.size,mime)});
  }
  if(!accepted.length){notice('選択した種類で使えるファイルがありません。');return;}
  controls(true);render();notice('素材を保存中…');
  const next=[...work.assets,...accepted.map(x=>x.asset)];
  try{
   await Manuscripts.updateMedia({...work,assets:next},accepted.map(x=>[x.asset.id,x.blob]));
   work.assets=next;commit();notice(accepted.length+' 件を登録しました。'+(accepted.length<files.length?' 対応形式のファイルだけを登録しました。':''));
  }catch{notice('素材を登録できませんでした。端末の保存領域を確認してください。');}
  finally{controls(false);render();}
 };
 function summarize(page){
  const result=page.cues.map(c=>c.type==='transition'?effectLabels[c.effect]:names[c.type]).filter(Boolean);
  $('cue-summary').textContent=result.length?result.join('・'):'演出の変更なし';
 }
 function transitionPicker(saved){
  const transition=node('select');
  transition.add(choice('','カット（即時切り替え）'));
  for(const [name,options] of effects){
   const group=node('optgroup');group.label=name;
   for(const [effect,text] of Object.entries(options))group.append(choice(effect,text));
   transition.append(group);
  }
  transition.value=saved?.effect??'';
  const color=input('color','#0b0807'), colorField=label('画面を染める色',color);
  const swatches=new Map();
  if(saved?.color)swatches.set(saved.effect,saved.color);
  const sample=node('div'), frame=node('div'), overlay=node('div'), caption=node('span');
  sample.className='transition-sample';frame.className='transition-sample-frame';overlay.className='reader-transition';
  sample.setAttribute('aria-hidden','true');
  frame.append(caption);sample.append(frame,overlay);
  const replay=node('button','サンプルを見る');replay.type='button';
  let running;
  const setScene=next=>{frame.dataset.scene=next?'night':'day';caption.textContent=next?'場面 B · 夜':'場面 A · 昼';};
  const cue=()=>transition.value?{type:'transition',effect:transition.value,
   ...(colorField.hidden?{}:{color:color.value})}:null;
  function play(){
   running?.abort();setScene(false);
   running=new AbortController();
   const {signal}=running;
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
    NovelTransitions.play(cue(),frame,overlay,()=>setScene(true),signal).catch(()=>{if(!signal.aborted)setScene(true);});
   }));
  }
  function update(){
   const effect=transition.value;
   colorField.hidden=!coloredEffects.includes(effect);
   color.value=swatches.get(effect)??(effect==='flash'?'#ffffff':effect==='color'?'#514178':'#0b0807');
  }
  replay.onclick=play;
  transition.onchange=()=>{update();play();};
  color.onchange=()=>{swatches.set(transition.value,color.value);play();};
  update();setScene(false);
  const controls=node('div');controls.className='transition-options';
  controls.append(label('画面切り替え',transition),colorField,sample,replay);
  return {controls,cue,stop:()=>running?.abort()};
 }
 $('edit-cues').onclick=()=>{
  const {work,page}=current();
  const fields=[], selected=new Map(page.cues.map(c=>[c.type,c]));
  const controls=Object.entries(slots).map(([slot,type])=>{
   const select=mediaSelect(work,type,selected.get(slot)?.asset??'inherit',true);
   fields.push(label(names[slot],select));return [slot,select];
  });
  const transition=transitionPicker(selected.get('transition'));
  form('このページの演出',[transition.controls,...fields],()=>{
   page.cues=controls.filter(([,select])=>select.value!=='inherit').map(([type,select])=>({type,asset:select.value}));
   const cue=transition.cue();
   if(cue)page.cues.push(cue);
   summarize(page);commit();
  },'保存',[],transition.stop);
 };
 $('appearance').onclick=()=>{
  const {work}=current(), a=work.appearance,t=work.titleScreen;
  const subtitle=input('text',t.subtitle), backdrop=mediaSelect(work,'background',t.background), font=mediaSelect(work,'font',a.font);
  const size=input('number',a.size), color=input('color',a.text), windowColor=input('color',a.window), opacity=input('number',a.opacity);
  size.min=14;size.max=38;size.required=true;opacity.min=0;opacity.max=100;opacity.required=true;
  form('タイトルと文字窓',[label('タイトルの副題',subtitle),label('タイトル背景',backdrop),label('自作フォント',font),
   label('文字サイズ（px）',size),label('文字色',color),label('文字窓の色',windowColor),label('文字窓の不透明度（%）',opacity)],()=>{
   work.titleScreen={subtitle:subtitle.value,background:backdrop.value};
   work.appearance={font:font.value,size:Number(size.value),text:color.value,window:windowColor.value,opacity:Number(opacity.value)};
   commit();
  });
 };
 return {init(get,onChange,showForm){current=get;commit=onChange;form=showForm;},summarize};
})();
