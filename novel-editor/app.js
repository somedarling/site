'use strict';
(()=>{
 const $=id=>document.getElementById(id), model=NovelModel,key='somedarling:novel-editor:v1';
 const now=()=>new Date().toISOString(),fmt=value=>value?new Date(value).toLocaleString('ja-JP',{dateStyle:'medium',timeStyle:'short'}):'なし';
 const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('');
 let db=model.empty(),savedRaw=null,blocked=false,dirty=false,timer,screen='library',workId=null,draftId=null,composing=new Set(),closeDialog=null,otherDraftChars=0;
 const notice=message=>{$('notice').textContent=message};
 function initialize(){
  try{savedRaw=localStorage.getItem(key);if(savedRaw!==null)db=model.parse(savedRaw)}
  catch{blocked=true;notice('保存データを読み込めません。元のデータを保護するため書き込みを止めました。')}
 }
 function put(next){
  if(blocked)return false;
  try{
   if(localStorage.getItem(key)!==savedRaw){blocked=true;throw Error('changed')}
   const raw=JSON.stringify(next);localStorage.setItem(key,raw);savedRaw=raw;return true;
  }catch{
   notice(blocked?'別の画面で保存が変わりました。入力を退避するにはJSONを書き出してから、画面を開き直してください。':'ブラウザに保存できません。入力は画面にあります。JSONを書き出せます。');
   return false;
  }
 }
 function commit(next){
  if(!put(next))return false;
  db=next;return true;
 }
 const currentWork=()=>db.works.find(item=>item.id===workId);
 const currentDraft=()=>db.drafts.find(item=>item.id===draftId);
 const total=work=>model.liveDrafts(db,work).reduce((sum,item)=>sum+model.count(item.body),0);
 function editSnapshot(){
  const draft=currentDraft();
  if(screen!=='editor-view'||!draft)return;
  const title=$('draft-title').value,body=$('body-text').value,kind=$('draft-kind').value;
  if(title===draft.title&&body===draft.body&&kind===draft.kind)return;
  const updated=now();
  db={...db,works:db.works.map(item=>item.id===workId?{...item,updated}:item),
   drafts:db.drafts.map(item=>item.id===draftId?{...item,title,body,kind,updated}:item)};
  dirty=true;
 }
 function sync(){
  clearTimeout(timer);if(composing.size)return false;
  editSnapshot();
  if(!dirty)return true;
  if(!put(db)){$('save-status').textContent='未保存';return false}
  dirty=false;$('save-status').textContent='保存済み';return true;
 }
 function go(view){
  if(composing.size){notice('日本語入力を確定してから画面を切り替えてください。');return}
  if(!sync()){notice('未保存の原稿があります。バックアップからJSONを書き出せます。');return}
  document.body.classList.remove('focus');
  $('focus').textContent='集中モード';$('focus').setAttribute('aria-pressed','false');
  screen=view;
  for(const id of ['library','work-view','editor-view','trash-view'])$(id).hidden=id!==view;
  if(view==='library')renderLibrary();
  if(view==='work-view')renderWork();
  if(view==='editor-view')renderEditor();
  if(view==='trash-view')renderTrash();
 }
 const button=(text,action)=>Object.assign(document.createElement('button'),{textContent:text,onclick:action});
 const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node};
 function empty(target,text){target.append(el('p',text,'empty'))}
 const shortDate=new Intl.DateTimeFormat('ja-JP',{month:'2-digit',day:'2-digit'});
 function card(title,summary,open,controls=[],updated){
  const box=el('article',undefined,'card');
  const main=open?button('',open):el('div');main.className='item';const label=el('strong',title);
  label.title=title;
  main.append(label,el('span',summary,'subtle row-detail'));
  if(updated){
   const time=el('time',shortDate.format(new Date(updated)),'row-date');
   time.dateTime=updated;time.title='更新 '+fmt(updated);
   main.append(time);
  }
  box.append(main);
  if(controls.length){const row=el('div',undefined,'row-buttons');row.append(...controls);box.append(row)}
  return box;
 }
 function renderLibrary(){
  const target=$('works'),query=$('search').value.trim().normalize('NFKC').toLowerCase();
  const match=s=>s.normalize('NFKC').toLowerCase().includes(query);
  target.replaceChildren();
  for(const work of [...db.works].filter(item=>!item.deleted).sort((a,b)=>b.updated.localeCompare(a.updated))){
   const drafts=model.liveDrafts(db,work.id);
   if(query&&!match(work.title)&&!drafts.some(d=>match(d.title)||match(d.body)))continue;
   target.append(card(work.title||'無題の作品',drafts.length+'件 ／ '+total(work.id).toLocaleString('ja-JP')+'文字',()=>{workId=work.id;go('work-view')},[
    button('ゴミ箱へ',()=>remove('works',work))
   ],work.updated));
   if(query)for(const draft of drafts.filter(d=>match(d.title)||match(d.body))){
    target.append(card('　'+(draft.title||'無題の原稿'),work.title+' ／ '+draft.kind,()=>{workId=work.id;draftId=draft.id;go('editor-view')},[],draft.updated));
   }
  }
  if(!target.children.length)empty(target,query?'一致する作品・原稿がありません。':'「新しい作品」から、原稿をまとめる場所を作れます。');
 }
 function renderWork(){
  const work=currentWork(),target=$('drafts');target.replaceChildren();
  $('work-title').textContent=work.title;
  $('work-count').textContent='合計 '+total(workId).toLocaleString('ja-JP')+'文字 ／ 作成 '+fmt(work.created)+' ／ 更新 '+fmt(work.updated);
  const records=model.liveDrafts(db,workId);
  records.forEach((draft,index)=>{
   const up=button('上へ',()=>reorder(index,-1)),down=button('下へ',()=>reorder(index,1));
   up.disabled=index===0;down.disabled=index===records.length-1;
   target.append(card(draft.title||'無題の原稿',draft.kind+' ／ '+model.count(draft.body).toLocaleString('ja-JP')+'文字',()=>{draftId=draft.id;go('editor-view')},[
    up,down,button('ゴミ箱へ',()=>remove('drafts',draft))
   ],draft.updated));
  });
  if(!records.length)empty(target,'章・短編・お題をここに追加できます。');
 }
 function renderEditor(){
  const draft=currentDraft();
  otherDraftChars=total(workId)-model.count(draft.body);
  $('draft-title').value=draft.title;$('draft-kind').value=draft.kind;$('body-text').value=draft.body;$('body-text').scrollTop=0;
  $('save-status').textContent=blocked?'書き込み停止中':'保存済み';showCount();
 }
 function showCount(){
  const draft=currentDraft(),chars=model.count($('body-text').value);
  $('draft-count').textContent='原稿 '+chars.toLocaleString('ja-JP')+'文字 ／ 作品 '+(otherDraftChars+chars).toLocaleString('ja-JP')+'文字';
  $('draft-dates').textContent='作成 '+fmt(draft.created)+' ／ 更新 '+fmt(draft.updated);
 }
 function schedule(){
  showCount();$('save-status').textContent=composing.size?'日本語入力中':'保存中';
  clearTimeout(timer);if(!composing.size)timer=setTimeout(()=>{sync();showCount()},350);
 }
 function renderTrash(){
  const target=$('trash-list');target.replaceChildren();
  for(const key of ['works','drafts'])for(const item of db[key].filter(r=>r.deleted)){
   target.append(card(item.title||'無題',(key==='works'?'作品':'原稿')+' ／ '+fmt(item.deleted),null,[button('復元',()=>{
    if(key==='drafts'&&db.works.find(w=>w.id===item.workId)?.deleted){notice('先に、この原稿が属する作品を復元してください。');return}
    if(commit({...db,[key]:db[key].map(r=>r.id===item.id?{...r,deleted:null,updated:now()}:r)})){renderTrash();notice('ゴミ箱から復元しました。')}
   })]));
  }
  if(!target.children.length)empty(target,'ゴミ箱は空です。');
 }
 function dialog(title,content,confirm,action){
  const box=$('dialog');$('dialog-title').textContent=title;$('dialog-content').replaceChildren(content);
  $('dialog-confirm').textContent=confirm||'';$('dialog-confirm').hidden=!action;
  closeDialog=action;box.returnValue='';box.showModal();
 }
 $('dialog-form').addEventListener('submit',event=>{
  event.preventDefault();
  const action=event.submitter?.value==='cancel'?null:closeDialog;
  $('dialog').close();closeDialog=null;if(action)action();
 });
 function named(title,current,callback){
  const input=el('input');input.value=current;input.required=true;input.maxLength=160;
  const label=el('label','タイトル');label.append(input);
  dialog(title,label,'保存',()=>{if(input.value.trim())callback(input.value.trim())});
  input.focus();
 }
 function record(title){const time=now();return{id:id(),created:time,updated:time,deleted:null,title}}
 function remove(key,item){
  dialog('ゴミ箱へ移動',el('p','「'+(item.title||'無題')+'」を移動します。ゴミ箱から復元できます。'),'移動する',()=>{
   const time=now();
   const next={...db,[key]:db[key].map(r=>r.id===item.id?{...r,deleted:time,updated:time}:r)};
   if(key==='drafts')next.works=db.works.map(work=>work.id===item.workId?{...work,updated:time}:work);
   if(commit(next))(screen==='library'?renderLibrary:renderWork)();
  });
 }
 function reorder(index,offset){
  const drafts=model.liveDrafts(db,workId),other=index+offset;
  if(other<0||other>=drafts.length)return;
  [drafts[index],drafts[other]]=[drafts[other],drafts[index]];
  const order=new Map(drafts.map((item,i)=>[item.id,i])),updated=now();
  if(commit({...db,works:db.works.map(w=>w.id===workId?{...w,updated}:w),drafts:db.drafts.map(item=>order.has(item.id)&&order.get(item.id)!==item.order?{...item,order:order.get(item.id),updated}:item)}))renderWork();
 }
 function download(name,content,type){
  const url=URL.createObjectURL(new Blob([content],{type})),link=el('a');
  link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 function backup(){
  if(composing.size){notice('日本語入力を確定してからバックアップしてください。');return}
  sync();
  const stamp=now(),data={...db,lastBackup:stamp};
  download('ことばのノート-'+stamp.slice(0,10)+'.json',JSON.stringify(data,null,2),'application/json');
  if(commit(data)){dirty=false;if(screen==='editor-view')$('save-status').textContent='保存済み';notice('JSONを書き出しました。')}
  else notice('現在の原稿をJSONで書き出しました。ブラウザへの保存状況は変わっていません。');
 }
 function backupMenu(){
  const controls=el('div',undefined,'stack');
  controls.append(button('JSONを書き出す',()=>{$('dialog').close();backup()}),button('JSONを追加で読み込む',()=>{$('dialog').close();$('import-file').click()}));
  const details=el('div');details.append(el('p','最終バックアップ：'+fmt(db.lastBackup)),controls);
  dialog('バックアップ',details);
 }
 $('import-file').addEventListener('change',async()=>{
  const input=$('import-file'),file=input.files[0];input.value='';if(!file)return;
  try{
   if(file.size>20*1024*1024)throw Error('20MB以下のJSONを選んでください。');
   const data=model.parse(await file.text());
   if(!sync())return;
   const {result,conflicts,added}=model.merge(model.parse(db),data);
   if(added&&!commit(result))return;
   notice(added+'件追加しました。'+(conflicts.length?' 競合で保留：'+conflicts.length+'件（'+conflicts.slice(0,8).join('、')+'）':' 同じIDの同じ内容は追加していません。'));
   if(screen==='library')renderLibrary();if(screen==='work-view')renderWork();if(screen==='trash-view')renderTrash();
  }catch(error){notice('読み込めませんでした。'+error.message)}
 });
 $('home').onclick=$('back-library').onclick=()=>go('library');
 $('trash').onclick=()=>go('trash-view');$('backup').onclick=backupMenu;
 $('back-work').onclick=()=>go('work-view');$('search').oninput=renderLibrary;
 $('new-work').onclick=()=>named('新しい作品','',title=>{
  const work=record(title);if(commit({...db,works:[...db.works,work]})){workId=work.id;go('work-view')}
 });
 $('rename-work').onclick=()=>named('作品名を変更',currentWork().title,title=>{
  if(commit({...db,works:db.works.map(work=>work.id===workId?{...work,title,updated:now()}:work)}))renderWork();
 });
 $('new-draft').onclick=()=>named('新しい原稿','',title=>{
  const order=Math.max(-1,...db.drafts.filter(item=>item.workId===workId).map(item=>item.order))+1;
  const draft={...record(title),workId,body:'',kind:'章',order};
  if(commit({...db,works:db.works.map(item=>item.id===workId?{...item,updated:draft.updated}:item),drafts:[...db.drafts,draft]})){draftId=draft.id;go('editor-view')}
 });
 $('export-text').onclick=()=>{
  const work=currentWork(),filename=(work.title||'無題').replace(/[\\/:*?"<>|]/g,'_');
  const body=[work.title,...model.liveDrafts(db,workId).map(d=>[d.title,d.body].join('\n\n'))].join('\n\n');
  download(filename+'.txt','\ufeff'+body,'text/plain;charset=utf-8');
 };
 $('focus').onclick=()=>{
  const on=document.body.classList.toggle('focus');$('focus').textContent=on?'集中モードを終了':'集中モード';$('focus').setAttribute('aria-pressed',String(on));
 };
 for(const field of [$('draft-title'),$('body-text'),$('draft-kind')]){
  field.addEventListener('compositionstart',()=>{if(!composing.size)sync();composing.add(field);clearTimeout(timer);$('save-status').textContent='日本語入力中'});
  field.addEventListener('compositionend',()=>{composing.delete(field);schedule()});
  field.addEventListener('input',event=>{if(event.isComposing&&!composing.has(field))return;schedule()});
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!composing.size)sync()});
 window.addEventListener('pagehide',()=>{if(!composing.size)sync()});
 window.addEventListener('storage',event=>{if(event.key===key&&event.newValue!==savedRaw){blocked=true;notice('別の画面で保存が変わりました。必要ならこの画面のJSONを書き出し、開き直してください。')}});
 for(const control of document.querySelectorAll('.manage-list')){
  control.onclick=()=>{
   const active=control.getAttribute('aria-pressed')!=='true';
   control.setAttribute('aria-pressed',String(active));
   control.textContent=active?'整理を閉じる':'整理';
   $(control.getAttribute('aria-controls')).classList.toggle('managing',active);
  };
 }
 initialize();renderLibrary();
 const earliest=db.works.map(work=>Date.parse(work.created)).sort((a,b)=>a-b)[0];
 if(!blocked&&Date.now()-(db.lastBackup?Date.parse(db.lastBackup):earliest)>=604800000)notice('最後のバックアップから7日以上経っています。必要に応じてJSONを保存できます。');
})();
