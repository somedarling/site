'use strict';
(()=>{
 const $=id=>document.getElementById(id), model=NovelModel,key='somedarling:novel-editor:v1';
 const now=()=>new Date().toISOString(),fmt=value=>value?new Date(value).toLocaleString('ja-JP',{dateStyle:'medium',timeStyle:'short'}):'なし';
 const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('');
 let db=model.empty(),savedRaw=null,blocked=false,dirty=false,timer,deadline,screen='library',workId=null,draftId=null,composing=new Set(),closeDialog=null,otherDraftChars=0;
 const notice=message=>{$('notice').textContent=message};
 function initialize(){
  try{savedRaw=localStorage.getItem(key);if(savedRaw!==null)db=model.parse(savedRaw)}
  catch{blocked=true;notice('保存データを読み込めません。元のデータを保護するため書き込みを止めました。')}
 }
 function put(next){
  if(blocked)throw Error('blocked');
  if(localStorage.getItem(key)!==savedRaw){blocked=true;throw Error('changed')}
  const raw=JSON.stringify(next);
  localStorage.setItem(key,raw);
  savedRaw=raw;
 }
 function saveError(){
  notice(blocked?'保存データを保護するため書き込みを止めました。入力がある場合はJSONを書き出してから開き直してください。':'ブラウザに保存できません。空き容量を確認するか、JSONを書き出してください。');
 }
 function commit(next){
  try{put(next)}catch{saveError();return false}
  db=next;return true;
 }
 const currentWork=()=>db.works.find(item=>item.id===workId);
 const currentDraft=()=>db.drafts.find(item=>item.id===draftId);
 const total=work=>model.liveDrafts(db,work).reduce((sum,item)=>sum+model.count(item.body),0);
 function saveStatus(label){
  $('save-status').textContent=label;
  $('save-recovery').hidden=label!=='保存失敗';
 }
 function editorSnapshot(){
  const draft=currentDraft();
  if(screen!=='editor-view'||!draft)return db;
  const state={title:$('draft-title').value,body:$('body-text').value,kind:$('draft-kind').value};
  if(model.sameText(state,draft))return db;
  const updated=now();
  return {...db,works:db.works.map(item=>item.id===workId?{...item,updated}:item),
   drafts:db.drafts.map(item=>item.id===draftId?{...item,...state,updated}:item)};
 }
 function sync(checkpoint=false){
  clearTimeout(timer);clearTimeout(deadline);deadline=undefined;
  if(composing.size)return false;
  if(screen!=='editor-view')return true;
  const snapshot=editorSnapshot(),previous=currentDraft();
  const nextDraft=snapshot.drafts.find(d=>d.id===draftId);
  let next=snapshot;
  if(snapshot!==db&&previous.history.length===0&&previous.body){
   next=model.checkpoint(next,draftId,previous,now());
  }
  const last=previous.history.at(-1);
  if(checkpoint||(snapshot!==db&&(!last||Date.now()-Date.parse(last.savedAt)>=60000))){
   next=model.checkpoint(next,draftId,nextDraft,now());
  }
  if(next===db){
   if(!blocked){dirty=false;saveStatus('保存済み');return true}
   saveStatus('保存失敗');return false;
  }
  saveStatus('保存中');
  try{put(next);db=next}
  catch{
   try{
    if(blocked||next===snapshot)throw Error('save failed');
    if(snapshot!==db){put(snapshot);db=snapshot}
    notice('本文は保存済みです。空き容量の不足などにより、新しい変更履歴は保存できませんでした。');
   }catch{saveStatus('保存失敗');saveError();return false}
  }
  dirty=false;saveStatus('保存済み');return true;
 }
 function go(view){
  if(composing.size){notice('日本語入力を確定してから画面を切り替えてください。');return}
  if(!sync(true))return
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
  saveStatus(blocked?'保存失敗':'保存済み');showCount();
 }
 function showCount(){
  const draft=currentDraft(),chars=model.count($('body-text').value);
  $('draft-count').textContent='原稿 '+chars.toLocaleString('ja-JP')+'文字 ／ 作品 '+(otherDraftChars+chars).toLocaleString('ja-JP')+'文字';
  $('draft-dates').textContent='作成 '+fmt(draft.created)+' ／ 更新 '+fmt(draft.updated);
 }
 function schedule(){
  dirty=true;showCount();
  if($('save-status').textContent!=='保存失敗')saveStatus('編集中');
  clearTimeout(timer);
  if(composing.size)return;
  const save=()=>{sync();showCount()};
  timer=setTimeout(save,400);
  if(deadline===undefined)deadline=setTimeout(save,2000);
 }
 function showHistory(){
  if(composing.size){notice('日本語入力を確定してから変更履歴を開いてください。');return}
  if(!sync(true))return;
  const draft=currentDraft(),content=el('div',undefined,'history-list');
  if(!draft.history.length)content.append(el('p','保存された変更履歴はまだありません。'));
  for(const version of [...draft.history].reverse()){
   const label=new Date(version.savedAt).toLocaleString('ja-JP',{dateStyle:'medium',timeStyle:'medium'});
   content.append(button(label,()=>{$('dialog').close();previewHistory(version)}));
  }
  dialog('変更履歴',content);
 }
 function previewHistory(version){
  const content=el('div',undefined,'history-list');
  const preview=el('textarea',undefined,'history-text');
  preview.value=version.body;preview.readOnly=true;preview.setAttribute('aria-label','履歴の本文');
  content.append(el('p',fmt(version.savedAt)+' ／ '+(version.title||'無題')+' ／ '+version.kind),preview,
   el('p','復元するとこの内容が編集中の原稿になります。現在の内容も変更履歴に保存します。'));
  dialog('この履歴を復元しますか？',content,'この状態に復元',()=>{
   if(!sync())return;
   const previous=currentDraft();
   if(model.sameText(previous,version))return;
   const protectedDb=model.checkpoint(db,draftId,previous,now());
   const updated=now();
   const {title,body,kind}=version;
   const next={...protectedDb,works:protectedDb.works.map(w=>w.id===workId?{...w,updated}:w),
    drafts:protectedDb.drafts.map(d=>d.id===draftId?{...d,title,body,kind,updated}:d)};
   if(commit(next)){renderEditor();notice('履歴を復元しました。')}
   else notice('履歴を復元できませんでした。現在の原稿はそのままです。');
  });
 }
 function renderTrash(){
  const target=$('trash-list');target.replaceChildren();
  for(const key of ['works','drafts'])for(const item of db[key].filter(r=>r.deleted)){
   target.append(card(item.title||'無題',(key==='works'?'作品':'原稿')+' ／ '+fmt(item.deleted),null,[button('復元',()=>{
    if(key==='drafts'&&db.works.find(w=>w.id===item.workId)?.deleted){notice('先に、この原稿が属する作品を復元してください。');return}
    if(commit({...db,[key]:db[key].map(r=>r.id===item.id?{...r,deleted:null,updated:now()}:r)})){renderTrash();notice('ゴミ箱から復元しました。')}
   }),button('完全に削除',()=>permanentlyDelete(key,item))]));
  }
  if(!target.children.length)empty(target,'ゴミ箱は空です。');
 }
 function permanentlyDelete(key,item){
  const scope=key==='works'?'作品とすべての原稿・変更履歴':'原稿と変更履歴';
  dialog('完全に削除しますか？',el('p','「'+(item.title||'無題')+'」の'+scope+'を削除します。ゴミ箱からは戻せません。'),'完全に削除',()=>{
   const next={...db,drafts:db.drafts.filter(d=>key==='works'?d.workId!==item.id:d.id!==item.id)};
   if(key==='works')next.works=db.works.filter(w=>w.id!==item.id);
   if(commit(next)){renderTrash();notice('完全に削除しました。')}
  });
 }
 function dialog(title,content,confirm,action){
  const box=$('dialog');$('dialog-title').textContent=title;$('dialog-content').replaceChildren(content);
  $('dialog-confirm').textContent=confirm||'';$('dialog-confirm').hidden=!action;
  closeDialog=action;box.returnValue='';if(!box.open)box.showModal();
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
 function download(name,blob){
  const url=URL.createObjectURL(blob),link=el('a');
  try{link.href=url;link.download=name;document.body.append(link);link.click()}
  finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
 }
 let exportStamp;
 function parseBackup(text){
  const data=model.parse(text);
  if(data.works.length>2000||data.drafts.length>20000)throw Error('1ファイルあたり作品2,000件・原稿20,000件までです。');
  return data;
 }
 function backup(){
  if(composing.size){notice('日本語入力を確定してからバックアップしてください。');return}
  if(blocked&&savedRaw!==null&&!db.works.length){
   notice('保存データを読み込めないため、確認済みのバックアップを作れません。');return;
  }
  sync();
  const stamp=now();
  try{
   const data=model.parse({...editorSnapshot(),lastBackup:stamp});
   const json=JSON.stringify(data);
   const blob=new Blob([json],{type:'application/json'});
   if(blob.size>model.maxBackupBytes)throw Error('復元できる上限の20MBを超えています。');
   parseBackup(json);
   download('ことばのノート-'+stamp.replace(/[:.]/g,'-')+'.json',blob);
   exportStamp=stamp;
   if(screen!=='editor-view'||!dirty)commit({...db,lastBackup:stamp});
   updateReminder();
   notice('復元形式を確認し、JSONのダウンロードを開始しました。ファイルの保存先を開き、実際に保存されたことを確認してください。');
  }catch(error){notice('JSONを書き出せませんでした。'+error.message+' 原稿はそのままです。')}
 }
 function exportText(works,filename){
  const data=editorSnapshot();
  const body=works.map(work=>[work.title,...model.liveDrafts(data,work.id).map(d=>[d.title,d.body].join('\n\n'))].join('\n\n')).join('\n\n────────────\n\n');
  try{download(filename+'.txt',new Blob(['\ufeff',body],{type:'text/plain;charset=utf-8'}))}
  catch{notice('TXTを書き出せませんでした。原稿はそのままです。')}
 }
 function updateReminder(){
  const earliest=db.works.reduce((date,work)=>Math.min(date,Date.parse(work.created)),Infinity);
  const last=exportStamp||db.lastBackup;
  const overdue=Date.now()-(last?Date.parse(last):earliest)>=604800000;
  $('backup-reminder').hidden=!overdue;
 }
 function backupMenu(){
  const controls=el('div',undefined,'stack');
  controls.append(button('JSONを書き出す',()=>{$('dialog').close();backup()}),
   button('全作品をTXTで書き出す',()=>{
    if(composing.size){$('dialog').close();notice('日本語入力を確定してから書き出してください。');return}
    $('dialog').close();exportText(db.works.filter(w=>!w.deleted),'ことばのノート-全作品');
   }),
   button('JSONを追加で読み込む',()=>{$('dialog').close();$('import-file').click()}));
  const details=el('div',undefined,'history-list');
  details.append(el('p','最終JSON書き出し：'+fmt(exportStamp||db.lastBackup)),
   el('p','書き出し日時はダウンロードを開始した時刻です。ファイルの保存先を確認してください。'),controls);
  dialog('バックアップ',details);
 }
 function renderAfterImport(){
  if(screen==='library')renderLibrary();
  if(screen==='work-view')renderWork();
  if(screen==='trash-view')renderTrash();
 }
 function reviewImport(incoming){
  if($('dialog').open){notice('開いている画面を閉じてから、もう一度JSONを選んでください。');return}
  if(!sync())return;
  const base=db;
  const preview=model.merge(base,incoming);
  const content=el('div',undefined,'history-list');
  const select=el('select');
  for(const [value,name] of [['keep','既存を維持'],['copy','別コピーとして追加']]){
   const option=el('option',name);option.value=value;select.append(option);
  }
  const choice=el('label','競合したデータの扱い');choice.append(select);
  content.append(el('p','バックアップ内：作品 '+incoming.works.length+'件、原稿 '+incoming.drafts.length+'件。'),
   el('p','既存を維持する場合：'+preview.added+'件追加、競合 '+preview.conflicts.length+'件。'));
  if(preview.conflicts.length)content.append(el('p',preview.conflicts.slice(0,8).join('、')+(preview.conflicts.length>8?' ほか':'')),choice);
  dialog('復元内容を確認',content,'追加で復元する',()=>{
   if(!sync()||db!==base){notice('編集中の内容が変わりました。もう一度JSONを選んでください。');return}
   try{
    const selected=select.value==='copy'?model.merge(base,incoming,id):preview;
    if((selected.added||selected.histories)&&!commit(model.parse(selected.result))){
     notice('復元結果を保存できませんでした。既存の原稿はそのままです。');return;
    }
    renderAfterImport();updateReminder();
    notice(selected.added+'件と変更履歴 '+selected.histories+'件を追加しました。同じ内容は重複して追加しません。');
   }catch(error){notice('復元できませんでした。'+error.message+' 既存の原稿はそのままです。')}
  });
 }
 let importRequest=0;
 $('import-file').addEventListener('change',async()=>{
  const input=$('import-file'),file=input.files[0];input.value='';if(!file)return;
  const request=++importRequest;
  try{
   if(file.size>model.maxBackupBytes)throw Error('20MB以下のJSONを選んでください。');
   const bytes=await file.arrayBuffer();
   if(bytes.byteLength>model.maxBackupBytes)throw Error('20MB以下のJSONを選んでください。');
   const incoming=parseBackup(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   if(request===importRequest)reviewImport(incoming);
  }catch(error){
   if(request===importRequest)notice('読み込めませんでした。'+error.message+' 既存の原稿はそのままです。');
  }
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
  const order=db.drafts.reduce((last,draft)=>draft.workId===workId?Math.max(last,draft.order):last,-1)+1;
  if(!Number.isSafeInteger(order)){notice('新しい原稿の並び順を作れません。');return}
  const draft={...record(title),workId,body:'',kind:'章',order,history:[]};
  if(commit({...db,works:db.works.map(item=>item.id===workId?{...item,updated:draft.updated}:item),drafts:[...db.drafts,draft]})){draftId=draft.id;go('editor-view')}
 });
 $('export-text').onclick=()=>{
  const work=currentWork(),filename=(work.title||'無題').replace(/[\\/:*?"<>|]/g,'_').slice(0,100);
  exportText([work],filename);
 };
 $('history').onclick=showHistory;
 $('retry-save').onclick=()=>{if(sync(true))notice('原稿を保存しました。');showCount()};
 $('rescue-backup').onclick=backup;
 $('focus').onclick=()=>{
  const on=document.body.classList.toggle('focus');$('focus').textContent=on?'集中モードを終了':'集中モード';$('focus').setAttribute('aria-pressed',String(on));
 };
 for(const field of [$('draft-title'),$('body-text'),$('draft-kind')]){
  field.addEventListener('compositionstart',()=>{composing.add(field);schedule();clearTimeout(deadline);deadline=undefined});
  field.addEventListener('compositionend',()=>{composing.delete(field);schedule()});
  field.addEventListener('input',event=>{if(event.isComposing)composing.add(field);schedule()});
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&!composing.size)sync(true)});
 window.addEventListener('pagehide',()=>{if(!composing.size)sync(true)});
 window.addEventListener('beforeunload',event=>{if(!composing.size)sync(true);if(dirty||composing.size){event.preventDefault();event.returnValue=''}});
 window.addEventListener('storage',event=>{if(event.key===null||(event.key===key&&event.newValue!==savedRaw)){blocked=true;if(screen==='editor-view')saveStatus('保存失敗');notice('別の画面で保存が変わりました。必要ならこの画面のJSONを書き出し、開き直してください。')}});
 for(const control of document.querySelectorAll('.manage-list')){
  control.onclick=()=>{
   const active=control.getAttribute('aria-pressed')!=='true';
   control.setAttribute('aria-pressed',String(active));
   control.textContent=active?'整理を閉じる':'整理';
   $(control.getAttribute('aria-controls')).classList.toggle('managing',active);
  };
 }
 initialize();renderLibrary();updateReminder();
})();
