'use strict';

const NovelMedia = (() => {
 const images=['image/png','image/jpeg','image/webp','image/gif','image/avif'];
 const sounds=['audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/webm','audio/aac','audio/flac'];
 const fonts=['font/woff','font/woff2','font/ttf','font/otf'];
 const types={background:images,sprite:images,cg:images,bgm:sounds,se:sounds,font:fonts};
 const labels={background:'背景',sprite:'立ち絵',cg:'イベントCG',bgm:'BGM',se:'効果音',font:'フォント'};
 const slots={background:'background',cg:'cg',left:'sprite',center:'sprite',right:'sprite',bgm:'bgm',se:'se'};
 const extension={
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',avif:'image/avif',
  mp3:'audio/mpeg',m4a:'audio/mp4',ogg:'audio/ogg',opus:'audio/ogg',wav:'audio/wav',webm:'audio/webm',aac:'audio/aac',flac:'audio/flac',
  woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',otf:'font/otf'
 };
 function mime(file,type) {
  const suffix=extension[file.name.split('.').pop().toLowerCase()];
  return types[type].includes(file.type) ? file.type : types[type].includes(suffix) ? suffix : '';
 }
 const effects=[
  ['フェード',{'fade-in':'フェードイン','fade-out':'フェードアウト',black:'暗転（黒）',white:'明転（白）',color:'色を挟んで切り替え'}],
  ['重なり', {crossfade:'クロスフェード'}],
  ['ワイプ',{'wipe-left':'ワイプ ←','wipe-right':'ワイプ →','wipe-up':'ワイプ ↑','wipe-down':'ワイプ ↓','wipe-circle':'ワイプ（円形）'}],
  ['スライド',{'slide-left':'スライド ←','slide-right':'スライド →','slide-up':'スライド ↑','slide-down':'スライド ↓'}],
  ['アクセント',{flash:'フラッシュ',shake:'シェイク（画面の揺れ）'}]
 ];
 const effectLabels=Object.assign({},...effects.map(([,options])=>options));
 const coloredEffects=['fade-in','fade-out','color','flash'];
 const defaults={
  titleScreen:{subtitle:'',background:''},
  appearance:{font:'',size:20,text:'#fff2e1',window:'#24201d',opacity:94},
 };
 function normalize(work) {
  const cleanColor=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
  const settings=work.appearance ?? {}, screen=work.titleScreen ?? {};
  work.titleScreen={subtitle:typeof screen.subtitle==='string'?screen.subtitle:'',background:typeof screen.background==='string'?screen.background:''};
  work.appearance={font:typeof settings.font==='string'?settings.font:'',
   size:Number.isFinite(settings.size)?Math.max(14,Math.min(38,settings.size)):defaults.appearance.size,
   text:cleanColor(settings.text,defaults.appearance.text),window:cleanColor(settings.window,defaults.appearance.window),
   opacity:Number.isFinite(settings.opacity)?Math.max(0,Math.min(100,settings.opacity)):defaults.appearance.opacity};
  return work;
 }
 function used(work) {
  const ids=new Set([work.titleScreen.background,work.appearance.font].filter(Boolean));
  for (const ch of work.chapters) for (const s of ch.scenes) for (const p of s.pages) {
   for (const cue of p.cues) if (cue.asset) ids.add(cue.asset);
  }
  return ids;
 }
 function apply(state,cues) {
  const next={...state};
  for (const cue of cues) if (Object.hasOwn(slots,cue.type) && cue.type!=='se') next[cue.type]=cue.asset;
  return next;
 }
 function validateAssets(work) {
  const assets=new Map();
  for (const asset of work.assets) {
   if (!asset || typeof asset.id!=='string' || !asset.id || assets.has(asset.id) ||
     !Object.hasOwn(types,asset.type) || !types[asset.type].includes(asset.mime) ||
     !Number.isSafeInteger(asset.size) || asset.size<1 || typeof asset.name!=='string' ||
     typeof asset.character!=='string' || typeof asset.expression!=='string') throw Error('素材の設定に不備があります。');
   assets.set(asset.id,asset);
  }
  const check=(id,type)=>typeof id==='string'&&(!id||assets.get(id)?.type===type);
  if (!check(work.titleScreen.background,'background')||!check(work.appearance.font,'font')) throw Error('作品設定に必要な素材がありません。');
  for (const ch of work.chapters) for (const s of ch.scenes) for (const p of s.pages) for(const cue of p.cues) {
   const valid=cue&&((Object.hasOwn(slots,cue.type)&&check(cue.asset,slots[cue.type])) ||
    (cue.type==='transition'&&Object.hasOwn(effectLabels,cue.effect)&&
     (cue.color===undefined||(coloredEffects.includes(cue.effect)&&/^#[0-9a-f]{6}$/i.test(cue.color)))));
   if (!valid) throw Error('ページ演出の素材または効果が不正です。');
  }
 }
 const magic='TSUZURI2';
 async function download(work) {
  if (!work.assets.length) return new Blob([JSON.stringify(Novel.backup(work))],{type:'application/json'});
  const manifest=new TextEncoder().encode(JSON.stringify(Novel.backup(work)));
  const header=new Uint8Array(12);
  header.set(new TextEncoder().encode(magic));
  new DataView(header.buffer).setUint32(8,manifest.length);
  const parts=[header,manifest];
  for (const asset of work.assets) {
   const blob=await Manuscripts.asset(work.id,asset.id);
   if (!blob || blob.size!==asset.size) throw Error('素材「'+asset.name+'」を読み出せませんでした。');
   parts.push(blob);
  }
  return new Blob(parts,{type:'application/octet-stream'});
 }
 async function unpack(file) {
  const tag=await file.slice(0,8).text();
  if (tag!==magic) {
   const work=Novel.restore(JSON.parse(await file.text()));
   if (work.assets.length) throw Error('素材を含んだ制作バックアップを選んでください。');
   return {work,entries:[]};
  }
  if (file.size<12) throw Error('バックアップのヘッダーが不正です。');
  const length=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0);
  let offset=12+length;
  if (!length||offset>file.size) throw Error('バックアップの作品情報が読み込めません。');
  const work=Novel.restore(JSON.parse(await file.slice(12,offset).text())), entries=[];
  for (const asset of work.assets) {
   const end=offset+asset.size;
   if (end>file.size) throw Error('バックアップの素材が途中で切れています。');
   entries.push([asset.id,file.slice(offset,end,asset.mime)]);
   offset=end;
  }
  if (offset!==file.size) throw Error('バックアップの素材データに不一致があります。');
  return {work,entries};
 }
 return {types,labels,slots,effects,effectLabels,coloredEffects,mime,normalize,used,apply,validateAssets,download,unpack};
})();
