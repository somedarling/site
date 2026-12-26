'use strict';
(() => {
 const $=id=>document.getElementById(id), S=Sketch, stage=$('stage'), sheet=$('sheet');
 const trial=new URLSearchParams(location.search).get('trial')==='1';
 const drawing=new S.Drawing($('art'),$('paper'));
 const defaults=['#342c29','#765849','#ac6669','#c78f78','#d0ac70','#738264','#527d77','#59758e','#79748b','#a18597','#b9ad98','#fff8e9'];
 const previousBasicColors=[
  '#c4c4c4','#000000','#f9ccb7','#dc4039','#e65a00','#fbf7e5','#e2e0af','#fff099',
  '#eeae88','#84560f','#ffca11','#bef8c1','#175150','#85aec4','#04969d','#00caca',
  '#131154','#38065c','#fcd2b0','#a40007','#858585','#080808','#ff3924','#ffd20e',
  '#ffff0b','#adf878','#74d9f4','#ff77f7','#7d8c2b','#05923e','#323bed','#a611c4'
 ];
 const basicColors=[
  '#C5C5C5','#FFFFFF','#F8CCBB','#D9433F','#E87524','#FCF7E4','#DDDFB5','#FFF09A',
  '#ECAF89','#95632F','#F6C52C','#BCE8C8','#235B58','#85ADC4','#279B9D','#55C8BF',
  '#25264F','#50336F','#FBD0AB','#B51F30','#858585','#000000','#EF5135','#F9B92D',
  '#F9E64B','#A5D86B','#78CDEB','#E98ACD','#858F3E','#299951','#4059CC','#A052C2'
 ];
 const sizes={free:['任意のサイズ',140,100],square:['正方形',120,120],postcard:['葉書',100,148],a6:['A6',105,148],b6:['B6（JIS）',128,182],a5:['A5',148,210],a4:['A4',210,297]};
 const notes={pencil:'細かな黒鉛が紙に重なります。面を薄く塗るときは「寝かせる」を選べます。',marker:'ゆっくり引くと濃く、速く引くと淡くなります。乾いた紙ではインクが繊維に吸われ、濡れたうちに重ねると境界がなじみます。',ink:'ペン先の太さ表示は描き分けの目安です。「太さ」で細かく変えられます。',simple:'均一な線を描きます。50%では一筆ごとに色が重なり、スポイトで混ざった色を拾えます。',crayon:'軽く塗ると紙の凸部に色が付き、強く塗ると紙目の隙間が埋まります。別の筆跡を重ねると蝋が蓄積します。',water:'乾いた紙では輪郭が残り、水筆で先に濡らすと色が水に沿って広がります。乾いてからも下の色が透けます。「絵の具の性質」で紙に残る粒を選べます。','water-pen':'乾きかけの色に水を足すと、顔料が外へ動いて縁に集まります。白紙の先濡らしや、乾いた色にも使えます。',blur:'選択中のレイヤーを擦筆でこするように、紙目を残しながら周囲へ色を伸ばします。',smudge:'選択中のレイヤーの色を指の動きに沿って引きずります。',eraser:'選択中のレイヤーから消します。'};
 let paletteLibrary={activeId:'default',sets:[{id:'default',name:'パレット',colors:[...defaults]}]};
 let selectedSlot=-1,paletteRevision=0,paletteWriter=Promise.resolve();
 let tool='pencil',color=defaults[0],texture=null;
 let dpi=254,mm=[140,100],camera={x:0,y:0,zoom:1,angle:0},frame={w:1,h:1},cursor=null,gesture=null,penSeen=-Infinity,picking=false,pan=false;
 let booting=true,busy=false,dirty=false,saveTimer,wetTimer,saving=null,storage,version=0,storedRevision=0;
 let lastInput=-Infinity;
 const pointers=new Map(), controls=['paper-preset','paper-color','grain','grain-size','grain-impact'];
 const tapDuration=300, tapTravel=10, palmDelay=650;
 const brushDefaults={pencil:14,marker:38,ink:4,simple:10,crayon:27,water:58,'water-pen':48,blur:34,smudge:34,eraser:36};
 let toolSizes={...brushDefaults},simpleOpacity=100,penTapers={},rubStrength={blur:90,smudge:90};
 const isRubTool=name=>Object.hasOwn(rubStrength,name);
 const blendLabels={normal:'普通',multiply:'乗算',overlay:'オーバーレイ',glow:'発光'};
 let thumbnailTimer;
 const status=value=>{$('status').textContent=value;};
 const taskError=error=>{
  const message=error.message||'処理できませんでした。';
  status(message);
  const active=[...document.querySelectorAll('dialog[open]')].at(-1)?.querySelector('.dialog-status');
  if(active)active.textContent=message;
 };
 const checked=btn=>btn.getAttribute('aria-pressed')==='true';
 const hex=/^#[0-9a-f]{6}$/i;
 const savedPalette=values=>Array.isArray(values)?values.filter(value=>typeof value==='string'&&hex.test(value)):[];
 const sameColor=(a,b)=>a.toLowerCase()===b.toLowerCase();
 const cap=(n,lo,hi,fallback)=>Number.isFinite(n)?S.clamp(n,lo,hi):fallback;
 function paperUI(){
  const p=drawing.paper.settings;
  [p.preset,p.color,p.grain,p.size,p.impact].forEach((v,i)=>{$(controls[i]).value=v;});
  $('paper-name').textContent=S.papers[p.preset][0];$('texture-clear').disabled=!texture;
 }
 function applyPaper(settings){
  dryMedia();drawing.setPaper(settings,texture?.image||null);paperUI();changed();
 }
 const activePalette=()=>paletteLibrary.sets.find(set=>set.id===paletteLibrary.activeId);
 const colorsMatch=(a,b)=>a.length===b.length&&a.every((color,i)=>sameColor(color,b[i]));
 const paletteStatus=message=>$('palette-dialog').querySelector('.dialog-status').textContent=message;
 function uniquePaletteName(name){
  const names=new Set(paletteLibrary.sets.map(set=>set.name));
  let candidate=name;
  for(let n=2;names.has(candidate);n++)candidate=name+' ('+n+')';
  return candidate;
 }
 function includeBasicPalette(){
  const id='preset-basic';
  const existing=paletteLibrary.sets.find(set=>set.id===id);
  if(paletteLibrary.basicAdded){
   if(!existing||!colorsMatch(existing.colors,previousBasicColors))return false;
   existing.colors=[...basicColors];
   return true;
  }
  if(!existing){
   paletteLibrary.sets.push({id,name:uniquePaletteName('基本パレット'),colors:[...basicColors]});
  }
  paletteLibrary.basicAdded=true;
  return true;
 }
 function addPalette(name,colors=[]){
  const set={id:crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
   name:uniquePaletteName(name),colors:[...colors]};
  paletteLibrary.sets.push(set);
  return set;
 }
 function useProjectPalette(values){
  const colors=savedPalette(values);
  if(!colors.length&&values.length)return;
  const set=paletteLibrary.sets.find(candidate=>colorsMatch(candidate.colors,colors))
   ??addPalette('作品のパレット',colors);
  paletteLibrary.activeId=set.id;
 }
 function paletteButtons(container,colors,isSelected,select){
  const fragment=document.createDocumentFragment();
  colors.forEach((value,index)=>{
   const button=document.createElement('button');button.type='button';button.className='swatch';button.style.backgroundColor=value;
   button.setAttribute('aria-label','色 '+(index+1)+' '+value);
   button.setAttribute('aria-pressed',String(isSelected(value,index)));button.title=value;
   button.onclick=()=>{select(value,index);container.children[index]?.focus({preventScroll:true});};
   fragment.append(button);
  });
  container.replaceChildren(fragment);
 }
 function paletteSelect(select){
  const options=document.createDocumentFragment();
  for(const {id,name} of paletteLibrary.sets)options.append(new Option(name,id));
  select.replaceChildren(options);select.value=paletteLibrary.activeId;
 }
 function paletteUI(){
  paletteSelect($('active-palette'));
  paletteButtons($('palette'),activePalette().colors,value=>sameColor(value,color),chooseColor);
  $('color').querySelector('.color-chip').style.backgroundColor=color;
  $('color').setAttribute('aria-label','描画色を選ぶ '+color);
 }
 function chooseColor(value){color=value;paletteUI();changed();}
 function editColorsUI(){
  const {colors}=activePalette();
  if(selectedSlot>=colors.length)selectedSlot=colors.length-1;
  paletteButtons($('palette-edit-swatches'),colors,(_,index)=>index===selectedSlot,(_,index)=>{
   selectedSlot=index;editColorsUI();
  });
  $('palette-color-count').textContent=colors.length+'色';
  $('palette-empty').hidden=!!colors.length;
  for(const id of ['palette-color-edit','palette-color-delete'])$(id).disabled=selectedSlot<0;
  $('palette-color-left').disabled=selectedSlot<=0;
  $('palette-color-right').disabled=selectedSlot<0||selectedSlot>=colors.length-1;
 }
 function editPaletteUI(){
  paletteSelect($('palette-set'));
  $('palette-name').value=activePalette().name;
  editColorsUI();
 }
 function paletteChanged(){
  paletteUI();
  if($('palette-dialog').open)editPaletteUI();
  persistPalette();changed();
 }
 function switchPalette(id){
  if(booting||busy||drawing.stroke||!paletteLibrary.sets.some(set=>set.id===id)){
   paletteSelect($('active-palette'));return;
  }
  if(id===paletteLibrary.activeId)return;
  paletteLibrary.activeId=id;selectedSlot=-1;paletteStatus('');paletteChanged();
 }
 const colorDialog=$('color-dialog');
 let pickerSlot=null,pickerAction=null;
 const picker=new SketchColorPicker(colorDialog,value=>{
  if(pickerAction){pickerAction(value);return;}
  if(pickerSlot===null){chooseColor(value);return;}
  const colors=activePalette().colors;
  if(pickerSlot===colors.length)colors.push(value);
  else colors[pickerSlot]=value;
  selectedSlot=pickerSlot;
  paletteChanged();
  $('palette-edit-swatches').children[selectedSlot]?.focus({preventScroll:true});
 });
 function openColor(slot=null){
  if(booting||busy||drawing.stroke)return;
  pickerSlot=slot;pickerAction=null;
  const colors=activePalette().colors;
  const editing=slot!==null,adding=editing&&slot===colors.length;
  $('color-title').textContent=editing?(adding?'登録色を追加':'登録色を編集'):'描画色を選ぶ';
  $('color-apply').textContent=editing?(adding?'色を追加':'色を保存'):'この色で描く';
  picker.reset(editing?(colors[slot]??color):color);
  colorDialog.showModal();
 }
 function tuneColor(value,apply){
  pickerAction=apply;$('color-title').textContent='色を微調整';$('color-apply').textContent='変更を適用';
  picker.reset(value);colorDialog.showModal();
 }
 let generated=Array(5).fill('#888888');
 const colorLocks=Array(5).fill(false),paletteGenerator=$('palette-generator');
 function generatedUI(){
  const root=$('generated-swatches');root.replaceChildren();
  generated.forEach((value,i)=>{
   const cell=document.createElement('div'),swatch=document.createElement('button');
   swatch.type='button';swatch.className='swatch';swatch.style.backgroundColor=value;swatch.title=value;
   swatch.setAttribute('aria-label','描画色に設定 '+value);swatch.onclick=()=>chooseColor(value);
   const lock=document.createElement('input'),label=document.createElement('label');
   lock.type='checkbox';lock.checked=colorLocks[i];lock.onchange=()=>{colorLocks[i]=lock.checked;};
   lock.setAttribute('aria-label','色 '+(i+1)+' を固定');label.append(lock,'固定');
   const edit=document.createElement('button');edit.type='button';edit.textContent='調整';
   edit.onclick=()=>tuneColor(value,next=>{generated[i]=next;generatedUI();});
   cell.append(swatch,label,edit);root.append(cell);
  });
 }
 function regeneratePalette(){
  generated=SketchGradient.generate($('palette-generate-mode').value,generated,colorLocks);generatedUI();
 }
 $('generate-palette').onclick=()=>{
  if(booting||busy||drawing.stroke)return;
  if(generated.every(c=>c==='#888888'))regeneratePalette();else generatedUI();
  paletteGenerator.showModal();
 };
 $('palette-regenerate').onclick=regeneratePalette;
 $('save-generated-palette').onclick=()=>{
  const name=$('generated-palette-name').value.trim(),message=paletteGenerator.querySelector('.dialog-status');
  if(!name){message.textContent='パレット名を入力してください。';return;}
  paletteLibrary.activeId=addPalette(name,generated).id;selectedSlot=-1;paletteChanged();message.textContent='新しいパレットを保存しました。';
 };
 function movePaletteColor(offset){
  if(busy)return;
  const colors=activePalette().colors,to=selectedSlot+offset;
  if(selectedSlot<0||to<0||to>=colors.length)return;
  [colors[selectedSlot],colors[to]]=[colors[to],colors[selectedSlot]];
  selectedSlot=to;paletteChanged();
  $('palette-edit-swatches').children[to]?.focus({preventScroll:true});
 }
 function historyUI(){
  $('undo').disabled=!drawing.undo.length&&!drawing.wetJournal?.tiles.size;
  $('redo').disabled=!drawing.redo.length;
  $('layer-undo').disabled=$('undo').disabled;
  $('layer-redo').disabled=$('redo').disabled;
  const drying=!!drawing.wetField?.running;
  $('dry-paper').disabled=!drying||!!drawing.stroke;
  $('wet-state').hidden=!drying;
 }
 function dryMedia(){
  if(drawing.stroke)return;
  if(drawing.dry())changed();
  historyUI();
 }
 function scheduleWet(){
  if(wetTimer||!drawing.wetField)return;
  wetTimer=setTimeout(()=>{
   wetTimer=0;
   const now=performance.now();
   // Pen input takes priority over the next small diffusion step.
   if(!busy&&!colorAdjustDialog.open&&now-lastInput>=28){
    if(drawing.wetPulse(now,9)){
     changed();
     if($('layer-dialog').open&&!thumbnailTimer)thumbnailTimer=setTimeout(()=>{
      thumbnailTimer=0;if($('layer-dialog').open)paintLayerThumbnails();
     },150);
    }
    historyUI();
   }
   scheduleWet();
  },drawing.wetField.painted.size?24:72);
 }
 $('dry-paper').onclick=()=>{if(!busy)dryMedia();};
 function toolUI(){
  for(const button of $('brushes').children)button.setAttribute('aria-pressed',String(!selecting&&button.dataset.brush===tool));
  for(const field of document.querySelectorAll('[data-option]'))field.hidden=!field.dataset.option.split(' ').includes(tool);
  $('brush-title').textContent=S.modes[tool]+'の設定';$('brush-note').textContent=notes[tool];
  for(const id of ['wet','pigment','pencil-pressure','marker-mix','water-mix'])$(id+'-value').textContent=$(id).value+'%';
  const penWidth=toolSizes.ink;
  $('ink-nib').value=[2,4,6].includes(penWidth)?String(penWidth):'custom';
  const strength=isRubTool(tool)?rubStrength[tool]:Number($('opacity').value);
  $('rub-quick-control').hidden=!isRubTool(tool);
  if(isRubTool(tool)){
   for(const id of ['rub-strength','rub-quick']){
    $(id).value=strength;$(id+'-value').value=strength+'%';
   }
  }
  $('size-value').textContent=$('size').value+' px';$('opacity-value').textContent=$('opacity').value+'%';
  $('opacity-control').hidden=tool==='simple'||isRubTool(tool);
  $('simple-opacity').hidden=tool!=='simple';
  for(const key of ['in','out']){
   const value=penTapers[tool]?.[key]??0;
   $('taper-'+key).value=value;$('taper-'+key+'-value').value=value+' px';
  }
  for(const button of $('simple-opacity').children){
   button.setAttribute('aria-pressed',String(Number(button.dataset.simpleOpacity)===simpleOpacity));
  }
 }
 const layerMenu=$('layer-menu'), transformDialog=$('transform-dialog'), colorAdjustDialog=$('layer-color-dialog');
 let menuIndex=0, transformOrigin=null, transformSample=null, startingOpacity=null, viewMirrored=false;
 function partBlendLabel(mode){
  return mode==='normal'?'通常':blendLabels[mode];
 }
 function describeParts(parts){
  const runs=[];
  // Layers are stored back to front. The list and menu show the top layer first.
  for(const part of parts.slice().reverse()){
   const previous=runs.at(-1);
   if(previous?.mode===part.blend)previous.count++;
   else runs.push({mode:part.blend,count:1});
  }
  const labels=runs.map(({mode,count})=>partBlendLabel(mode)+(count>1?' × '+count:''));
  return '外観保持（'+labels.join(' ＋ ')+'）';
 }
 const percent=new Intl.NumberFormat('ja',{style:'percent',maximumFractionDigits:2});
 function showLayerParts(parts){
  const details=$('layer-parts'),list=$('layer-parts-list');
  details.hidden=!parts;details.open=false;
  if(!parts){list.replaceChildren();return;}
  $('layer-parts-summary').textContent='構成レイヤー（'+parts.length+'枚）';
  const rows=parts.slice().reverse().map(part=>{
   const row=document.createElement('tr'),name=document.createElement('th');
   name.scope='row';name.textContent=part.name;row.append(name);
   for(const value of [partBlendLabel(part.blend),percent.format(part.opacity)]){
    const cell=document.createElement('td');cell.textContent=value;row.append(cell);
   }
   return row;
  });
  list.replaceChildren(...rows);
 }
 function layersUI({reveal=false}={}){
  const list=$('layer-list'), scroll=list.scrollTop;
  const rows=drawing.layers.map((layer,i)=>{
   const cell=document.createElement('div');cell.className='layer-row';
   const button=document.createElement('button');
   const thumb=drawing.layerRasters(layer).length?S.canvas(52,38):document.createElement('span');
   thumb.className='layer-thumb';thumb.dataset.layerIndex=i;thumb.setAttribute('aria-hidden','true');
   cell.dataset.layerIndex=i;
   const name=document.createElement('span');name.className='layer-name';name.textContent=layer.name;
   const blend=document.createElement('small');
   if(layer.parts){
    button.classList.add('layer-with-parts');
    blend.textContent=describeParts(layer.parts);
   }else blend.textContent=[blendLabels[layer.blend],layer.clipped?'クリップ':'',layer.alphaLock?'ロック':''].filter(Boolean).join(' · ');
   button.type='button';button.append(thumb,name,blend);button.setAttribute('aria-pressed',String(drawing.active===i));
   button.onclick=()=>{if(drawing.active!==i){cancelSelectionMove();dryMedia();}drawing.active=i;layersUI();changed();};
   const visibility=document.createElement('button');
   visibility.type='button';visibility.className='layer-visibility';
   visibility.setAttribute('aria-label',layer.name+'の表示');
   visibility.textContent=layer.visible?'表示':'非表示';
   visibility.setAttribute('aria-pressed',String(layer.visible));
   cell.classList.toggle('layer-hidden',!layer.visible);
   visibility.onclick=()=>layerAction(()=>drawing.patchLayer(i,{visible:!layer.visible},0,false));
   const more=document.createElement('button');
   more.type='button';more.className='layer-more';more.textContent='⋯';
   more.setAttribute('aria-label',layer.name+'の操作');more.setAttribute('aria-haspopup','dialog');
   more.onclick=()=>{
    if(busy||drawing.stroke)return;
    menuIndex=i;updateLayerMenu();layerMenu.querySelector('.dialog-status').textContent='';
    layerMenu.showModal();
   };
   cell.append(button,visibility,more);return cell;
  });
  list.replaceChildren(...rows.reverse());
  list.scrollTop=scroll;
  if(reveal&&$('layer-dialog').open)rows[rows.length-1-drawing.active]?.scrollIntoView({block:'nearest'});
  const active=drawing.layers[drawing.active];
  $('layer-opacity').value=Math.round(active.opacity*100);
  $('layer-blend').value=active.blend;
  $('layer-blend').disabled=$('layer-opacity').disabled=!!active.parts;
  $('layer-up').disabled=drawing.active===drawing.layers.length-1;
  $('layer-down').disabled=drawing.active===0;
  if($('layer-dialog').open)paintLayerThumbnails();
 }
 function paintLayerThumbnails(){
  for(const thumb of $('layer-list').querySelectorAll('canvas')){
   const image=drawing.layerRasters(drawing.layers[Number(thumb.dataset.layerIndex)]).at(-1);
   if(!image)continue;
   const scale=Math.min(thumb.width/image.width,thumb.height/image.height);
   const w=image.width*scale,h=image.height*scale,ctx=thumb.getContext('2d');
   ctx.clearRect(0,0,thumb.width,thumb.height);
   ctx.drawImage(image,(thumb.width-w)/2,(thumb.height-h)/2,w,h);
  }
 }
 function view(){
  const r=stage.getBoundingClientRect();
  const unit=Math.max(.025,Math.min((r.width-48)/drawing.width,(r.height-56)/drawing.height));
  frame={w:drawing.width*unit,h:drawing.height*unit};
  sheet.style.width=frame.w+'px';sheet.style.height=frame.h+'px';
  sheet.style.transform='translate(calc(-50% + '+camera.x+'px), calc(-50% + '+camera.y+'px)) rotate('+camera.angle+'rad) scale('+(viewMirrored?-camera.zoom:camera.zoom)+','+camera.zoom+')';
  $('fit').textContent=camera.zoom===1&&!camera.angle&&!camera.x&&!camera.y?'全体':Math.round(camera.zoom*100)+'%';
 }
 function fit(){camera={x:0,y:0,zoom:1,angle:0};view();}
 function projectUI(){
  cancelSelectionMove();discardGradientPaint();
  $('dimensions').textContent=drawing.width+' × '+drawing.height+' px · '+dpi+' dpi';
  paperUI();layersUI();paletteUI();toolUI();historyUI();fit();redrawSelection();
 }
 function toPaper(event){
  const r=stage.getBoundingClientRect(),c=Math.cos(camera.angle),s=Math.sin(camera.angle);
  const x=event.clientX-r.left-r.width/2-camera.x,y=event.clientY-r.top-r.height/2-camera.y;
  return {x:((x*c+y*s)*(viewMirrored?-1:1)/(frame.w*camera.zoom)+.5)*drawing.width,
   y:((-x*s+y*c)/(frame.h*camera.zoom)+.5)*drawing.height,
   time:event.timeStamp,p:(cursor?.type??event.pointerType)==='pen'&&event.pressure>0?event.pressure:
    cursor?.type==='pen'?cursor.pressure:tool==='pencil'?Number($('pencil-pressure').value)/100:.65,
   tx:(event.tiltX||0)*(viewMirrored?-1:1),ty:event.tiltY||0};
 }
 const inside=p=>p.x>=0&&p.y>=0&&p.x<drawing.width&&p.y<drawing.height;
 function stabilizePoint(point){
  if(!cursor.stabilize)return point;
  const last=cursor.filtered;
  if(!inside(point)){
   cursor.filtered=null;
   return point;
  }
  if(last){
   const dx=point.x-last.x,dy=point.y-last.y;
   // Measure the lag on screen so zoom and print resolution do not change the feel.
   const distance=Math.hypot(dx,dy)*frame.w*camera.zoom/drawing.width;
   const elapsed=Math.max(0,point.time-last.time);
   const follow=S.clamp(Math.max(1-Math.exp(-elapsed/29),distance/9),.32,1);
   point.x=last.x+dx*follow;
   point.y=last.y+dy*follow;
  }
  cursor.filtered=point;
  return point;
 }
 const coordinates=e=>({x:e.clientX,y:e.clientY});
 const withinTap=(pointer,event)=>Math.hypot(event.clientX-pointer.originX,event.clientY-pointer.originY)<=tapTravel;
 function pair(){
  const [a,b]=[...pointers.values()];return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(8,Math.hypot(b.x-a.x,b.y-a.y)),a:Math.atan2(b.y-a.y,b.x-a.x)};
 }
 function stopStroke(commit){
  if(drawing.finish(commit)){changed();if(drawing.historySkipped)status('広い描画のため、この線は履歴に残りません。');}
  historyUI();scheduleWet();
 }
 function brushSettings(){
  return {tool,color,size:Number($('size').value),opacity:(tool==='simple'?simpleOpacity:(rubStrength[tool]??Number($('opacity').value)))/100,
   taperIn:penTapers[tool]?.in??0,taperOut:penTapers[tool]?.out??0,
   mixStrength:Number($(tool==='marker'?'marker-mix':'water-mix').value),
   hardness:$('hardness').value,pencilTip:$('pencil-tip').value,nib:$('nib').value,wet:Number($('wet').value),pigment:Number($('pigment').value),waterPaint:$('water-paint').value};
 }
 const onDrawingSurface=event=>event.target?.nodeType&&stage.contains(event.target)&&!event.target.closest?.('.view-tools,.gradient-actions');
 function blockDrawingDefault(event){if(onDrawingSurface(event))event.preventDefault();}
 for(const type of ['contextmenu','selectstart','dragstart','touchstart','touchmove','gesturestart','gesturechange','gestureend']){
  stage.addEventListener(type,blockDrawingDefault,{passive:false});
 }
 function capture(id){
  // The window listeners are the fallback if capture is unsupported or temporarily lost.
  try{if(!stage.hasPointerCapture?.(id))stage.setPointerCapture?.(id);}catch{}
 }
 function release(id){
  try{if(stage.hasPointerCapture?.(id))stage.releasePointerCapture?.(id);}catch{}
 }
 const pickKey='kami-sketch-eyedropper';
 let holdTimer;
 const pickIDs=['pick-source','pick-paper','pick-area','pick-hold','pick-delay'];
 try{
  const saved=JSON.parse(localStorage.getItem(pickKey)||'{}');
  for(const id of pickIDs){
   const input=$(id),value=saved[id];
   if(input.type==='checkbox'&&typeof value==='boolean')input.checked=value;
   else if(value!=null)input.value=value;
  }
 }catch{}
 for(const id of pickIDs)$(id).onchange=()=>{
  try{localStorage.setItem(pickKey,JSON.stringify(Object.fromEntries(pickIDs.map(key=>[key,$(key).type==='checkbox'?$(key).checked:$(key).value]))));}catch{}
 };
 $('pick-settings').onclick=()=>{if(!drawing.stroke)$('pick-dialog').showModal();};
 function endPickPreview(){
  clearTimeout(holdTimer);$('pick-preview').hidden=true;
 }
 function samplePick(event){
  const point=toPaper(event),preview=$('pick-preview');
  if(!inside(point)){preview.hidden=true;return null;}
  const x=Math.floor(point.x),y=Math.floor(point.y),radius=4;
  const left=Math.max(0,x-radius),top=Math.max(0,y-radius),right=Math.min(drawing.width,x+radius+1),bottom=Math.min(drawing.height,y+radius+1);
  const canvas=$('pick-magnifier'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.resetTransform();ctx.clearRect(0,0,9,9);ctx.translate(radius-x,radius-y);
  const paper=$('pick-paper').checked, layer=drawing.layers[drawing.active];
  if($('pick-source').value==='visible')drawing.compose(ctx,{x:left,y:top,r:right,b:bottom},paper);
  else{
   if(paper)ctx.drawImage(drawing.paperCanvas,left,top,right-left,bottom-top,left,top,right-left,bottom-top);
   if(layer.parts) drawing.compose(ctx,{x:left,y:top,r:right,b:bottom},paper,drawing.compositionLayers([layer]));
   else if(layer.image)ctx.drawImage(layer.image,left,top,right-left,bottom-top,left,top,right-left,bottom-top);
  }
  ctx.resetTransform();
  const n=Number($('pick-area').value)||1,offset=(9-n)/2,data=ctx.getImageData(offset,offset,n,n).data;
  let opacity=0,red=0,green=0,blue=0;
  for(let i=0;i<data.length;i+=4){const a=data[i+3];opacity+=a;red+=data[i]*a;green+=data[i+1]*a;blue+=data[i+2]*a;}
  const swatch=opacity?'#'+[red,green,blue].map(c=>Math.round(c/opacity).toString(16).padStart(2,'0')).join(''):null;
  const rect=stage.getBoundingClientRect();
  preview.style.left=S.clamp(event.clientX-rect.left-45,0,Math.max(0,rect.width-92))+'px';
  preview.style.top=S.clamp(event.clientY-rect.top-118,0,Math.max(0,rect.height-110))+'px';
  $('pick-preview-hex').value=swatch?.toUpperCase()??'透明';
  $('pick-preview-hex').style.borderBottom=swatch?'3px solid '+swatch:'';
  preview.hidden=false;return swatch;
 }
 let selecting=false,clipboard=null,selectionMove=null;
 const outline=$('selection-outline');
 function redrawSelection(){
  if(outline.width!==drawing.width)outline.width=drawing.width;
  if(outline.height!==drawing.height)outline.height=drawing.height;
  Selection.outline(outline,drawing.selection);
  $('select-move').disabled=!drawing.selection;
 }
 function previewSelection(points,kind){
  const ctx=outline.getContext('2d');
  ctx.clearRect(0,0,outline.width,outline.height);
  const a=points[0],b=points.at(-1);
  ctx.beginPath();
  if(kind==='rectangle')ctx.rect(a.x,a.y,b.x-a.x,b.y-a.y);
  if(kind==='ellipse'&&a.x!==b.x&&a.y!==b.y)ctx.ellipse((a.x+b.x)/2,(a.y+b.y)/2,Math.abs(a.x-b.x)/2,Math.abs(a.y-b.y)/2,0,0,Math.PI*2);
  if(kind==='lasso'){ctx.moveTo(a.x,a.y);for(const p of points)ctx.lineTo(p.x,p.y);ctx.closePath();}
  const unit=Math.max(1,drawing.width/frame.w/camera.zoom);
  ctx.lineWidth=unit;ctx.setLineDash([5*unit,5*unit]);ctx.strokeStyle='#fff';ctx.stroke();
  ctx.lineDashOffset=5*unit;ctx.strokeStyle='#201b18';ctx.stroke();ctx.setLineDash([]);ctx.lineDashOffset=0;
 }
 function selectionEdit(action){
  if(!layerAction(action))return;
  redrawSelection();
 }
 function setSelection(mask){
  drawing.select(mask);redrawSelection();historyUI();
 }
 function cancelSelectionGesture(){
  if(cursor?.selection)redrawSelection();
 }
 function setSelecting(active){
  cancelSelectionMove();
  if(selecting===active)return;
  if(cursor?.selection)resetInput(false);
  selecting=active;
  $('selection-tools').hidden=!active;
  $('selection-toggle').setAttribute('aria-pressed',String(active));
  $('selection-check').hidden=!active;
  toolUI();
 }
 $('selection-toggle').onclick=()=>{
  if(drawing.stroke||busy)return;
  setSelecting(!selecting);
 };
 $('select-move').onclick=()=>{
  if(!drawing.selection||drawing.stroke||busy)return;
  const layer=drawing.layers[drawing.active];
  if(layer.parts||layer.alphaLock||!layer.visible||!layer.image){
   status('描画のある表示中のレイヤーを選び、透明度ロックを解除してください。');return;
  }
  discardGradientPaint();setSelecting(false);dryMedia();
  if(pan)$('pan').click();
  picking=false;$('pick').setAttribute('aria-pressed','false');
  const {width,height,selection}=drawing;
  const border=S.canvas(width,height);
  border.getContext('2d').drawImage(outline,0,0);
  selectionMove={
   x:0,y:0,frame:0,border,
   background:Selection.maskImage(layer.image,selection,true),
   foreground:Selection.maskImage(layer.image,selection),
   image:S.layerCanvas(width,height)
  };
  $('selection-move-actions').hidden=false;$('selection-move-apply').disabled=true;
  status('キャンバスをドラッグして移動し、適用を押してください。');
 };
 function cancelSelectionMove(){
  if(!selectionMove)return;
  cancelAnimationFrame(selectionMove.frame);
  selectionMove=null;
  if(cursor?.moveSelection)cursor=null;
  $('selection-move-actions').hidden=true;
  drawing.paint();redrawSelection();
 }
 function previewSelectionMove(point){
  const edit=selectionMove,{start,x,y}=cursor.moveSelection;
  edit.x=x+Math.round(point.x-start.x);edit.y=y+Math.round(point.y-start.y);
  $('selection-move-apply').disabled=!edit.x&&!edit.y;
  if(edit.frame)return;
  edit.frame=requestAnimationFrame(()=>{
   edit.frame=0;
   const {width,height}=drawing,ctx=edit.image.getContext('2d');
   ctx.clearRect(0,0,width,height);
   ctx.drawImage(edit.background,0,0);ctx.drawImage(edit.foreground,edit.x,edit.y);
   const layers=drawing.layers.map((layer,index)=>index===drawing.active?{...layer,image:edit.image}:layer);
   drawing.compose(drawing.art.getContext('2d'),{x:0,y:0,r:width,b:height},drawing.showPaper,drawing.compositionLayers(layers));
   const border=outline.getContext('2d');
   border.clearRect(0,0,width,height);border.drawImage(edit.border,edit.x,edit.y);
  });
 }
 $('selection-move-cancel').onclick=()=>{cancelSelectionMove();status('移動をキャンセルしました。');};
 $('selection-move-apply').onclick=()=>{
  if(!selectionMove||cursor?.moveSelection)return;
  const {x,y}=selectionMove;
  if(!x&&!y)return;
  if(layerAction(()=>drawing.transformSelection({x:0,y:0},{x,y,scale:1,angle:0},false))){
   redrawSelection();status('選択した絵を移動しました。');
  }
 };
 $('selection-kind').onchange=()=>{
  const colorMode=['flood','range'].includes($('selection-kind').value);
  $('selection-reference-row').hidden=$('selection-tolerance-row').hidden=!colorMode;
 };
 $('selection-tolerance').oninput=()=>{$('selection-tolerance-value').value=$('selection-tolerance').value+'%';};
 function finishSelection(point){
  const {kind,points}=cursor.selection;
  points.push(point);
  let mask;
  dryMedia();
  if(kind==='flood'||kind==='range'){
   if(!inside(points[0])){redrawSelection();return;}
   const visible=$('selection-reference').value==='visible';
   const temporary=visible?drawing.output(false):null;
   const layer=drawing.layers[drawing.active];
   if(!visible&&layer.parts)throw Error('構成レイヤーを選ぶか、表示中の全レイヤーを参照してください。');
   mask=Selection.byColor(temporary??layer.image,drawing.width,drawing.height,points[0].x,points[0].y,Number($('selection-tolerance').value),kind==='flood');
   if(temporary)temporary.width=0;
  }else mask=Selection.shape(drawing.width,drawing.height,kind,points);
  setSelection(Selection.combine(drawing.selection,mask,$('selection-mode').value));
 }
 const radius=()=>S.clamp(Math.round(Number($('select-radius').value))||1,1,100);
 function withSelection(action){
  if(!drawing.selection){status('先に範囲を選択してください。');return;}
  if(busy||drawing.stroke)return;
  dryMedia();
  try{action(drawing.selection);}catch(error){taskError(error);}
 }
 $('select-all').onclick=()=>{dryMedia();setSelection(Selection.all(drawing.width,drawing.height));};
 $('select-none').onclick=()=>{dryMedia();setSelection(null);};
 $('select-invert').onclick=()=>withSelection(mask=>setSelection(Selection.maskImage(Selection.all(drawing.width,drawing.height),mask,true)));
 $('select-grow').onclick=()=>withSelection(mask=>setSelection(Selection.resize(mask,radius(),false)));
 $('select-shrink').onclick=()=>withSelection(mask=>setSelection(Selection.resize(mask,radius(),true)));
 $('select-feather').onclick=()=>withSelection(async mask=>{
  const result=S.canvas(drawing.width,drawing.height);busy=true;
  try{await LayerColor.gaussian(mask,result,radius(),()=>drawing.selection===mask);if(drawing.selection===mask)setSelection(result);}
  catch(error){taskError(error);}finally{busy=false;}
 });
 $('select-clear').onclick=()=>withSelection(()=>selectionEdit(()=>drawing.editSelected('clear',color)));
 $('select-fill').onclick=()=>withSelection(()=>selectionEdit(()=>drawing.editSelected('fill',color)));
 function copySelection(mask){
  const layer=drawing.layers[drawing.active];
  if(layer.parts||!layer.image)throw Error('描画内容のあるレイヤーを選んでください。');
  return Selection.maskImage(layer.image,mask);
 }
 $('select-copy').onclick=()=>withSelection(mask=>{clipboard=copySelection(mask);status('選択範囲をコピーしました。');});
 $('select-cut').onclick=()=>withSelection(mask=>{const image=copySelection(mask);selectionEdit(()=>{drawing.editSelected('clear',color);clipboard=image;});});
 $('select-paste').onclick=()=>{
  if(!clipboard){status('先にコピーまたは切り取りをしてください。');return;}
  if(clipboard.width!==drawing.width||clipboard.height!==drawing.height){status('用紙サイズが異なるため、この作品には貼り付けられません。');return;}
  const image=S.canvas(drawing.width,drawing.height);image.getContext('2d').drawImage(clipboard,0,0);
  selectionEdit(()=>drawing.pasteSelection(image));
 };
 for(const [id,cut] of [['select-duplicate',false],['select-extract',true]])$(id).onclick=()=>
  withSelection(mask=>selectionEdit(()=>drawing.pasteSelection(copySelection(mask),cut)));
 function resetInput(commit){
  const ids=[...pointers.keys()];
  endPickPreview();cancelSelectionGesture();pointers.clear();cursor=null;gesture=null;
  for(const id of ids)release(id);
  if(drawing.stroke)stopStroke(commit);
  else if(dirty)changed();
 }
 stage.addEventListener('pointerdown',event=>{
  if(booting||busy||!onDrawingSurface(event))return;
  const {pointerType:type,pointerId:id}=event;
  const pen=type==='pen',touch=type==='touch';
  if(event.button!==0&&!(pen&&(event.buttons&1)))return;
  if(touch&&(cursor?.type==='pen'||performance.now()-penSeen<palmDelay)){
   event.preventDefault();return;
  }
  if(pen)penSeen=performance.now();
  if(pointers.has(id))return;
  if(pen&&[...pointers.values()].some(pointer=>pointer.type==='touch'))resetInput(false);
  if(pointers.size&&(!touch||[...pointers.values()].some(pointer=>pointer.type!=='touch')))return;
  event.preventDefault();
  if(pointers.size===2){
   if(gesture)gesture.tapStart=null;
   return;
  }
  pointers.set(id,{...coordinates(event),originX:event.clientX,originY:event.clientY,
   downAt:event.timeStamp,type,moved:false});
  capture(id);
  if(pointers.size===2){
   const [a,b]=pointers.values();
   const tapStart=!gesture&&!a.moved&&b.downAt-a.downAt<=tapDuration?a.downAt:null;
   stopStroke(false);endPickPreview();cancelSelectionGesture();cursor=null;gesture={start:pair(),camera:{...camera},tapStart};
   return;
  }
  const point=toPaper(event);
  if(picking&&inside(point)){
   cursor={id,type,pick:true};samplePick(event);return;
  }
  if(selectionMove&&!pan){
   if(inside(point)){
    const {x,y}=selectionMove;cursor={id,type,moveSelection:{start:point,x,y}};
   }
   return;
  }
  if(gradientPaint&&!pan&&inside(point)){cursor={id,type,gradientStart:point};return;}
  if(selecting&&!pan&&inside(point)){
   cursor={id,type,selection:{kind:$('selection-kind').value,points:[point]}};
   return;
  }
  if(pan||touch&&!$('touch-draw').checked){
   cursor={id,type,pan:true,point:coordinates(event),camera:{...camera}};
  }else if(inside(point)){
   const activeLayer=drawing.layers[drawing.active];
   if(activeLayer.parts){status('描画するにはレイヤーメニューから「結合を解除」を選びます。');return;}
   if(tool==='eraser'&&activeLayer.alphaLock){status('透明度ロック中は消しゴムを使えません。');return;}
   if(!activeLayer.visible){
    status('非表示のレイヤーです。表示に切り替えると描けます。');return;
   }
   if($('pick-hold').checked){
    cursor={id,type,pending:true,startEvent:event,point,settings:brushSettings()};
    holdTimer=setTimeout(()=>{
     if(cursor?.id!==id||!cursor.pending||pointers.size!==1)return;
     cursor.pending=false;cursor.pick=true;samplePick(event);
    },S.clamp(Number($('pick-delay').value)||500,250,1500));
   }else startBrush(id,type,point,brushSettings());
  }
 });
 function startBrush(id,type,point,settings){
  try{drawing.begin(settings,point);}
  catch(error){cursor=null;taskError(error);return;}
  if(!drawing.stroke){cursor=null;return;}
  clearTimeout(saveTimer);lastInput=performance.now();
  cursor={id,type,stabilize:$('stabilize').checked,filtered:point,pressure:point.p,lastSample:point};
  historyUI();scheduleWet();
 }

 function sameSample(a,b){
  return a.time===b.time&&a.x===b.x&&a.y===b.y&&a.p===b.p&&a.tx===b.tx&&a.ty===b.ty;
 }
 function finishPointer(event,cancelled=false){
  const pointer=pointers.get(event.pointerId);
  if(!pointer)return;
  // A button change on the barrel is not the end of tip contact.
  if(!cancelled&&pointer.type==='pen'&&((event.buttons&1)||event.button>0&&event.pressure>0))return;
  pointers.delete(event.pointerId);release(event.pointerId);
  if(gesture?.tapStart!=null&&
     (cancelled||!withinTap(pointer,event)||event.timeStamp-gesture.tapStart>tapDuration))gesture.tapStart=null;
  if(cursor?.id===event.pointerId){
   if(pointer.type==='pen')penSeen=performance.now();
   if(cursor.pick){
    const swatch=cancelled?null:samplePick(event);
    if(swatch)chooseColor(swatch);
    picking=false;$('pick').setAttribute('aria-pressed','false');
   }
   if(cursor.pending&&!cancelled)startBrush(cursor.id,cursor.type,cursor.point,cursor.settings);
   endPickPreview();
   if(cursor.moveSelection)previewSelectionMove(cancelled?cursor.moveSelection.start:toPaper(event));
   if(cursor.gradientStart&&!cancelled)previewGradient(cursor.gradientStart,toPaper(event));
   if(cursor.selection){
    try{if(cancelled)redrawSelection();else finishSelection(toPaper(event));}
    catch(error){redrawSelection();taskError(error);}
   }
   if(!cancelled&&drawing.stroke){
    const point=toPaper(event),last=drawing.stroke.input;
    if(last&&Math.hypot(last.x-point.x,last.y-point.y)>.5){
     point.p=cursor.pressure;drawing.append(point);
    }
   }
   cursor=null;
   // Keep visible pen and mouse ink if the browser ends their contact prematurely.
   stopStroke(!cancelled||pointer.type!=='touch');
   if(dirty)changed();
  }
  if(!pointers.size){
   const tapped=gesture?.tapStart!=null;
   gesture=null;
   if(tapped)history(true);
  }
 }
 window.addEventListener('pointermove',event=>{
  const pointer=pointers.get(event.pointerId);
  if(pointer?.type==='pen'||event.pointerType==='pen'&&onDrawingSurface(event))penSeen=performance.now();
  if(!pointer)return;
  if(event.buttons===0&&pointer.type==='mouse'){
   finishPointer(event,true);return;
  }
  if(pointer.type==='pen'&&event.buttons===0&&event.pressure===0){
   pointer.hoverSince??=event.timeStamp;
   if(event.timeStamp-pointer.hoverSince>80)finishPointer(event,true);
   return;
  }
  pointer.hoverSince=null;
  pointer.x=event.clientX;pointer.y=event.clientY;
  pointer.moved||=!withinTap(pointer,event);
  if(gesture?.tapStart!=null){
   if(pointer.moved||event.timeStamp-gesture.tapStart>tapDuration)gesture.tapStart=null;
   else return;
  }
  if(gesture&&pointers.size===2){
   const p=pair(),g=gesture.start,r=stage.getBoundingClientRect(),z=S.clamp(gesture.camera.zoom*p.d/g.d,.2,12);
   const turn=p.a-g.a,rx=g.x-r.left-r.width/2-gesture.camera.x,ry=g.y-r.top-r.height/2-gesture.camera.y;
   const c=Math.cos(turn),s=Math.sin(turn),ratio=z/gesture.camera.zoom;
   camera={x:p.x-r.left-r.width/2-(rx*c-ry*s)*ratio,y:p.y-r.top-r.height/2-(rx*s+ry*c)*ratio,zoom:z,angle:gesture.camera.angle+turn};
   view();return;
  }
  if(cursor?.id!==event.pointerId)return;
  if(cursor.pan){
   camera.x=cursor.camera.x+event.clientX-cursor.point.x;camera.y=cursor.camera.y+event.clientY-cursor.point.y;view();return;
  }
  if(cursor.pick){samplePick(event);return;}
  if(cursor.pending){
   if(Math.hypot(event.clientX-cursor.startEvent.clientX,event.clientY-cursor.startEvent.clientY)<4)return;
   clearTimeout(holdTimer);
   startBrush(cursor.id,cursor.type,cursor.point,cursor.settings);
   if(!cursor)return;
  }
  if(cursor.moveSelection){previewSelectionMove(toPaper(event));return;}
  if(cursor.gradientStart){previewGradient(cursor.gradientStart,toPaper(event));return;}
  if(cursor.selection){
   const {kind,points}=cursor.selection,point=toPaper(event);
   if(kind==='lasso')points.push(point);
   if(['rectangle','ellipse','lasso'].includes(kind))previewSelection(kind==='lasso'?points:[points[0],point],kind);
   return;
  }
  lastInput=performance.now();
  const coalesced=event.getCoalescedEvents?.()||[];
  let dirtyRect;
  // Some browsers omit the dispatched endpoint from coalesced samples.
  for(const sample of [...coalesced,event]){
   const point=toPaper(sample),last=cursor.lastSample;
   if(point.time<last.time||sameSample(point,last))continue;
   cursor.lastSample=point;cursor.pressure=point.p;
   dirtyRect=S.mergeBounds(dirtyRect,drawing.append(stabilizePoint(point),false));
  }
  if(dirtyRect)drawing.paint(dirtyRect);
  drawing.wetField?.render(7);
 },true);
 window.addEventListener('pointerup',event=>finishPointer(event),true);
 window.addEventListener('pointercancel',event=>finishPointer(event,true),true);
 stage.addEventListener('lostpointercapture',event=>{
  if(pointers.has(event.pointerId))capture(event.pointerId);
 });
 window.addEventListener('blur',()=>resetInput(true));
 window.addEventListener('pagehide',()=>{resetInput(true);save();});
 function zoom(factor){camera.zoom=S.clamp(camera.zoom*factor,.2,12);view();}
 stage.addEventListener('wheel',event=>{
  if(onDrawingSurface(event)){event.preventDefault();if(!drawing.stroke)zoom(Math.exp(-event.deltaY*.002));}
 },{passive:false});
 window.addEventListener('resize',view);
 $('minus').onclick=()=>zoom(.8);$('plus').onclick=()=>zoom(1.25);$('fit').onclick=fit;
 $('mirror-view').onclick=()=>{if(drawing.stroke)return;viewMirrored=!viewMirrored;$('mirror-view').setAttribute('aria-pressed',String(viewMirrored));view();};
 $('turn').onclick=()=>{camera.angle+=Math.PI/12;view();};
 $('pan').onclick=()=>{pan=!pan;$('pan').setAttribute('aria-pressed',String(pan));};
 function history(reverse){
  if(drawing.stroke||busy||gradientPaint||transformDialog.open||colorAdjustDialog.open)return;
  if(selectionMove){cancelSelectionMove();return;}
  if(layerMenu.open)layerMenu.close();
  if(drawing.history(reverse)){changed();historyUI();layersUI();redrawSelection();}
 }
 $('undo').onclick=$('layer-undo').onclick=()=>history(true);
 $('redo').onclick=$('layer-redo').onclick=()=>history(false);
 window.addEventListener('keydown',event=>{
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='z'&&!/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)){
   event.preventDefault();history(!event.shiftKey);
  }
 });
 for(const b of $('brushes').children)b.onclick=()=>{
  discardGradientPaint();setSelecting(false);tool=b.dataset.brush;$('size').value=toolSizes[tool];toolUI();changed();
 };
 for(const button of $('simple-opacity').children)button.onclick=()=>{
  simpleOpacity=Number(button.dataset.simpleOpacity);toolUI();changed();
 };
 $('color').onclick=()=>openColor();
 $('active-palette').onchange=event=>switchPalette(event.target.value);
 $('palette-set').onchange=event=>switchPalette(event.target.value);
 $('edit-palette').onclick=()=>{
  if(booting||busy||drawing.stroke)return;
  selectedSlot=activePalette().colors.findIndex(value=>sameColor(value,color));
  editPaletteUI();paletteStatus('');$('palette-dialog').showModal();
 };
 $('add-color').onclick=()=>{
  if(booting||busy||drawing.stroke)return;
  const {colors}=activePalette();
  if(!colors.some(value=>sameColor(value,color))){colors.push(color);paletteChanged();}
 };
 $('palette-new').onclick=()=>{
  if(busy)return;
  switchPalette(addPalette('新しいパレット').id);
  $('palette-name').focus();$('palette-name').select();
 };
 $('palette-clone').onclick=()=>{
  if(busy)return;
  const {name,colors}=activePalette();
  switchPalette(addPalette(name+' のコピー',colors).id);
 };
 $('palette-rename').onsubmit=event=>{
  event.preventDefault();
  if(busy)return;
  const name=$('palette-name').value.trim();
  if(!name){paletteStatus('セット名を入力してください。');$('palette-name').focus();return;}
  activePalette().name=name;paletteStatus('');paletteChanged();
 };
 $('palette-delete').onclick=()=>{
  if(busy)return;
  const set=activePalette();
  if(!confirm('「'+set.name+'」を削除しますか？'))return;
  const index=paletteLibrary.sets.indexOf(set);
  paletteLibrary.sets.splice(index,1);
  const next=paletteLibrary.sets[Math.min(index,paletteLibrary.sets.length-1)]??addPalette('パレット');
  switchPalette(next.id);
 };
 $('palette-color-add').onclick=()=>openColor(activePalette().colors.length);
 $('palette-color-edit').onclick=()=>{if(selectedSlot>=0)openColor(selectedSlot);};
 $('palette-color-left').onclick=()=>movePaletteColor(-1);
 $('palette-color-right').onclick=()=>movePaletteColor(1);
 $('palette-color-delete').onclick=()=>{
  if(busy||selectedSlot<0)return;
  activePalette().colors.splice(selectedSlot,1);paletteChanged();
  $('palette-edit-swatches').children[selectedSlot]?.focus({preventScroll:true});
 };
 const paletteFormat='kami-sketch-palettes';
 function exportPalettes(sets){
  const data={format:paletteFormat,version:1,sets:sets.map(({name,colors})=>({name,colors}))};
  download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'紙と画材.palette.json');
 }
 $('palette-export').onclick=()=>exportPalettes([activePalette()]);
 $('palette-export-all').onclick=()=>exportPalettes(paletteLibrary.sets);
 onFile('palette-import',async file=>{
  if(file.size>4*1024*1024)throw Error('パレットJSONは4 MiB以下にしてください。');
  const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  if(data?.format!==paletteFormat||data.version!==1||!Array.isArray(data.sets)||!data.sets.length||
    data.sets.some(set=>typeof set?.name!=='string'||!set.name.trim()||!Array.isArray(set.colors)||
      set.colors.some(value=>typeof value!=='string'||!hex.test(value)))){
   throw Error('紙と画材で書き出したパレットJSONを選んでください。');
  }
  for(const {name,colors} of data.sets)addPalette(name.trim(),colors);
  paletteLibrary.activeId=paletteLibrary.sets.at(-data.sets.length).id;selectedSlot=-1;
  paletteChanged();paletteStatus(data.sets.length+'件のセットを追加しました。');
 });
 $('pick').onclick=()=>{cancelSelectionMove();picking=!checked($('pick'));$('pick').setAttribute('aria-pressed',String(picking));};
 for(const key of ['in','out'])$('taper-'+key).oninput=event=>{
  const settings=penTapers[tool]??={in:0,out:0};settings[key]=Number(event.target.value);toolUI();changed();
 };
 for(const key of ['opacity','hardness','pencil-tip','nib','wet','pigment','water-paint','pencil-pressure','touch-draw','stabilize','marker-mix','water-mix'])$(key).oninput=()=>{toolUI();changed();};
 $('rub-strength').oninput=$('rub-quick').oninput=event=>{
  if(!isRubTool(tool))return;
  rubStrength[tool]=Number(event.target.value);toolUI();changed();
 };
 function setToolSize(value){
  toolSizes[tool]=Number(value);$('size').value=value;toolUI();changed();
 }
 $('size').oninput=()=>setToolSize($('size').value);
 $('ink-nib').onchange=()=>{if(tool==='ink'&&$('ink-nib').value!=='custom')setToolSize($('ink-nib').value);};
 for(const [button,id] of [['files','file-dialog'],['export','export-dialog'],['paper-settings','paper-dialog'],['layers','layer-dialog'],['brush-settings','brush-dialog']]){
  $(button).onclick=()=>{if(!busy&&!booting){
   $(id).querySelector('.dialog-status').textContent='';$(id).showModal();
   if(id==='layer-dialog')layersUI({reveal:true});
  }};
 }
 for(const x of document.querySelectorAll('[data-close]'))x.onclick=()=>x.closest('dialog').close();
 for(const [id,p] of Object.entries(S.papers))$('paper-preset').add(new Option(p[0],id));
 $('paper-preset').onchange=()=>applyPaper(S.paperPreset($('paper-preset').value));
 for(const key of controls.slice(1))$(key).onchange=()=>applyPaper({preset:$('paper-preset').value,color:$('paper-color').value,
  grain:Number($('grain').value),size:Number($('grain-size').value),impact:Number($('grain-impact').value)});
 $('texture-clear').onclick=()=>{texture=null;applyPaper(drawing.paper.settings);};
 $('transparent-preview').onchange=event=>{
  const checked=event.target.checked;
  drawing.previewPaper(!checked);sheet.classList.toggle('transparency-preview',checked);
 };
 function layerAction(action,reveal=false){
  if(drawing.stroke||busy)return false;
  try{
   cancelSelectionMove();dryMedia();action();drawing.paint();layersUI({reveal});historyUI();changed();return true;
  }catch(error){taskError(error);return false;}
 }
 function updateLayerMenu(){
  const layer=drawing.layers[menuIndex],lower=drawing.layers[menuIndex-1];
  $('layer-menu-title').textContent=layer.name;
  $('layer-clipped').checked=layer.clipped;
  $('layer-clipped').disabled=!!layer.parts||menuIndex===0&&!layer.clipped;
  $('layer-alpha-lock').checked=layer.alphaLock;
  $('layer-alpha-lock').disabled=!!layer.parts;
  const rasterCount=drawing.layerRasters(layer).length;
  const rasterFull=!drawing.canAllocateRaster(rasterCount);
  $('layer-duplicate').disabled=rasterFull;
  $('layer-raster-limit').hidden=!rasterFull;
  $('layer-transform').disabled=!layer.image;
  $('layer-clear').disabled=!rasterCount;
  $('layer-color').disabled=!rasterCount;
  $('layer-filter').disabled=!rasterCount;
  $('layer-unmerge').hidden=$('layer-group-note').hidden=!layer.parts;
  showLayerParts(layer.parts);
  $('layer-merge').disabled=!lower?.visible||!layer.visible;
  $('layer-remove').disabled=drawing.layers.length<2;
 }
 $('layer-clipped').onchange=()=>{
  layerAction(()=>drawing.patchLayer(menuIndex,{clipped:$('layer-clipped').checked}));updateLayerMenu();
 };
 $('layer-alpha-lock').onchange=()=>{
  layerAction(()=>drawing.patchLayer(menuIndex,{alphaLock:$('layer-alpha-lock').checked}));updateLayerMenu();
 };
 $('layer-add').onclick=()=>layerAction(()=>drawing.addLayer('レイヤー '+(drawing.layers.length+1)),true);
 $('layer-opacity').oninput=()=>{
  const active=drawing.layers[drawing.active];
  startingOpacity??=active.opacity;
  active.opacity=Number($('layer-opacity').value)/100;drawing.paint();
 };
 $('layer-opacity').onchange=()=>{
  const active=drawing.layers[drawing.active],opacity=Number($('layer-opacity').value)/100;
  if(startingOpacity!==null)active.opacity=startingOpacity;
  startingOpacity=null;
  layerAction(()=>drawing.patchLayer(drawing.active,{opacity}));
 };
 $('layer-blend').onchange=()=>{
  const blend=$('layer-blend').value;
  if(Object.hasOwn(S.blends,blend))layerAction(()=>drawing.patchLayer(drawing.active,{blend}));
 };
 $('layer-up').onclick=()=>layerAction(()=>drawing.moveLayer(drawing.active,drawing.active+1),true);
 $('layer-down').onclick=()=>layerAction(()=>drawing.moveLayer(drawing.active,drawing.active-1),true);
 $('layer-duplicate').onclick=()=>{if(layerAction(()=>drawing.duplicateLayer(menuIndex),true))layerMenu.close();};
 $('layer-unmerge').onclick=()=>{if(layerAction(()=>drawing.unmergeLayer(menuIndex),true))layerMenu.close();};
 $('layer-clear').onclick=()=>{if(layerAction(()=>drawing.clearLayer(menuIndex)))layerMenu.close();};
 $('layer-merge').onclick=()=>{
  if(busy||drawing.stroke)return;
  if(drawing.freezeWet())changed();
  if(layerAction(()=>drawing.mergeLayer(menuIndex)))layerMenu.close();
 };
 $('layer-remove').onclick=()=>{
  if(!confirm('このレイヤーを削除しますか？'))return;
  if(layerAction(()=>drawing.removeLayer(menuIndex)))layerMenu.close();
 };
 const transformForm=$('transform-form');
 function transformValues(){
  return {x:$('transform-x').valueAsNumber,y:$('transform-y').valueAsNumber,
   scale:$('transform-scale').valueAsNumber/100,scaleY:$('transform-aspect').checked?$('transform-scale').valueAsNumber/100:$('transform-height').valueAsNumber/100,angle:$('transform-angle').valueAsNumber,
   flipX:$('transform-flip-x').checked,flipY:$('transform-flip-y').checked};
 }
 function showTransform(){
  if(!transformSample||!transformForm.checkValidity())return;
  const preview=$('transform-preview'),ctx=preview.getContext('2d'),{image,scale,left,top}=transformSample;
  ctx.clearRect(0,0,preview.width,preview.height);
  ctx.save();ctx.beginPath();ctx.rect(left,top,image.width,image.height);ctx.clip();ctx.translate(left,top);
  const values=transformValues();
  S.drawTransform(ctx,image,{x:transformOrigin.x*scale,y:transformOrigin.y*scale},
   {...values,x:values.x*scale,y:values.y*scale});
  ctx.restore();
 }
 function resetTransform(){
  for(const axis of ['x','y'])$('transform-'+axis).value=0;
  $('transform-scale').value=$('transform-height').value=100;$('transform-angle').value=0;
  $('transform-aspect').checked=true;$('transform-height-row').hidden=true;
  $('transform-flip-x').checked=$('transform-flip-y').checked=false;
 }
 function setTransformSource(){
  const target=$('transform-target').value,whole=target==='canvas',selection=target==='selected'||target==='frame';
  const layer=drawing.layers[menuIndex],mask=drawing.selection;
  const image=whole?drawing.art:target==='frame'?mask:target==='selected'&&mask?Selection.maskImage(layer.image,mask):layer.image;
  if(!image)return;
  $('transform-aspect-row').hidden=!selection;
  if(!selection){$('transform-aspect').checked=true;$('transform-height-row').hidden=true;}
  transformOrigin=whole?{x:drawing.width/2,y:drawing.height/2}:S.contentCenter(selection?mask:image);
  const scale=Math.min(preview.width/image.width,preview.height/image.height);
  const sample=S.canvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
  if(whole){
   const ctx=sample.getContext('2d');
   const original=drawing.output(false);
   ctx.drawImage(original,0,0,sample.width,sample.height);
   original.width=0;
  }else sample.getContext('2d').drawImage(image,0,0,sample.width,sample.height);
  if(target==='selected')image.width=0;
  transformSample={image:sample,scale,left:(preview.width-sample.width)/2,top:(preview.height-sample.height)/2};
  $('transform-note').textContent=(whole?'用紙の中央が基準です。':'描画範囲の中央が基準です。')+' 用紙サイズはそのままで、外にはみ出す部分は切り取られます。';
  showTransform();
 }
 function openTransform(target){
  if(drawing.stroke||busy)return;
  dryMedia();
  $('transform-target').options[0].disabled=!drawing.layers[menuIndex].image;
  $('transform-target').options[2].disabled=!drawing.selection||!drawing.layers[menuIndex].image||drawing.layers[menuIndex].alphaLock;
  $('transform-target').options[3].disabled=!drawing.selection;
  $('transform-target').value=target;
  for(const [axis,max] of [['x',drawing.width],['y',drawing.height]]){
   const field=$('transform-'+axis);field.min=-max;field.max=max;
  }
  resetTransform();if(layerMenu.open)layerMenu.close();
  transformDialog.showModal();setTransformSource();
 }
 $('layer-transform').onclick=()=>openTransform(drawing.selection&&!drawing.layers[menuIndex].alphaLock?'selected':'layer');
 $('edit-canvas').onclick=()=>{menuIndex=drawing.active;openTransform('canvas');};
 $('transform-target').onchange=setTransformSource;
 $('select-transform').onclick=()=>withSelection(()=>{
  menuIndex=drawing.active;
  const layer=drawing.layers[menuIndex];
  openTransform(layer.image&&!layer.parts&&!layer.alphaLock?'selected':'frame');
 });
 $('transform-aspect').onchange=()=>{
  $('transform-height-row').hidden=$('transform-aspect').checked;
  if(!$('transform-aspect').checked)$('transform-height').value=$('transform-scale').value;
  showTransform();
 };
 $('transform-reset').onclick=()=>{resetTransform();showTransform();};
 for(const [id,angle] of [['rotate-left',-90],['rotate-right',90]])$(id).onclick=()=>{
  const current=Number($('transform-angle').value)||0;
  $('transform-angle').value=(current+angle)%360;showTransform();
 };
 transformForm.oninput=showTransform;
 transformDialog.addEventListener('close',()=>{transformSample=null;transformOrigin=null;});
 transformForm.onsubmit=event=>{
  event.preventDefault();
  const values=transformValues();
  const changed=values.x||values.y||values.scale!==1||values.scaleY!==1||values.angle%360||values.flipX||values.flipY;
  const target=$('transform-target').value;
  if(!changed){transformDialog.close();return;}
  if(layerAction(()=>{
   if(target==='canvas')drawing.transformCanvas(transformOrigin,values);
   else if(target==='layer')drawing.transformLayer(menuIndex,transformOrigin,values);
   else drawing.transformSelection(transformOrigin,values,target==='frame');
  })){redrawSelection();transformDialog.close();}
 };
 const adjustmentForm=$('layer-color-form'), adjustmentFields=new Map();
 const adjustmentPreview=$('layer-color-preview'), adjustmentStatus=colorAdjustDialog.querySelector('.dialog-status');
 let adjustment=null;
 for(const [name,label,unit,max] of LayerColor.controls){
  const row=document.createElement('label'),title=document.createElement('span');
  title.textContent=label;
  const input=document.createElement('input'), output=document.createElement('output');
  input.id='adjust-'+name;input.type='range';input.min=-max;input.max=max;input.value=0;
  input.setAttribute('aria-label',label);output.htmlFor=input.id;
  row.append(title,input,output);$('layer-color-controls').append(row);
  adjustmentFields.set(name,{input,output,unit});
 }
 const filterKind=$('filter-kind');
 const gradientDefaults=[
  ['セピア',['#332418','#a5764f','#fff0d2']],['チョコミント',['#3a241d','#62b6a2','#e8fff1']],
  ['淡い紫',['#39314d','#ae98c8','#faf2ff']],['暖色',['#50233a','#dd7654','#fff0af']],
  ['寒色',['#172c4b','#538cb5','#e5fbff']]
 ].map(([name,colors])=>({name,points:colors.map((color,i)=>({color,at:i*50})),reverse:false}));
 const presetKey='kami-sketch-gradient-presets';
 let gradientSaved=[];
 try{
  const saved=JSON.parse(localStorage.getItem(presetKey)||'[]');
  if(Array.isArray(saved))gradientSaved=saved.filter(p=>typeof p.name==='string'&&Array.isArray(p.points)&&p.points.length>=2&&p.points.length<=12&&p.points.every(point=>/^#[0-9a-f]{6}$/i.test(point.color)&&Number.isFinite(point.at)&&point.at>=0&&point.at<=100));
 }catch{}
 let currentGradient={points:gradientDefaults[0].points.map(p=>({...p})),space:'oklab'};
 let gradientDraft=null,gradientPaint=null;
 const gradientDialog=$('gradient-dialog');
 function fillGradientPresets(){
  $('filter-preset').replaceChildren(new Option('選択してください',''),...[...gradientDefaults,...gradientSaved].map((p,i)=>new Option(p.name,String(i))));
 }
 function gradientPreview(){
  const colors=SketchGradient.table(gradientDraft.points,gradientDraft.space,48).map(SketchGradient.css);
  $('gradient-preview').style.backgroundImage='linear-gradient(90deg,'+colors.join(',')+')';
 }
 function drawGradientPoints(){
  const root=$('gradient-points');root.replaceChildren();
  gradientDraft.points.forEach((point,i)=>{
   const row=document.createElement('div'),position=document.createElement('input'),colorInput=document.createElement('input'),opacity=document.createElement('input'),lock=document.createElement('input'),label=document.createElement('label'),remove=document.createElement('button');
   row.className='file-grid';position.type='number';position.min=0;position.max=100;position.value=point.at;
   position.setAttribute('aria-label','色 '+(i+1)+' の位置（%）');
   colorInput.type='color';colorInput.value=point.color;colorInput.setAttribute('aria-label','色 '+(i+1));
   opacity.type='range';opacity.min=0;opacity.max=100;opacity.value=point.opacity??100;opacity.setAttribute('aria-label','色 '+(i+1)+' の不透明度');
   lock.type='checkbox';lock.checked=!!point.lock;lock.setAttribute('aria-label','色 '+(i+1)+' を固定');label.append(lock,'固定');
   position.oninput=()=>{if(position.value!=='')point.at=S.clamp(Number(position.value),0,100);gradientPreview();};
   colorInput.oninput=()=>{point.color=colorInput.value;gradientPreview();};
   opacity.oninput=()=>{point.opacity=Number(opacity.value);gradientPreview();};
   lock.onchange=()=>{point.lock=lock.checked;};
   remove.type='button';remove.textContent='削除';remove.disabled=gradientDraft.points.length<=2;
   remove.onclick=()=>{gradientDraft.points.splice(i,1);drawGradientPoints();};
   row.append(position,colorInput,opacity,label,remove);root.append(row);
  });
  $('gradient-add').disabled=gradientDraft.points.length>=12;
  gradientPreview();
 }
 function filterUI(){
  const mode=filterKind.value;
  $('filter-radius-row').hidden=mode!=='gaussian';$('filter-strength-row').hidden=mode==='gaussian';
  $('filter-color-row').hidden=!['recolor','mono'].includes(mode);$('filter-gradient-row').hidden=mode!=='gradient';
  $('filter-radius-value').value=$('filter-radius').value+' px';
  $('filter-strength-value').value=$('filter-strength').value+'%';
 }
 function resetFilter(){
  $('filter-radius').value=0;$('filter-strength').value=100;$('filter-color').value='#000000';filterUI();
 }
 function openGradient(use){
  if(busy||drawing.stroke)return;
  gradientDraft={space:currentGradient.space,points:currentGradient.points.map(p=>({...p}))};
  $('gradient-space').value=gradientDraft.space;
  $('gradient-count').value=String(S.clamp(gradientDraft.points.length,2,5));
  $('gradient-use-map').hidden=use!=='map';$('gradient-linear').hidden=$('gradient-radial').hidden=use==='map';
  fillGradientPresets();drawGradientPoints();gradientDialog.showModal();
 }
 $('gradient-tool').onclick=()=>openGradient('paint');
 $('filter-edit-gradient').onclick=()=>openGradient('map');
 $('gradient-close').onclick=$('gradient-cancel').onclick=()=>gradientDialog.close();
 $('gradient-space').onchange=()=>{gradientDraft.space=$('gradient-space').value;gradientPreview();};
 function insertGradientColors(colors,generate=false){
  const existing=[...gradientDraft.points].sort((a,b)=>a.at-b.at);
  const count=generate?Math.max(Number($('gradient-count').value),existing.filter(p=>p.lock).length):colors.length;
  const kept=generate?existing.filter(p=>p.lock):[];
  if(generate){
   const candidates=Array.from({length:count},(_,i)=>({at:i*100/(count-1),color:'#808080',opacity:100}));
   for(const p of kept){
    const nearest=candidates.reduce((best,point,index)=>point.lock||best>=0&&Math.abs(candidates[best].at-p.at)<=Math.abs(point.at-p.at)?best:index,-1);
    if(nearest>=0)candidates[nearest]=p;
   }
   candidates.sort((a,b)=>a.at-b.at);
   const values=SketchGradient.generate($('gradient-mode').value,candidates.map(p=>p.color),candidates.map(p=>p.lock));
   gradientDraft.points=candidates.map((p,i)=>({...p,color:values[i]}));
  }else gradientDraft.points=colors.map((color,i)=>({color,at:i*100/(count-1),opacity:100}));
  drawGradientPoints();
 }
 $('gradient-regenerate').onclick=()=>insertGradientColors([],true);
 $('gradient-from-palette').onclick=()=>{
  const colors=activePalette().colors;
  if(colors.length<2){status('パレットに2色以上登録してください。');return;}
  const count=Math.min(colors.length,Number($('gradient-count').value));
  insertGradientColors(Array.from({length:count},(_,i)=>colors[Math.round(i*(colors.length-1)/(count-1))]));
 };
 $('gradient-from-five').onclick=()=>{
  if(generated.every(c=>c==='#888888'))regeneratePalette();
  insertGradientColors(generated);
 };
 $('gradient-reverse').onclick=()=>{gradientDraft.points=gradientDraft.points.map(p=>({...p,at:100-p.at})).reverse();drawGradientPoints();};
 filterKind.onchange=filterUI;
 $('filter-preset').onchange=()=>{
  const selected=$('filter-preset').value;if(selected==='')return;
  const p=[...gradientDefaults,...gradientSaved][Number(selected)];
  gradientDraft.points=p.points.map(point=>({...point,at:p.reverse?100-point.at:point.at}));
  gradientDraft.space=p.space??'oklab';$('gradient-space').value=gradientDraft.space;drawGradientPoints();
 };
 $('filter-save-preset').onclick=()=>{
  const name=$('gradient-name').value.trim().slice(0,48);
  if(!name){$('gradient-name').focus();return;}
  const next=[...gradientSaved,{name,space:gradientDraft.space,points:gradientDraft.points.map(({color,at,opacity})=>({color,at,opacity}))}];
  try{localStorage.setItem(presetKey,JSON.stringify(next));gradientSaved=next;fillGradientPresets();$('filter-preset').value=String(gradientDefaults.length+next.length-1);}
  catch{status('プリセットを端末に保存できませんでした。');}
 };
 $('gradient-add').onclick=()=>{
  if(gradientDraft.points.length>=12)return;
  gradientDraft.points.push({at:50,color:'#808080',opacity:100});drawGradientPoints();
 };
 $('filter-current-color').onclick=()=>{$('filter-color').value=color;scheduleAdjustment();};
 $('filter-palette').onchange=()=>{if($('filter-palette').value){$('filter-color').value=$('filter-palette').value;scheduleAdjustment();}};
 function acceptGradient(mode){
  currentGradient=gradientDraft;gradientDialog.close();
  if(mode==='map'){scheduleAdjustment();return;}
  const layer=drawing.layers[drawing.active];
  if(layer.parts||!layer.visible){status('編集できる表示中のレイヤーを選んでください。');return;}
  if(!layer.image&&(!drawing.canAllocateRaster()||layer.alphaLock)){status('レイヤーに描画領域を確保できません。');return;}
  cancelSelectionMove();dryMedia();discardGradientPaint();gradientPaint={mode,index:drawing.active};
  $('gradient-actions').hidden=false;$('gradient-apply').disabled=true;status('始点から終点までドラッグしてください。');
 }
 $('gradient-use-map').onclick=()=>acceptGradient('map');
 $('gradient-linear').onclick=()=>acceptGradient('linear');
 $('gradient-radial').onclick=()=>acceptGradient('radial');
 function discardGradientPaint(){
  if(!gradientPaint)return;
  gradientPaint=null;drawing.colorPreview=null;drawing.compose(drawing.art.getContext('2d'),{x:0,y:0,r:drawing.width,b:drawing.height},drawing.showPaper);
  $('gradient-actions').hidden=true;
 }
 $('gradient-discard').onclick=discardGradientPaint;
 function previewGradient(a,b){
  if(!gradientPaint||Math.hypot(b.x-a.x,b.y-a.y)<1)return;
  const edit=gradientPaint,layer=drawing.layers[edit.index],source=layer.image;
  const image=edit.image??=S.layerCanvas(drawing.width,drawing.height),ctx=image.getContext('2d');
  const overlay=edit.overlay??=S.canvas(drawing.width,drawing.height),paint=overlay.getContext('2d');
  paint.clearRect(0,0,drawing.width,drawing.height);
  const gradient=edit.mode==='linear'?paint.createLinearGradient(a.x,a.y,b.x,b.y):
   paint.createRadialGradient(a.x,a.y,0,a.x,a.y,Math.hypot(b.x-a.x,b.y-a.y));
  const table=edit.table??=SketchGradient.table(currentGradient.points,currentGradient.space,64);
  table.forEach((value,i)=>gradient.addColorStop(i/(table.length-1),SketchGradient.css(value)));
  paint.fillStyle=gradient;paint.fillRect(0,0,drawing.width,drawing.height);
  if(drawing.selection){
   paint.globalCompositeOperation='destination-in';paint.drawImage(drawing.selection,0,0);paint.globalCompositeOperation='source-over';
  }
  ctx.clearRect(0,0,drawing.width,drawing.height);
  if(source)ctx.drawImage(source,0,0);
  if(layer.alphaLock)ctx.globalCompositeOperation='source-atop';
  ctx.drawImage(overlay,0,0);ctx.globalCompositeOperation='source-over';
  const layers=drawing.layers.map((l,i)=>i===edit.index?{...l,image}:l);
  drawing.compose(drawing.art.getContext('2d'),{x:0,y:0,r:drawing.width,b:drawing.height},drawing.showPaper,drawing.compositionLayers(layers));
  $('gradient-apply').disabled=false;
 }
 $('gradient-apply').onclick=()=>{
  if(!gradientPaint?.image||drawing.stroke)return;
  const {index,image}=gradientPaint;
  if(layerAction(()=>drawing.patchLayer(index,{image,freshRaster:false},drawing.rasterBytes(image))))discardGradientPaint();
 };
 function drawAdjustmentPreview(){
  if(!adjustment)return;
  $('layer-color-before').setAttribute('aria-pressed',String(!adjustment.after));
  $('layer-color-after').setAttribute('aria-pressed',String(adjustment.after));
  if(adjustment.working&&adjustment.after)return;
  drawing.colorPreview=adjustment.after?adjustment.ready:null;
  drawing.paint();
  const ctx=adjustmentPreview.getContext('2d');
  const scale=Math.min(adjustmentPreview.width/drawing.width,adjustmentPreview.height/drawing.height);
  const w=drawing.width*scale,h=drawing.height*scale;
  ctx.clearRect(0,0,adjustmentPreview.width,adjustmentPreview.height);
  ctx.drawImage(drawing.art,(adjustmentPreview.width-w)/2,(adjustmentPreview.height-h)/2,w,h);
 }
 function scheduleAdjustment(){
  const edit=adjustment;
  const values={};
  for(const [name,{input,output,unit}] of adjustmentFields){
   const value=Number(input.value);
   values[name]=value;output.value=(value>0?'+':'')+value+unit;
  }
  let active=LayerColor.adjusted(values);
  if(edit.filter){
   filterUI();
   Object.assign(values,{mode:filterKind.value,radius:Number($('filter-radius').value),strength:Number($('filter-strength').value)/100,
    color:$('filter-color').value,table:filterKind.value==='gradient'?SketchGradient.table(currentGradient.points,currentGradient.space):null});
   active=values.mode==='gaussian'?values.radius>0:values.strength>0;
  }
  $('layer-color-apply').disabled=true;
  if(!active){
   cancelAnimationFrame(edit.frame);edit.generation=(edit.generation??0)+1;edit.next=null;edit.working=false;edit.ready=null;
   adjustmentStatus.textContent='';drawAdjustmentPreview();return;
  }
  edit.next=values;
  if(!edit.working)renderAdjustment(edit);
 }
 function renderAdjustment(edit){
  const values=edit.next;
  edit.next=null;edit.working=true;drawing.colorPreview=null;
  adjustmentStatus.textContent='プレビューを更新中…';
  const generation=edit.generation??0;
  const alive=()=>adjustment===edit&&(edit.generation??0)===generation;
  function ready(){
   edit.working=false;edit.ready=edit.buffers;
   $('layer-color-apply').disabled=!!edit.next;
   adjustmentStatus.textContent='';drawAdjustmentPreview();
   if(edit.next)edit.frame=requestAnimationFrame(()=>{if(alive()&&edit.next&&!edit.working)renderAdjustment(edit);});
  }
  function failed(error){
   if(!alive())return;
   edit.next=null;edit.working=false;edit.ready=null;drawAdjustmentPreview();
   adjustmentStatus.textContent=error.message||'プレビューを作成できませんでした。';
  }
  if(values.mode==='gaussian'){
   edit.frame=requestAnimationFrame(async()=>{
    try{
     for(const source of edit.sources){
      const result=edit.buffers.get(source)??S.layerCanvas(source.width,source.height);
      if(!await LayerColor.gaussian(source,result,values.radius,alive))return;
      if(drawing.selection)Selection.preserveOutside(result.getContext('2d'),source.getContext('2d').getImageData(0,0,source.width,source.height),0,0,drawing.selection);
      edit.buffers.set(source,result);
     }
     if(alive())ready();
    }catch(error){failed(error);}
   });
   return;
  }
  let sourceIndex=0, y=0;
  const render=()=>{
   try{
    const start=performance.now();
    while(sourceIndex<edit.sources.length){
     const source=edit.sources[sourceIndex];
     let result=edit.buffers.get(source);
     if(!result){result=S.layerCanvas(source.width,source.height);edit.buffers.set(source,result);}
     const h=Math.min(24,source.height-y),sourceCtx=source.getContext('2d'),pixels=sourceCtx.getImageData(0,y,source.width,h);
     if(edit.filter)LayerColor.filter(pixels.data,values);else LayerColor.correct(pixels.data,values);
     const ctx=result.getContext('2d');ctx.putImageData(pixels,0,y);
     if(drawing.selection)Selection.preserveOutside(ctx,sourceCtx.getImageData(0,y,source.width,h),0,y,drawing.selection);
     y+=h;
     if(y===source.height){sourceIndex++;y=0;}
     if(performance.now()-start>=9){edit.frame=requestAnimationFrame(render);return;}
    }
    ready();
   }catch(error){failed(error);}
  };
  // Keep the last complete preview while rendering the next one in short batches.
  edit.frame=requestAnimationFrame(render);
 }
 function openAdjustment(filter){
  if(busy||drawing.stroke)return;
  const sources=drawing.layerRasters(drawing.layers[menuIndex]);
  if(!sources.length)return;
  adjustment={index:menuIndex,sources,buffers:new Map(),ready:null,after:true,frame:0,filter};
  $('layer-color-title').textContent=filter?'レイヤーフィルター':'レイヤーの色調補正';
  $('layer-color-controls').hidden=filter;$('filter-controls').hidden=!filter;
  if(filter){
   filterKind.value='gaussian';resetFilter();
   $('filter-palette').replaceChildren(new Option('パレットから選ぶ',''),...activePalette().colors.map(value=>new Option(value,value)));
  }
  for(const {input} of adjustmentFields.values())input.value=0;
  layerMenu.close();colorAdjustDialog.showModal();scheduleAdjustment();
 }
 $('layer-color').onclick=()=>openAdjustment(false);
 $('layer-filter').onclick=()=>openAdjustment(true);
 adjustmentForm.oninput=()=>{
  if(!adjustment)return;
  adjustment.after=true;scheduleAdjustment();
 };
 $('layer-color-before').onclick=()=>{
  adjustment.after=false;drawAdjustmentPreview();
 };
 $('layer-color-after').onclick=()=>{
  adjustment.after=true;drawAdjustmentPreview();
 };
 $('layer-color-reset').onclick=()=>{
  if(adjustment.filter)resetFilter();
  for(const {input} of adjustmentFields.values())input.value=0;
  adjustment.after=true;scheduleAdjustment();
 };
 function discardAdjustment(){
  if(!adjustment)return;
  cancelAnimationFrame(adjustment.frame);
  drawing.colorPreview=null;adjustment=null;drawing.paint();
 }
 colorAdjustDialog.addEventListener('close',()=>{if(!colorAdjustDialog.open)discardAdjustment();});
 for(const button of colorAdjustDialog.querySelectorAll('[data-close]'))button.onclick=()=>{
  discardAdjustment();colorAdjustDialog.close();
 };
 adjustmentForm.onsubmit=event=>{
  event.preventDefault();
  if(!adjustment?.ready||$('layer-color-apply').disabled)return;
  drawing.colorPreview=null;
  if(drawing.freezeWet())changed();
  if(layerAction(()=>drawing.applyLayerColors(adjustment.index,adjustment.ready)))colorAdjustDialog.close();
 };
 function sizePixels(){
  const m=[$('mm-w').valueAsNumber,$('mm-h').valueAsNumber],d=$('dpi').valueAsNumber;
  return {m,d,w:Math.round(m[0]*d/25.4),h:Math.round(m[1]*d/25.4)};
 }
 function sizeUI(){
  const {m,d,w,h}=sizePixels(),ok=m.every(v=>v>=10&&v<=500)&&d>=72&&d<=600&&S.validSize(w,h);
  $('size-note').textContent=Number.isFinite(w*h)?w+' × '+h+' px'+(ok?'':' · 試作版の容量上限を超えています。実寸かdpiを下げてください。'):'実寸とdpiを入力してください。';
  $('new').disabled=!ok;
 }
 for(const [id,p] of Object.entries(sizes))$('preset-size').add(new Option(p[0],id));
 $('preset-size').onchange=()=>{
  const [,w,h]=sizes[$('preset-size').value];$('mm-w').value=w;$('mm-h').value=h;sizeUI();
 };
 for(const id of ['mm-w','mm-h','dpi'])$(id).oninput=()=>{$('preset-size').value='free';sizeUI();};
 $('new').onclick=()=>{
  if($('new').disabled||!confirm('現在の作品を置き換えます。必要な場合は先に制作データを保存してください。続けますか？'))return;
  const {m,d,w,h}=sizePixels();drawing.reset(w,h);mm=m;dpi=d;projectUI();changed();$('file-dialog').close();
 };
 const blobFromCanvas=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('画像を作成できませんでした。')),'image/png'));
 function download(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 function imageFrom(blob){
  return new Promise((resolve,reject)=>{
   const img=new Image(),url=URL.createObjectURL(blob);
   img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};
   img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('画像を開けませんでした。'));};
   img.src=url;
  });
 }
 async function textureFrom(file){
  if(file.size>16*1024*1024)throw Error('紙目画像は16 MiB以下にしてください。');
  const image=await imageFrom(file),tile=S.canvas(160,160);tile.getContext('2d').drawImage(image,0,0,160,160);
  return {image:tile,blob:await blobFromCanvas(tile)};
 }
 function onFile(id,action){
  $(id).onchange=async()=>{
   const file=$(id).files[0];$(id).value='';if(!file||busy)return;
   busy=true;try{await action(file);}catch(error){taskError(error);}finally{busy=false;if(dirty)changed();}
  };
 }
 onFile('texture-file',async file=>{texture=await textureFrom(file);applyPaper(drawing.paper.settings);});
 onFile('image-file',async file=>{
  if(file.size>32*1024*1024)throw Error('画像は32 MiB以下にしてください。');
  const img=await imageFrom(file);
  dryMedia();const image=drawing.newRaster();
  const s=Math.min(1,drawing.width/img.width,drawing.height/img.height);
  const w=img.width*s,h=img.height*s;
  image.getContext('2d').drawImage(img,(drawing.width-w)/2,(drawing.height-h)/2,w,h);
  drawing.addLayer('読み込んだ画像',image);
  drawing.paint();layersUI();changed();$('file-dialog').close();
 });
 const encodedRasters=new WeakMap();
 function saveLayer(layer){
  const {name,opacity,blend,visible,clipped,alphaLock,image}=layer;
  const record={name,opacity,blend,visible,clipped,alphaLock,image};
  if(layer.parts)record.parts=layer.parts.map(saveLayer);
  return record;
 }
 const rasterRecords=layers=>layers.flatMap(layer=>layer.parts??[layer]);
 function snapshot(){
  const p=drawing.paper.settings;
  return {format:'kami-sketch',version:1,width:drawing.width,height:drawing.height,dpi,mm:[...mm],active:drawing.active,
   paper:{...p},texture:texture?.blob||null,palette:[...activePalette().colors],
   settings:{tool,color,size:toolSizes[tool],toolSizes:{...toolSizes},penTapers:Object.fromEntries(Object.entries(penTapers).map(([key,value])=>[key,{...value}])),opacity:Number($('opacity').value),rubStrength:{...rubStrength},simpleOpacity,hardness:$('hardness').value,pencilTip:$('pencil-tip').value,
    nib:$('nib').value,wet:Number($('wet').value),pigment:Number($('pigment').value),waterPaint:$('water-paint').value,pencilPressure:Number($('pencil-pressure').value),touchDraw:$('touch-draw').checked,
    stabilize:$('stabilize').checked,markerMix:Number($('marker-mix').value),waterMix:Number($('water-mix').value)},
   layers:drawing.layers.map(saveLayer)};
 }
 async function encode(continueSaving=()=>true){
  const record=snapshot();
  for(const layer of rasterRecords(record.layers)){
   if(!layer.image)continue;
   const image=layer.image,revision=S.rasterVersion(image),cached=encodedRasters.get(image);
   layer.image=cached?.revision===revision?cached.blob:await blobFromCanvas(image);
   if(S.rasterVersion(image)===revision)encodedRasters.set(image,{revision,blob:layer.image});
   if(!continueSaving())return null;
  }
  return record;
 }
 function dataURL(blob){
  return new Promise((resolve,reject)=>{
   const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(blob);
  });
 }
 async function readProject(raw,useColors=false){
  if(raw?.format!=='kami-sketch'||raw.version!==1||!Array.isArray(raw.layers)||!raw.layers.length||
    !S.validSize(raw.width,raw.height)||raw.layers.some(layer=>!layer||typeof layer!=='object'))throw Error('対応している制作データを選んでください。');
  for(const layer of raw.layers){
   if(layer.parts!==undefined&&(!Array.isArray(layer.parts)||layer.parts.length<2||
    layer.image!==null||layer.parts.some(part=>!part||typeof part!=='object'||part.parts!==undefined)))
    throw Error('結合レイヤーのデータを開けません。');
  }
  const allocated=rasterRecords(raw.layers).filter(layer=>layer.image!==null).length;
  if(raw.width*raw.height*allocated>S.limits.rasterPixels)throw Error('制作データのレイヤー画像が端末向けの容量を超えています。');
  const imageBlob=async value=>{
   if(value instanceof Blob&&value.type==='image/png')return value;
   if(typeof value==='string'&&value.startsWith('data:image/png;base64,'))return (await fetch(value)).blob();
   throw Error('制作データの画像を開けません。');
  };
  async function readLayer(record,index){
   const layer=drawing.layer(typeof record.name==='string'?record.name.slice(0,40):'レイヤー '+(index+1));
   if(record.image!==null){
    const blob=await imageBlob(record.image),img=await imageFrom(blob);
    if(img.width!==raw.width||img.height!==raw.height)throw Error('レイヤーの寸法が一致しません。');
    layer.image=S.layerCanvas(raw.width,raw.height);
    layer.image.getContext('2d').drawImage(img,0,0);
    encodedRasters.set(layer.image,{revision:0,blob});
   }
   layer.opacity=cap(record.opacity,0,1,1);layer.blend=Object.hasOwn(S.blends,record.blend)?record.blend:'normal';layer.visible=record.visible!==false;
   layer.clipped=record.clipped===true;layer.alphaLock=record.alphaLock===true;
   if(record.parts){
    layer.parts=[];
    for(const [i,part] of record.parts.entries())layer.parts.push(await readLayer(part,i));
   }
   return layer;
  }
  const layers=[];
  for(const [i,record] of raw.layers.entries())layers.push(await readLayer(record,i));
  const nextTexture=raw.texture?await textureFrom(await imageBlob(raw.texture)):null;
  const p=raw.paper||{},preset=Object.hasOwn(S.papers,p.preset)?p.preset:'sketch',fallback=S.paperPreset(preset);
  const settings={preset,color:hex.test(p.color)?p.color:fallback.color,grain:cap(p.grain,0,100,fallback.grain),size:cap(p.size,1,24,fallback.size),impact:cap(p.impact,0,100,fallback.impact)};
  drawing.reset(raw.width,raw.height,layers);texture=nextTexture;drawing.setPaper(settings,texture?.image||null);
  drawing.active=Math.round(cap(raw.active,0,layers.length-1,0));dpi=cap(raw.dpi,72,600,254);
  mm=Array.isArray(raw.mm)&&raw.mm.length===2&&raw.mm.every(x=>Number.isFinite(x)&&x>=10&&x<=500)?raw.mm:[raw.width/dpi*25.4,raw.height/dpi*25.4];
  if(useColors&&Array.isArray(raw.palette))useProjectPalette(raw.palette);
  const b=raw.settings||{};
  penTapers=Object.fromEntries(['ink','simple','pencil','crayon'].map(key=>[key,{in:cap(b.penTapers?.[key]?.in,0,100,0),out:cap(b.penTapers?.[key]?.out,0,100,0)}]));tool=Object.hasOwn(S.modes,b.tool)?b.tool:'pencil';
  color=typeof b.color==='string'&&hex.test(b.color)?b.color:(activePalette().colors[0]??defaults[0]);
  toolSizes=Object.fromEntries(Object.entries(brushDefaults).map(([name,width])=>{
   const fallback=name===b.tool?cap(b.size,1,180,width):width;
   return [name,Math.round(cap(b.toolSizes?.[name],1,180,fallback))];
  }));
  $('size').value=toolSizes[tool];$('opacity').value=cap(b.opacity,5,100,90);
  const legacyStrength=Number($('opacity').value);
  rubStrength={blur:cap(b.rubStrength?.blur,5,100,legacyStrength),smudge:cap(b.rubStrength?.smudge,5,100,legacyStrength)};
  simpleOpacity=b.simpleOpacity===50?50:100;
  $('wet').value=cap(b.wet,0,100,56);$('pigment').value=cap(b.pigment,0,100,66);$('pencil-pressure').value=cap(b.pencilPressure,0,100,65);$('hardness').value=['HB','2B','4B','6B'].includes(b.hardness)?b.hardness:'2B';
  $('pencil-tip').value=b.pencilTip==='side'?'side':'point';
  $('water-paint').value=['smooth','granulating'].includes(b.waterPaint)?b.waterPaint:'auto';
  $('nib').value=b.nib==='chisel'?'chisel':'brush';$('touch-draw').checked=b.touchDraw!==false;
  $('stabilize').checked=b.stabilize!==false;
  $('marker-mix').value=cap(b.markerMix,0,100,60);$('water-mix').value=cap(b.waterMix,0,100,60);
  projectUI();
 }
 onFile('open-file',async file=>{
  if(file.size>160*1024*1024)throw Error('制作データは160 MiB以下にしてください。');
  const raw=JSON.parse(await file.text());await readProject(raw,true);persistPalette();changed();$('file-dialog').close();
 });
 $('backup').onclick=async()=>{
  if(busy)return;busy=true;
  try{
   const {layers,...header}=await encode();
   if(header.texture)header.texture=await dataURL(header.texture);
   const parts=[JSON.stringify(header).slice(0,-1),',"layers":['];
   for(const [index,layer] of layers.entries()){
    for(const part of layer.parts??[layer])if(part.image)part.image=await dataURL(part.image);
    if(index)parts.push(',');
    parts.push(JSON.stringify(layer));
   }
   parts.push(']}');
   download(new Blob(parts,{type:'application/json'}),'紙と画材.sketch.json');
   status('制作データを書き出しました。');
  }catch(error){taskError(error);}finally{busy=false;if(dirty)changed();}
 };
 async function withDpi(blob,dpiValue){
  const bytes=new Uint8Array(await blob.arrayBuffer()),unit=Math.round(dpiValue/.0254);
  const insert=new Uint8Array(21),view=new DataView(insert.buffer);
  view.setUint32(0,9);insert.set([112,72,89,115],4);view.setUint32(8,unit);view.setUint32(12,unit);insert[16]=1;
  let crc=0xffffffff;
  for(const byte of insert.subarray(4,17)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}
  view.setUint32(17,(crc^0xffffffff)>>>0);
  const parts=[bytes.subarray(0,33),insert];
  for(let pos=33;pos+12<=bytes.length;){
   const end=pos+12+new DataView(bytes.buffer).getUint32(pos);
   if(String.fromCharCode(...bytes.subarray(pos+4,pos+8))!=='pHYs')parts.push(bytes.subarray(pos,end));
   pos=end;
  }
  return new Blob(parts,{type:'image/png'});
 }
 for(const b of document.querySelectorAll('[data-png]'))b.onclick=async()=>{
  if(busy)return;busy=true;
  try{download(await withDpi(await blobFromCanvas(drawing.output(b.dataset.png==='paper')),dpi),'紙と画材.png');$('export-dialog').close();status('PNGを書き出しました。');}
  catch(error){taskError(error);}finally{busy=false;if(dirty)changed();}
 };
 function db(){
  return new Promise((resolve,reject)=>{
   const r=indexedDB.open('kami-sketch',1);
   r.onupgradeneeded=()=>r.result.createObjectStore('project');
   r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.onblocked=()=>reject(Error('別のタブが保存領域を使用しています。'));
  });
 }
 function loadAuto(){
  return new Promise((resolve,reject)=>{
   const t=storage.transaction('project'),s=t.objectStore('project');
   const record=s.get('current'),revision=s.get('revision'),legacy=s.get('palette'),library=s.get('palette-library');
   t.oncomplete=()=>{
    storedRevision=revision.result||0;
    resolve({project:record.result,legacy:savedPalette(legacy.result),library:library.result});
   };
   t.onabort=()=>reject(t.error);
  });
 }
 function loadPaletteLibrary(previous){
  const record=previous.library;
  const sets=record?.sets;
  if(Array.isArray(sets)&&sets.length&&sets.every(set=>typeof set?.id==='string'&&
    typeof set.name==='string'&&Array.isArray(set.colors))){
   const activeId=sets.some(set=>set.id===record.activeId)?record.activeId:sets[0].id;
   paletteLibrary={activeId,basicAdded:record.basicAdded===true,sets:sets.map(set=>({...set,colors:savedPalette(set.colors)}))};
   paletteRevision=record.revision??0;
   if(includeBasicPalette())persistPalette();
   return;
  }
  const projectColors=savedPalette(previous.project?.palette);
  activePalette().colors=previous.legacy.length?previous.legacy:projectColors.length?projectColors:[...defaults];
  if(previous.legacy.length&&projectColors.length&&!colorsMatch(previous.legacy,projectColors)){
   addPalette('作品のパレット',projectColors);
  }
  persistPalette();
 }
 function persistPalette(){
  if(!storage||trial)return;
  const snapshot={activeId:paletteLibrary.activeId,basicAdded:paletteLibrary.basicAdded,sets:paletteLibrary.sets.map(set=>({...set,colors:[...set.colors]}))};
  paletteWriter=paletteWriter.then(()=>new Promise((resolve,reject)=>{
   const t=storage.transaction('project','readwrite'),store=t.objectStore('project'),revision=store.get('palette-library');
   let conflict=false;
   revision.onsuccess=()=>{
    if((revision.result?.revision??0)!==paletteRevision){conflict=true;t.abort();return;}
    store.put({...snapshot,revision:paletteRevision+1},'palette-library');
   };
   t.oncomplete=()=>{paletteRevision++;resolve();};
   t.onabort=()=>reject(new Error(conflict?'別のタブでパレットが更新されました。JSONに保存してから開き直してください。':'パレットを端末に保存できませんでした。'));
  })).catch(error=>{
   status(error.message);if($('palette-dialog').open)paletteStatus(error.message);
  });
 }
 function changed(){
  if(booting||trial)return;
  version++;dirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(save,950);
 }
 async function save(){
  if(!storage||saving||!dirty||busy||drawing.stroke)return;
  const revision=version;
  saving=(async()=>{
   const record=await encode(()=>revision===version&&!drawing.stroke);
   if(!record||revision!==version||drawing.stroke)return;
   await new Promise((resolve,reject)=>{
    const t=storage.transaction('project','readwrite'),s=t.objectStore('project'),r=s.get('revision');
    const next=storedRevision+1;
    let conflict=false;
    r.onsuccess=()=>{
     if((r.result||0)!==storedRevision){conflict=true;t.abort();return;}
     s.put(record,'current');s.put(next,'revision');
    };
    t.oncomplete=()=>{storedRevision=next;resolve();};
    t.onabort=()=>reject(Error(conflict?'別のタブで作品が更新されました。制作データを書き出してください。':'自動保存に失敗しました。制作データを書き出せます。'));
   });
   if(revision===version){dirty=false;status('端末に保存済み');}
  })();
  try{await saving;}catch(error){status(error.message||'自動保存に失敗しました。');}
  finally{saving=null;if(dirty&&revision!==version&&!drawing.stroke)saveTimer=setTimeout(save,950);}
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden){resetInput(true);save();}});
 includeBasicPalette();
 if(trial){
  tool='water';color='#326b9e';dpi=254;mm=[90,62];
  activePalette().colors=[color,'#b96f80','#c9a655','#56887c',...defaults];
  $('size').value=toolSizes.water;$('wet').value=78;
  $('trial-tip').hidden=false;$('trial-link').textContent='作品へ戻る';
  $('trial-link').href=location.pathname;$('trial-link').removeAttribute('target');
  $('trial-clear').hidden=false;
 }
 drawing.reset(trial?900:1400,trial?620:1000);
 drawing.setPaper(S.paperPreset(trial?'fine':'sketch'));projectUI();sizeUI();
 $('trial-clear').onclick=()=>{
  if(drawing.stroke||busy)return;
  if(drawing.undo.length&&!confirm('試し塗りを消して、新しい紙にしますか？'))return;
  const settings=drawing.paper.settings;
  drawing.reset(drawing.width,drawing.height);drawing.setPaper(settings,texture?.image||null);projectUI();
 };
 (async()=>{
  try{
   if(!trial){
    storage=await db();
    const previous=await loadAuto();
    loadPaletteLibrary(previous);
    if(previous.project)await readProject(previous.project);
    else paletteUI();
   }
  }
  catch{status('自動保存データを開けませんでした。');}
  finally{booting=false;}
 })();
 if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});
})();
