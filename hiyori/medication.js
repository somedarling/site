'use strict';
(() => {
 const KEY='hiyori-medications-v1', SLOTS={am:'朝',pm:'晩',breakfast:'朝食後',lunch:'昼食後',dinner:'夕食後'};
 const order=['am','breakfast','lunch','dinner','pm'];
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
 const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
 const empty=()=>({version:1,usual:[],therapy:[],course:null,records:[]});
 const DAYS=86400000;
 const dayNumber=value=>Date.parse(value+'T00:00:00Z')/DAYS;
 const dateText=n=>new Date(n*DAYS).toISOString().slice(0,10);
 const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(dayNumber(value))&&dateText(dayNumber(value))===value;
 const numDays=value=>Number.isSafeInteger(value)&&value>=1&&value<=3650;
 const textOk=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;
 const idsUnique=list=>new Set(list.map(item=>item.id)).size===list.length;
 const timeOk=value=>typeof value==='string'&&(/^([01]\d|2[0-3]):[0-5]\d$/.test(value)||value==='');
 const medicationValid=item=>item&&textOk(item.id,120)&&textOk(item.name,80)&&textOk(item.dose,80)&&
  Array.isArray(item.slots)&&item.slots.length>0&&item.slots.every(s=>s&&Object.hasOwn(SLOTS,s.id)&&timeOk(s.time))&&idsUnique(item.slots);
 const phaseValid=phase=>phase&&textOk(phase.id,120)&&textOk(phase.name,80)&&numDays(phase.days)&&typeof phase.rest==='boolean'&&
  Array.isArray(phase.meds)&&(phase.rest?phase.meds.length===0:phase.meds.length>0&&phase.meds.every(medicationValid))&&idsUnique(phase.meds);
 const recordValid=r=>r&&validDate(r.date)&&textOk(r.id,500)&&textOk(r.name,80)&&textOk(r.dose,80)&&
  Object.hasOwn(SLOTS,r.slot)&&['usual','course'].includes(r.group)&&timeOk(r.time)&&Number.isFinite(r.at);
 function decode(raw){
  if(raw===null)return empty();
  const value=JSON.parse(raw);
  if(value?.version!==1||!Array.isArray(value.usual)||
    !value.usual.every(m=>medicationValid(m)&&validDate(m.start)&&numDays(m.days))||!idsUnique(value.usual)||
    !Array.isArray(value.records)||!value.records.every(recordValid)||
    (value.course!==null&&(!validDate(value.course?.start)||!Array.isArray(value.course.phases)||
      !value.course.phases.length||!value.course.phases.every(phaseValid)||!idsUnique(value.course.phases))))throw Error('invalid');
  const therapy=value.therapy??[];
  if(!Array.isArray(therapy)||!therapy.every(m=>medicationValid(m)&&validDate(m.start)&&
    validDate(m.end)&&m.start<=m.end&&['base','extra'].includes(m.role))||!idsUnique(therapy))throw Error('invalid');
  return {...value,therapy};
 }
 let raw=null,state=empty(),blocked=false,today='',historyLimit=20,draftRaw=null;
 function status(message){$('med-status').textContent=message;}
 function reload(){
  try{
   const saved=localStorage.getItem(KEY);
   const next=decode(saved);
   raw=saved;state=next;blocked=false;return true;
  }catch{
   blocked=true;status('服薬データを開けません。保存内容の上書きを停止しています。');return false;
  }
 }
 function write(next,expected){
  if(blocked)return false;
  try{
   if(localStorage.getItem(KEY)!==expected){
    reload();render();
    status('別の画面で服薬データが更新されました。表示を確認してから操作してください。');
    return false;
   }
   const encoded=JSON.stringify(next);
   localStorage.setItem(KEY,encoded);
   raw=encoded;state=next;status('');return true;
  }catch{
   status('保存できませんでした。画面の記録は変更していません。');return false;
  }
 }
 function currentCourse(course,date){
  if(!course)return null;
  const d=dayNumber(date);
  let begin=dayNumber(course.start);
  if(d<begin)return {kind:'future',next:course.start};
  for(const phase of course.phases){
   const end=begin+phase.days;
   if(d<end)return {kind:phase.rest?'rest':'taking',phase,from:dateText(begin),to:dateText(end-1),
    day:d-begin+1,next:dateText(end),final:phase===course.phases.at(-1)};
   begin=end;
  }
  return {kind:'ended',to:dateText(begin-1)};
 }
 function occurring(date){
  const d=dayNumber(date),course=currentCourse(state.course,date);
  const usual=state.usual.filter(m=>d>=dayNumber(m.start)&&d<dayNumber(m.start)+m.days);
  const courseMeds=course?.kind==='taking'?course.phase.meds:[];
  function make(item,group,phaseId=''){
   return {item,group,rows:item.slots.map(slot=>({
    id:JSON.stringify([date,group,phaseId,item.id,slot.id]),
    date,group,role:item.role,name:item.name,dose:item.dose,slot:slot.id,time:slot.time
   }))};
  }
  const dated=state.therapy.filter(m=>m.start<=date&&date<=m.end);
  return {course,usual:usual.map(m=>make(m,'usual')),therapy:[
   ...dated.map(m=>make(m,'course')),
   ...courseMeds.map(m=>make(m,'course',course.phase.id))
  ]};
 }
 const groupName=(group,role)=>group==='usual'?'通常の薬':role==='extra'?'療法の追加薬':role==='base'?'療法の基本薬':'療法';
 function drugMarkup(drug,records){
  const {item,rows}=drug;
  const buttons=rows.map(row=>{
   const record=records.get(row.id);
   const changed=record&&(record.name!==row.name||record.dose!==row.dose||record.time!==row.time);
   return `<button type="button" data-med-dose="${esc(row.id)}" aria-pressed="${!!record}" ${blocked?'disabled':''}
    aria-label="${esc(item.name)} ${SLOTS[row.slot]} ${record?'服薬済み。押して取り消す':'飲んだ'}">
    <span>${SLOTS[row.slot]}${row.time?' '+esc(row.time):''}</span><span>${record?'✓ 済・取消':'飲んだ'}</span></button>${changed?`<small>設定変更前の記録：${esc(record.name)} ${esc(record.dose)}</small>`:''}`;
  }).join('');
  return `<div class="med-drug"><strong class="med-name">${esc(item.role?groupName(drug.group,item.role)+'：'+item.name:item.name)} · ${esc(item.dose)}</strong>
   ${item.end?`<small>${item.start}〜${item.end}</small>`:drug.group==='usual'?`<small>${esc(item.start)}〜${dateText(dayNumber(item.start)+item.days-1)}</small>`:''}
   <div class="med-slots">${buttons}</div></div>`;
 }
 function courseMarkup(course){
  if(!course)return '';
  if(course.kind==='future')return `<p class="med-note">開始予定 ${course.next}</p>`;
  if(course.kind==='ended')return `<p class="med-note">設定期間は ${course.to} に終了しました。</p>`;
  return `<p class="med-note">${esc(course.phase.name)} · ${course.day}/${course.phase.days}日目 · ${course.from}〜${course.to}</p>
   <p class="med-note">${course.kind==='rest'?'休薬期間 · ':''}${course.final?'次のコースは未登録':'次の切り替え '+course.next}</p>`;
 }
 function renderHistory(){
  const history=state.records.slice().sort((a,b)=>b.date.localeCompare(a.date)||b.at-a.at);
  $('med-history').hidden=!history.length;
  $('med-more').hidden=historyLimit>=history.length;
  $('med-history-list').innerHTML=history.slice(0,historyLimit).map(r=>`<p class="med-note">
   ${r.date} · ${groupName(r.group,r.role)} · ${esc(r.name)} ${esc(r.dose)} · ${SLOTS[r.slot]}${r.time?' '+r.time:''} ✓</p>`).join('');
 }
 function render(){
  today=day();
  const {course,usual,therapy}=occurring(today);
  const records=new Map(state.records.filter(r=>r.date===today).map(r=>[r.id,r]));
  const active=new Set([...usual,...therapy].flatMap(group=>group.rows.map(r=>r.id)));
  const leftovers=[...records.values()].filter(r=>!active.has(r.id));
  let content='';
  if(state.usual.length){
   content+='<p class="med-type">通常の薬</p>'+usual.map(m=>drugMarkup(m,records)).join('');
   const upcoming=state.usual.filter(m=>m.start>today).map(m=>m.start).sort()[0];
   if(!usual.length)content+=`<p class="med-note">${upcoming?'次の開始 '+upcoming:'本日の登録分はありません。'}</p>`;
  }
  if(course||state.therapy.length){
   const boundaries=state.therapy.flatMap(m=>[m.start,dateText(dayNumber(m.end)+1)]).filter(date=>date>today).sort();
   content+='<p class="med-type">療法</p>'+courseMarkup(course)+therapy.map(m=>drugMarkup(m,records)).join('');
   if(state.therapy.length&&!therapy.length)content+='<p class="med-note">現在の服薬期間はありません。</p>';
   if(boundaries[0])content+='<p class="med-note">薬ごとの次の切り替え '+boundaries[0]+'</p>';
  }
  if(leftovers.length)content+=`<p class="med-type">設定変更前の今日の記録</p>${leftovers.map(r=>`<p class="med-note">${groupName(r.group,r.role)} · ${esc(r.name)} ${esc(r.dose)} · ${SLOTS[r.slot]} ✓
    <button type="button" data-med-dose="${esc(r.id)}" ${blocked?'disabled':''}>取り消す</button></p>`).join('')}`;
  $('med-today').innerHTML=content||'<p class="med-note">設定から薬と服薬期間を登録できます。</p>';
  $('med-settings').disabled=blocked;
  renderHistory();
 }
 $('med-more').onclick=()=>{historyLimit+=20;renderHistory();};
 $('med-today').onclick=event=>{
  const button=event.target.closest('[data-med-dose]');
  if(!button||blocked)return;
  const date=day();
  if(date!==today){render();status('日付が変わりました。今日の服薬欄を確認してください。');return;}
  const id=button.dataset.medDose;
  const {usual,therapy}=occurring(date);
  const row=[...usual,...therapy].flatMap(group=>group.rows).find(record=>record.id===id);
  const existing=state.records.find(record=>record.id===id&&record.date===date);
  if(!row&&!existing)return;
  if(!existing&&state.records.some(record=>record.date===date&&record.slot===row.slot&&
    record.name.normalize('NFKC')===row.name.normalize('NFKC'))&&
    !confirm('同じ名前の薬が今日の「'+SLOTS[row.slot]+'」に記録済みです。別の服薬として記録しますか？'))return;
  const records=existing?state.records.filter(record=>record!==existing):[...state.records,{...row,at:Date.now()}];
  if(write({...state,records},raw)){
   render();
   [...$('med-today').querySelectorAll('[data-med-dose]')].find(b=>b.dataset.medDose===id)?.focus({preventScroll:true});
  }
 };
 const input=(name,label,type,value='',attributes='')=>
  `<label class="med-field">${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attributes}></label>`;
 function appendMedication(container,group,item){
  const usual=group==='usual',dated=group==='dated';
  const chosen=item?.slots??(usual?[{id:'am',time:''},{id:'pm',time:''}]:item?.role==='base'?[{id:'am',time:''}]:item?.role==='extra'?['breakfast','lunch','dinner'].map(id=>({id,time:''})):[]);
  const slotMap=new Map(chosen.map(slot=>[slot.id,slot.time]));
  const fields=order.map(id=>{
   const key=uid();
   return `<div class="med-time" data-slot="${id}"><label><input type="checkbox" ${slotMap.has(id)?'checked':''}> ${SLOTS[id]}</label>
    <input id="${key}" type="time" aria-label="${SLOTS[id]}の時刻（任意）" value="${esc(slotMap.get(id))}" ${slotMap.has(id)?'':'disabled'}></div>`;
  }).join('');
  const field=document.createElement('fieldset');
  field.className='med-editor';
  field.dataset.medication=item?.id||uid();
  if(dated)field.dataset.role=item.role;
  field.innerHTML=`<legend>${usual?'通常の薬':dated?groupName('course',item.role):'期間中の薬'}</legend><div class="med-pair">
   ${input('name','薬の名前','text',item?.name,'required maxlength="80"')}
   ${input('dose','1回量','text',item?.dose,'required maxlength="80" placeholder="処方の記載どおり"')}
   ${usual?input('start','開始日','date',item?.start??day(),'required')+input('days','服薬期間（日）','number',item?.days,'required min="1" max="3650" step="1"'):''}
   ${dated?input('start','開始日','date',item.start,'required')+input('end','終了日（当日を含む）','date',item.end,'required'):''}
   </div><p class="med-note">服用タイミングと時刻（時刻は任意）</p>${fields}
   <button type="button" data-med-action="remove-med">この薬を外す</button>`;
  container.append(field);
  return field;
 }
 function appendPhase(phase){
  const field=document.createElement('fieldset');
  field.className='med-editor';
  field.dataset.phase=phase?.id||uid();
  field.innerHTML=`<legend>コースの期間</legend><div class="med-pair">
   ${input('phase-name','期間名','text',phase?.name,'maxlength="80" placeholder="例：第1期"')}
   ${input('phase-days','期間（日）','number',phase?.days,'required min="1" max="3650" step="1"')}
   </div><label><input name="rest" type="checkbox" ${phase?.rest?'checked':''}> この期間は休薬</label>
   <fieldset data-phase-meds ${phase?.rest?'disabled hidden':''}><legend>服薬する薬</legend><div data-med-list></div>
   <button type="button" data-med-action="add-drug">＋ この期間の薬</button></fieldset>
   <button type="button" data-med-action="remove-phase">この期間を外す</button>`;
  $('med-phases').append(field);
  const list=field.querySelector('[data-med-list]');
  for(const med of phase?.meds??[])appendMedication(list,'course',med);
  if(!phase)appendMedication(list,'course');
  return field;
 }
 function openSettings(){
  if(!reload()){render();return;}
  draftRaw=raw;
  $('med-usual').replaceChildren();$('med-therapy').replaceChildren();$('med-phases').replaceChildren();
  for(const med of state.usual)appendMedication($('med-usual'),'usual',med);
  for(const med of state.therapy)appendMedication($('med-therapy'),'dated',med);
  $('med-course-start').value=state.course?.start??'';
  for(const phase of state.course?.phases??[])appendPhase(phase);
  $('med-form-status').textContent='';
  $('med-dialog').showModal();
 }
 $('med-settings').onclick=openSettings;
 $('med-close').onclick=()=>$('med-dialog').close();
 $('med-add-usual').onclick=()=>appendMedication($('med-usual'),'usual').querySelector('[name=name]').focus();
 for(const [id,role] of [['med-add-base','base'],['med-add-extra','extra']]){
  $(id).onclick=()=>appendMedication($('med-therapy'),'dated',{role}).querySelector('[name=name]').focus();
 }
 $('med-add-phase').onclick=()=>appendPhase().querySelector('[name=phase-name]').focus();
 $('med-form').onclick=event=>{
  const button=event.target.closest('[data-med-action]');
  if(!button)return;
  const action=button.dataset.medAction;
  if(action==='add-drug'){
   appendMedication(button.closest('[data-phase]').querySelector('[data-med-list]'),'course').querySelector('[name=name]').focus();
  }else if(action==='remove-med'){
   button.closest('[data-medication]').remove();
  }else if(action==='remove-phase')button.closest('[data-phase]').remove();
 };
 $('med-form').onchange=event=>{
  const field=event.target.closest('[data-slot]');
  if(field&&event.target.type==='checkbox')field.querySelector('[type=time]').disabled=!event.target.checked;
  if(event.target.name==='rest'){
   const meds=event.target.closest('[data-phase]').querySelector('[data-phase-meds]');
   meds.disabled=meds.hidden=event.target.checked;
  }
 };
 const value=(scope,name)=>scope.querySelector('[name="'+name+'"]').value.trim();
 function readMedication(field,usual){
  const med={
   id:field.dataset.medication,name:value(field,'name'),dose:value(field,'dose'),
   slots:[...field.querySelectorAll('[data-slot]')].filter(s=>s.querySelector('[type=checkbox]').checked)
    .map(s=>({id:s.dataset.slot,time:s.querySelector('[type=time]').value}))
  };
  if(!medicationValid(med))throw Error('薬の名前、1回量、服用タイミングを入力してください。');
  if(usual){
   med.start=value(field,'start');med.days=Number(value(field,'days'));
   if(!validDate(med.start)||!numDays(med.days))throw Error('通常の薬の開始日と服薬期間を確認してください。');
  }
  return med;
 }
 $('med-form').onsubmit=event=>{
  event.preventDefault();
  const message=$('med-form-status');
  try{
   const usual=[...$('med-usual').querySelectorAll('[data-medication]')].map(field=>readMedication(field,true));
   const therapy=[...$('med-therapy').querySelectorAll('[data-medication]')].map(field=>{
    const start=value(field,'start'),end=value(field,'end');
    if(!validDate(start)||!validDate(end)||end<start)throw Error('療法の薬の開始日と終了日を確認してください。');
    return {...readMedication(field,false),role:field.dataset.role,start,end};
   });
   const phases=[...$('med-phases').querySelectorAll('[data-phase]')].map((field,i)=>{
    const rest=field.querySelector('[name=rest]').checked;
    const phase={id:field.dataset.phase,name:value(field,'phase-name')||'期間 '+(i+1),days:Number(value(field,'phase-days')),
     rest,meds:rest?[]:[...field.querySelectorAll('[data-medication]')].map(m=>readMedication(m,false))};
    if(!phaseValid(phase))throw Error('期間の日数と薬を確認してください。薬を飲まない期間は「休薬」を選びます。');
    return phase;
   });
   const start=$('med-course-start').value;
   if(phases.length&&!validDate(start))throw Error('療法のコース開始日を入力してください。');
   if(start&&!phases.length)throw Error('コースを登録する場合は期間を追加してください。削除する場合は開始日も空欄にしてください。');
   const course=phases.length?{start,phases}:null;
   if(write({...state,usual,therapy,course},draftRaw)){$('med-dialog').close();render();}
   else message.textContent='保存できませんでした。入力した内容は残っています。';
  }catch(error){message.textContent=error.message;}
 };
 function checkDay(){
  if(day()!==today){status('');render();}
 }
 window.addEventListener('storage',event=>{
  if(event.key===KEY||event.key===null){status('');reload();render();}
 });
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkDay();});
 reload();render();setInterval(checkDay,15000);
})();
