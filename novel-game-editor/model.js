'use strict';

const Novel = (() => {
 const id = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(36)).join('-');
 const page = (text = '') => ({id:id(), text, speaker:'', choices:[], cues:[]});
 const scene = (name = '新しいシーン') => ({id:id(), name, pages:[page()], exit:{type:'next'}});
 const chapter = (name = '新しい章') => ({id:id(), name, scenes:[scene('冒頭')]});
 const create = (title = '新しい作品') => ({
  id:id(), title, updated:Date.now(), reading:{layout:'adv', direction:'horizontal'}, chapters:[chapter('第1章')], assets:[]
 });
 function index(work) {
  const scenes = work.chapters.flatMap(ch => ch.scenes);
  return {scenes, byScene:new Map(scenes.map((s,i) => [s.id,{scene:s,index:i,pages:new Map(s.pages.map((p,j)=>[p.id,j]))}]))};
 }
 function enter(scene) {
  return scene ? {scene:scene.id,page:scene.pages[0].id} : null;
 }
 function advance(graph, pos, choiceId) {
  const here = graph.byScene.get(pos?.scene);
  const ordinal = here?.pages.get(pos.page);
  if (ordinal === undefined) return {type:'broken'};
  const current = here.scene.pages[ordinal];
  if (current.choices.length) {
   if (choiceId === undefined) return {type:'choice',choices:current.choices};
   const choice = current.choices.find(c=>c.id === choiceId);
   return moveTo(graph.byScene.get(choice?.target)?.scene, true);
  }
  const nextPage = here.scene.pages[ordinal+1];
  if (nextPage) return {type:'page',position:{scene:here.scene.id,page:nextPage.id}};
  if (here.scene.exit.type === 'end') return {type:'end'};
  if (here.scene.exit.type === 'jump') return moveTo(graph.byScene.get(here.scene.exit.target)?.scene, true);
  return moveTo(graph.scenes[here.index+1], false);
 }
 function moveTo(target, required) {
  if (target) return {type:'page',position:enter(target)};
  return {type:required?'broken':'end'};
 }
 function issues(work) {
  const graph = index(work), result = [];
  for (const s of graph.scenes) {
   if (s.exit.type === 'jump' && !graph.byScene.has(s.exit.target)) {
    result.push({scene:s.id,page:null,text:s.name + 'の終了先を指定してください。'});
   }
   s.pages.forEach((p,i) => p.choices.forEach((c,j)=>{
    if (!c.text.trim() || !graph.byScene.has(c.target)) {
     const reason = !c.text.trim() ? '選択肢の文章を入力してください。' : '移動先を指定してください。';
     result.push({scene:s.id,page:p.id,choice:c.id,missingText:!c.text.trim(),text:s.name + '・' + (i+1) + 'ページ・選択肢' + (j+1) + '　' + reason});
    }
   }));
  }
  return result;
 }
 function splitText(value, method) {
  const text = value.replace(/\r\n?/g,'\n');
  if (method === 'page') return [text];
  const breaks = method === 'line' ? /\n(?=[^\n])/g : /\n{2,}(?=[^\n])/g;
  const parts = [];
  let start = 0;
  for (const match of text.matchAll(breaks)) {
   const end = match.index + match[0].length;
   parts.push(text.slice(start,end)); start = end;
  }
  parts.push(text.slice(start));
  return parts;
 }
 function writeText(target, value) {
  const doc = target.ownerDocument;
  const ruby = /｜([^｜《》\n]+)《([^｜《》\n]+)》/gu;
  const fragment = doc.createDocumentFragment();
  let start = 0;
  for (const match of value.matchAll(ruby)) {
   fragment.append(value.slice(start,match.index));
   const element = doc.createElement('ruby'), reading = doc.createElement('rt');
   reading.textContent = match[2];
   element.append(match[1],reading); fragment.append(element);
   start = match.index + match[0].length;
  }
  fragment.append(value.slice(start));
  target.replaceChildren(fragment);
 }
 const count = text => [...text.replace(/｜([^｜《》\n]+)《[^｜《》\n]+》/gu,'$1')].length;
 const backup = work => ({format:'tsuzuri-novel-project',version:1,work});
 function restore(data,{newSlot=true}={}) {
  if (data?.format !== 'tsuzuri-novel-project' || data.version !== 1) throw Error('綴りの制作バックアップを選んでください。');
  const work = data.work, seen = new Set();
  const str = v => typeof v === 'string';
  const structure = (v,key) => {
   if (!v || !str(v.id) || !v.id || seen.has(v.id) || !str(v[key])) throw Error('章・シーン・ページのデータに不備があります。');
   seen.add(v.id);
  };
  const nonempty = v => Array.isArray(v) && v.length;
  structure(work,'title');
  if (!nonempty(work.chapters) || !['adv','nvl'].includes(work.reading?.layout) || !['horizontal','vertical'].includes(work.reading?.direction)) throw Error('作品設定に不備があります。');
  for (const ch of work.chapters) {
   structure(ch,'name');
   if (!nonempty(ch.scenes)) throw Error('章にはシーンが必要です。');
   for (const s of ch.scenes) {
    structure(s,'name');
    if (!nonempty(s.pages) || !['next','jump','end'].includes(s.exit?.type) || (s.exit.type === 'jump' && !str(s.exit.target))) throw Error('シーン設定に不備があります。');
    for (const p of s.pages) {
     structure(p,'text');
     if (!str(p.speaker) || !Array.isArray(p.cues) || !Array.isArray(p.choices)) throw Error('ページ設定に不備があります。');
     for (const c of p.choices) {
      structure(c,'text');
      if (!str(c.target)) throw Error('選択肢の設定に不備があります。');
     }
    }
   }
  }
  if (!Array.isArray(work.assets)) throw Error('素材一覧に不備があります。');
  // An editor restore gets its own slot, while a release keeps its reading ID.
  NovelMedia.normalize(work);
  NovelMedia.validateAssets(work);
  return newSlot ? {...work,id:id(),updated:Date.now()} : work;
 }
 return {id,page,scene,chapter,create,index,enter,advance,issues,splitText,writeText,count,backup,restore};
})();
