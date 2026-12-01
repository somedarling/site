'use strict';
const NovelBook=(()=>{
 const T=NovelTypeset;
 const $=id=>document.getElementById(id);
 const el=(tag,text,cls)=>{
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
 };
 function inline(token,vertical=false){
  if(token.ruby){
   const ruby=el('ruby',undefined,'ruby-unit');
   ruby.append(el('rb',token.value),el('rp','（'),el('rt',token.ruby),el('rp','）'));
   if(!vertical)return ruby;
   const cell=el('span',undefined,'ruby-cell');
   cell.style.inlineSize=token.units+'em';cell.append(ruby);return cell;
  }
  if(token.tcy)return el('span',token.value,'tcy');
  return vertical?el('span',token.value,'unit'):document.createTextNode(token.value);
 }
 function formatted(target,body,vertical){
  target.classList.toggle('vertical-text',vertical);
  const paragraphs=document.createDocumentFragment();
  for(const line of body.replace(/\r\n?/g,'\n').split('\n')){
   const p=el('p');
   if(line==='［＃改ページ］'){p.className='break-mark';p.textContent='改ページ'}
   else {for(const token of T.tokens(line))p.append(inline(token));if(!line)p.append(el('br'))}
   paragraphs.append(p);
  }
  target.replaceChildren(paragraphs);
 }
 const limits={font:[7,14],line:[1.55,2.6],margin:[10,28],columns:[0,24],weight:[.2,1],inset:[4,8]};
 function options(){
  const value=name=>$('pdf-'+name).value;
  const opts={size:value('size'),frame:value('frame'),color:value('color'),
   heading:$('pdf-heading').checked,title:$('pdf-title').checked,numbers:$('pdf-numbers').checked};
  for(const [key,[min,max]] of Object.entries(limits)){
   const n=parseFloat(value(key));
   opts[key]=Number.isFinite(n)?Math.max(min,Math.min(max,n)):min;
  }
  opts.columns=Math.floor(opts.columns);
  opts.inset=Math.min(opts.inset,opts.margin-2);
  return opts;
 }
 function template(){
  const key=$('pdf-template').value,s=T.specs[key]||T.specs.A;
  for(const name of ['size','font','line','margin','columns','frame'])$('pdf-'+name).value=s[name];
  for(const name of ['heading','title','numbers'])$('pdf-'+name).checked=s[name];
  $('pdf-color').value='#52665c';$('pdf-weight').value='.3';$('pdf-inset').value='6';
 }
 function makePage(page,opts,m,number,cover){
  const sheet=el('article',undefined,'pdf-sheet frame-'+opts.frame);
  Object.entries({
   '--sheet-w':m.width+'mm','--sheet-h':m.height+'mm','--book-font':opts.font+'pt','--pitch':opts.line+'em',
   '--margin':opts.margin+'mm','--frame-color':opts.color,'--frame-weight':opts.weight+'mm','--frame-inset':opts.inset+'mm'
  }).forEach(([key,value])=>sheet.style.setProperty(key,value));
  const decoration=el('div',undefined,'pdf-frame');
  if(opts.frame==='stars'||opts.frame==='leaf'){
   for(let i=0;i<4;i++)decoration.append(el('span',opts.frame==='stars'?'✦':'❧'));
  }
  decoration.setAttribute('aria-hidden','true');sheet.append(decoration);
  if(cover){sheet.append(el('h1',page.title,'pdf-cover'));return sheet}
  const head=el('h2',page.title,'pdf-heading'+(opts.heading?' decorated':''));
  if(page.title)sheet.append(head);
  const text=el('div',undefined,'pdf-columns');
  for(const col of page.columns){
   const node=el('div',undefined,'pdf-column');
   for(const token of col)node.append(inline(token,true));
   text.append(node);
  }
  sheet.append(text);
  if(opts.numbers)sheet.append(el('span',String(number),'pdf-number'));
  return sheet;
 }
 let source, focusReturn, fontLoaded=false;
 function background(active){
  for(const root of document.querySelectorAll('body > main, body > header'))root.inert=active;
 }
 function hide(){
  $('pdf-paper-a6').media='not all';$('pdf-paper-b6').media='not all';
  $('book').hidden=true;document.body.classList.remove('show-book');background(false);$('book-pages').replaceChildren();source=null;
  if(focusReturn)focusReturn.focus();
 }
 function showPreview(){
  if(!source)return;
  const selection=new Set([...$('pdf-drafts').children].map(label=>label.firstChild).filter(input=>input.checked).map(input=>input.value));
  const drafts=source.drafts.filter(d=>selection.has(d.id));
  const target=$('book-pages');target.replaceChildren();
  $('pdf-print').disabled=true;
  if(!drafts.length){$('pdf-note').textContent='書き出す原稿を選んでください。';return}
  const opts=options(),m=T.metrics(opts);
  const pages=T.paginate(drafts,opts,400);
  if(pages.length>400){$('pdf-note').textContent='400ページを超えています。原稿を分けて書き出してください。';return}
  const fragment=document.createDocumentFragment();
  if(opts.title)fragment.append(makePage({title:source.title||'無題の作品'},opts,m,0,true));
  pages.forEach((page,i)=>fragment.append(makePage(page,opts,m,i+1,false)));
  target.append(fragment);
  $('pdf-paper-a6').media=opts.size==='A6'?'print':'not all';
  $('pdf-paper-b6').media=opts.size==='B6'?'print':'not all';
  $('pdf-note').textContent=opts.size+' ／ '+(pages.length+Number(opts.title))+'ページ ／ '+m.columns+'行 × 最大'+m.cells+'字'+(fontLoaded?'':' ／ フォント確認中');
  $('pdf-print').disabled=!fontLoaded;
 }
 function open(data){
  if(!data.drafts.length)return false;
  source=data;focusReturn=document.activeElement;
  $('pdf-work').textContent=data.title||'無題の作品';
  $('pdf-drafts').replaceChildren(...data.drafts.map(d=>{
   const label=el('label'),input=el('input');
   input.type='checkbox';input.value=d.id;input.checked=!data.selected||d.id===data.selected;
   input.onchange=showPreview;label.append(input,el('span',d.title||'無題の原稿'));
   return label;
  }));
  $('book').hidden=false;document.body.classList.add('show-book');background(true);$('book-close').focus();
  fontLoaded=false;showPreview();
  const current=source;
  const fonts=document.fonts?.load('12pt "BIZ UDPMincho"','小説、縦書き');
  if(fonts)fonts.then(loaded=>{
   if(source!==current)return;
   fontLoaded=loaded.length>0;showPreview();
   if(!fontLoaded)$('pdf-note').textContent='日本語フォントを確認できません。画面を開き直して再試行してください。';
  }).catch(()=>{
   if(source===current)$('pdf-note').textContent='日本語フォントを読み込めませんでした。';
  });
  else{fontLoaded=true;showPreview()}
  return true;
 }
 function bind(){
  $('pdf-template').onchange=()=>{template();showPreview()};
  $('pdf-update').onclick=showPreview;
  $('pdf-all').onclick=()=>{for(const label of $('pdf-drafts').children)label.firstChild.checked=true;showPreview()};
  $('book-close').onclick=hide;
  $('book').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();hide()}});
  $('pdf-print').onclick=()=>window.print();
  for(const field of document.querySelectorAll('#book input, #book select:not(#pdf-template)'))field.onchange=showPreview;
  template();
 }
 return {formatted,open,bind};
})();
