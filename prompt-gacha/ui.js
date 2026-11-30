'use strict';
(()=>{
 const $=id=>document.getElementById(id),model=GachaModel,key='somedarling:prompt-gacha:v1';
 const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16).padStart(8,'0')).join('');
 let db=model.empty(),savedRaw=null,blocked=false,selection='history',poolKey='';
 const message=text=>{$('notice').textContent=text};
 try{savedRaw=localStorage.getItem(key);if(savedRaw!==null)db=model.parse(savedRaw)}
 catch{blocked=true;message('保存データを読み込めません。元のデータを守るため、新しい内容は一時表示になります。')}
 function commit(next){
  db=next;
  if(blocked)return false;
  try{
   if(localStorage.getItem(key)!==savedRaw){blocked=true;throw Error()}
   const raw=JSON.stringify(db);localStorage.setItem(key,raw);savedRaw=raw;return true;
  }catch{
   message('この画面の変更をブラウザに保存できません。必要ならJSONを書き出してください。');return false;
  }
 }
 const el=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node};
 const button=(text,action)=>Object.assign(el('button',text),{onclick:action});
 function save(next,success=''){
  const ok=commit(next);
  if(ok&&success)message(success);
  render();
 }
 function isFavorite(entry){
  return db.favorites.find(item=>model.identity(item)===model.identity(entry));
 }
 function toggleStar(entry){
  const old=isFavorite(entry);
  save({...db,favorites:old?db.favorites.filter(item=>item!==old):[{...entry},...db.favorites]},old?'お気に入りから外しました。':'お気に入りに追加しました。');
 }
 function roll(only=null){
  const value=model.draw(db,only);
  if(value.error){message(value.error);return}
  const current={id:id(),date:new Date().toISOString(),...value};
  message('');save({...db,current,history:[current,...db.history].slice(0,200)});
 }
 function selectMode(mode,genre=db.genre,level=db.level){
  if(db.mode===mode&&db.genre===genre&&db.level===level)return;
  message('');
  save({...db,mode,genre,level,current:null,locks:[]});
 }
 function render(){
  $('novel').setAttribute('aria-pressed',String(db.mode==='novel'));
  $('illustration').setAttribute('aria-pressed',String(db.mode==='illustration'));
  $('genre-wrap').hidden=db.mode!=='novel';$('genre').value=db.genre;$('intensity').value=model.levelOf(db);
  const mode=model.currentMode(db),fields=model.schema(mode),current=db.current?.mode===mode?db.current:null;
  $('output').textContent=model.text(current)||'「お題を引く」から始めましょう。';
  $('structure-name').textContent=current?.structure&&current.structure!=='custom'?
   (PromptStructures.story.find(s=>s.id===current.structure)?.label||PromptStructures.visual.find(v=>v[0]===current.structure)?.[1]||''):'';
  $('copy').disabled=!current;$('star').disabled=!current;
  const starred=!!current&&!!isFavorite(current);
  $('star').textContent=starred?'★ お気に入り':'☆ お気に入り';$('star').setAttribute('aria-pressed',String(starred));
  const cards=$('cards');cards.replaceChildren();
  fields.forEach((field,index)=>{
   const card=el('section',undefined,'prompt-card'),fixed=db.locks.includes(field.key);
   const lock=button(fixed?'固定中':'固定',()=>{
    const locks=fixed?db.locks.filter(k=>k!==field.key):[...db.locks,field.key];
    save({...db,locks});
   });
   lock.setAttribute('aria-label',field.label+'を'+(fixed?'固定解除':'固定'));
   lock.setAttribute('aria-pressed',String(fixed));lock.disabled=!current?.values[index];
   const redraw=button('引き直す',()=>roll(index));redraw.disabled=!current||fixed;redraw.setAttribute('aria-label',field.label+'を引き直す');
   const actions=el('div',undefined,'stack');actions.append(lock,redraw);
   card.append(el('h3',field.label),el('p',current?.values[index]?.text||'—'),actions);cards.append(card);
  });
  renderList();
 }
 function renderList(){
  const isHistory=selection==='history',items=db[selection],list=$('list');
  $('history').setAttribute('aria-pressed',String(isHistory));$('favorites').setAttribute('aria-pressed',String(!isHistory));
  $('list-count').textContent=items.length+'件'+(isHistory?' ／ 最新200件':'');list.replaceChildren();
  if(!items.length){list.append(el('p','まだありません。','empty'));return}
  for(const item of items){
   const row=el('article',undefined,'card'),heading=el('div',undefined,'item');
   heading.append(el('strong',model.text(item)),el('span',new Date(item.date).toLocaleString('ja-JP')+' ／ '+({novel:'小説',illustration:'イラスト',chaos:'小説'}[item.mode])+(item.level?' ／ '+({normal:'ふつう',twist:'ひねりあり',chaos:'カオス'}[item.level]):item.mode==='chaos'?' ／ カオス':''),'subtle'));
   const star=button(isFavorite(item)?'★':'☆',()=>toggleStar(item));star.setAttribute('aria-label',isFavorite(item)?'お気に入りから外す':'お気に入りに保存');
   row.append(heading,star,button('表示',()=>{save({...db,mode:item.mode==='illustration'?'illustration':'novel',genre:item.genre||(item.mode==='chaos'?'chaos':'all'),level:item.level||(item.mode==='chaos'?'chaos':'normal'),current:item,locks:[]});window.scrollTo(0,0)}));
   list.append(row);
  }
 }
 function dialog(title,content){
  $('dialog-title').textContent=title;$('dialog-content').replaceChildren(content);
  if(!$('dialog').open)$('dialog').showModal();
 }
 $('close').onclick=()=>$('dialog').close();
 function openPool(){
  const mode=model.currentMode(db),fields=model.schema(mode);
  const field=fields.find(f=>f.key===poolKey)||fields[0];poolKey=field.key;
  const view=el('div');
  const row=el('div',undefined,'stack'),category=el('select');category.setAttribute('aria-label','項目');
  for(const item of fields){const option=el('option',item.label);option.value=item.key;category.append(option)}
  category.value=field.key;category.onchange=()=>{poolKey=category.value;openPool()};
  row.append(category,button('＋ 候補を追加',()=>editWord(mode,field)));
  const list=el('ul',undefined,'pool-list');
  for(const entry of model.available(db,mode,field,true)){
   const item=el('li'),label=el('label'),check=el('input');
   check.type='checkbox';check.checked=db.excluded.includes(entry.id);
   check.onchange=()=>{
    const excluded=check.checked?[...db.excluded,entry.id]:db.excluded.filter(id=>id!==entry.id);
    if(!commit({...db,excluded}))noticeInPool('変更を保存できません。必要ならJSONを書き出してください。');
   };
   label.append(check,el('span',entry.text+(entry.group||entry.label?'（'+(entry.group||entry.label)+'）':'')));item.append(label);
   if(entry.id.startsWith('u-'))item.append(button('編集',()=>editWord(entry.mode,field,entry)));
   list.append(item);
  }
  view.append(el('p','チェックした候補を抽選から除外します。'),row,el('p','','notice'),list);
  dialog('候補の管理',view);
 }
 function noticeInPool(text){const line=$('dialog-content').querySelector('.notice');if(line)line.textContent=text}
 function editWord(mode,field,entry){
  const view=el('div'),input=el('input'),label=el('label','候補の言葉'),group=el('select');
  input.value=entry?.text||'';input.maxLength=200;label.append(input);view.append(label);
  if(mode==='novel'&&field.key==='theme'){
   for(const text of ['全ジャンル','日常','コメディ','ほのぼの','不思議','切ない','冒険']){
    const option=el('option',text);option.value=text==='全ジャンル'?'':text;group.append(option);
   }
   group.value=entry?.group||'';const title=el('label','ジャンル');title.append(group);view.append(title);
  }
  const controls=el('div',undefined,'stack');
  controls.append(button('保存',()=>{
   const text=input.value.trim();if(!text){input.focus();return}
   const current={id:entry?.id||'u-'+id(),mode,key:field.key,text,...(group.value?{group:group.value}:{})};
   const custom=entry?db.custom.map(item=>item.id===entry.id?current:item):[...db.custom,current];
   const ok=commit({...db,custom});openPool();if(!ok)noticeInPool('ブラウザへの保存に失敗しました。');
  }));
  if(entry)controls.append(button('削除',()=>{
   if(!confirm('「'+entry.text+'」を候補から削除しますか？ 履歴やお気に入りには残ります。'))return;
   const ok=commit({...db,custom:db.custom.filter(item=>item.id!==entry.id),excluded:db.excluded.filter(id=>id!==entry.id)});
   openPool();if(!ok)noticeInPool('ブラウザへの保存に失敗しました。');
  }));
  controls.append(button('一覧へ戻る',openPool));view.append(controls);dialog(field.label,view);input.focus();
 }
 function download(){
  const url=URL.createObjectURL(new Blob([JSON.stringify(db,null,2)],{type:'application/json'}));
  const a=el('a');a.href=url;a.download='ひらめき小箱-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 $('backup').onclick=()=>{
  const controls=el('div',undefined,'stack');
  controls.append(button('JSONを書き出す',()=>{download();$('dialog').close()}),button('JSONを追加で読み込む',()=>{$('dialog').close();$('import-file').click()}));
  dialog('バックアップ',controls);
 };
 $('import-file').onchange=async()=>{
  const input=$('import-file'),file=input.files[0];input.value='';if(!file)return;
  try{
   if(file.size>20*1024*1024)throw Error('20MB以下のファイルを選んでください。');
   const {next,added,conflicts}=model.merge(model.parse(db),model.parse(await file.text()));
   save(next,added+'件追加しました。'+(conflicts.length?' '+conflicts.length+'件は内容が異なるため保留しました。':''));
  }catch(e){message('読み込めませんでした。'+e.message)}
 };
 $('novel').onclick=()=>selectMode('novel');$('illustration').onclick=()=>selectMode('illustration');
 $('genre').onchange=()=>{
  const genre=$('genre').value;
  selectMode('novel',genre,genre==='chaos'?'chaos':db.level==='chaos'?'normal':db.level);
 };
 $('intensity').onchange=()=>selectMode(db.mode,db.genre==='chaos'&&$('intensity').value!=='chaos'?'all':db.genre,$('intensity').value);
 $('roll').onclick=()=>roll();$('pool').onclick=openPool;
 $('star').onclick=()=>{if(db.current)toggleStar(db.current)};
 $('copy').onclick=async()=>{
  const text=model.text(db.current);if(!text)return;
  try{await navigator.clipboard.writeText(text);message('コピーしました。')}
  catch{const input=el('textarea');input.value=text;input.readOnly=true;input.setAttribute('aria-label','コピー用のお題');
   dialog('お題をコピー',input);input.focus();input.select()}
 };
 $('history').onclick=()=>{selection='history';renderList()};$('favorites').onclick=()=>{selection='favorites';renderList()};
 window.addEventListener('storage',e=>{if(e.key===key&&e.newValue!==savedRaw){blocked=true;message('別の画面で保存が変わりました。必要ならJSONを書き出し、この画面を開き直してください。')}});
 render();
 if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
})();
