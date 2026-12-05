'use strict';
const $ = id => document.getElementById(id);
const H = Handwriting;
const canvas = $('ink');
const ctx = canvas.getContext('2d', {willReadFrequently: true});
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
const hasInk = char => Boolean(project.glyphs[char]?.image || project.glyphs[char]?.strokes.some(stroke => stroke.tool !== 'eraser'));
const metricLabels = {x: '左右位置', y: '上下位置', rotate: '回転', scale: '大きさ', advance: '文字幅'};
const metricOutput = (key, value) => key === 'scale' ? value + '%' : key === 'rotate' ? value + '°' : String(value);
for (const [key, [min, max, step]] of Object.entries(H.metricLimits)) {
 const label = document.createElement('label');
 label.className = 'slider';
 label.htmlFor = 'metric-' + key;
 const output = document.createElement('output');
 const slider = document.createElement('input');
 slider.type = 'range'; slider.id = label.htmlFor; slider.min = min; slider.max = max; slider.step = step;
 // Capture one undo entry across the entire slider gesture.
 slider.addEventListener('input', () => {
  if (stroke || !ready) return;
  metricStart ??= glyph();
  applyGlyph({...glyph(), metrics: {...glyph().metrics, [key]: Number(slider.value)}});
 });
 slider.addEventListener('change', finishMetrics);
 label.append(metricLabels[key], output, slider);
 $('metrics').append(label);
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
function openStorage() {
 return new Promise((resolve, reject) => {
  const request = indexedDB.open('handwriting-font-studio', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('projects');
  request.onsuccess = () => resolve(request.result);
  request.onerror = request.onblocked = () => reject(new Error('保存領域を開けません。'));
 });
}
let savedGlyphs = {};
const glyphKey = char => 'glyph:' + char;
function readStorage() {
 return new Promise((resolve, reject) => {
  const tx = db.transaction('projects'), store = tx.objectStore('projects');
  const request = store.get('current');
  let record;
  request.onsuccess = () => {
   record = request.result;
   if (!record?.separateGlyphs) return;
   const glyphs = {};
   record.project.glyphs = glyphs;
   savedGlyphs = glyphs;
   const cursor = store.openCursor();
   cursor.onsuccess = () => {
    const row = cursor.result;
    if (!row) return;
    if (typeof row.key === 'string' && row.key.startsWith('glyph:')) glyphs[row.key.slice(6)] = row.value;
    row.continue();
   };
  };
  tx.oncomplete = () => resolve(record);
  tx.onabort = () => reject(tx.error);
 });
}
function writeStorage(snapshot) {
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
   for (const [char, glyph] of Object.entries(glyphs)) {
    if (glyph !== savedGlyphs[char]) store.put(glyph, glyphKey(char));
   }
   for (const char of Object.keys(savedGlyphs)) {
    if (!Object.hasOwn(glyphs,char)) store.delete(glyphKey(char));
   }
   store.put({revision, project:metadata, separateGlyphs:true}, 'current');
  };
  tx.oncomplete = () => { storedRevision = revision; savedGlyphs = glyphs; resolve(); };
  tx.onabort = () => reject(new Error(conflict ? '別のタブで更新されました。作業をJSONに保存してください。' : '端末内に保存できませんでした。空き容量を確認してください。'));
 });
}
function changed() {
 dirty = true;
 status('保存待ち');
 clearTimeout(saveTimer);
 saveTimer = setTimeout(flush, 180);
}
function flush() {
 clearTimeout(saveTimer);
 if (saving || !dirty || importing) return saving;
 const snapshot = project;
 status('保存中…');
 saving = writeStorage(snapshot).then(() => {
  dirty = project !== snapshot;
  if (!dirty) status('端末に保存済み');
  return true;
 }).catch(error => {
  status('保存失敗：' + error.message + ' 作業内容はJSONで退避できます。', true);
  return false;
 }).then(ok => {
  saving = null;
  if (ok && dirty && !importing) return flush();
  return ok;
 });
 return saving;
}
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
 const match = /^U\+([0-9a-f]{1,6})$/i.exec(query);
 const known = category === 'custom' ? [...new Set([...project.extra, ...Object.keys(project.glyphs).filter(char => !preset.has(char))])] : sets[category];
 const all = new Set([...preset, ...project.extra, ...Object.keys(project.glyphs)]);
 const scope = query && ['hira','kata','latin','mark'].includes(category) ? [...all] : known;
 const list = scope.filter(char => (!query || (match ? char.codePointAt(0) === parseInt(match[1], 16) : query.includes(char))) &&
     (!$('registered').checked || hasInk(char)));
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
 if (!buttons.length) grid.textContent = '該当する文字がありません。';
 buttons.find(button => button.dataset.char === focus)?.focus({preventScroll: true});
 $('page').textContent = (page + 1) + ' / ' + pages;
 $('prev').disabled = page === 0; $('next').disabled = page + 1 >= pages;
 const registered = Object.keys(project.glyphs).filter(hasInk).length;
 const subset = known.filter(hasInk).length;
 $('progress').textContent = '全体 ' + registered + '字';
 $('progress-bar').max = Math.max(known.length, 1);
 $('progress-bar').value = subset;
 $('progress-bar').setAttribute('aria-valuetext', categories[category] + ' ' + subset + ' / ' + known.length + '字');
}
for (const [id, event] of [['category','change'], ['search','input'], ['registered','change']]) {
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
 $('category').value = 'custom'; $('registered').checked = false; $('search').value = ''; $('new-char').value = '';
 page = Math.floor(extra.indexOf(chars[0]) / PAGE);
 selectGlyph(chars[0]); changed();
};
function selectGlyph(char) {
 finishStroke(); finishMetrics(); character = char;
 displayLibrary(); refreshEditor(); schedulePreview();
}
function refreshEditor() {
 const current = glyph();
 $('current').textContent = character + '  U+' + character.codePointAt(0).toString(16).toUpperCase();
 $('ghost').textContent = character;
 for (const [key, value] of Object.entries(current.metrics)) {
  const control = $('metric-' + key);
  control.value = value; control.previousElementSibling.value = metricOutput(key, value);
 }
 $('undo').disabled = !undo.get(character)?.length;
 $('redo').disabled = !redo.get(character)?.length;
 $('clear').disabled = !project.glyphs[character];
 $('remove-extra').hidden = !project.extra.includes(character);
 $('guide-layer').hidden = !$('guides').checked;
 repaint();
}
function replaceGlyph(value) {
 const glyphs = {...project.glyphs};
 if (!value.image && !value.strokes.length && Object.entries(H.standardMetrics()).every(([key, baseline]) => value.metrics[key] === baseline)) {
  delete glyphs[character];
 } else glyphs[character] = value;
 project = {...project, glyphs};
}
function applyGlyph(value) {
 const registered = hasInk(character);
 replaceGlyph(value); refreshEditor();
 if (registered !== hasInk(character)) displayLibrary();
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
 remember(undo, character, metricStart); redo.delete(character); metricStart = null;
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
$('reset-metrics').onclick = () => { if (ready && !stroke) { finishMetrics(); commitGlyph({...glyph(), metrics: H.standardMetrics()}); } };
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
function showSettings() {
 $('name').value = project.name;
 for (const key of ['guides', 'pressure']) $(key).checked = project.settings[key];
 for (const key of ['width','eraserWidth']) {
  $(key).value = project.settings[key]; $(key+'-value').value = project.settings[key];
 }
}
function updateName() {
 if (!ready) return;
 const name = $('name').value.trim();
 if (!name || /[\p{C}]/u.test(name)) { $('name').value = project.name; status('フォント名を入力してください。', true); return; }
 if (name !== project.name) { project = {...project, name}; changed(); schedulePreview(); }
}
$('name').addEventListener('change', updateName);
for (const key of ['guides','pressure','width','eraserWidth']) {
 const numeric = key === 'width' || key === 'eraserWidth';
 $(key).addEventListener(numeric ? 'input' : 'change', () => {
  if (!ready) return;
  const value = numeric ? Number($(key).value) : $(key).checked;
  project = {...project, settings: {...project.settings, [key]: value}};
  if (numeric) $(key+'-value').value = value;
  $('guide-layer').hidden = !project.settings.guides;
  changed();
 });
}
for (const id of ['pen', 'pencil', 'eraser']) $(id).onclick = () => {
 tool = id;
 for (const candidate of ['pen', 'pencil', 'eraser']) $(candidate).setAttribute('aria-pressed', candidate === id);
};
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
function drawPart(stroke, point, previous) {
 ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
 ctx.fillStyle = stroke.tool === 'pencil' ? pencilFill() : '#272137';
 const corners = previous && H.bridge(previous, point, stroke.width);
 if (corners) {
  ctx.beginPath();
  ctx.moveTo(...corners[0]);
  for (const corner of corners.slice(1)) ctx.lineTo(...corner);
  ctx.fill();
 }
 ctx.beginPath(); ctx.arc(point[0], point[1], H.radius(stroke.width, point[2]), 0, 2 * Math.PI); ctx.fill();
 ctx.globalCompositeOperation = 'source-over';
}
ctx.setTransform(canvas.width / H.SIZE, 0, 0, canvas.height / H.SIZE, 0, 0);
let canvasImage, imageSource, imageThickness, imageLoading = false, imageError = false, imageTicket = 0;
function paintGlyph(current) {
 ctx.clearRect(0, 0, H.SIZE, H.SIZE);
 if (canvasImage) ctx.drawImage(canvasImage, 0, 0, H.SIZE, H.SIZE);
 for (const line of current.strokes) {
  let previous;
  for (let i = 0; i < H.pointCount(line.points); i++) {
   const point = H.pointAt(line.points, i);
   drawPart(line, point, previous);
   previous = point;
  }
 }
}
function repaint() {
 const current = glyph();
 if (current.image === imageSource && current.imageStroke === imageThickness) {
  if (!imageLoading) paintGlyph(current);
  return;
 }
 imageSource = current.image;
 imageThickness = current.imageStroke;
 const ticket = ++imageTicket;
 canvasImage?.close?.();
 canvasImage = null;
 imageError = false;
 imageLoading = !!imageSource;
 paintGlyph(current);
 if (!imageSource) return;
 H.glyphImage(imageSource).then(image => {
  if (ticket !== imageTicket) { image.close?.(); return; }
  canvasImage = H.adjustedImage(image,imageThickness || 0,canvas.width);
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
function glyphPointCount(glyph) {
 if (!pointCounts.has(glyph)) pointCounts.set(glyph, glyph.strokes.reduce((sum, stroke) => sum + H.pointCount(stroke.points), 0));
 return pointCounts.get(glyph);
}
const clamp = (x, lo = 0, hi = H.SIZE) => Math.max(lo, Math.min(x, hi));
function addPoint(event) {
 const {left, top, width, height} = stroke.rect;
 const pressure = stroke.pressure && event.pointerType === 'pen' && event.pressure > 0
  ? clamp(Math.round(event.pressure * 100), 2, 100) : stroke.points.at(-1)?.[2] ?? 100;
 const point = [
  clamp(Math.round((event.clientX - left) * H.SIZE / width)),
  clamp(Math.round((event.clientY - top) * H.SIZE / height)),
  pressure
 ];
 const last = stroke.points.at(-1);
 if (last && Math.hypot(last[0] - point[0], last[1] - point[1]) < 2 && Math.abs(last[2] - point[2]) < 5) return;
 if (stroke.points.length >= stroke.limit) return;
 stroke.points.push(point); drawPart(stroke, point, last);
}
canvas.addEventListener('pointerdown', event => {
 if (!ready || importing || reading || imageLoading || imageError || stroke || event.button !== 0) return;
 event.preventDefault();
 finishMetrics();
 const current = glyph(), used = glyphPointCount(current);
 const total = Object.values(project.glyphs).reduce((count, glyph) => count + glyphPointCount(glyph), 0);
 const limit = Math.min(H.MAX_STROKE_POINTS, H.MAX_GLYPH_POINTS - used, H.MAX_POINTS - total);
 if (limit <= 0 || current.strokes.length >= 2000) {
  status('制作データの線の上限に達しました。JSONで控えを保存し、一部の字形を整理してください。', true); return;
 }
 stroke = {
  id: event.pointerId, rect: canvas.getBoundingClientRect(), points: [],
  tool, width: project.settings[tool === 'eraser' ? 'eraserWidth' : 'width'], pressure: project.settings.pressure,
  limit
 };
 canvas.setPointerCapture(event.pointerId); addPoint(event);
});
canvas.addEventListener('pointermove', event => {
 if (stroke?.id !== event.pointerId) return;
 const events = event.getCoalescedEvents?.() || [];
 for (const point of events.length ? events : [event]) addPoint(point);
});
function finishStroke() {
 if (!stroke) return;
 const {id, tool, width, points} = stroke;
 stroke = null;
 if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
 if (!points.length) return;
 const current = glyph();
 const next = {...current, strokes:[...current.strokes, {tool, width, points:H.packPoints(points)}]};
 if (tool === 'eraser') {
  // A fully erased glyph is unregistered. Undo still holds its former strokes.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let ink = false;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) { ink = true; break; }
  if (!ink) { next.strokes = []; delete next.image; delete next.imageStroke; delete next.imageBaseWidth; }
 }
 commitGlyph(next); flush();
}
canvas.addEventListener('pointerup', event => {
 if (stroke?.id !== event.pointerId) return;
 addPoint(event); finishStroke();
});
for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, event => {
 if (stroke?.id === event.pointerId) finishStroke();
});

function fontBuild(snapshot, selected, cancelSignal, onProgress) {
 const needsImage = selected.some(char => snapshot.glyphs[char]?.image);
 if (location.protocol === 'file:' || !('Worker' in window) ||
     (needsImage && (!('OffscreenCanvas' in window) || !('createImageBitmap' in window)))) {
  return H.buildFont(snapshot, selected, async index => {
   if (cancelSignal?.aborted) throw new DOMException('Aborted', 'AbortError');
   if (index % 6 === 0) {
    onProgress?.(index);
    await new Promise(resolve => setTimeout(resolve, 0));
   }
  });
 }
 return new Promise((resolve, reject) => {
  const worker = new Worker('font-worker.js?v=6');
  const stop = () => { worker.terminate(); cancelSignal?.removeEventListener('abort', abort); };
  const abort = () => { stop(); reject(new DOMException('Aborted', 'AbortError')); };
  if (cancelSignal?.aborted) { abort(); return; }
  cancelSignal?.addEventListener('abort', abort, {once: true});
  worker.onmessage = ({data}) => {
   if (typeof data.progress === 'number') { onProgress?.(data.progress); return; }
   stop();
   if (data.error) reject(new Error(data.error));
   else resolve(data.result);
  };
  worker.onerror = () => { stop(); reject(new Error('フォント処理を開始できませんでした。')); };
  worker.postMessage({project: snapshot, selected});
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
function schedulePreview() {
 output.textContent = $('sample').value;
 placement.textContent = '—';
 if (external) return;
 clearTimeout(previewTimer);
 previewBuild?.abort();
 const version = ++previewVersion;
 previewTimer = setTimeout(async () => {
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
function download(bytes, type, filename) {
 const url = URL.createObjectURL(bytes instanceof Blob ? bytes : new Blob([bytes], {type}));
 const link = document.createElement('a');
 link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
 setTimeout(() => URL.revokeObjectURL(url), 60000);
}
const filename = extension => project.name.replace(/[\\/:*?"<>|]/g, '_') + extension;
$('export').onclick = async () => {
 if (!ready || importing) return;
 finishStroke(); finishMetrics(); updateName();
 const snapshot = project, file = filename('.ttf');
 $('export').disabled = true;
 try {
  previewStatus('TTFを作成中…');
  const selected = Object.keys(snapshot.glyphs);
  const result = await fontBuild(snapshot, selected, undefined,
   count => previewStatus('TTFを作成中… ' + count + ' / ' + selected.length + ' 字'));
  if (!result) { previewStatus('先に文字を1つ以上描いてください。', true); return; }
  download(result.buffer, 'font/ttf', file);
  previewStatus(result.count + '文字のTTFを作成しました。');
 } catch (error) {
  previewStatus(error.message || 'TTFを作成できませんでした。', true);
 } finally { $('export').disabled = false; }
};
let backingUp = false;
const backupStatus = message => { $('backup-status').textContent = message; };
const readBytes = file => readFile(file, 'bytes');
async function backup(compress = false) {
 if (!ready || backingUp) return;
 finishStroke(); finishMetrics(); updateName();
 const snapshot = project, name = filename(compress ? '.json.gz' : '.json');
 backingUp = true;
 try {
  backupStatus('制作データを保存中…');
  const parts = H.projectParts(snapshot, readBytes);
  let bytes = 0, count = 0;
  const size = Object.keys(snapshot.glyphs).length;
  const encoder = new TextEncoder();
  async function piece() {
   const {value,done} = await parts.next();
   if (done) return null;
   const data = encoder.encode(value);
   bytes += data.byteLength;
   if (bytes > H.MAX_JSON) throw Error('JSONの上限を超えています。');
   if (++count % 20 === 0) {
    backupStatus('制作データを保存中… ' + Math.min(count - 1,size) + ' / ' + size + ' 字');
    await new Promise(resolve => setTimeout(resolve,0));
   }
   return data;
  }
  let blob;
  if (compress) {
   const stream = new ReadableStream({async pull(controller) {
    const data = await piece();
    if (data) controller.enqueue(data);
    else controller.close();
   }});
   blob = await new Response(stream.pipeThrough(new CompressionStream('gzip'))).blob();
   blob = blob.slice(0,blob.size,'application/gzip');
  } else {
   const chunks = [];
   for (let data; (data = await piece());) chunks.push(data);
   blob = new Blob(chunks, {type:'application/json'});
  }
  download(blob, blob.type, name);
  backupStatus('制作データを保存しました。');
 } catch (error) { status('JSONを作成できませんでした。' + error.message, true); }
 finally { backingUp = false; }
}
$('backup').onclick = $('import-backup').onclick = () => backup();
$('backup-compressed').hidden = typeof CompressionStream === 'undefined';
$('backup-compressed').onclick = () => backup(true);

$('import-file').onchange = async () => {
 const file = $('import-file').files[0]; $('import-file').value = '';
 if (!file || importing || reading || backingUp) return;
 finishStroke(); finishMetrics();
 reading = true; incoming = null; $('import-file').disabled = true;
 status('制作データを読み込み中…');
 try {
  let lastProgress = -1;
  const data = await H.readProject(file, (bytes,total,count) => {
   const milestone = Math.floor(bytes / (1024 * 1024));
   if (milestone === lastProgress) return;
   lastProgress = milestone;
   status(total ? '制作データを読み込み中… ' + Math.min(99,Math.floor(bytes / total * 100)) + '%・' + count + '字'
    : '圧縮JSONを展開中… ' + count + '字');
  }, readBytes);
  const chars = Object.keys(data.glyphs);
  const overlaps = chars.filter(char => Object.hasOwn(project.glyphs, char)).length;
  incoming = data;
  $('import-summary').textContent = '「' + data.name + '」の字形データ ' + chars.length +
   '字、追加文字 ' + data.extra.length + '字。同じ文字 ' + overlaps + '字。';
  status('読み込み内容を確認してください。');
  $('import-dialog').showModal();
 } catch (error) {
  status('読み込み失敗：' + (error instanceof SyntaxError ? '文字工房またはもじっくふぉんとの制作データJSONを選んでください。' : error.message), true);
 } finally { reading = false; $('import-file').disabled = false; }
};
$('import-dialog').addEventListener('close', () => { incoming = null; });
async function restore(replace) {
 if (!incoming || importing) return;
 if (replace && !confirm('現在の字形と設定を読み込んだデータに置き換えますか？')) return;
 importing = true; $('merge').disabled = $('replace').disabled = true;
 try {
  status('読み込んだ制作データを端末に保存中…');
  const next = replace ? incoming : H.merge(project, incoming, true);
  await saving;
  await writeStorage(next);
  project = next; dirty = false;
  undo.clear(); redo.clear(); metricStart = null;
  $('import-dialog').close(); incoming = null;
  showSettings(); displayLibrary(); refreshEditor(); schedulePreview(); status('端末に保存済み');
 } catch (error) {
  $('import-dialog').close();
  status('読み込み失敗：' + error.message + ' 現在の制作データを保持しました。', true);
 } finally { importing = false; $('merge').disabled = $('replace').disabled = false; }
}
$('merge').onclick = () => restore(false);
$('replace').onclick = () => restore(true);
(async () => {
 try {
  db = await openStorage();
  const record = await readStorage();
  if (record) {
   project = H.validate(record.project, true);
   if (record.separateGlyphs) savedGlyphs = project.glyphs;
   storedRevision = record.revision;
  }
  status(record ? '端末に保存済み' : '端末内に自動保存');
 } catch {
  db?.close(); db = null;
  status('保存データを開けません。編集中の内容はJSONで退避できます。', true);
 }
 ready = true;
 $('import-file').disabled = false;
 showSettings(); displayLibrary(); refreshEditor(); schedulePreview();
})();
