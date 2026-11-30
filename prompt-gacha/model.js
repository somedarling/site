'use strict';
const GachaModel=(()=>{
 const format='hirameki-box-v1',genres=['all','日常','コメディ','ほのぼの','不思議','切ない','冒険','chaos'];
 const empty=()=>({format,mode:'novel',genre:'all',current:null,locks:[],custom:[],excluded:[],history:[],favorites:[]});
 const isId=v=>typeof v==='string'&&v.length>0&&v.length<=150;
 const modeOk=v=>Object.hasOwn(PromptData,v);
 const textOk=v=>typeof v==='string'&&v.trim().length>0&&v.length<=200;
 const unique=list=>new Set(list.map(v=>v.id)).size===list.length;
 const schema=mode=>PromptData[mode]||[];
 const currentMode=db=>db.mode==='illustration'?'illustration':db.genre==='chaos'?'chaos':'novel';
 function parse(source){
  const d=typeof source==='string'?JSON.parse(source):source;
  if(!d||d.format!==format||!['novel','illustration'].includes(d.mode)||!genres.includes(d.genre))throw Error('対応する形式ではありません。');
  for(const field of ['locks','custom','excluded','history','favorites'])if(!Array.isArray(d[field]))throw Error('データの形式を確認してください。');
  const custom=d.custom.map(entry=>{
   if(!entry||!isId(entry.id)||!entry.id.startsWith('u-')||!modeOk(entry.mode)||!schema(entry.mode).some(f=>f.key===entry.key)||!textOk(entry.text)||
    !(entry.group===undefined||entry.mode==='novel'&&entry.key==='theme'&&genres.slice(1,-1).includes(entry.group)))throw Error('登録候補の形式を確認してください。');
   return{id:entry.id,mode:entry.mode,key:entry.key,text:entry.text,...(entry.group?{group:entry.group}:{})};
  });
  if(!unique(custom)||!d.excluded.every(isId))throw Error('候補IDの形式を確認してください。');
  function cleanDraw(entry){
   if(!entry||!isId(entry.id)||!modeOk(entry.mode)||typeof entry.date!=='string'||!Number.isFinite(Date.parse(entry.date))||
    !Array.isArray(entry.values)||entry.values.length!==schema(entry.mode).length)throw Error('お題の形式を確認してください。');
   const values=entry.values.map(value=>{
    if(!value||!isId(value.id)||!textOk(value.text))throw Error('お題の候補を確認してください。');
    return{id:value.id,text:value.text};
   });
   return{id:entry.id,mode:entry.mode,date:entry.date,values};
  }
  const history=d.history.map(cleanDraw),favorites=d.favorites.map(cleanDraw);
  if(!unique(history)||!unique(favorites)||!d.locks.every(isId))throw Error('お題IDの形式を確認してください。');
  return{format,mode:d.mode,genre:d.genre,current:d.current===null?null:cleanDraw(d.current),locks:[...new Set(d.locks)],custom,
   excluded:[...new Set(d.excluded)],history:history.slice(0,200),favorites};
 }
 function available(db,mode,field,all=false){
  const entries=[...field.options,...db.custom.filter(e=>e.mode===mode&&e.key===field.key)];
  return all?entries:entries.filter(e=>!db.excluded.includes(e.id)&&
   (mode!=='novel'||field.key!=='theme'||db.genre==='all'||!e.group||e.group===db.genre));
 }
 const signature=values=>JSON.stringify(values.map(v=>v.text));
 function draw(db,only=null,rng=Math.random){
  const mode=currentMode(db),fields=schema(mode);
  const prior=db.current?.mode===mode?db.current.values:null;
  const pools=fields.map(field=>available(db,mode,field));
  const changed=fields.map((field,index)=>!prior||!db.locks.includes(field.key)&&(only===null||only===index));
  const missing=fields.find((_,index)=>changed[index]&&!pools[index].length);
  if(missing)return{error:missing.label+'の候補がありません。候補の管理で除外を解除してください。'};
  if(!changed.some(Boolean))return{error:'固定を外すと再抽選できます。'};
  const recent=new Set(db.history.filter(item=>item.mode===mode).slice(0,12).map(item=>signature(item.values)));
  const old=prior&&signature(prior);
  let fallback;
  for(let tries=0;tries<24;tries++){
   const values=fields.map((_,i)=>{
    if(!changed[i])return prior[i];
    const options=only!==null&&prior&&pools[i].some(v=>v.text!==prior[i].text)?pools[i].filter(v=>v.text!==prior[i].text):pools[i];
    const entry=options[Math.floor(rng()*options.length)];return{id:entry.id,text:entry.text};
   });
   const sig=signature(values);
   if(sig!==old){fallback=values;if(!recent.has(sig))return{mode,values}}
   else if(!fallback)fallback=values;
  }
  if(prior&&signature(fallback)===old){
   const i=changed.findIndex((on,index)=>on&&pools[index].some(v=>v.text!==prior[index].text));
   if(i>=0){
    const entry=pools[i].find(v=>v.text!==prior[i].text);
    fallback=fallback.map((v,index)=>index===i?{id:entry.id,text:entry.text}:v);
   }
  }
  return{mode,values:fallback};
 }
 function text(entry){
  if(!entry)return '';
  const v=entry.values.map(item=>item.text);
  if(entry.mode==='chaos')return v[1]+'で、'+v[0]+'が'+v[4]+'を使って'+v[2]+'。目的は「'+v[3]+'」。';
  return v.join(' ／ ');
 }
 function merge(db,incoming){
  const restoredView=!db.current&&!db.history.length?{mode:incoming.mode,genre:incoming.genre,current:incoming.current,locks:incoming.locks}:{};
  const next={...db,...restoredView,excluded:[...new Set([...db.excluded,...incoming.excluded])]},conflicts=[];
  let added=0;
  for(const field of ['custom','history','favorites']){
   next[field]=[...db[field]];
   const byId=new Map(next[field].map(entry=>[entry.id,entry]));
   const seen=new Set(field==='favorites'?next[field].map(entry=>entry.mode+signature(entry.values)):[]);
   for(const entry of incoming[field]){
    const prior=byId.get(entry.id);
    if(prior){if(JSON.stringify(prior)!==JSON.stringify(entry))conflicts.push(entry.text||text(entry));continue}
    if(field==='favorites'&&seen.has(entry.mode+signature(entry.values)))continue;
    next[field].push(entry);byId.set(entry.id,entry);added++;
    if(field==='favorites')seen.add(entry.mode+signature(entry.values));
   }
  }
  next.history.sort((a,b)=>b.date.localeCompare(a.date));next.history=next.history.slice(0,200);
  return{next,added,conflicts};
 }
 return{empty,parse,currentMode,schema,available,draw,text,signature,merge};
})();
if(typeof module!=='undefined')module.exports=GachaModel;
