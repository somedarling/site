'use strict';
const NovelModel=(()=>{
 const legacy='kotoba-note-v1',format='kotoba-note-v2';
 const maxBackupBytes=20*1024*1024;
 const empty=()=>({format,version:2,works:[],drafts:[],lastBackup:null});
 const validTime=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
 const validId=s=>typeof s==='string'&&s.length>0&&s.length<=128;
 const kinds=['章','短編','お題'];
 const fields=['id','created','updated','deleted','title'];
 const sameText=(a,b)=>a.title===b.title&&a.body===b.body&&a.kind===b.kind;
 function parse(input){
  const data=typeof input==='string'?JSON.parse(input):input;
  if(!data||!((data.format===legacy&&data.version===undefined)||(data.format===format&&data.version===2))||!Array.isArray(data.works)||!Array.isArray(data.drafts))throw Error('対応するバックアップ形式ではありません。');
  const common=r=>r&&validId(r.id)&&typeof r.title==='string'&&validTime(r.created)&&validTime(r.updated)&&(r.deleted===null||validTime(r.deleted))&&(r.sourceId===undefined||validId(r.sourceId));
  function base(r){
   const record=Object.fromEntries(fields.map(k=>[k,r[k]]));
   if(r.sourceId!==undefined)record.sourceId=r.sourceId;
   return record;
  }
  const works=data.works.map(r=>{
   if(!common(r))throw Error('作品データに不正な項目があります。');
   return base(r);
  });
  const workIds=new Set(works.map(r=>r.id)),draftIds=new Set();
  if(workIds.size!==works.length)throw Error('作品IDが重複しています。');
  const drafts=data.drafts.map(r=>{
   if(!common(r)||!workIds.has(r.workId)||draftIds.has(r.id)||typeof r.body!=='string'||!kinds.includes(r.kind)||!Number.isSafeInteger(r.order)||r.order<0)throw Error('原稿データに不正な項目があります。');
   draftIds.add(r.id);
   const history=data.format===legacy?[]:r.history;
   if(!Array.isArray(history))throw Error('原稿の変更履歴がありません。');
   const versions=history.map(h=>{
    if(!h||!validTime(h.savedAt)||typeof h.title!=='string'||typeof h.body!=='string'||!kinds.includes(h.kind))throw Error('変更履歴に不正な項目があります。');
    return {savedAt:h.savedAt,title:h.title,body:h.body,kind:h.kind};
   });
   return {...base(r),workId:r.workId,body:r.body,kind:r.kind,order:r.order,history:versions};
  });
  return {...empty(),works,drafts,lastBackup:validTime(data.lastBackup)?data.lastBackup:null};
 }
 function equivalent(a,b){
  return a.title===b.title&&a.deleted===b.deleted&&
   a.workId===b.workId&&a.body===b.body&&a.kind===b.kind&&a.order===b.order;
 }
 function merge(current,incoming,makeId){
  const result={...current,works:[...current.works],drafts:[...current.drafts]},conflicts=[];
  const destinations=new Map();
  const occupied=new Set([...current.works,...current.drafts,...incoming.works,...incoming.drafts].map(r=>r.id));
  let added=0,histories=0;
  function copyId(){
   let id=makeId();
   while(occupied.has(id))id=makeId();
   occupied.add(id);return id;
  }
  for(const key of ['works','drafts']){
   const records=result[key],positions=new Map(records.map((r,i)=>[r.id,i]));
   const copies=new Map();
   for(const r of records){
    if(r.sourceId===undefined)continue;
    if(!copies.has(r.sourceId))copies.set(r.sourceId,[]);
    copies.get(r.sourceId).push(r);
   }
   for(const source of incoming[key]){
    const draft=key==='drafts';
    const record=draft?{...source,workId:destinations.get(source.workId)}:source;
    const moved=draft&&record.workId!==source.workId;
    const existing=records[positions.get(source.id)];
    const conflict=existing&&!equivalent(existing,record);
    if(conflict&&!moved)conflicts.push((draft?'原稿：':'作品：')+(source.title||'無題'));
    let matching=!moved&&!conflict?existing:null;
    if((moved||conflict)&&makeId){
     matching=copies.get(source.id)?.find(r=>equivalent(r,record));
     if(!matching){
      matching={...record,id:copyId(),sourceId:source.id};
      positions.set(matching.id,records.length);records.push(matching);added++;
     }
    }else if(!existing&&!moved){
     matching=record;positions.set(record.id,records.length);records.push(record);added++;
    }
    if(!draft){destinations.set(source.id,matching?.id??source.id);continue}
    if(!matching||matching===record||matching.history===record.history)continue;
    const seen=new Set(matching.history.map(h=>JSON.stringify(h)));
    const versions=record.history.filter(h=>{
     const signature=JSON.stringify(h);
     if(seen.has(signature))return false;
     seen.add(signature);return true;
    });
    if(versions.length){
     records[positions.get(matching.id)]={...matching,history:[...matching.history,...versions].sort((a,b)=>a.savedAt.localeCompare(b.savedAt))};
     histories+=versions.length;
    }
   }
  }
  return{result,conflicts,added,histories};
 }
 function checkpoint(db,draftId,state,savedAt){
  const draft=db.drafts.find(r=>r.id===draftId);
  if(!draft||sameText(draft.history.at(-1)??{},state))return db;
  const entry={savedAt,title:state.title,body:state.body,kind:state.kind};
  const updated={...draft,history:[...draft.history,entry].slice(-Math.max(12,draft.history.length))};
  return {...db,drafts:db.drafts.map(r=>r.id===draftId?updated:r)};
 }
 const count=s=>{let chars=0;for(const character of s)chars++;return chars};
 const liveDrafts=(db,workId)=>db.drafts.filter(r=>r.workId===workId&&!r.deleted).sort((a,b)=>a.order-b.order||a.created.localeCompare(b.created)||a.id.localeCompare(b.id));
 return {empty,parse,merge,checkpoint,sameText,count,liveDrafts,maxBackupBytes};
})();
if(typeof module!=='undefined')module.exports=NovelModel;
