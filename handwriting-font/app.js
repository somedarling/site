'use strict';
const $ = id => document.getElementById(id);
const H = Handwriting;
const canvas = $('ink');
const ctx = canvas.getContext('2d');
const paper = canvas.parentElement;
let editorInset = H.DRAWING_INSET;
function setEditorFrame(inset) {
 editorInset = inset;
 const span = H.SIZE - 2 * inset;
 const sx = canvas.width / span, sy = canvas.height / span;
 ctx.setTransform(sx, 0, 0, sy, -inset * sx, -inset * sy);
}
const range = (a, b) => Array.from({length: b - a + 1}, (_, i) => String.fromCodePoint(a + i));
const commonKanji = [...'一二三四五六七八九十百千万人年月日時分上下左右山川田森木林花草空海水火風雨雪星月光春夏秋冬朝昼夜大小多少学校先生友名前読書文字手心色絵紙音夢猫犬鳥魚道駅家町国日本言語今日明昨日何新古白黒赤青緑金銀'];
const jis = [...CharacterSets.jis1, ...CharacterSets.jis2];
const joyo = new Set(CharacterSets.joyo);
const education = CharacterSets.grades.flatMap(grade => [...grade]);
const sets = {
 hira: range(0x3041, 0x3096), kata: range(0x30a1, 0x30fa),
 latin: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'],
 mark: [...'、。！？「」『』（）【】・ー〜…—※〒々〆☆★♪♡◎○◇△□＋−×÷＝￥!?.,:;()[]+-=/@#&%'],
 kanji: [...new Set([...commonKanji, ...education, ...jis])].filter(char => jis.includes(char)),
 joyo: [...jis.filter(char => joyo.delete(char)), ...joyo],
 jis1: [...CharacterSets.jis1], jis2: [...CharacterSets.jis2]
};
const categories = {
 hira: 'ひらがな', kata: 'カタカナ', latin: '英数字', mark: '記号', kanji: '漢字（第2水準まで）',
 joyo: '常用漢字', jis1: 'JIS第1水準漢字', jis2: 'JIS第2水準漢字', custom: '追加・分類外の文字'
};
CharacterSets.grades.forEach((grade, index) => {
 const id = 'grade' + (index + 1);
 sets[id] = [...grade];
 categories[id] = '教育漢字・小学' + (index + 1) + '年';
});
const preset = new Set(Object.values(sets).flat());
for (const [key, label] of Object.entries(categories)) $('category').add(new Option(label, key));
let project = H.newProject(), character = 'あ', tool = 'pen', page = 0;
let stroke = null, metricStart = null, incoming = null;
let ready = false, reading = false, db, storedRevision = 0, dirty = false, saving = null, saveTimer, importing = false;
let currentFont = null, external = false, previewTimer, previewVersion = 0;
const undo = new Map(), redo = new Map();
const glyph = () => project.glyphs[character] || H.blank();
const hasImage = item => Boolean(item?.imageKey || item?.image);
const containsInk = item => hasImage(item) || !!item?.strokes.some(line => line.tool !== 'eraser');
const hasInk = char => containsInk(project.glyphs[char]);
const projectSnapshot = () => ({...project,glyphs:{...project.glyphs}});
let projectPointCount=0, registeredCount=0;
function indexProject() {
 projectPointCount=registeredCount=0;
 for(const item of Object.values(project.glyphs)) {
  projectPointCount+=glyphPointCount(item);
  registeredCount+=Number(containsInk(item));
 }
}
const metricDefaults = H.standardMetrics();
const percentMetrics = new Set(['scale','stretchX','stretchY']);
const metricOrder = ['x','y','scale','weight','rotate','advance','stretchX','stretchY'];
const metricLabels = {scale:'大きさ',stretchX:'横幅',stretchY:'高さ',weight:'線の太さ（増減）',
 rotate:'角度',x:'左右位置',y:'上下位置',advance:'送り幅'};
const metricOutput = (key,value) => percentMetrics.has(key) ? value + '%' :
 key === 'rotate' ? value + '°' : (['weight','x','y'].includes(key) && value > 0 ? '+' : '') + value;
const transformed = metrics => ['x','y','scale','stretchX','stretchY','rotate'].some(key=>metrics[key]!==metricDefaults[key]);
const defaultMetric = (current,key) => current.metrics[key] === metricDefaults[key] && (key !== 'weight' || !current.imageStroke);
for (const key of metricOrder) {
 const [min,max,step] = H.metricLimits[key];
 const row = document.createElement('div'), label = document.createElement('label');
 row.className = 'metric-row'; label.className = 'slider';
 label.htmlFor = 'metric-' + key;
 const output = document.createElement('output'), slider = document.createElement('input');
 const reset = document.createElement('button');
 reset.type = 'button'; reset.className = 'metric-reset'; reset.textContent = '戻す';
 reset.id = label.htmlFor + '-reset';
 reset.setAttribute('aria-label', metricLabels[key] + 'を初期値に戻す');
 if (key === 'advance') slider.setAttribute('aria-describedby', 'advance-help');
 slider.type = 'range'; slider.id = label.htmlFor; slider.min = min; slider.max = max; slider.step = step;
 slider.addEventListener('input', () => {
  if (stroke || !ready || importing || reading) return;
  const value = Number(slider.value);
  if (value === glyph().metrics[key]) return;
  metricStart ??= glyph();
  applyGlyph({...glyph(),metrics:{...glyph().metrics,[key]:value}});
 });
 slider.addEventListener('change', finishMetrics);
 reset.onclick = () => {
  const current = glyph();
  if (!ready || stroke || importing || reading || defaultMetric(current,key)) return;
  finishMetrics();
  const next = {...current,metrics:{...current.metrics,[key]:metricDefaults[key]}};
  if (key === 'weight' && next.imageStroke) next.imageStroke = 0;
  commitGlyph(next);
 };
 label.append(metricLabels[key],output,slider);
 row.append(label,reset); $('metrics').append(row);
 if (key === 'advance') $('metrics').append($('advance-help'));
}
function status(message, problem = false) {
 $('status').textContent = message;
 $('status').classList.toggle('error', problem);
 $('retry').hidden = !problem || !db || !dirty;
}
function previewStatus(message, problem = false) {
 $('preview-status').textContent = message;
 $('preview-status').classList.toggle('error', problem);
}
const imageFromStorage = key => H.readStoredImage(db,key);
let savedGlyphs = {}, needsFullSave = false;
const pendingGlyphs = new Map();
const glyphKey = char => 'glyph:' + char;
function readStorage(withBackup = false) {
 return new Promise((resolve, reject) => {
  const tx = db.transaction('projects'), store = tx.objectStore('projects');
  const request = store.get('current');
  const backupRequest = withBackup ? store.get('backup') : null;
  let record;
  request.onsuccess = () => {
   record = request.result;
   if (!record?.separateGlyphs) return;
   const glyphs = {};
   record.project.glyphs = glyphs;
   const cursor = store.openCursor(H.glyphRange());
   cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    if (typeof row.key === 'string' && row.key.startsWith('glyph:')) glyphs[row.key.slice(6)] = row.value;
    row.continue();
   };
  };
  tx.oncomplete = () => resolve(withBackup ? {record,backup:backupRequest.result} : record);
  tx.onabort = () => reject(tx.error);
 });
}
function writeStorage(snapshot, edits) {
 return new Promise((resolve, reject) => {
  if (!db) { reject(new Error('保存領域を開けません。')); return; }
  const tx = db.transaction('projects', 'readwrite');
  const store = tx.objectStore('projects');
  const request = store.get('current');
  let conflict = false;
  const revision = storedRevision + 1;
  const {glyphs, ...metadata} = snapshot;
  request.onsuccess = () => {
   if ((request.result?.revision || 0) !== storedRevision) { conflict = true; tx.abort(); return; }
   const previous=request.result;
   if(previous){
    const oldGlyphs=previous.separateGlyphs?savedGlyphs:previous.project.glyphs;
    const changedChars=edits?[...edits.keys()]:new Set([...Object.keys(oldGlyphs),...Object.keys(glyphs)]);
    const delta=[];
    for(const char of changedChars){
     const old=oldGlyphs[char],next=edits?edits.get(char):glyphs[char];
     if((old??null)!==(next??null))delta.push([char,old??null]);
    }
    const {glyphs:unused,...previousMetadata}=previous.project;
    store.put({date:Date.now(),metadata:previousMetadata,delta},'backup');
   }
   if (edits === undefined) {
    for (const [char,item] of Object.entries(glyphs)) if (item !== savedGlyphs[char]) store.put(item,glyphKey(char));
    for (const char of Object.keys(savedGlyphs)) if (!Object.hasOwn(glyphs,char)) store.delete(glyphKey(char));
   } else for (const [char,item] of edits) {
    if(item) store.put(item,glyphKey(char));
    else store.delete(glyphKey(char));
   }
   store.put({revision,project:metadata,separateGlyphs:true},'current');
  };
  tx.oncomplete = () => {
   storedRevision=revision;
   if(revision>1)$('restore-auto-backup').disabled=false;
   if(edits===undefined) savedGlyphs={...glyphs};
   else for(const [char,item] of edits) {
    if(item)savedGlyphs[char]=item;
    else delete savedGlyphs[char];
   }
   resolve();
  };
  tx.onabort = () => reject(new Error(conflict ? '別のタブで更新されました。作業をJSONに保存してください。' : '端末内に保存できませんでした。空き容量を確認してください。'));
 });
}
function changed() {
 dirty = true;
 status('保存待ち');
 clearTimeout(saveTimer);
 saveTimer = setTimeout(flush, 340);
}
function flush() {
 clearTimeout(saveTimer);
 if (saving || !dirty || importing || stroke) return saving;
 const snapshot=needsFullSave ? projectSnapshot() : project, revision=project;
 const edits=new Map(pendingGlyphs);
 status('保存中…');
 saving=writeStorage(snapshot,needsFullSave ? undefined : edits).then(() => {
  needsFullSave=false;
  for(const [char,item] of edits) if(pendingGlyphs.get(char)===item) pendingGlyphs.delete(char);
  dirty=project!==revision;
  if (!dirty) status('端末に保存済み');
  return true;
 }).catch(error => {
  status('保存失敗：' + error.message + ' 作業内容はJSONで退避できます。', true);
  return false;
 }).then(ok => {
  saving = null;
  if (ok && dirty && !importing && !stroke) saveTimer=setTimeout(flush,340);
  return ok;
 });
 return saving;
}
$('restore-auto-backup').onclick = async () => {
 if (!ready || !db || stroke || importing || reading) return;
 finishMetrics();
 if (!confirm('ブラウザに保存された直前の版を復元しますか？')) return;
 const button=$('restore-auto-backup');
 button.disabled=true;
 try {
  if (!await flush() && dirty) return;
  importing=true;
  const {record,backup}=await readStorage(true);
  if(!backup||record?.revision!==storedRevision) throw Error('バックアップを確認できませんでした。');
  const glyphs={...record.project.glyphs};
  for(const [char,item] of backup.delta) {
   if(item) glyphs[char]=item;
   else delete glyphs[char];
  }
  const restored=H.validate({...backup.metadata,glyphs},true);
  await writeStorage(restored);
  project=restored;dirty=false;needsFullSave=false;pendingGlyphs.clear();
  undo.clear();redo.clear();indexProject();
  showSettings();displayLibrary();refreshEditor();schedulePreview();
  status('ブラウザのバックアップを復元しました。');
 } catch(error) {status(error.message,true);}
 finally { importing=false;button.disabled=false; }
};
$('retry').onclick = flush;
document.addEventListener('visibilitychange', () => {
 if (document.visibilityState === 'hidden') { finishStroke(); finishMetrics(); flush(); }
});
window.addEventListener('pagehide', () => { finishStroke(); finishMetrics(); flush(); });
window.addEventListener('beforeunload', event => {
 if (dirty || stroke || importing || reading) { event.preventDefault(); event.returnValue = ''; }
});

const PAGE = 30;
function displayLibrary() {
 const category = $('category').value;
 const query = $('search').value.trim();
 const registration = $('registration-filter').value;
 const match = /^U\+([0-9a-f]{1,6})$/i.exec(query);
 const known = category === 'custom' ? [...new Set([...project.extra, ...Object.keys(project.glyphs).filter(char => !preset.has(char))])] : sets[category];
 const scope = query ? new Set([...preset,...project.extra,...Object.keys(project.glyphs)]) : known;
 const list = Array.from(scope).filter(char => (!query || (match ? char.codePointAt(0) === parseInt(match[1], 16) : query.includes(char))) &&
     (registration === 'all' || hasInk(char) === (registration === 'registered')));
 const pages = Math.max(1, Math.ceil(list.length / PAGE));
 page = Math.min(page, pages - 1);
 const grid = $('grid'), focus = document.activeElement?.dataset.char;
 const buttons = list.slice(page * PAGE, (page + 1) * PAGE).map(char => {
  const button = document.createElement('button');
  const done = hasInk(char);
  button.textContent = char;
  button.dataset.char = char;
  button.classList.toggle('done', done);
  button.setAttribute('aria-pressed', char === character);
  button.setAttribute('aria-label', char + (done ? ' 作成済み' : ' 未登録'));
  button.onclick = () => selectGlyph(char);
  return button;
 });
 grid.replaceChildren(...buttons);
 for (const button of buttons) queueThumbnail(button,project.glyphs[button.dataset.char]);
 if (!buttons.length) {
  const empty = document.createElement('p');
  empty.className = 'glyph-grid-empty';
  empty.textContent = !query && registration === 'unregistered' ? 'この分類に未登録の文字はありません。' : '該当する文字がありません。';
  grid.append(empty);
 }
 buttons.find(button => button.dataset.char === focus)?.focus({preventScroll: true});
 $('page').textContent = (page + 1) + ' / ' + pages;
 $('prev').disabled = page === 0; $('next').disabled = page + 1 >= pages;
 const registered = registeredCount;
 const subset = known.filter(hasInk).length;
 $('progress').textContent = '全体 ' + registered + '字';
 $('progress-bar').max = Math.max(known.length, 1);
 $('progress-bar').value = subset;
 $('progress-bar').setAttribute('aria-valuetext', categories[category] + ' ' + subset + ' / ' + known.length + '字');
}
for (const [id, event] of [['category','change'], ['search','input'], ['registration-filter','change']]) {
 $(id).addEventListener(event, () => { page = 0; displayLibrary(); });
}
$('prev').onclick = () => { page--; displayLibrary(); };
$('next').onclick = () => { page++; displayLibrary(); };
$('add-form').onsubmit = event => {
 event.preventDefault();
 if (!ready) return;
 const chars = [...new Set([...$('new-char').value.normalize('NFC')].filter(H.validChar))];
 if (!chars.length) { status('追加できる文字を入力してください。', true); return; }
 const extra = [...new Set([...project.extra, ...chars])];
 if (extra.length > 20000) { status('追加できる文字数の上限に達しました。', true); return; }
 project = {...project, extra};
 $('category').value = 'custom'; $('registration-filter').value = 'all'; $('search').value = ''; $('new-char').value = '';
 page = Math.floor(extra.indexOf(chars[0]) / PAGE);
 selectGlyph(chars[0]); changed();
};
function selectGlyph(char) {
 finishStroke(); finishMetrics(); character = char;
 displayLibrary(); refreshEditor(); schedulePreview();
}
function refreshEditor(repaintInk = true) {
 const current = glyph();
 if ($('current').textContent !== character) $('current').textContent = character;
 $('current-code').textContent = 'U+' + character.codePointAt(0).toString(16).toUpperCase();
 for (const [key, value] of Object.entries(current.metrics)) {
  const control = $('metric-' + key);
  control.value = value; control.previousElementSibling.value = metricOutput(key,value);
  $(control.id + '-reset').disabled = defaultMetric(current,key);
 }
 $('undo').disabled = !undo.get(character)?.length;
 $('redo').disabled = !redo.get(character)?.length;
 $('clear').disabled = !project.glyphs[character];
 $('reset-metrics').disabled = Object.keys(metricDefaults).every(key => defaultMetric(current,key));
 $('remove-extra').hidden = !project.extra.includes(character);
 $('guide-layer').hidden = !$('guides').checked;
 if (repaintInk) repaint();
}
function replaceGlyph(value) {
 const glyphs=project.glyphs, previous=glyphs[character];
 const blank=!hasImage(value) && !value.strokes.length &&
  Object.entries(metricDefaults).every(([key,baseline])=>value.metrics[key]===baseline);
 const next=blank ? null : value;
 projectPointCount+=glyphPointCount(next)-glyphPointCount(previous);
 registeredCount+=Number(containsInk(next))-Number(containsInk(previous));
 if(next)glyphs[character]=next;
 else delete glyphs[character];
 pendingGlyphs.set(character,next);
 project={...project};
}
function applyGlyph(value) {
 const registered = hasInk(character);
 replaceGlyph(value); refreshEditor();
 if (registered !== hasInk(character)) displayLibrary();
 else {
  const tile = [...$('grid').children].find(button => button.dataset.char === character);
  if (tile) queueThumbnail(tile,project.glyphs[character]);
 }
 changed(); schedulePreview();
}
function remember(map, char, value) {
 if (!map.has(char)) map.set(char, []);
 const stack = map.get(char);
 stack.push(value);
 if (stack.length > 40) stack.shift();
}
function commitGlyph(value) {
 remember(undo, character, glyph()); redo.delete(character); applyGlyph(value);
}
function finishMetrics() {
 if (!metricStart) return;
 const previous = metricStart;
 metricStart = null;
 if (!Object.entries(previous.metrics).every(([key,value]) => glyph().metrics[key] === value)) {
  remember(undo,character,previous); redo.delete(character);
 }
 refreshEditor();
}
function restoreHistory(from, to) {
 if (!ready || stroke) return;
 finishMetrics();
 const value = from.get(character)?.pop();
 if (!value) return;
 remember(to, character, glyph()); applyGlyph(value);
}
$('undo').onclick = () => restoreHistory(undo, redo);
$('redo').onclick = () => restoreHistory(redo, undo);
$('reset-metrics').onclick = () => {
 if (!ready || stroke || importing || reading || $('reset-metrics').disabled) return;
 finishMetrics();
 const next = {...glyph(),metrics:H.standardMetrics()};
 if (next.imageStroke) next.imageStroke = 0;
 commitGlyph(next);
};
$('clear').onclick = () => {
 if (!ready || stroke) return;
 if (confirm('「' + character + '」の線と配置を削除しますか？ この画面を開いている間は取り消せます。')) {
  finishMetrics(); commitGlyph(H.blank());
 }
};
$('remove-extra').onclick = () => {
 if (!ready || stroke || !project.extra.includes(character)) return;
 project = {...project, extra: project.extra.filter(char => char !== character)};
 displayLibrary(); refreshEditor(); changed();
};
const formatToolValue = (key, value) => key === 'pencilDensity' ? value + '%' : value;
function showSettings() {
 $('name').value = project.name;
 for (const key of ['guides', 'pressure', 'stabilize']) $(key).checked = project.settings[key];
 for (const key of ['width','pencilDensity']) {
  $(key).value = project.settings[key];
  $(key+'-value').value = formatToolValue(key, project.settings[key]);
 }
}
function updateName() {
 if (!ready) return;
 const name = $('name').value.trim();
 if (!name || /[\p{C}]/u.test(name)) { $('name').value = project.name; status('フォント名を入力してください。', true); return; }
 if (name !== project.name) { project = {...project, name}; changed(); schedulePreview(); }
}
$('name').addEventListener('change', updateName);
for (const key of ['guides','pressure','stabilize','width','pencilDensity']) {
 const numeric = key === 'width' || key === 'pencilDensity';
 $(key).addEventListener(numeric ? 'input' : 'change', () => {
  if (!ready) return;
  const value = numeric ? Number($(key).value) : $(key).checked;
  project = {...project, settings: {...project.settings, [key]: value}};
  if (numeric) $(key+'-value').value = formatToolValue(key, value);
  $('guide-layer').hidden = !project.settings.guides;
  changed();
 });
}
for (const id of ['pen', 'pencil', 'eraser']) $(id).onclick = () => {
 tool = id;
 $('pencil-density-control').hidden = tool !== 'pencil';
 for (const candidate of ['pen', 'pencil', 'eraser']) $(candidate).setAttribute('aria-pressed', candidate === id);
};
const flakeStyle = 6;
let graphite;
function pencilFill() {
 if (graphite === undefined) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 96;
  const texture = tile.getContext('2d');
  const pixels = texture.createImageData(tile.width, tile.height);
  // Stable, overlapping grain scales add tone without changing stroke coverage.
  let seed = 0x70726f;
  const noise = length => Float32Array.from({length}, () => {
   seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
   return seed / 2 ** 32;
  });
  const flecks = noise(32 * 32), pores = noise(16 * 16), dust = noise(96 * 96);
  for (let y = 0; y < tile.height; y++) {
   for (let x = 0; x < tile.width; x++) {
    const i = y * tile.width + x;
    const fleck = flecks[Math.floor(y / 3) * 32 + Math.floor(x / 3)];
    const pore = pores[Math.floor(y / 6) * 16 + Math.floor(x / 6)];
    const gray = 31 + 18 * dust[i] + 25 * fleck + 51 * pore ** 4;
    pixels.data[i * 4] = gray + 2;
    pixels.data[i * 4 + 1] = gray + 1;
    pixels.data[i * 4 + 2] = gray;
    pixels.data[i * 4 + 3] = 255;
   }
  }
  texture.putImageData(pixels, 0, 0);
  graphite = ctx.createPattern(tile, 'repeat');
 }
 return graphite || '#3b3937';
}
function drawPart(stroke, point, previous, target = ctx, pencilPath) {
 if (pencilPath) { H.paintGraphite(target,stroke.width,point,previous,pencilPath); return; }
 target.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
 target.fillStyle = stroke.tool === 'pencil' ? pencilFill() : '#272137';
 const corners = previous && H.bridge(previous, point, stroke.width);
 if (corners) {
  target.beginPath();
  target.moveTo(...corners[0]);
  for (const corner of corners.slice(1)) target.lineTo(...corner);
  target.fill();
 }
 target.beginPath(); target.arc(point[0], point[1], H.radius(stroke.width, point[2]), 0, 2 * Math.PI); target.fill();
 target.globalCompositeOperation = 'source-over';
}
let canvasImage, imageSource, imageThickness, imageLoading = false, imageError = false, imageTicket = 0;
let legacySurface;
function hasOuterInk(surface) {
 const {width, height} = surface;
 const x = Math.floor(width * H.DRAWING_INSET / H.SIZE);
 const y = Math.floor(height * H.DRAWING_INSET / H.SIZE);
 const target = surface.getContext('2d');
 const strips = [[0,0,width,y],[0,height-y,width,y],[0,y,x,height-2*y],[width-x,y,x,height-2*y]];
 return strips.some(rect => {
  const data = target.getImageData(...rect).data;
  for (let i = 3; i < data.length; i += 4) if (data[i]) return true;
  return false;
 });
}
function renderInk(target,current,image) {
 if (image) target.drawImage(image,0,0,H.SIZE,H.SIZE);
 for (const line of current.strokes) H.withDrawingClip(target,line.bounded,() => {
  let previous;
  const pencilPath=line.graphite ? H.graphitePath(line.graphiteStyle,line.pencilDensity) : null;
  for (let i = 0; i < H.pointCount(line.points); i++) {
   const point = H.pointAt(line.points,i);
   drawPart(line,point,previous,target,pencilPath);
   previous = point;
  }
 });
}
function paintInk(target,current,image) {
 target.clearRect(0,0,H.SIZE,H.SIZE);
 renderInk(target,current,image);
}
function makeSurface(size) {
 const layer = document.createElement('canvas');
 layer.width = layer.height = size;
 return layer;
}
function paintSurface(layer,current,image) {
 const target = layer.getContext('2d',{willReadFrequently:true});
 target.setTransform(layer.width/H.SIZE,0,0,layer.height/H.SIZE,0,0);
 paintInk(target,current,image);
}
function inkBounds(surface) {
 const {width,height} = surface;
 const pixels = surface.getContext('2d').getImageData(0,0,width,height).data;
 let left=width, right=-1, top=height, bottom=-1;
 for (let y=0,i=3; y<height; y++) for (let x=0; x<width; x++,i+=4) {
  if (pixels[i] < 16) continue;
  left=Math.min(left,x); right=Math.max(right,x);
  top=Math.min(top,y); bottom=Math.max(bottom,y);
 }
 if (right < 0) return null;
 return [left*H.SIZE/width,top*H.SIZE/height,(right+1)*H.SIZE/width,(bottom+1)*H.SIZE/height];
}
function renderAdjusted(target,metrics,draw) {
 target.save();
 target.transform(...H.glyphTransform(metrics));
 target.imageSmoothingQuality = 'high';
 target.beginPath();
 target.rect(0,0,H.SIZE,H.SIZE);
 target.clip();
 draw(target);
 target.restore();
}
function paintThumbnail(target,bounds,metrics,draw) {
 const [a,b,c,d,e,f] = H.glyphTransform(metrics), pivot = H.SIZE/2;
 let extent = pivot;
 if (bounds) {
  for (const x of [bounds[0],bounds[2]]) for (const y of [bounds[1],bounds[3]]) {
   extent = Math.max(extent,Math.abs(a*x+c*y+e-pivot)+8,Math.abs(b*x+d*y+f-pivot)+8);
  }
 }
 const fit = pivot / extent;
 target.translate(pivot,pivot);
 target.scale(fit,fit);
 target.translate(-pivot,-pivot);
 renderAdjusted(target,metrics,draw);
}
let adjustLayer, adjustInk, adjustImage, adjustWeight, adjustStrokes;
let legacyStrokes, hasLegacyMargin;
function writingInset(current) {
 if (hasImage(current)) return 0;
 if (legacyStrokes !== current.strokes) {
  legacyStrokes = current.strokes;
  hasLegacyMargin = false;
  if (current.strokes.some(line => !line.bounded && line.tool !== 'eraser')) {
   // Keep earlier strokes that extend past the standard writing frame visible.
   legacySurface ??= makeSurface(canvas.width);
   paintSurface(legacySurface,current,null);
   hasLegacyMargin = hasOuterInk(legacySurface);
  }
 }
 return hasLegacyMargin ? 0 : H.DRAWING_INSET;
}
function paintGlyph(current) {
 const inset = writingInset(current);
 setEditorFrame(inset);
 $('legacy-view').hidden = inset !== 0;
 ctx.clearRect(0,0,H.SIZE,H.SIZE);
 if (!current.metrics.weight) {
  renderAdjusted(ctx,current.metrics,target => renderInk(target,current,canvasImage));
  return;
 }
 const sourceSize = Math.min(1536, Math.max(1024, canvas.width * 2));
 if (!adjustLayer || adjustLayer.width !== sourceSize) {
  if (adjustLayer) adjustLayer.width = 1;
  adjustLayer = makeSurface(sourceSize); adjustStrokes = undefined;
 }
 if (adjustStrokes !== current.strokes || adjustImage !== canvasImage) {
  paintSurface(adjustLayer,current,canvasImage);
  adjustImage = canvasImage; adjustStrokes = current.strokes; adjustWeight = undefined;
 }
 if (adjustWeight !== current.metrics.weight) {
  if (adjustInk && adjustInk !== adjustLayer) adjustInk.width = 1;
  adjustWeight = current.metrics.weight;
  adjustInk = H.adjustedImage(adjustLayer,adjustWeight/2,adjustLayer.width);
 }
 renderAdjusted(ctx,current.metrics,target => target.drawImage(adjustInk,0,0,H.SIZE,H.SIZE));
}
const thumbnails = new Map(), thumbnailJobs = new Map();
let drawingThumbnails = false;
function queueThumbnail(button,current) {
 if (!current || !hasInk(button.dataset.char)) return;
 const cached = thumbnails.get(button.dataset.char);
 if (cached?.glyph === current) { button.prepend(cached.surface); return; }
 thumbnailJobs.set(button,{current,char:button.dataset.char});
 if (!drawingThumbnails && !stroke) {
  drawingThumbnails = true;
  setTimeout(drawThumbnails,0);
 }
}
async function drawThumbnails() {
 while (thumbnailJobs.size && !stroke) {
  const [button,{current,char}] = thumbnailJobs.entries().next().value;
  thumbnailJobs.delete(button);
  if (!button.isConnected || current !== project.glyphs[char]) continue;
  let decoded, image;
  try {
   const file = current.image ?? (current.imageKey ? await imageFromStorage(current.imageKey) : null);
   if (file) decoded = await H.glyphImage(file);
   if (stroke) { thumbnailJobs.set(button,{current,char}); break; }
   if (!button.isConnected || current !== project.glyphs[char]) continue;
   const size = 64, surface = makeSurface(size), source = makeSurface(size*2);
   image = decoded && H.adjustedImage(decoded,current.imageStroke || 0,source.width);
   paintSurface(source,current,image);
   const ink = H.adjustedImage(source,current.metrics.weight/2,source.width);
   const target = surface.getContext('2d');
   target.setTransform(size/H.SIZE,0,0,size/H.SIZE,0,0);
   paintThumbnail(target,hasImage(current) ? null : inkBounds(ink),current.metrics, context => {
    if (current.metrics.weight) context.drawImage(ink,0,0,H.SIZE,H.SIZE);
    else renderInk(context,current,image);
   });
   surface.className = 'glyph-thumb'; surface.setAttribute('aria-hidden','true');
   button.querySelector('canvas')?.remove();
   button.prepend(surface);
   thumbnails.delete(char); thumbnails.set(char,{glyph:current,surface});
   if (thumbnails.size > 100) thumbnails.delete(thumbnails.keys().next().value);
   if (ink !== source) ink.width = 1;
   source.width = 1;
  } catch { /* The character label stays available if its image cannot be drawn. */ }
  finally {
   decoded?.close?.();
   if (image && image !== decoded) image.width = 1;
  }
  await new Promise(resolve => setTimeout(resolve,0));
 }
 drawingThumbnails = false;
}
function repaint() {
 const current = glyph();
 const imageFile = current.image ?? current.imageKey;
 if (imageFile === imageSource && current.imageStroke === imageThickness) {
  if (!imageLoading) paintGlyph(current);
  return;
 }
 imageSource = imageFile;
 imageThickness = current.imageStroke;
 const ticket = ++imageTicket;
 canvasImage?.close?.();
 canvasImage = null;
 imageError = false;
 imageLoading = !!imageSource;
 paintGlyph(current);
 if (!imageSource) return;
 const loading = typeof imageSource === 'string' ? imageFromStorage(imageSource) : Promise.resolve(imageSource);
 loading.then(H.glyphImage).then(image => {
  if (ticket !== imageTicket) { image.close?.(); return; }
  canvasImage = H.adjustedImage(image,imageThickness || 0,768);
  if (canvasImage !== image) image.close?.();
  paintGlyph(glyph());
 }).catch(() => {
  if (ticket === imageTicket) {
   imageError = true;
   status('この文字の画像を表示できませんでした。', true);
  }
 }).finally(() => { if (ticket === imageTicket) imageLoading = false; });
}
const pointCounts = new WeakMap();
function resizeInk() {
 if (stroke) return;
 const viewScale = window.visualViewport?.scale || 1;
 const pixels = Math.min(1536,Math.max(768,Math.ceil(paper.clientWidth * window.devicePixelRatio * viewScale)));
 if (pixels === canvas.width) return;
 canvas.width = canvas.height = pixels;
 paintGlyph(glyph());
}
if ('ResizeObserver' in window) new ResizeObserver(resizeInk).observe(paper);
window.visualViewport?.addEventListener('resize',resizeInk);
window.addEventListener('resize',resizeInk);
function glyphPointCount(glyph) {
 if (!glyph) return 0;
 if (!pointCounts.has(glyph)) pointCounts.set(glyph, glyph.strokes.reduce((sum, stroke) => sum + H.pointCount(stroke.points), 0));
 return pointCounts.get(glyph);
}
const clamp = (x, lo = 0, hi = H.SIZE) => Math.max(lo, Math.min(x, hi));
function drawingPoint(event, {rect, inset, end, inverse}) {
 const span = end - inset;
 const x = inset + (event.clientX - rect.left) * span / rect.width;
 const y = inset + (event.clientY - rect.top) * span / rect.height;
 return [x * inverse.a + y * inverse.c + inverse.e, x * inverse.b + y * inverse.d + inverse.f];
}
function inDrawingFrame([x, y], {inset, end}) {
 return x >= inset && x <= end && y >= inset && y <= end;
}
function appendPoint(point) {
 if (!stroke.remaining) return;
 const previous = stroke.points?.at(-1);
 if (previous && Math.hypot(previous[0] - point[0], previous[1] - point[1]) < 2 &&
     Math.abs(previous[2] - point[2]) < 5) return;
 if (!stroke.points) {
  if (stroke.segments.length >= stroke.segmentLimit) return;
  stroke.points = [];
  stroke.pencilPath = stroke.graphite ? H.graphitePath(flakeStyle,stroke.pencilDensity) : null;
  stroke.segments.push(stroke.points);
 }
 stroke.points.push(point);
 stroke.remaining--;
 if(stroke.transformed)renderAdjusted(ctx,stroke.metrics,target=>H.withDrawingClip(target,!!stroke.inset,()=>drawPart(stroke,point,previous,target,stroke.pencilPath)));
 else drawPart(stroke,point,previous,ctx,stroke.pencilPath);
}
function addPoint(event, final = false) {
 const position = drawingPoint(event, stroke);
 const {inset, end} = stroke;
 const pressure = stroke.pressure && event.pointerType === 'pen' && event.pressure > 0
  ? clamp(Math.round(event.pressure * 100), 2, 100) : stroke.lastPressure;
 stroke.lastPressure = pressure;
 const [x, y] = position;
 if (inDrawingFrame(position, stroke)) {
  if (stroke.stabilize) {
   stroke.filtered = H.stabilizePoint(stroke.filtered,x,y,event.timeStamp,final);
  }
  const point = stroke.filtered || {x,y};
  appendPoint([Math.round(clamp(point.x,inset,end)), Math.round(clamp(point.y,inset,end)), pressure]);
  return;
 }
 const last = stroke.points?.at(-1);
 if (last) {
  // End at the first edge crossed. Re-entry always starts a new segment.
  const [lx, ly, lp] = last;
  const edge = Math.max(0, Math.min(1,
   x < inset ? (inset - lx) / (x - lx) : x > end ? (end - lx) / (x - lx) : 1,
   y < inset ? (inset - ly) / (y - ly) : y > end ? (end - ly) / (y - ly) : 1));
  appendPoint([Math.round(lx + (x - lx) * edge), Math.round(ly + (y - ly) * edge), Math.round(lp + (pressure - lp) * edge)]);
 }
 stroke.points = null;
 stroke.filtered = null;
}
canvas.addEventListener('pointerdown', event => {
 if (!ready || importing || reading || imageLoading || imageError || stroke || event.button !== 0) return;
 const metrics = glyph().metrics;
 const frame = {rect:canvas.getBoundingClientRect(), inset:editorInset, end:H.SIZE - editorInset,
  metrics, transformed:transformed(metrics), inverse:new DOMMatrix(H.glyphTransform(metrics)).inverse()};
 if (!frame.rect.width || !frame.rect.height || !inDrawingFrame(drawingPoint(event, frame), frame)) return;
 event.preventDefault();
 finishMetrics();
 const current = glyph(), used = glyphPointCount(current);
 const remaining = Math.min(H.MAX_STROKE_POINTS,H.MAX_GLYPH_POINTS-used,H.MAX_POINTS-projectPointCount);
 const segmentLimit = 2000 - current.strokes.length;
 if (remaining <= 0 || segmentLimit <= 0) {
  status('制作データの線の上限に達しました。JSONで控えを保存し、一部の字形を整理してください。', true); return;
 }
 clearTimeout(saveTimer);
 clearTimeout(strokeIdleTimer);
 pausePreview();
 stroke = {
  ...frame, id:event.pointerId, points:null, segments:[], lastPressure:100, graphite:tool==='pencil',
  tool, width: project.settings.width, pencilDensity: project.settings.pencilDensity, pressure: project.settings.pressure,
  stabilize: tool !== 'eraser' && project.settings.stabilize, filtered:null,
  remaining, segmentLimit
 };
 canvas.setPointerCapture(event.pointerId); addPoint(event);
});
canvas.addEventListener('pointermove', event => {
 if (stroke?.id !== event.pointerId) return;
 const events = event.getCoalescedEvents?.() || [];
 for (const point of events.length ? events : [event]) addPoint(point);
});
let strokeIdleTimer;
let libraryRegistrationChanged=false;
const pendingTiles=new Set();
function settleDrawing() {
 clearTimeout(strokeIdleTimer);
 strokeIdleTimer=setTimeout(()=>{
  if(stroke)return;
  if(libraryRegistrationChanged)displayLibrary();
  else for(const tile of $('grid').children) {
   if(pendingTiles.has(tile.dataset.char))queueThumbnail(tile,project.glyphs[tile.dataset.char]);
  }
  pendingTiles.clear();libraryRegistrationChanged=false;
  if(thumbnailJobs.size&&!drawingThumbnails) {drawingThumbnails=true;setTimeout(drawThumbnails,0);}
  schedulePreview();
  flush();
 },360);
}
function finishStroke() {
 if (!stroke) return;
 const {id, tool, width, segments, graphite, pencilDensity, inset} = stroke;
 stroke = null;
 if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
 if (!segments.length) {settleDrawing();return;}
 const current = glyph();
 const pencil = graphite ? {graphite:true, graphiteStyle:flakeStyle} : {};
 if (graphite && pencilDensity !== 100) pencil.pencilDensity = pencilDensity;
 const added = segments.map(points => ({tool, width, points:H.packPoints(points), ...(inset ? {bounded:true} : {}), ...pencil}));
 const next = {...current, strokes:[...current.strokes, ...added]};
 if (tool === 'eraser' && Object.keys(metricDefaults).every(key=>defaultMetric(current,key))) {
  // A fully erased glyph is unregistered. Undo still holds its former strokes.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let ink = false;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) { ink = true; break; }
  if (!ink) { next.strokes = []; delete next.image; delete next.imageKey; delete next.imageBytes; delete next.imageStroke; delete next.imageBaseWidth; }
 }
 remember(undo,character,current);redo.delete(character);
 replaceGlyph(next);
 libraryRegistrationChanged ||= containsInk(current)!==containsInk(next);
 pendingTiles.add(character);
 refreshEditor(transformed(current.metrics)||!!current.metrics.weight);
 resizeInk();
 dirty=true; status('保存待ち');
 settleDrawing();
}
canvas.addEventListener('pointerup', event => {
 if (stroke?.id !== event.pointerId) return;
 addPoint(event, true); finishStroke();
});
for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
 if (stroke?.id === event.pointerId) finishStroke();
});

function fontBuild(snapshot, selected, cancelSignal, onProgress) {
 const needsImage = selected.some(char => snapshot.glyphs[char]?.image || snapshot.glyphs[char]?.imageKey);
 const needsRaster = needsImage || selected.some(char => snapshot.glyphs[char]?.metrics.weight || snapshot.glyphs[char]?.strokes.some(line=>line.graphite));
 if (location.protocol === 'file:' || !('Worker' in window) ||
     (needsRaster && !('OffscreenCanvas' in window)) || (needsImage && !('createImageBitmap' in window))) {
  return H.buildFont(snapshot, selected, async progress => {
   if (cancelSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
   if (progress.stage === 'generate' || progress.processed === selected.length || progress.processed % 6 === 0) {
    onProgress?.(progress);
    await new Promise(resolve => setTimeout(resolve, 0));
   }
  },imageFromStorage);
 }
 return new Promise((resolve, reject) => {
  const worker = new Worker('font-worker.js?v=23');
  const stop = () => { worker.terminate(); cancelSignal?.removeEventListener('abort', abort); };
  const abort = () => { stop(); reject(new DOMException('Aborted', 'AbortError')); };
  if (cancelSignal?.aborted) { abort(); return; }
  cancelSignal?.addEventListener('abort', abort, {once: true});
  worker.onmessage = ({data}) => {
   if (data.progress) { onProgress?.(data.progress); return; }
   stop();
   if (data.error) reject(new Error(data.error));
   else resolve(data.result);
  };
  worker.onerror = event => { stop(); reject(new Error(event.message || 'フォント処理が中断されました。')); };
  worker.onmessageerror = () => { stop(); reject(new Error('フォント処理から結果を受け取れませんでした。')); };
  try {
   worker.postMessage({project: {name: snapshot.name, glyphs: snapshot.glyphs}, selected});
  } catch (error) { stop(); reject(error); }
 });
}
const output = $('sample-output'), placement = $('placement-glyph');
let nextFontId = 0, previewBuild;
async function showFont(buffer, version) {
 const face = new FontFace('HandwrittenPreview' + ++nextFontId, buffer);
 await face.load();
 if (version !== previewVersion) return false;
 if (currentFont) document.fonts.delete(currentFont);
 document.fonts.add(face); currentFont = face;
 const family = '"' + face.family + '", system-ui, sans-serif';
 output.style.fontFamily = family;
 placement.style.fontFamily = family;
 return true;
}
function clearFont() {
 if (currentFont) document.fonts.delete(currentFont);
 currentFont = null; output.style.fontFamily = ''; placement.style.fontFamily = '';
}
function pausePreview() {
 clearTimeout(previewTimer);
 previewBuild?.abort();
 previewVersion++;
}
function schedulePreview() {
 if (stroke) return;
 output.textContent = $('sample').value;
 placement.textContent = '—';
 if (external) return;
 clearTimeout(previewTimer);
 previewBuild?.abort();
 const version = ++previewVersion;
 previewTimer = setTimeout(async () => {
  if(stroke)return;
  const sampleChars = [...$('sample').value].filter(hasInk);
  const active = hasInk(character) ? character : '';
  const selected = [...new Set([...sampleChars, ...active])];
  if (!selected.length) {
   clearFont(); previewStatus('文章に作成済みの文字が入ると、ここに反映されます。'); return;
  }
  try {
   previewStatus('試し打ちを更新中…');
   previewBuild = new AbortController();
   const snapshot = {...project, glyphs: Object.fromEntries(selected.map(c => [c, project.glyphs[c]]))};
   const result = await fontBuild(snapshot, selected, previewBuild.signal);
   if (version !== previewVersion) return;
   if (!result) { clearFont(); previewStatus('表示できる字形がありません。'); return; }
   if (await showFont(result.buffer, version)) {
    placement.textContent = active || '—';
    previewStatus(sampleChars.length ? '制作中のフォント' : '文章に作成済みの文字が入ると、ここに反映されます。');
   }
  } catch (error) {
   if (version === previewVersion) previewStatus(error.message || '試し打ちを更新できませんでした。', true);
  }
 }, 230);
}
$('sample').oninput = schedulePreview;
function readFile(file, type) {
 const method = type === 'text' ? 'text' : 'arrayBuffer';
 if (typeof file[method] === 'function') return file[method]();
 return new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = reader.onabort = () => reject(new Error('ファイルを開けませんでした。端末に保存してから選び直してください。'));
  if (type === 'text') reader.readAsText(file, 'UTF-8');
  else reader.readAsArrayBuffer(file);
 });
}
$('font-file').onchange = async () => {
 const file = $('font-file').files[0]; $('font-file').value = '';
 if (!file) return;
 if (file.size > H.MAX_FILE) { previewStatus('TTFファイルが大きすぎます。', true); return; }
 clearTimeout(previewTimer); previewBuild?.abort();
 const version = ++previewVersion;
 try {
  previewStatus('TTFを読み込み中…');
  const bytes = await readFile(file, 'bytes');
  if (bytes.byteLength < 12 || new DataView(bytes).getUint32(0) !== 0x00010000) {
   throw new Error('TTFファイルを選んでください。制作データのJSONは「JSON読み込み」で開けます。');
  }
  if (await showFont(bytes, version)) {
   external = true; placement.textContent = '—';
   $('use-project').hidden = false; previewStatus('読み込んだTTFを表示中');
  }
 } catch (error) {
  if (version === previewVersion) previewStatus(error.message || 'このTTFは読み込めませんでした。', true);
 }
};
$('use-project').onclick = () => {
 external = false; $('use-project').hidden = true; clearFont(); schedulePreview();
};
function download(bytes, type, filename, release) {
 const url = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes], {type}));
 const link = document.createElement('a');
 link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
 const dispose = () => { URL.revokeObjectURL(url); release?.(); };
 setTimeout(dispose, release ? 10 * 60 * 1000 : 60000);
 return dispose;
}
const filename = extension => project.name.replace(/[\\/:*?"<>|]/g, '_') + extension;
const exportStatus = $('export-status'), exportLink = $('export-download');
let exportUrl;
$('export').onclick = async () => {
 if (!ready || importing) return;
 $('export').disabled = true;
 exportLink.hidden = true;
 exportLink.removeAttribute('href');
 if (exportUrl) URL.revokeObjectURL(exportUrl);
 exportUrl = undefined;
 exportStatus.classList.remove('error');
 let phase = '書き出し準備', counts = '';
 exportStatus.textContent = phase + '中…';
 try {
  finishStroke(); finishMetrics(); updateName();
  const selected = Object.keys(project.glyphs).filter(hasInk);
  if (!selected.length) throw new Error('先に文字を1つ以上描いてください。');
  const snapshot = {...project, glyphs: Object.fromEntries(selected.map(char => [char, project.glyphs[char]]))};
  const file = filename('.ttf');
  const updateProgress = ({stage, converted, processed}) => {
   const percent = Math.floor(processed * 100 / selected.length);
   counts = '変換済み ' + converted + ' / ' + selected.length + ' 字（変換処理 ' + percent + '％）';
   if (processed > converted) counts += '\n輪郭なし ' + (processed - converted) + ' 字';
   phase = stage === 'generate' ? 'フォント生成' : '字形変換';
   exportStatus.textContent = phase + '中… ' + counts;
  };
  updateProgress({stage:'convert', converted:0, processed:0});
  const result = await fontBuild(snapshot, selected, undefined, updateProgress);
  if (!result) throw new Error('書き出せる輪郭がありません。');
  phase = '保存準備';
  exportStatus.textContent = phase + '中… ' + counts;
  await new Promise(resolve => setTimeout(resolve, 0));
  exportUrl = URL.createObjectURL(new Blob([result.buffer], {type:'font/ttf'}));
  exportLink.href = exportUrl;
  exportLink.download = file;
  exportLink.hidden = false;
  exportStatus.textContent = '完了　' + counts;
 } catch (error) {
  exportStatus.textContent = '失敗（' + phase + '） ' + (error.message || String(error));
  exportStatus.classList.add('error');
 } finally { $('export').disabled = false; }
};
let backingUp = false, splitBackup;
const backupStatus = message => { $('backup-status').textContent = message; };
const readBytes = file => readFile(file, 'bytes');
const memoryBackupLimit = 80 * 1024 * 1024;
function glyphBackupSize(glyph) {
 let bytes = 256 + Math.ceil((glyph.image?.size ?? glyph.imageBytes ?? 0) / 3) * 4;
 for (const stroke of glyph.strokes) bytes += 100 + H.pointCount(stroke.points) * 8;
 return bytes;
}
function splitGlyphs(glyphs) {
 const sections = [];
 let section = {}, total = 0;
 for (const [char,glyph] of Object.entries(glyphs)) {
  const size = glyphBackupSize(glyph);
  if (total > 0 && total + size > memoryBackupLimit) {
   sections.push(section); section = {}; total = 0;
  }
  section[char] = glyph; total += size;
 }
 sections.push(section);
 return sections;
}
async function backupTarget() {
 try {
  if (!navigator.storage?.getDirectory) return null;
  const root = await navigator.storage.getDirectory();
  const directory = await root.getDirectoryHandle('handwriting-backups',{create:true});
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  for await (const key of directory.keys()) {
   if (/^backup-\d+-/.test(key) && Number(key.split('-')[1]) < cutoff) await directory.removeEntry(key);
  }
  const id = 'backup-' + Date.now() + '-' + (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2));
  const handle = await directory.getFileHandle(id,{create:true});
  const release = () => directory.removeEntry(id).catch(() => {});
  try {
   if (handle.createWritable) return {handle, writer:await handle.createWritable(), release};
  } catch { /* Some iOS versions provide OPFS without a writable file stream. */ }
  await release();
 } catch { /* Continue with a bounded in-memory backup when a disk file cannot be opened. */ }
 return null;
}
async function writeBackup(snapshot, compress, name, target = null) {
 const parts = H.projectParts(snapshot, readBytes, imageFromStorage);
 let bytes = 0, count = 0;
 const size = Object.keys(snapshot.glyphs).length, encoder = new TextEncoder();
 const initial = '制作データを保存中… ';
 backupStatus(initial + '0 / ' + size + ' 字');
 async function piece() {
  const {value,done} = await parts.next();
  if (done) return null;
  const data = encoder.encode(value);
  bytes += data.byteLength;
  if (bytes > H.MAX_JSON) throw Error('JSONの上限を超えています。');
  if (++count % 20 === 0) {
   backupStatus(initial + Math.min(count - 1,size) + ' / ' + size + ' 字');
   await new Promise(resolve => setTimeout(resolve,0));
  }
  return data;
 }
 try {
  let blob;
  const mime = compress ? 'application/gzip' : 'application/json';
  if (target || compress) {
   let stream = new ReadableStream({
    async pull(controller) {
     const data = await piece();
     if (data) controller.enqueue(data);
     else controller.close();
    },
    cancel() { return parts.return(); }
   });
   if (compress) stream = stream.pipeThrough(new CompressionStream('gzip'));
   if (target) {
    await stream.pipeTo(target.writer);
    const file = await target.handle.getFile();
    blob = file.slice(0,file.size,mime);
   } else {
    const file = await new Response(stream).blob();
    blob = file.slice(0,file.size,mime);
   }
  } else {
   const chunks = [];
   for (let data; (data = await piece());) chunks.push(data);
   blob = new Blob(chunks, {type:mime});
  }
  return download(blob,mime,name,target?.release);
 } catch (error) {
  await target?.release();
  throw error;
 }
}
function showSplitBackup(snapshot, sections, name, compress) {
 splitBackup = {snapshot,sections,name,compress,index:0};
 updateSplitBackup();
}
function updateSplitBackup() {
 for (const button of [$('backup-next-part'),$('import-backup-next-part')]) {
  button.hidden = !splitBackup;
  if (splitBackup) {
   const {index,sections} = splitBackup;
   button.textContent = '分割ファイルを保存 ' + (index+1) + ' / ' + sections.length;
  }
 }
 if (splitBackup) backupStatus('容量を抑えて保存します。各ファイルを保存してください。');
}
$('backup-next-part').onclick = $('import-backup-next-part').onclick = async () => {
 if (!splitBackup || backingUp) return;
 backingUp = true;
 try {
  const {snapshot,sections,index,compress,name} = splitBackup;
  splitBackup.release?.();
  splitBackup.release = await writeBackup({...snapshot,glyphs:sections[index]},compress,name + '-' + (index+1) + 'of' + sections.length + (compress ? '.json.gz' : '.json'));
  splitBackup.index++;
  if (splitBackup.index >= sections.length) {
   splitBackup = null;
   backupStatus('すべての分割ファイルを保存しました。');
  }
  updateSplitBackup();
 } catch (error) { backupStatus('JSONを保存できませんでした。' + error.message); }
 finally { backingUp = false; }
};
async function backup(compress = false) {
 if (!ready || backingUp) return;
 finishStroke(); finishMetrics(); updateName();
 const snapshot = projectSnapshot(), name = filename('');
 backingUp = true;
 splitBackup = null; updateSplitBackup();
 try {
  const estimate = Object.values(snapshot.glyphs).reduce((sum,glyph) => sum + glyphBackupSize(glyph),0);
  const target = estimate > memoryBackupLimit ? await backupTarget() : null;
  if (estimate > memoryBackupLimit && !target) {
   showSplitBackup(snapshot,splitGlyphs(snapshot.glyphs),name,compress);
   return;
  }
  try {
   await writeBackup(snapshot,compress,name + (compress ? '.json.gz' : '.json'),target);
   backupStatus('制作データを保存しました。');
  } catch (error) {
   if (!target) throw error;
   showSplitBackup(snapshot,splitGlyphs(snapshot.glyphs),name,compress);
  }
 } catch (error) { backupStatus('JSONを作成できませんでした。' + error.message); }
 finally { backingUp = false; }
}
$('backup').onclick = $('import-backup').onclick = () => backup();
$('backup-compressed').hidden = typeof CompressionStream === 'undefined';
$('backup-compressed').onclick = () => backup(true);

let importController, pendingImages;
async function discardIncoming() {
 const discard = pendingImages;
 pendingImages = null; incoming = null;
 await discard?.discard().catch(() => {});
}
$('cancel-reading').onclick = () => importController?.abort();

$('import-file').onchange = async () => {
 const file = $('import-file').files[0]; $('import-file').value = '';
 if (!file || importing || reading || backingUp) return;
 if (!db) { status('端末内の保存領域を開けません。読み込みを開始できませんでした。',true); return; }
 finishStroke(); finishMetrics();
 reading = true; $('import-file').disabled = true;
 await discardIncoming();
 const controller = importController = new AbortController();
 $('cancel-reading').hidden = false;
 const stage = pendingImages = db ? H.stageProjectImages(db) : null;
 status('制作データを読み込み中…');
 try {
  let lastProgress = -1;
  const data = await H.readProject(file, (bytes,total,count) => {
   const milestone = Math.floor(bytes / (1024 * 1024));
   if (milestone === lastProgress) return;
   lastProgress = milestone;
   status(total ? '制作データを読み込み中… ' + Math.min(99,Math.floor(bytes / total * 100)) + '%・' + count + '字'
    : '圧縮JSONを展開中… ' + count + '字');
  }, readBytes, {stageImage:stage?.add,signal:controller.signal});
  await stage?.flush();
  controller.signal.throwIfAborted();
  const chars = Object.keys(data.glyphs);
  const overlaps = chars.filter(char => Object.hasOwn(project.glyphs, char)).length;
  incoming = data;
  $('import-summary').textContent = '「' + data.name + '」の字形データ ' + chars.length +
   '字、追加文字 ' + data.extra.length + '字。同じ文字 ' + overlaps + '字。';
  status('読み込み内容を確認してください。');
  $('import-dialog').showModal();
 } catch (error) {
  await discardIncoming();
  if (controller.signal.aborted) status('読み込みを中止しました。');
  else status('読み込み失敗：' + (error instanceof SyntaxError ? '文字工房またはもじっくふぉんとの制作データJSONを選んでください。' : error.message), true);
 } finally { reading = false; importController = null; $('cancel-reading').hidden = true; $('import-file').disabled = false; }
};
$('import-dialog').addEventListener('close', discardIncoming);
async function restore(replace) {
 if (!incoming || importing) return;
 if (replace && !confirm('現在の字形と設定を読み込んだデータに置き換えますか？')) return;
 importing = true; $('merge').disabled = $('replace').disabled = true;
 try {
  status('読み込んだ制作データを端末に保存中…');
  const next = replace ? incoming : H.merge(project, incoming, true);
  await saving;
  await writeStorage(next);
  if (!replace) {
   const retained = new Set(Object.values(next.glyphs).map(glyph => glyph.imageKey));
   await pendingImages?.discardUnused(retained).catch(() => {});
  }
  project = next; dirty = false; pendingGlyphs.clear(); needsFullSave=false; indexProject();
  undo.clear(); redo.clear(); metricStart = null;
  pendingImages = null; incoming = null; $('import-dialog').close();
  showSettings(); displayLibrary(); refreshEditor(); schedulePreview(); status('端末に保存済み');
 } catch (error) {
  await discardIncoming();
  $('import-dialog').close();
  status('読み込み失敗：' + error.message + ' 現在の制作データを保持しました。', true);
 } finally { importing = false; $('merge').disabled = $('replace').disabled = false; }
}
$('merge').onclick = () => restore(false);
$('replace').onclick = () => restore(true);
(async () => {
 try {
  db = await H.openProjectStorage();
  await H.keepProjectImages(db);
  const {record,backup} = await readStorage(true);
  $('restore-auto-backup').disabled = !backup;
  if (record) {
   project = H.validate(record.project, true);
   if (record.separateGlyphs) savedGlyphs = {...project.glyphs};
   else needsFullSave=true;
   storedRevision = record.revision;
  }
  status(record ? '端末に保存済み' : '端末内に自動保存');
 } catch {
  db?.close(); db = null;
  status('保存データを開けません。編集中の内容はJSONで退避できます。', true);
 }
 ready = true;
 indexProject();
 $('import-file').disabled = false;
 showSettings(); displayLibrary(); refreshEditor(); schedulePreview();
})();
