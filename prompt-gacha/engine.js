'use strict';
const GachaModel=(()=>{
 const format='hirameki-box-v1',genres=['all','日常','コメディ','ほのぼの','不思議','切ない','冒険','chaos'];
 const levels=['normal','twist','chaos'];
 const legacyLengths={novel:4,illustration:5,chaos:5};
 const empty=()=>({format,level:'normal',mode:'novel',genre:'all',current:null,locks:[],custom:[],excluded:[],history:[],favorites:[]});
 const isId=v=>typeof v==='string'&&v.length>0&&v.length<=150;
 const modeOk=v=>Object.hasOwn(PromptData,v);
 const textOk=v=>typeof v==='string'&&v.trim().length>0&&v.length<=200;
 const unique=list=>new Set(list.map(v=>v.id)).size===list.length;
 const modes=Object.fromEntries(Object.entries(PromptData).map(([mode,fields])=>{
  const extended=[...fields];
  if(mode==='novel')extended.push({key:'person',label:'人物・職業',options:[]});
  if(mode!=='illustration')extended.push({key:'concept',label:'物語の焦点',options:[]});
  else extended.push({key:'visual',label:'画面のひと工夫',options:PromptStructures.visual.flatMap(([id,label,...tiers])=>
   tiers.flatMap((words,tier)=>words.split('／').filter(Boolean).map((text,i)=>({id:'visual:'+id+':'+tier+':'+i,text,tier,label,domain:id}))))});
  return [mode,extended.map(field=>({...field,options:[...field.options,...PromptLexicon.options(mode,field.key)]}))];
 }));
 const schema=mode=>modes[mode]||[];
 const currentMode=db=>db.mode==='illustration'?'illustration':db.genre==='chaos'||db.level==='chaos'?'chaos':'novel';
 const levelOf=db=>currentMode(db)==='chaos'?'chaos':db.level;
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
    !Array.isArray(entry.values)||![legacyLengths[entry.mode],schema(entry.mode).length].includes(entry.values.length))throw Error('お題の形式を確認してください。');
   const values=entry.values.map(value=>{
    if(!value||!isId(value.id)||!textOk(value.text))throw Error('お題の候補を確認してください。');
    return{id:value.id,text:value.text};
   });
   const rendered=entry.rendered;
   if(rendered!==undefined&&(typeof rendered!=='string'||!rendered.trim()||rendered.length>6000||!levels.includes(entry.level)||typeof entry.structure!=='string'||entry.structure.length>40||
    !(entry.form===undefined||Number.isInteger(entry.form)&&entry.form>=0&&entry.form<6)||
    !(entry.genre===undefined||genres.includes(entry.genre))))throw Error('お題の文章形式を確認してください。');
   return{id:entry.id,mode:entry.mode,date:entry.date,values,...(rendered!==undefined?{rendered,level:entry.level,structure:entry.structure,...(entry.form!==undefined?{form:entry.form}:{}),...(entry.genre?{genre:entry.genre}:{})}:{})};
  }
  const history=d.history.map(cleanDraw),favorites=d.favorites.map(cleanDraw);
  if(!unique(history)||!unique(favorites)||!d.locks.every(isId))throw Error('お題IDの形式を確認してください。');
  return{format,mode:d.mode,genre:d.genre,level:levels.includes(d.level)?d.level:d.genre==='chaos'?'chaos':'normal',current:d.current===null?null:cleanDraw(d.current),locks:[...new Set(d.locks)],custom,
   excluded:[...new Set(d.excluded)],history:history.slice(0,200),favorites};
 }
 function available(db,mode,field,all=false){
  const shared=mode!=='illustration'&&['place','item','person','concept'].includes(field.key);
  const entries=[...field.options,...db.custom.filter(e=>(e.mode===mode||shared&&e.mode!=='illustration')&&e.key===field.key)];
  return all?entries:entries.filter(e=>!db.excluded.includes(e.id)&&
   (mode!=='novel'||field.key!=='theme'||db.genre==='all'||!e.group||e.group===db.genre));
 }
 const signature=values=>JSON.stringify(values.map(v=>v.text));
 const identity=entry=>entry.mode+'|'+(entry.rendered||signature(entry.values));
 const levelIndex=level=>Math.max(0,levels.indexOf(level));
 const pick=(entries,rng)=>entries[Math.floor(rng()*entries.length)];
 function story(db,mode,parts,rng,prior,only,recent){
  const level=levelOf(db),tier=levelIndex(level);
  const choices=PromptStructures.story.filter(entry=>tier===0?entry.min===0:tier===1?entry.min===1:true);
  // A single-slot reroll keeps the surrounding premise whenever it can.
  const retained=only!==null&&choices.find(entry=>entry.id===prior?.structure);
  const last=recent[0]?.structure;
  const eligible=choices.filter(entry=>entry.id!==last);
  const structure=retained||pick(eligible.length?eligible:choices,rng);
  const form=retained&&Number.isInteger(prior.form)?prior.form:Math.floor(rng()*6);
  const opening=PromptTemplates[structure.id][Math.floor(form/3)](parts);
  if(mode==='chaos'){
   const setup=structure.id==='reuse'?'':`手元にあるのは${parts.item}。`;
   const ending=[
    `目的は「${parts.purpose}」。その第一歩として「${parts.incident}」を選ぶ。`,
    `「${parts.incident}」ことになった。実は「${parts.purpose}」という狙いがある。`,
    `残された選択肢は「${parts.incident}」。それでも「${parts.purpose}」ことを諦めない。`
   ][form%3];
   return {structure:structure.id,form,rendered:opening+setup+ending};
  }
  const itemLine=structure.id==='reuse'?'':`${parts.item}がその場に残されている。`;
  const ending=[
   `時は${parts.time}。その場面に「${parts.theme}」を織り込む。`,
   `${parts.time}。この出来事を「${parts.theme}」の場面に重ねる。`,
   `この話は${parts.time}に始まる。「${parts.theme}」を一場面に入れる。`
  ][form%3];
  return {structure:structure.id,form,rendered:opening+ending+itemLine};
 }
 function illustration(parts,visual,form){
  const scene=[
   `${parts.background}を背景に、${parts.clothes}姿の人物を描く。仕草は「${parts.pose}」、表情は「${parts.face}」。小物は${parts.item}。`,
   `まず${parts.item}を画面に置く。そこへ${parts.clothes}姿の人物を入れて、「${parts.pose}」と「${parts.face}」で一瞬を切り取る。背景は${parts.background}。`,
   `「${parts.face}」を表情のヒントに、${parts.clothes}姿の人物を描く。仕草の指定は「${parts.pose}」。背景は${parts.background}。画面に${parts.item}を添える。`
  ][form%3];
  return {structure:visual?.domain||'custom',form,rendered:scene+'\n画面の工夫「'+parts.visual+'」'};
 }
 function draw(db,only=null,rng=Math.random){
  const mode=currentMode(db),level=levelOf(db),tier=levelIndex(level),fields=schema(mode);
  const entry=db.current?.mode===mode?db.current:null,prior=entry?.values;
  const pools=fields.map(field=>available(db,mode,field));
  const changed=fields.map((field,index)=>!prior?.[index]||(!db.locks.includes(field.key)&&(only===null||only===index)));
  const missing=fields.find((_,index)=>changed[index]&&!pools[index].length);
  if(missing)return{error:missing.label+'の候補がありません。候補の管理で除外を解除してください。'};
  if(!changed.some(Boolean))return{error:'固定を外すと再抽選できます。'};
  const recent=db.history.filter(item=>item.mode===mode).slice(0,12);
  const seenValues=new Set(recent.map(item=>signature(item.values)));
  const seenPrompts=new Set(recent.map(text));
  const old=prior&&signature(prior);
  const variantPools=pools.map((pool,index)=>{
   if(only===null||!prior?.[index])return pool;
   const different=pool.filter(v=>v.text!==prior[index].text);
   return different.length?different:pool;
  });
  let fallback;
  for(let tries=0;tries<32;tries++){
   const domains=new Set();
   const picks=fields.map((field,index)=>changed[index]?null:
    pools[index].find(option=>option.id===prior[index].id)||prior[index]);
   for(const value of picks)if(value?.domain)domains.add(value.domain);
   // Choose the premise before casting roles and selecting props.
   const order=['place','background','concept','person','item','visual'];
   for(const key of [...order,...fields.map(field=>field.key).filter(key=>!order.includes(key))]){
    const i=fields.findIndex(field=>field.key===key);
    if(i<0||picks[i])continue;
    const pool=variantPools[i];
    let preferred=pool.filter(v=>{
     if(v.id.startsWith('u-'))return true;
     if(key==='visual')return v.tier===tier;
     if(tier===2&&key==='concept')return v.tier>0;
     if(tier===2&&mode==='illustration'&&key==='item')return v.tier>0||/空飛ぶ|しゃべる|風をたたむ|小さな月|録音する/.test(v.text);
     if(tier===0&&v.tier===undefined)return !/宇宙船|魔法|幽霊|死神|火星|人魚|暦にない|ロボット/.test(v.text);
     return v.tier===undefined||v.tier<=tier;
    });
    if(!preferred.length)preferred=pool;
    if(tier===2&&domains.size){
     const contrast=preferred.filter(v=>!domains.has(v.domain));
     if(contrast.length)preferred=contrast;
    }
    const location=picks[fields.findIndex(field=>field.key==='place')];
    if(tier===0&&location?.domain&&['person','concept'].includes(key)&&rng()<0.65){
     const related=preferred.filter(v=>v.domain===location.domain||v.id.startsWith('u-'));
     if(related.length)preferred=related;
    }
    if(key==='visual'&&only===null){
     const newAngle=preferred.filter(v=>v.domain!==recent[0]?.structure);
     if(newAngle.length)preferred=newAngle;
    }
    picks[i]=pick(preferred,rng);
    if(picks[i].domain)domains.add(picks[i].domain);
   }
   const values=picks.map(({id,text})=>({id,text}));
   const parts=Object.fromEntries(fields.map((f,i)=>[f.key,values[i].text]));
   const paragraph=mode==='illustration'?illustration(parts,picks.at(-1),only!==null&&Number.isInteger(entry?.form)?entry.form:Math.floor(rng()*3)):story(db,mode,parts,rng,entry,only,recent);
   const candidate={mode,level,genre:db.genre,values,...paragraph};
   const sig=signature(values);
   if(sig===old||candidate.rendered===entry?.rendered)continue;
   fallback=candidate;
   if(!seenValues.has(sig)&&!seenPrompts.has(candidate.rendered))return candidate;
  }
  return fallback||{error:'引き直せる組み合わせがありません。固定や候補の除外を見直してください。'};
 }
 function text(entry){
  if(!entry)return '';
  if(entry.rendered)return entry.rendered;
  const v=entry.values.map(item=>item.text);
  if(entry.mode==='chaos')return v[1]+'で、'+v[0]+'が'+v[4]+'を使って'+v[2]+'。目的は「'+v[3]+'」。';
  return v.join(' ／ ');
 }
 function merge(db,incoming){
  const restoredView=!db.current&&!db.history.length?{mode:incoming.mode,genre:incoming.genre,level:incoming.level,current:incoming.current,locks:incoming.locks}:{};
  const next={...db,...restoredView,excluded:[...new Set([...db.excluded,...incoming.excluded])]},conflicts=[];
  let added=0;
  for(const field of ['custom','history','favorites']){
   next[field]=[...db[field]];
   const byId=new Map(next[field].map(entry=>[entry.id,entry]));
   const seen=new Set(field==='favorites'?next[field].map(identity):[]);
   for(const entry of incoming[field]){
    const prior=byId.get(entry.id);
    if(prior){if(JSON.stringify(prior)!==JSON.stringify(entry))conflicts.push(entry.text||text(entry));continue}
    if(field==='favorites'&&seen.has(identity(entry)))continue;
    next[field].push(entry);byId.set(entry.id,entry);added++;
    if(field==='favorites')seen.add(identity(entry));
   }
  }
  next.history.sort((a,b)=>b.date.localeCompare(a.date));next.history=next.history.slice(0,200);
  return{next,added,conflicts};
 }
 return{empty,parse,currentMode,levelOf,schema,available,draw,text,identity,signature,merge};
})();
if(typeof module!=='undefined')module.exports=GachaModel;
