'use strict';

(() => {
 const $ = id => document.getElementById(id);
 const works = new Map(), pending = new Map(), openChapters = new Set();
 const studio = $('studio'), modal = $('form-dialog');
 let work, chapter, scene, page, timer, saving, saveFailed = false, modalSubmit;
 const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text ?? ''});
 const button = (text,action,cls = '') => Object.assign(node('button',text),{type:'button',className:cls,onclick:action});
 const option = (value,text) => new Option(text,value);
 const title = text => text.trim() || '無題';
 function status(text, error = false) {
  $('save-status').textContent = text;
  $('save-status').classList.toggle('error',error);
 }
 function queue() {
  work.updated = Date.now();
  pending.set(work.id,work);
  status('保存待ち…');
  clearTimeout(timer);
  timer = setTimeout(flush,250);
 }
 function flush() {
  clearTimeout(timer);
  if (saving || !pending.size) return saving;
  const batch = [...pending];
  pending.clear();
  saveFailed = false;
  saving = Promise.all(batch.map(async ([id,project])=>{
   try { await Manuscripts.put(project); }
   catch {
    saveFailed = true;
    if (!pending.has(id) && works.has(id)) pending.set(id,project);
   }
  })).then(()=>{
   saving = null;
   if (saveFailed) status('自動保存に失敗しました。バックアップから原稿を保存できます。',true);
   else if (pending.size) flush();
   else status('端末に保存済み');
  });
  return saving;
 }
 window.addEventListener('pagehide',flush);
 document.addEventListener('visibilitychange',()=>{if (document.hidden) flush();});
 window.addEventListener('beforeunload',event=>{
  if (pending.size || saving) {event.preventDefault();event.returnValue = '';}
 });
 function chooseProject(project) {
  flush();
  work = NovelMedia.normalize(project);
  try {localStorage.setItem('tsuzuri-active-work',work.id);} catch { /* Storage is optional for the last-opened project. */ }
  openChapters.clear();
  choose(project.chapters[0],project.chapters[0].scenes[0]);
  renderWorks();
 }
 function choose(ch,s,p=s.pages[0]) {
  chapter = ch; scene = s; page = p;
  openChapters.add(ch.id);
  render();
 }
 function renderWorks() {
  $('works').replaceChildren(...Array.from(works.values(),w=>option(w.id,title(w.title))));
  $('works').value = work.id;
 }
 function renderOutline() {
  const fragment = document.createDocumentFragment();
  for (const ch of work.chapters) {
   const detail = node('details'); detail.open = openChapters.has(ch.id);
   const summary = node('summary');
   summary.append(node('span',ch.name),node('small',ch.scenes.length+' シーン'));
   detail.append(summary);
   detail.addEventListener('toggle',()=>{
    if (detail.open) openChapters.add(ch.id);
    else openChapters.delete(ch.id);
   });
   for (const s of ch.scenes) {
    const entry = button('',()=>choose(ch,s),'scene-button');
    entry.append(node('span',s.name),node('small',String(s.pages.length)));
    if (s === scene) entry.setAttribute('aria-current','true');
    detail.append(entry);
   }
   fragment.append(detail);
  }
  $('chapters').replaceChildren(fragment);
 }
 function renderPages() {
  const list = $('pages');
  const index = scene.pages.indexOf(page), group = 40;
  const first = Math.floor(index/group)*group;
  const tabs = scene.pages.slice(first,first+group).map((p,i)=>{
   const number = first+i+1;
   const control = button(String(number),()=>choose(chapter,scene,p),'page-tab');
   control.setAttribute('aria-label',number+'ページ');
   control.setAttribute('aria-pressed',String(p===page));
   return control;
  });
  if (first > 0) {
   const prev = button('‹',()=>choose(chapter,scene,scene.pages[first-1]),'page-tab');
   prev.setAttribute('aria-label','前のページ一覧');
   tabs.unshift(prev);
  }
  if (first+group < scene.pages.length) {
   const next = button('›',()=>choose(chapter,scene,scene.pages[first+group]),'page-tab');
   next.setAttribute('aria-label','次のページ一覧');
   tabs.push(next);
  }
  list.replaceChildren(...tabs);
  const current = list.querySelector('[aria-pressed=true]');
  if (current.offsetLeft < list.scrollLeft || current.offsetLeft + current.offsetWidth > list.scrollLeft + list.clientWidth) {
   list.scrollLeft = current.offsetLeft - list.clientWidth/2 + current.offsetWidth/2;
  }
  $('page-count').textContent = scene.pages.length + ' ページ';
 }
 function renderIssues() {
  const warnings = Novel.issues(work);
  $('issue-count').textContent = warnings.length ? warnings.length+' 件' : '問題なし';
  $('issue-count').classList.toggle('warning',Boolean(warnings.length));
  $('issues').replaceChildren(...warnings.map(issue=>button(issue.text,()=>focusIssue(issue),'warning-link')));
 }
 function focusIssue(issue){
  const ch=work.chapters.find(c=>c.scenes.some(s=>s.id===issue.scene));
  const sc=ch.scenes.find(s=>s.id===issue.scene);
  choose(ch,sc,sc.pages.find(p=>p.id===issue.page));
  const card=Array.from($('choices').children).find(row=>row.dataset.choice===issue.choice);
  (issue.page?card?.querySelector(issue.missingText?'input':'select'):$('exit-type'))?.focus();
 }
 function fillTargets(select,value = '') {
  select.replaceChildren(option('','シーンを選択'));
  for (const ch of work.chapters) {
   const group = node('optgroup'); group.label = ch.name;
   group.append(...ch.scenes.map(s=>option(s.id,s.name)));
   select.append(group);
  }
  if (value && !Array.from(select.options).some(o=>o.value===value)) select.add(option(value,'削除されたシーン'));
  select.value = value;
 }
 function field(name,control) {
  const element = node('label');
  element.append(name,control); return element;
 }
 function move(items,item,direction) {
  const from = items.indexOf(item), to = from+direction;
  if (to < 0 || to >= items.length) return false;
  [items[from],items[to]] = [items[to],items[from]];
  return true;
 }
 function refreshAfter(mode) {
  queue(); mode();
 }
 function renderChoices() {
  $('no-choices').hidden = Boolean(page.choices.length);
  const rendered = page.choices.map((choice,i)=>{
   const card = node('div'); card.className = 'choice-edit';card.dataset.choice=choice.id;
   const line = node('div'); line.className = 'setting-head';
   const position = node('strong','選択肢 '+(i+1));
   const controls = node('div'); controls.className='inline-actions';
   const shift = (delta,caption) => {
    const control = button(delta<0?'↑':'↓',()=>{
     move(page.choices,choice,delta);
     refreshAfter(()=>{renderChoices();renderIssues();$('choices').children[i+delta]?.querySelector('input')?.focus();});
    },'icon');
    control.setAttribute('aria-label',caption);
    control.disabled = !page.choices[i+delta];
    return control;
   };
   const remove = button('×',()=>{
    page.choices.splice(i,1);
    refreshAfter(()=>{renderChoices();renderIssues();$('add-choice').focus();});
   },'icon danger');
   remove.setAttribute('aria-label','選択肢 '+(i+1)+' を削除');
   controls.append(shift(-1,'選択肢を上へ'),shift(1,'選択肢を下へ'),remove);
   line.append(position,controls);
   const body = node('input'); body.value = choice.text; body.placeholder = '例　森の方へ進む';
   body.oninput = ()=>{choice.text=body.value;queue();renderIssues();};
   const target = node('select'); fillTargets(target,choice.target);
   target.onchange = ()=>{choice.target=target.value;queue();renderIssues();};
   card.append(line,field('表示する文章',body),field('移動先',target));
   return card;
  });
  $('choices').replaceChildren(...rendered);
 }
 function passageButtons() {
  const i = scene.pages.indexOf(page);
  $('page-up').disabled = i===0;
  $('page-down').disabled = i===scene.pages.length-1;
  $('remove-page').disabled = scene.pages.length===1;
  $('merge-page').disabled = i===scene.pages.length-1 || page.choices.length>0;
  $('merge-page').title = page.choices.length ? 'このページの選択肢を移動すると、次のページと結合できます。' : '本文をそのままつなぎます。';
 }
 function countText() { $('char-count').textContent = Novel.count(page.text) + ' 文字'; }
 function render() {
  $('chapter-label').textContent = chapter.name;
  $('scene-title').textContent = scene.name;
  $('speaker').value = page.speaker;
  $('body').value = page.text;
  $('layout').value = work.reading.layout;
  $('direction').value = work.reading.direction;
  $('exit-type').value = scene.exit.type;
  $('exit-label').hidden = scene.exit.type !== 'jump';
  fillTargets($('exit-target'),scene.exit.target);
  countText(); passageButtons(); renderOutline(); renderPages(); renderChoices(); renderIssues();MediaEditor.summarize(page);
 }
 function showForm(label,content,submit,action='保存',extra=[],afterClose) {
  if (modal.open) modal.close();
  $('form-title').textContent = label;
  modalSubmit = submit;
  $('form-body').replaceChildren(...content);
  const save = node('button',action); save.type = 'submit'; save.className = 'primary';
  $('form-actions').replaceChildren(...extra,button('キャンセル',()=>modal.close()),save);
  if (afterClose) modal.addEventListener('close',afterClose,{once:true});
  modal.showModal();
  $('form-body').querySelector('input, textarea, select')?.focus();
 }
 $('modal-form').onsubmit = event=>{
  event.preventDefault();
  if (modalSubmit() !== false) modal.close();
 };
 $('close-form').onclick = () => modal.close();
 function inlineName(initial) {
  const control = node('input');
  control.value = initial;
  control.maxLength = 120;
  control.required = true;
  return control;
 }
 $('works').onchange = event => chooseProject(works.get(event.target.value));
 $('new-work').onclick = () => {
  const name = inlineName('');
  showForm('新しい作品',[field('作品名',name)],()=>{
   if (!name.value.trim()) {name.focus();return false;}
   const project = Novel.create(name.value.trim());
   works.set(project.id,project);chooseProject(project);queue();
  },'作成');
 };
 $('work-settings').onclick = ()=>{
  const name = inlineName(work.title);
  const remove = button('作品を削除',async ()=>{
   if (!confirm('「'+work.title+'」をこの端末から削除しますか？')) return;
   const deleted = work.id;
   pending.delete(deleted);
   if (saving) await saving;
   try {await Manuscripts.remove(deleted);}
   catch {status('作品を削除できませんでした。',true);return;}
   works.delete(deleted);
   if (!works.size) {
    const replacement = Novel.create();
    works.set(replacement.id,replacement);chooseProject(replacement);queue();
   } else chooseProject(works.values().next().value);
   modal.close();
  },'danger');
  showForm('作品名・管理',[field('作品名',name)],()=>{
   if (!name.value.trim()) return false;
   work.title = name.value.trim();queue();renderWorks();
  },'保存',[remove]);
 };
 $('add-chapter').onclick = ()=>{
  const name = inlineName('第'+(work.chapters.length+1)+'章');
  showForm('章を追加',[field('章名',name)],()=>{
   if (!name.value.trim()) return false;
   const ch = Novel.chapter(name.value.trim());
   work.chapters.push(ch);choose(ch,ch.scenes[0]);queue();
  },'追加');
  name.select();
 };
 $('add-scene').onclick = ()=>{
  const name = inlineName('新しいシーン');
  showForm('シーンを追加',[field('シーン名',name)],()=>{
   if (!name.value.trim()) return false;
   const s = Novel.scene(name.value.trim());
   chapter.scenes.push(s);choose(chapter,s);queue();
  },'追加');
  name.select();
 };
 $('structure').onclick = ()=>{
  const chName = inlineName(chapter.name), sceneName = inlineName(scene.name);
  const dest = node('select');
  dest.append(...work.chapters.map(ch=>option(ch.id,ch.name)));dest.value = chapter.id;
  if (chapter.scenes.length===1) dest.disabled = true;
  const revisions = node('div'); revisions.className = 'structure-buttons';
  function reorder(list,item,d,label) {
   const control = button(label,()=>{
    move(list,item,d);queue();render();modal.close();$('structure').click();
   });
   control.disabled = !list[list.indexOf(item)+d];
   return control;
  }
  const remove = button('シーンを削除',()=>{
   if (!confirm('「'+scene.name+'」と中のページを削除しますか？')) return;
   chapter.scenes.splice(chapter.scenes.indexOf(scene),1);
   choose(chapter,chapter.scenes[0]);queue();modal.close();
  },'danger');
  remove.disabled = chapter.scenes.length===1;
  const removeChapter = button('章を削除',()=>{
   if (!confirm('「'+chapter.name+'」と中のシーンを削除しますか？')) return;
   work.chapters.splice(work.chapters.indexOf(chapter),1);
   choose(work.chapters[0],work.chapters[0].scenes[0]);queue();modal.close();
  },'danger');
  removeChapter.disabled = work.chapters.length===1;
  revisions.append(reorder(work.chapters,chapter,-1,'章を前へ'),reorder(work.chapters,chapter,1,'章を後ろへ'),
   reorder(chapter.scenes,scene,-1,'シーンを前へ'),reorder(chapter.scenes,scene,1,'シーンを後ろへ'),remove,removeChapter);
  showForm('章・シーンを整理',[field('章名',chName),field('シーン名',sceneName),field('移動先の章',dest),revisions],()=>{
   if (!chName.value.trim() || !sceneName.value.trim()) return false;
   chapter.name = chName.value.trim(); scene.name = sceneName.value.trim();
   const target = work.chapters.find(ch=>ch.id===dest.value);
   if (target !== chapter && chapter.scenes.length>1) {
    chapter.scenes.splice(chapter.scenes.indexOf(scene),1);
    target.scenes.push(scene);choose(target,scene,page);
   } else render();
   queue();
  });
 };
 $('body').oninput = event=>{page.text = event.target.value;countText();queue();};
 $('speaker').oninput = event=>{page.speaker = event.target.value;queue();};
 for (const key of ['layout','direction']) $(key).onchange = event=>{work.reading[key]=event.target.value;queue();};
 $('add-page').onclick = ()=>{
  const p = Novel.page();scene.pages.splice(scene.pages.indexOf(page)+1,0,p);choose(chapter,scene,p);queue();$('body').focus();
 };
 function movePage(d) { if (move(scene.pages,page,d)) {renderPages();passageButtons();renderIssues();queue();} }
 $('page-up').onclick = ()=>movePage(-1);
 $('page-down').onclick = ()=>movePage(1);
 $('remove-page').onclick = ()=>{
  if (scene.pages.length===1 || !confirm('このページを削除しますか？')) return;
  const i = scene.pages.indexOf(page);
  scene.pages.splice(i,1);choose(chapter,scene,scene.pages[Math.min(i,scene.pages.length-1)]);queue();
 };
 $('split-page').onclick = ()=>{
  const editor = $('body'), cut = editor.selectionStart;
  if (!cut || cut===page.text.length) {status('本文の途中にカーソルを置くと分割できます。');editor.focus();return;}
  const p = Novel.page(page.text.slice(cut));
  p.speaker = page.speaker; p.choices = page.choices;
  page.text = page.text.slice(0,cut);page.choices = [];
  scene.pages.splice(scene.pages.indexOf(page)+1,0,p);choose(chapter,scene,p);queue();
  editor.focus();editor.setSelectionRange(0,0);
 };
 $('merge-page').onclick = ()=>{
  const i = scene.pages.indexOf(page), next = scene.pages[i+1];
  if (!next || page.choices.length) return;
  if (page.speaker!==next.speaker && next.speaker && page.speaker && !confirm('隣のページと話者名が異なります。先のページの話者名で結合しますか？')) return;
  page.text += next.text;
  page.speaker ||= next.speaker;page.choices = next.choices;page.cues.push(...next.cues);
  scene.pages.splice(i+1,1);render();queue();
 };
 $('paste').onclick = ()=>{
  const text = node('textarea');text.required = true;text.rows = 8;text.placeholder = '小説の本文を貼り付け';
  const mode = node('select');mode.append(option('paragraph','空行で分ける'),option('line','改行で分ける'),option('page','1ページにまとめる'));
  const note = node('p','取り込むと現在のページの後ろに追加します。本文が空のページには先頭部分を入れます。');
  note.className='subtle';
  const count = node('output');
  const update = ()=>{count.textContent = '取り込み予定　'+(text.value ? Novel.splitText(text.value,mode.value).length : 0)+' ページ';};
  text.oninput = mode.onchange = update;update();
  showForm('原稿を一括で取り込む',[field('原稿',text),field('分け方',mode),count,note],()=>{
   if (!text.value.trim()) return false;
   const parts = Novel.splitText(text.value,mode.value), at = scene.pages.indexOf(page);
   const pages = parts.map(part=>Novel.page(part));
   if (!page.text && !page.speaker && !page.choices.length && !page.cues.length) {
    page.text = pages.shift().text;scene.pages=scene.pages.slice(0,at+1).concat(pages,scene.pages.slice(at+1));render();
   } else {scene.pages=scene.pages.slice(0,at+1).concat(pages,scene.pages.slice(at+1));choose(chapter,scene,pages[0]);}
   queue();
  },'取り込む');
 };
 $('add-ruby').onclick = ()=>{
  const editor = $('body'), start = editor.selectionStart,end = editor.selectionEnd;
  const base = inlineName(editor.value.slice(start,end)), reading = inlineName('');
  const invalid = /[｜《》\n]/u;
  for (const input of [base,reading]) input.oninput = ()=>input.setCustomValidity('');
  showForm('ルビを付ける',[field('元の文字',base),field('読み',reading)],()=>{
   for (const input of [base,reading]) {
    if (!input.value.trim() || invalid.test(input.value)) {
     input.setCustomValidity('改行やルビ用の記号を含まない文字を入力してください。');
     input.reportValidity();return false;
    }
   }
   const mark = '｜'+base.value+'《'+reading.value+'》';
   page.text = page.text.slice(0,start)+mark+page.text.slice(end);
   editor.value=page.text;countText();queue();
   requestAnimationFrame(()=>{editor.focus();editor.setSelectionRange(start+mark.length,start+mark.length);});
  },'付ける');
  if (base.value) reading.focus();
 };
 $('add-choice').onclick = ()=>{
  page.choices.push({id:Novel.id(),text:'',target:''});
  renderChoices();renderIssues();passageButtons();queue();
  $('choices').lastElementChild.querySelector('input').focus();
 };
 $('exit-type').onchange = event=>{
  const type = event.target.value;
  scene.exit = type==='jump' ? {type,target:''} : {type};
  $('exit-label').hidden = type!=='jump';fillTargets($('exit-target'),scene.exit.target);renderIssues();queue();
 };
 $('exit-target').onchange = event=>{scene.exit.target=event.target.value;renderIssues();queue();};
 $('preview').onclick = ()=>NovelReader.open(work,{scene:scene.id,page:page.id});
 MediaEditor.init(()=>({work,page}),queue,showForm);
 const exportDialog=$('export-dialog'), exportLink=$('export-download');
 let exportBusy=false, exportURL;
 exportDialog.addEventListener('cancel',event=>{if(exportBusy)event.preventDefault();});
 exportDialog.addEventListener('close',()=>{
  if(exportURL){URL.revokeObjectURL(exportURL);exportURL=null;}
  exportLink.removeAttribute('href');exportLink.hidden=true;
 });
 $('export-close').onclick=()=>exportDialog.close();
 $('export-game').onclick=async()=>{
  const issues=Novel.issues(work);
  if(issues.length){
   focusIssue(issues[0]);
   status('未設定の分岐が '+issues.length+' 件あります。「分岐の確認」から修正できます。',true);
   $('issues').scrollIntoView({block:'nearest'});
   return;
  }
  const launch=$('export-game'), close=$('export-close'), message=$('export-message');
  exportLink.hidden=true;exportBusy=true;launch.disabled=close.disabled=true;
  const filename=(title(work.title).replace(/[\\/:*?"<>|]/g,'-')||'綴り')+'-作品.zip';
  exportDialog.showModal();
  try{
   const archive=await NovelExport.build(work,text=>{message.textContent=text;});
   exportURL=URL.createObjectURL(archive);
   exportLink.href=exportURL;exportLink.download=filename;exportLink.hidden=false;
   message.textContent='作品ZIPを作成しました。展開したファイル一式を静的サイトに配置できます。';
   exportLink.focus();
  }catch(error){message.textContent=error.message||'作品を書き出せませんでした。';}
  finally{exportBusy=false;launch.disabled=close.disabled=false;}
 };
 $('backup').onclick = async ()=>{
  const current = structuredClone(work);
  $('backup').disabled=true;
  status('バックアップを作成中…');
  try {
   const payload=await NovelMedia.download(current), url=URL.createObjectURL(payload);
   const link=node('a');
   link.href=url;link.download=(title(current.title).replace(/[\\/:*?"<>|]/g,'-') || '綴り')+(current.assets.length?'.tsuzuri':'.tsuzuri.json');
   link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
   status('バックアップを書き出しました。');
  }catch(error){status(error.message||'バックアップを作成できませんでした。',true);}
  finally{$('backup').disabled=false;}
 };
 $('restore').onclick = ()=>$('backup-file').click();
 $('backup-file').onchange = async event=>{
  const file = event.target.files[0];event.target.value = '';
  if (!file) return;
  $('restore').disabled=true;
  try {
   const {work:project,entries}=await NovelMedia.unpack(file);
   await Manuscripts.updateMedia(project,entries);
   works.set(project.id,project);chooseProject(project);status('バックアップを復元しました。');
  } catch (error) {status(error.message || 'バックアップを読み込めませんでした。',true);}
  finally{$('restore').disabled=false;}
 };
 async function boot() {
  let saved = [], failed = false;
  try {saved = await Manuscripts.list();}
  catch {failed = true;}
  for (const w of saved) works.set(w.id,w);
  let last;
  try {last = localStorage.getItem('tsuzuri-active-work');} catch { /* Open the first available project. */ }
  if (works.size) {
   chooseProject(works.get(last) ?? saved.sort((a,b)=>b.updated-a.updated)[0]);
   status('端末に保存済み');
  } else {
   const project = novelExample();
   works.set(project.id,project);chooseProject(project);
   if (failed) status('端末の保存領域を開けません。バックアップから保存してください。',true);
   else queue();
  }
  studio.inert = false;
  studio.setAttribute('aria-busy','false');
  document.querySelectorAll('.top-actions button').forEach(control=>control.disabled=false);
 }
 boot();
})();
