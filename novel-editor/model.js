'use strict';
const NovelModel=(()=>{
 const format='kotoba-note-v1';
 const empty=()=>({format,works:[],drafts:[],lastBackup:null});
 const validTime=s=>typeof s==='string'&&Number.isFinite(Date.parse(s));
 const validId=s=>typeof s==='string'&&s.length>0&&s.length<=128;
 const fields=['id','created','updated','deleted','title'];
 function parse(input){
  const data=typeof input==='string'?JSON.parse(input):input;
  if(!data||data.format!==format||!Array.isArray(data.works)||!Array.isArray(data.drafts))throw Error('対応するバックアップ形式ではありません。');
  const common=r=>r&&validId(r.id)&&typeof r.title==='string'&&validTime(r.created)&&validTime(r.updated)&&(r.deleted===null||validTime(r.deleted));
  const works=data.works.map(r=>{
   if(!common(r))throw Error('作品データに不正な項目があります。');
   return Object.fromEntries(fields.map(k=>[k,r[k]]));
  });
  const workIds=new Set(works.map(r=>r.id)),draftIds=new Set();
  if(workIds.size!==works.length)throw Error('作品IDが重複しています。');
  const drafts=data.drafts.map(r=>{
   if(!common(r)||!workIds.has(r.workId)||draftIds.has(r.id)||typeof r.body!=='string'||!['章','短編','お題'].includes(r.kind)||!Number.isSafeInteger(r.order)||r.order<0)throw Error('原稿データに不正な項目があります。');
   draftIds.add(r.id);
   return {...Object.fromEntries(fields.map(k=>[k,r[k]])),workId:r.workId,body:r.body,kind:r.kind,order:r.order};
  });
  return{format,works,drafts,lastBackup:validTime(data.lastBackup)?data.lastBackup:null};
 }
 function merge(current,incoming){
  const result={...current,works:[...current.works],drafts:[...current.drafts]},conflicts=[];
  let added=0;
  for(const key of ['works','drafts']){
   const index=new Map(result[key].map(r=>[r.id,r]));
   for(const r of incoming[key]){
    const old=index.get(r.id);
    if(old&&JSON.stringify(old)===JSON.stringify(r))continue;
    if(old){
     conflicts.push((key==='works'?'作品：':'原稿：')+(r.title||'無題'));
    }else{result[key].push(r);index.set(r.id,r);added++}
   }
  }
  return{result,conflicts,added};
 }
 const count=s=>{let chars=0;for(const character of s)chars++;return chars};
 const liveDrafts=(db,workId)=>db.drafts.filter(r=>r.workId===workId&&!r.deleted).sort((a,b)=>a.order-b.order||a.created.localeCompare(b.created)||a.id.localeCompare(b.id));
 return {empty,parse,merge,count,liveDrafts};
})();
if(typeof module!=='undefined')module.exports=NovelModel;
