'use strict';

const $ = id => document.getElementById(id);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
 '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit'});
function day() {
 const parts = Object.fromEntries(DAY_FORMAT.formatToParts().map(({type, value}) => [type,value]));
 return [parts.year,parts.month,parts.day].join('-');
}

const KEY = 'hiyori-v1', WEATHER_KEY = 'hiyori-weather-v1';
const firstState = () => ({places: [{id:'default',name:'宝塚市',lat:34.799,lon:135.36}], tasks: [], gems: 0});
const validPlace = p => p && typeof p.id === 'string' && typeof p.name === 'string' &&
 Number.isFinite(p.lat) && Math.abs(p.lat) <= 90 && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180;
const validTask = t => t && typeof t.id === 'string' && typeof t.text === 'string' &&
 typeof t.done === 'boolean' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) &&
 (t.completedOn==null||typeof t.completedOn==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(t.completedOn));
const uniqueIds = list => new Set(list.map(item => item.id)).size === list.length;
let state = firstState(), readFailed = false;
try {
 const raw = localStorage.getItem(KEY);
 if (raw !== null) {
  const saved = JSON.parse(raw);
  if (!Array.isArray(saved?.places) || !saved.places.every(validPlace) || !uniqueIds(saved.places) ||
      !Array.isArray(saved.tasks) || !saved.tasks.every(validTask) || !uniqueIds(saved.tasks)) throw Error('invalid data');
  state = {...saved, gems:Number.isSafeInteger(saved.gems) && saved.gems >= 0 ? saved.gems : 0};
 }
} catch {
 readFailed = true;
 $('notes').textContent = '保存データを開けませんでした。この画面からの上書きを停止しています。ブラウザの保存設定を確認して開き直してください。';
}
function save(next, status = $('taskStatus')) {
 try {
  if (readFailed) throw Error('unavailable');
  localStorage.setItem(KEY, JSON.stringify(next));
  state = next;
  status.textContent = '';
  return true;
 } catch {
  status.textContent = '保存できませんでした。変更前のデータはそのままです。';
  return false;
 }
}

function request(group, url) {
 return (async () => {
  const controller = new AbortController();
  group.add(controller);
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
   const response = await fetch(url,{signal:controller.signal,referrerPolicy:'no-referrer'});
   if (!response.ok) throw Error('HTTP ' + response.status);
   return await response.json();
  } finally {
   group.delete(controller);
   clearTimeout(timer);
  }
 })();
}
function cancelRequests(group) {
 for (const controller of group) controller.abort();
 group.clear();
}

function forecastSummary(data) {
 const c = data?.current, d = data?.daily;
 if (typeof c?.time !== 'string' || !Array.isArray(d?.time) || !Number.isFinite(c.temperature_2m)) return null;
 const date = c.time.slice(0,10);
 const index = d.time.indexOf(date);
 const previous = d.time.indexOf(previousDate(date));
 const high = d.temperature_2m_max?.[index], low = d.temperature_2m_min?.[index];
 return {
  current:c.temperature_2m, code:c.weather_code, high, low,
  highDelta: Number.isFinite(high) && Number.isFinite(d.temperature_2m_max?.[previous]) ? high-d.temperature_2m_max[previous] : null,
  lowDelta: Number.isFinite(low) && Number.isFinite(d.temperature_2m_min?.[previous]) ? low-d.temperature_2m_min[previous] : null,
  rain:d.precipitation_probability_max?.[index], humidity:c.relative_humidity_2m,
  pressure:c.surface_pressure, wind:c.wind_speed_10m, date
 };
}
function previousDate(date) {
 const ms = Date.parse(date+'T00:00:00Z');
 return Number.isFinite(ms) ? new Date(ms-86400000).toISOString().slice(0,10) : '';
}
const description = code => {
 if (!Number.isFinite(code)) return '天気不明';
 if (code===0) return '☀ 晴れ';
 if (code<=2) return '🌤 晴れ時々くもり';
 if (code===3) return '☁ くもり';
 if (code<=48) return '🌫 霧';
 if (code>=95) return '⛈ 雷雨';
 if ((code>=71&&code<=77)||(code>=85&&code<=86)) return '❄ 雪';
 return '☔ 雨・にわか雨';
};
function advice(w) {
 let clothes = '気温の情報がありません。';
 if (Number.isFinite(w.high)) {
  clothes = w.high>=28?'半袖や通気性のよい服':w.high>=23?'薄手の長袖や半袖':w.high>=17?'長袖と軽い上着':w.high>=10?'暖かい上着':'厚手のコートや防寒着';
  if (Number.isFinite(w.low)&&w.high-w.low>=8) clothes+='。朝晩の寒暖差に注意';
 }
 const falling = Number.isFinite(w.code) && w.code>=51;
 const umbrella = falling || w.rain>=50?'傘があると安心':w.rain>=30?'折りたたみ傘を検討':Number.isFinite(w.rain)?'傘は基本不要の目安':'降水確率の情報がありません。';
 const laundry = falling||w.rain>=50?'室内干し向き':w.wind>=35?'風が強いため外干しに注意':w.humidity>=75?'湿度が高め。風通しを確保':Number.isFinite(w.high)&&w.high<10?'気温が低く乾きにくいかも':
  Number.isFinite(w.rain)&&Number.isFinite(w.humidity)&&Number.isFinite(w.high)&&Number.isFinite(w.wind)?'外干しの候補。空模様を確認':'情報が不足しています。空模様を確認';
 return {clothes,umbrella,laundry};
}
const number = (value,unit='') => Number.isFinite(value) ? Math.round(value)+unit : '—';
function delta(value) {
 if (!Number.isFinite(value)) return '';
 const rounded = Math.round(value);
 return '（前日比 '+(rounded>0?'+':'')+rounded+'°）';
}
const forecastRequests = new Set(), searchRequests = new Set();
const cache = new Map(), errors = new Set(), pending = new Set();
let forecastSequence = 0,selectedPlace;
const cacheKey = place => place.lat+','+place.lon;
try {
 for (const [key,entry] of JSON.parse(localStorage.getItem(WEATHER_KEY) || '[]')) {
  if (typeof key==='string' && Number.isFinite(entry?.at) && forecastSummary(entry.data)) cache.set(key,entry);
 }
} catch {}
function saveForecasts() {
 const retained = new Set(state.places.map(cacheKey));
 for(const key of cache.keys()) if(!retained.has(key)) cache.delete(key);
 try {localStorage.setItem(WEATHER_KEY,JSON.stringify([...cache]));} catch {}
}
const weatherTime = new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
function renderWeather() {
 const select=$('weather-place'), selected=state.places.find(p=>p.id===selectedPlace)||state.places[0];
 selectedPlace=selected?.id;
 const options=state.places.map(place=>{
  const option=document.createElement('option');
  option.value=place.id;option.textContent=place.name;return option;
 });
 select.replaceChildren(...options);
 select.disabled=!selected;
 if(selected)select.value=selected.id;
 $('refresh').disabled=!selected||pending.size>0;
 if(!selected){
  $('weather').innerHTML='<p class="muted">地点を追加すると予報が表示されます。</p>';return;
 }
 const key=cacheKey(selected),record=cache.get(key),weather=forecastSummary(record?.data);
 const opened=$('forecast-details')?.open||false;
 let body='<p class="muted">天気を取得中…</p>',meta='';
 if(weather){
  const {umbrella,clothes,laundry}=advice(weather);
  body=`<div class="weather-values"><span class="temp">${number(weather.current,'°C')}</span><span class="forecast-line">${description(weather.code)} ／ 雨 ${number(weather.rain,'%')}</span>
   <p class="forecast-line">最高 ${number(weather.high,'°')}${delta(weather.highDelta)} ／ 最低 ${number(weather.low,'°')}${delta(weather.lowDelta)}</p></div>
   <ul class="forecast-advice" aria-label="生活アドバイス"><li>☂ ${umbrella}</li><li>👕 ${clothes}</li><li>🧺 ${laundry}</li></ul>`;
  meta=`湿度 ${number(weather.humidity,'%')} ／ 気圧 ${number(weather.pressure,' hPa')}<br>${weatherTime.format(record.at)} 取得 · 現地 ${escape(weather.date)}`;
 }
 if(errors.has(key))body=(weather?body:'')+'<p class="forecast-line error">'+(weather?'更新できず、前回取得した天気を表示しています。':'天気を取得できませんでした。')+'</p>';
 const id=escape(selected.id);
 $('weather').innerHTML=`<article>${body}<div class="weather-footer"><small class="forecast-meta">${meta}</small><details class="forecast-details" id="forecast-details" ${opened?'open':''}>
 <summary>地点設定</summary><div class="row"><button class="small" data-place="edit" data-id="${id}">地点を編集</button>
 <button class="small" data-place="delete" data-id="${id}">地点を削除</button></div></details></div></article>`;
}
$('weather-place').onchange=event=>{selectedPlace=event.target.value;renderWeather();};
async function refresh() {
 const token = ++forecastSequence;
 cancelRequests(forecastRequests);
 pending.clear(); errors.clear();
 const places = new Map(state.places.map(place=>[cacheKey(place),place]));
 for(const key of places.keys())pending.add(key);
 $('updated').textContent = pending.size?'更新中…':'';
 renderWeather();
 await Promise.all([...places].map(async ([key,place]) => {
  try {
   const url = new URL('https://api.open-meteo.com/v1/forecast');
   url.search = new URLSearchParams({latitude:place.lat,longitude:place.lon,
    current:'temperature_2m,relative_humidity_2m,weather_code,surface_pressure,wind_speed_10m',
    daily:'temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone:'auto',past_days:1,forecast_days:2});
   const data = await request(forecastRequests,url);
   if (!forecastSummary(data)) throw Error('Incomplete forecast');
   if (token===forecastSequence) cache.set(key,{data,at:Date.now()});
  } catch {
   if (token===forecastSequence) errors.add(key);
  } finally {
   if (token===forecastSequence) {pending.delete(key);renderWeather();}
  }
 }));
 if(token!==forecastSequence)return;
 saveForecasts();
 $('updated').textContent = errors.size ? '更新できなかった地点があります' : places.size ? '更新済み' : '';
}
$('refresh').onclick = refresh;

let editingPlace, chosen, searchSequence = 0;
function stopSearch() {
 searchSequence++;
 cancelRequests(searchRequests);
}
function openPlace(place) {
 stopSearch();
 editingPlace = place?.id ?? null;
 chosen = place ?? null;
 $('dialogTitle').textContent = place ? '地点を編集' : '地点を追加';
 $('query').value = '';
 $('label').value = place?.name ?? '';
 $('results').replaceChildren();
 $('searchStatus').textContent = '';
 $('selected').textContent = place ? '現在の地点：'+place.name : '検索結果から地点を選択';
 $('savePlace').disabled = !place;
 $('placeDialog').showModal();
 (place?$('label'):$('query')).focus();
}
$('addPlace').onclick = () => openPlace();
$('cancel').onclick = () => {stopSearch();$('placeDialog').close();};
$('placeDialog').addEventListener('cancel',stopSearch);
$('weather').onclick = event => {
 const action = event.target.closest('button[data-place]');
 if (!action) return;
 const place = state.places.find(p=>p.id===action.dataset.id);
 if (!place) return;
 if (action.dataset.place==='edit') openPlace(place);
 else if (confirm(place.name+'を削除しますか？') && save({...state,places:state.places.filter(p=>p!==place)},$('updated'))) refresh();
};
$('searchForm').onsubmit = async event => {
 event.preventDefault();
 const query = $('query').value.trim();
 if (query.length<2) {$('searchStatus').textContent='2文字以上で検索してください。';return;}
 stopSearch();
 const token = searchSequence;
 $('searchStatus').textContent='検索中…';
 $('results').replaceChildren();
 try {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({name:query,count:10,language:'ja',format:'json'});
  const data = await request(searchRequests,url);
  if(token!==searchSequence)return;
  const results = Array.isArray(data.results)?data.results.filter(p=>validPlace({id:'result', name:p?.name,lat:p?.latitude,lon:p?.longitude})):[];
  $('searchStatus').textContent = results.length?'地点を選択してください。':'見つかりませんでした。「Takarazuka」などローマ字でも検索できます。';
  for(const place of results){
   const option = document.createElement('button');
   option.type = 'button';
   option.textContent = [place.name,place.admin1,place.country].filter(Boolean).join(' / ');
   option.onclick = () => {
    chosen = {name:place.name,lat:place.latitude,lon:place.longitude};
    $('label').value = place.name;
    $('selected').textContent = '選択：'+option.textContent;
    $('savePlace').disabled = false;
   };
   $('results').append(option);
  }
 } catch {
  if(token===searchSequence)$('searchStatus').textContent='検索できませんでした。通信を確認して再試行してください。';
 }
};
$('savePlace').onclick = () => {
 if(!chosen)return;
 const place = {id:editingPlace||uid(),name:$('label').value.trim()||chosen.name,lat:chosen.lat,lon:chosen.lon};
 const places = editingPlace?state.places.map(p=>p.id===editingPlace?place:p):[...state.places,place];
 if(!save({...state,places},$('searchStatus')))return;
 selectedPlace=place.id;stopSearch();$('placeDialog').close();refresh();
};

let displayedDay, editingTask;
const completedOn = task => task.completedOn || task.date;
const repeatLabels={daily:'毎日',weekly:'毎週'};
const repeatValue=value=>Object.hasOwn(repeatLabels,value)?value:'';
function dueAfter(task){
 const ms=Date.parse(completedOn(task)+'T00:00:00Z');
 return Number.isFinite(ms)?new Date(ms+(task.repeat==='weekly'?7:1)*86400000).toISOString().slice(0,10):task.date;
}
const checkedToday=(task,today)=>task.done&&(!repeatValue(task.repeat)||completedOn(task)===today);
const activeTasks = (today=day()) => state.tasks.filter(task=>
 !task.done||completedOn(task)===today||(repeatValue(task.repeat)&&dueAfter(task)<=today)
);
function taskRow(task,index,count,today,history=false){
 const id=escape(task.id),text=escape(task.text),name=escape('「'+task.text+'」');
 const checked=history?task.done:checkedToday(task,today),repeat=repeatValue(task.repeat);
 const next=repeat&&history?' ・ 次回 '+dueAfter(task):'';
 const detail=repeat?'<small>'+repeatLabels[repeat]+escape(next)+'</small>':
  (!task.done&&task.date<today?'<small>'+escape(task.date)+'から持ち越し</small>':'');
 return `<div class="task task-swipe" data-row="${id}">
  <div class="task-tools">
  <button class="small" data-task="edit" data-id="${id}">編集</button>
  <button class="small" aria-label="${name}を上へ" data-task="up" data-id="${id}" ${history||index===0?'disabled':''}>上へ</button>
  <button class="small" aria-label="${name}を下へ" data-task="down" data-id="${id}" ${history||index===count-1?'disabled':''}>下へ</button>
  <button class="small" data-task="delete" data-id="${id}">削除</button></div>
  <div class="task-front"><label><input type="checkbox" data-id="${id}" ${checked?'checked':''}
  aria-label="${name}${checked?'の完了を取り消す':'を完了'}"><span class="${checked?'done':''}">${text}${detail}</span></label>
  <button data-task="menu" data-id="${id}" aria-label="${name}の操作" aria-expanded="false">⋯</button></div></div>`;
}
function showTaskActions(id){
 for(const row of document.querySelectorAll('[data-row]')){
  const open=row.dataset.row===id;
  row.classList.toggle('open',open);
  row.querySelector('[data-task=menu]').setAttribute('aria-expanded',String(open));
 }
}
function renderTasks(openMenuId) {
 const today=day(), active=activeTasks(today);
 const upcoming=state.tasks.filter(task=>task.done&&repeatValue(task.repeat)&&completedOn(task)!==today&&dueAfter(task)>today);
 const past=state.tasks.filter(task=>task.done&&!repeatValue(task.repeat)&&completedOn(task)!==today)
  .sort((a,b)=>completedOn(b).localeCompare(completedOn(a)));
 displayedDay=today;
 $('date').dateTime=today;
 $('date').textContent=today.replace(/-/g,'/');
 $('tasks').innerHTML=active.map((task,index)=>taskRow(task,index,active.length,today)).join('')
  || '<p class="muted" style="margin-top:12px">今日のタスクはまだありません。</p>';
 $('upcoming').hidden=!upcoming.length;
 $('upcoming-summary').textContent='次の繰り返し（'+upcoming.length+'）';
 $('upcoming-list').innerHTML=upcoming.map(task=>taskRow(task,0,0,today,true)).join('');
 $('past').hidden=!past.length;
 $('past-summary').textContent='過去に完了したタスク（'+past.length+'）';
 $('past-list').innerHTML=past.map(task=>taskRow(task,0,0,today,true)).join('');
 if(openMenuId)showTaskActions(openMenuId);
}
$('taskForm').onsubmit = event => {
 event.preventDefault();
 const input=$('taskInput'),text=input.value.trim();
 if(!text)return;
 const task={id:uid(),text,date:day(),done:false,repeat:repeatValue($('taskRepeat').value)};
 if(!save({...state,tasks:[...state.tasks,task]}))return;
 input.value='';renderTasks();
};
const taskFor=id=>state.tasks.find(task=>task.id===id);
function toggleTask(event) {
 const task=taskFor(event.target.dataset.id),done=event.target.checked;
 if(!task)return;
 const checked=task.done&&event.target.closest('#past-list,#upcoming-list')?true:checkedToday(task,day());
 if(done===checked)return;
 const value={...task,done,completedOn:done?day():null};
 if(!save({...state,tasks:state.tasks.map(t=>t===task?value:t)})) {event.target.checked=checked;return;}
 renderTasks();
 const checkbox=[...document.querySelectorAll('.task input')].find(input=>input.dataset.id===task.id);
 checkbox?.focus({preventScroll:true});
}
function taskAction(event) {
 const button=event.target.closest('button[data-task]');
 if(!button)return;
 const {id,task:action}=button.dataset,task=taskFor(id);
 if(!task)return;
 if(action==='menu'){showTaskActions(button.getAttribute('aria-expanded')==='true'?null:id);return;}
 if(action==='edit'){
  editingTask=id;$('taskEditInput').value=task.text;$('taskEditRepeat').value=repeatValue(task.repeat);$('editStatus').textContent='';
  $('taskDialog').showModal();$('taskEditInput').focus();return;
 }
 const tasks=[...state.tasks],i=tasks.indexOf(task);
 if(action==='delete'){
  if(!confirm(task.text+'を削除しますか？'))return;
  tasks.splice(i,1);
 }else{
  const visible=activeTasks(),j=tasks.indexOf(visible[visible.indexOf(task)+(action==='up'?-1:1)]);
  if(j<0)return;
  [tasks[i],tasks[j]]=[tasks[j],tasks[i]];
 }
 if(save({...state,tasks}))renderTasks(action==='delete'?null:id);
}
let swipe=null,blockClickUntil=0;
function startSwipe(event){
 const row=event.target.closest('.task-front')?.closest('[data-row]');
 if(event.pointerType!=='touch'||!row)return;
 swipe={id:event.pointerId,row,x:event.clientX,y:event.clientY};
}
function endSwipe(event){
 if(swipe?.id!==event.pointerId)return;
 const dx=event.clientX-swipe.x,dy=event.clientY-swipe.y;
 if(event.type==='pointerup'&&Math.abs(dx)>=45&&Math.abs(dx)>Math.abs(dy)*1.4){
  showTaskActions(dx<0?swipe.row.dataset.row:null);
  blockClickUntil=Date.now()+250;
 }
 swipe=null;
}
for(const id of ['tasks','past-list','upcoming-list']){
 $(id).addEventListener('pointerdown',startSwipe);
 $(id).addEventListener('pointerup',endSwipe);
 $(id).addEventListener('pointercancel',endSwipe);
 $(id).addEventListener('click',event=>{
  if(Date.now()<blockClickUntil&&event.target.closest('.task-front')){
   event.preventDefault();event.stopImmediatePropagation();
  }
 },true);
 $(id).addEventListener('change',toggleTask);
 $(id).addEventListener('click',taskAction);
}
$('taskEditCancel').onclick=()=>$('taskDialog').close();
$('taskEditForm').onsubmit=event=>{
 event.preventDefault();
 const text = $('taskEditInput').value.trim(), task=taskFor(editingTask);
 if(!text||!task)return;
 const tasks=state.tasks.map(t=>t===task?{...t,text,repeat:repeatValue($('taskEditRepeat').value)}:t);
 if(!save({...state,tasks},$('editStatus')))return;
 $('taskDialog').close();renderTasks(task.id);
};

function rollover(){
 if(displayedDay===day())return;
 renderTasks();refresh();
}
renderTasks();refresh();
setInterval(rollover,30000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)rollover();});
