'use strict';
(() => {
  const $=id=>document.getElementById(id), E=PaperEngine,S=PaperStamp;
  const previousPresets={
    copic:{brightness:20,contrast:11,balance:45,shadow:28,whiten:16,saturation:14,sharp:9},
    soft:{brightness:30,contrast:-10,balance:30,shadow:32,whiten:16,saturation:-4,noise:10},
  };
  const previousLayer={
    copic:{label:'コピック向け',brightness:13,contrast:10,balance:45,shadow:28,whiten:16,saturation:14,sharp:7,grain:30,paperLift:76},
    soft:{label:'ふんわり明るめ',brightness:17,contrast:-8,balance:30,shadow:32,whiten:16,saturation:-4,noise:10,grain:46,paperLift:88},
  };
  const baseTone={balance:31,shadow:12,vibrance:3,grain:44};
  const presets={
    natural:'ナチュラル補正', deliciousSoft:'デリシャス（ソフト）', deliciousStrong:'デリシャス（フォーカス）', morning:'モーニング', clear:'クリア',
    copic:'コピック向け', soft:'ふんわり明るめ',
  };
  const deliciousPresets={deliciousSoft:DELICIOUS_ADJ,deliciousStrong:DELICIOUS_STRONG_ADJ};
  const isDelicious=name=>Object.hasOwn(deliciousPresets,name);
  const usesMuseControls=name=>name==='natural'||isDelicious(name);
  const deliciousSliders=[
    ['deliYellow','黄色味'],['deliSharp','中央のシャープネス'],
    ['deliBlur','周辺ぼかしの強さ'],['deliBlurRange','周辺ぼかしの範囲'],
    ['deliVignette','周辺減光の強さ'],['deliVignetteRange','周辺減光の範囲']
  ];
  const naturalControls={
    brightness:'bright',contrast:'contrast',saturation:'sat',temperature:'temp',whiten:'paper',
    shadow:'shadow',lift:'lift',line:'line',sharp:'sharp',noise:'denoise',grain:'paperTex'
  };
  const naturalRanges={
    brightness:[-100,100],contrast:[-100,100],saturation:[-100,100],temperature:[-100,100],
    sharp:[0,100],noise:[0,100]
  };
  const controls=[
    ...deliciousSliders.map(([key,label])=>[key,label,0,100,'delicious-controls']),
    ['strength','補正の強さ',0,100,'strength-wrap'],
    ['exposure','露光量',-50,50,'color'],
    ['lookStrength','フィルタの濃さ',0,100,'look-wrap'],
    ['brightness','明るさ',-45,45,'color'],['contrast','コントラスト',-45,45,'color'],
    ['balance','ホワイトバランス',0,100,'color'],['temperature','色温度（青 −／黄 ＋）',-50,50,'color'],
    ['vibrance','自然な彩度',-45,45,'color'],
    ['saturation','彩度',-45,45,'color'],
    ['grain','紙目抑制',0,100,'grain-wrap'],
    ['lift','暗部持ち上げ',0,100,'color'],['line','線の濃さ',0,100,'texture'],
    ['shadow','影を軽減',0,100,'texture'],['whiten','紙を明るく',0,100,'texture'],
    ['sharp','シャープネス',0,65,'texture'],['noise','ノイズ軽減',0,70,'texture'],
    ['border','白フチ',0,20,'border-wrap'],
    ['stampWidth','縁の太さ',3,19,'stamp-sliders'],
    ['stampTooth','ギザギザの大きさ',1,5,'stamp-sliders'],
    ['stampRound','角の丸み',0,8,'stamp-sliders'],
    ['stampOpacity','影の強さ',0,100,'stamp-shadow-wrap'],
    ['signatureSize','サインの大きさ',3,100,'signature-sliders'],
    ['signatureX','左右の位置',0,100,'signature-sliders'],
    ['signatureY','上下の位置',0,100,'signature-sliders']
  ];
  const key='kamiiro:settings:1', signatureKey='kamiiro:signature:1', angles=[-20,20], geometry=()=>({turn:0,angle:0,crop:E.full()});
  const blank=()=>({...Object.fromEntries(controls.map(([name])=>[name,0])),strength:70,border:0,signatureEnabled:false,signatureSize:24,signatureX:94,signatureY:94,stampWidth:9,stampTooth:2.5,stampRound:0.5,stampOpacity:50,stampEnabled:false,stampShadow:false,stampColor:'white',stampCustom:'#718c84',preset:'manual',ratio:'original',size:'3200',format:'png',quality:'0.95',...geometry()});
  const encodeSettings=s=>Object.fromEntries([...controls.map(([name])=>name),'preset','layered','naturalProfile','paperLift','ratio','size','format','quality','stampEnabled','stampShadow','stampColor','stampCustom','signatureEnabled'].map(name=>[name,s[name]]));
  const canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
  const ctx=c=>c.getContext('2d',{willReadFrequently:true});
  const clone=value=>JSON.parse(JSON.stringify(value));
  const handles=[...document.querySelectorAll('.handle')];
  const stampColors=[...document.querySelectorAll('[data-stamp-color]')];
  const tabs=['crop','filter','stamp','signature'];
  const views=[...document.querySelectorAll('[data-view]')];
  let source=null, filename='', settings=blank(), stack=[], step=0, view='after', corners=false, rectangle=true, activeTab='crop';
  let cropPreview=false,cropProjection=null;
  let zoom=1,signature=null,signatureRequest=0,previewFrame=null;
  let geometricCache, rendered, renderQueue, loadNumber=0, activeDownload=null, saving=false;
  const message=text=>{$('status').textContent=text};
  function schedule(){
    clearTimeout(renderQueue);
    renderQueue=setTimeout(draw,45);
  }
  const unit=name=>name==='strength'||name==='lookStrength'||name==='grain'||name==='border'||(name.startsWith('stamp')||name.startsWith('signature'))?'%':'';
  function commit(){
    const old=stack[step];
    if(old&&JSON.stringify(old)===JSON.stringify(settings))return;
    stack=[...stack.slice(0,step+1),clone(settings)].slice(-30);
    step=stack.length-1;
    try{localStorage.setItem(key,JSON.stringify(encodeSettings(settings)))}catch{}
    forgetDownload();
    update();
  }
  function forgetDownload(){
    $('export-result').hidden=true;
    $('filter-save-status').hidden=true;
    $('export-preview').removeAttribute('src');$('download').removeAttribute('href');
    if(activeDownload)URL.revokeObjectURL(activeDownload);
    activeDownload=null;
    $('next-photo').hidden=true;
  }
  for(const [name,label,min,max,parent] of controls){
    const wrap=document.createElement('label'),range=document.createElement('input'),value=document.createElement('output');
    wrap.className='control';wrap.append(label,value,range);
    range.type='range';range.id=name;range.min=min;range.max=max;range.step=name==='stampTooth'||name==='stampRound'?0.5:1;
    value.id=name+'-value';value.htmlFor=name;
    $(parent).append(wrap);
    range.oninput=()=>{
      settings[name]=Number(range.value);
      value.value=range.value+unit(name);
      schedule();
    };
    range.onchange=commit;
  }
  const presetButtons=new Map();
  for(const [id,label] of [...Object.entries(presets),['manual','補正なし']]){
    const button=document.createElement('button');
    button.type='button';button.textContent=label;button.setAttribute('aria-pressed','false');
    button.onclick=()=>applyPreset(id);
    $('preset-options').append(button);presetButtons.set(id,button);
  }
  const toneControls=controls.filter(control=>['color','texture','grain-wrap'].includes(control[4]));
  function setPreset(target,name){
    for(const [control] of toneControls)target[control]=presets[name]?(baseTone[control]??0):0;
    target.preset=name;
    target.layered=!!presets[name]&&!usesMuseControls(name);
    if(name==='natural'){
      for(const [control,field] of Object.entries(naturalControls))target[control]=MuseNatural.defaults[field];
    }
    if(isDelicious(name)){
      const adjustments=deliciousPresets[name];
      for(const [control,field] of Object.entries(naturalControls))target[control]=adjustments[field];
      for(const [control] of deliciousSliders)target[control]=adjustments[control];
    }
    target.naturalProfile=target.layered;
    target.lookStrength=target.layered?100:0;
    target.paperLift=0;
    return target;
  }
  function readSettings(){
    const next=blank();
    try{
      const stored=JSON.parse(localStorage.getItem(key));
      if(!stored||typeof stored!=='object')return setPreset(next,'natural');
      const storedMuse=stored.preset==='natural'&&Number.isFinite(stored.lift);
      const storedDelicious=isDelicious(stored.preset);
      if(storedDelicious)setPreset(next,stored.preset);
      for(const [name,,min,max] of controls){
        const [lower,upper]=((storedMuse||storedDelicious)&&naturalRanges[name])||[min,max];
        if(Number.isFinite(stored[name]))next[name]=E.clamp(stored[name],lower,upper);
      }
      for(const name of ['stampEnabled','stampShadow','signatureEnabled'])if(typeof stored[name]==='boolean')next[name]=stored[name];
      if(['white','auto','custom'].includes(stored.stampColor))next.stampColor=stored.stampColor;
      if(/^#[0-9a-f]{6}$/i.test(stored.stampCustom))next.stampCustom=stored.stampCustom;
      for(const name of ['ratio','size','format','quality']){
        if([...$(name).options].some(o=>o.value===stored[name]))next[name]=stored[name];
      }
      if(['line','social'].includes(stored.preset))return setPreset(next,'clear');
      if(['naturalLegacy','pastel'].includes(stored.preset)||(stored.preset==='natural'&&!storedMuse)){
        return setPreset(next,'natural');
      }
      if(presetButtons.has(stored.preset))next.preset=stored.preset;
      const previous=previousPresets[stored.preset], recent=previousLayer[stored.preset];
      if(recent){
        next.paperLift=Number.isFinite(stored.paperLift)?E.clamp(stored.paperLift,0,100):0;
        const old=[recent,previous].filter(Boolean);
        if(!stored.layered&&old.some(preset=>toneControls.every(([name])=>next[name]===(preset[name]??0)))){
          setPreset(next,stored.preset);
        }
      }
      if(stored.layered===true&&presets[stored.preset]&&!storedDelicious){
        next.layered=true;
        next.naturalProfile=true;
        next.lookStrength=Number.isFinite(stored.lookStrength)?E.clamp(stored.lookStrength,0,100):100;
      }
      if(['watercolor','pencil','custom'].includes(stored.preset)){
        next.preset='custom';
        if(stored.preset==='watercolor'&&!Number.isFinite(stored.grain)&&stored.sharp===3)next.sharp=0;
      }
      if(storedMuse&&!Number.isFinite(stored.grain))next.grain=MuseNatural.defaults.paperTex;
    }catch{}
    return next;
  }
  function update(){
    const muse=usesMuseControls(settings.preset);
    $('delicious-controls').hidden=!isDelicious(settings.preset);
    for(const [name,,min,max] of controls){
      const range=$(name),[lower,upper]=(muse&&naturalRanges[name])||[min,max];
      range.min=lower;range.max=upper;range.value=settings[name];
      $(name+'-value').value=settings[name]+unit(name);
    }
    for(const name of ['ratio','size','format','quality','angle'])$(name).value=settings[name];
    for(const [id,button] of presetButtons)button.setAttribute('aria-pressed',String(id===settings.preset));
    $('look-wrap').hidden=!settings.layered;
    $('strength-wrap').hidden=muse;
    for(const name of ['exposure','balance','vibrance'])$(name).parentElement.hidden=muse;
    for(const name of ['lift','line'])$(name).parentElement.hidden=!muse;
    $('preset-current').textContent='適用中：'+(presets[settings.preset]||(settings.preset==='custom'?'手動調整':'補正なし'));
    $('angle-value').value=settings.angle+'°';
    const showSignature=!!signature&&settings.signatureEnabled;
    $('signature-options').hidden=!signature;
    $('signature-controls').hidden=!showSignature;
    $('signature-toggle').textContent=showSignature?'重ねない':'重ねる';
    $('signature-toggle').setAttribute('aria-pressed',String(showSignature));
    $('left').disabled=$('right').disabled=!source;
    const stamp=settings.stampEnabled;
    $('stamp-toggle').setAttribute('aria-pressed',String(stamp));
    $('stamp-toggle').textContent=stamp?'切手を外す':'切手を付ける';
    $('stamp-options').hidden=!stamp;
    if(!stamp)$('stamp-details').open=false;
    $('stamp-shadow').setAttribute('aria-pressed',String(settings.stampShadow));
    $('stamp-shadow').textContent=settings.stampShadow?'影あり':'影なし';
    $('stamp-shadow-wrap').hidden=!settings.stampShadow;
    $('stamp-custom-wrap').hidden=settings.stampColor!=='custom';
    $('stamp-custom').value=settings.stampCustom;
    for(const button of stampColors)button.setAttribute('aria-pressed',String(button.dataset.stampColor===settings.stampColor));
    const jpeg=settings.format==='jpeg';
    $('border-wrap').hidden=stamp;
    $('save').textContent=jpeg?'JPGを保存':stamp?'透過PNGを保存':'PNGを保存';
    $('quality-wrap').hidden=!jpeg;
    $('stamp-jpg-note').hidden=!(stamp&&jpeg);
    $('undo').disabled=step===0;$('redo').disabled=step===stack.length-1;
    $('edit-corners').setAttribute('aria-pressed',String(corners&&!rectangle));
    $('crop-rectangle').setAttribute('aria-pressed',String(corners&&rectangle));
    for(const tab of tabs){
      const selected=activeTab===tab, button=$('tab-'+tab);
      button.setAttribute('aria-selected',String(selected));
      button.tabIndex=selected?0:-1;
      $(tab==='crop'?'crop-tools':tab+'-panel').hidden=!source||!selected;
    }
    $('crop-hint').hidden=!corners;
    $('crop-hint').textContent=rectangle?'枠の内側をドラッグして移動し、四隅で大きさを調整できます。':'枠の内側で移動し、四隅を紙の角に合わせます。';
    $('crop-done').hidden=!corners;
    $('clear-crop').hidden=!corners;
    $('crop-context').hidden=!corners;
    $('crop-context').textContent=cropPreview?'元写真を表示':'切り抜き表示';
    $('grid').classList.toggle('marquee',corners);
    for(const button of views)button.setAttribute('aria-pressed',String(!corners&&button.dataset.view===view));
  }
  function fit(image,max){
    const w=image.naturalWidth||image.width,h=image.naturalHeight||image.height,s=Math.min(1,max/Math.max(w,h));
    const result=canvas(Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
    ctx(result).drawImage(image,0,0,result.width,result.height);
    return result;
  }
  let firstImageLoaded=false;
  function load(image,name){
    cropPreview=false;cropProjection=null;
    forgetDownload();source=fit(image,3200);filename=name;geometricCache=null;
    settings=readSettings();
    if(!firstImageLoaded){
      firstImageLoaded=true;
      setPreset(settings,'natural');
    }
    $('stamp-details').open=false;stack=[clone(settings)];step=0;view='after';corners=true;rectangle=true;activeTab='crop';
    $('change-photo').append($('photo-picker'));$('example').hidden=true;$('photo-picker-text').textContent='写真を変更';
    $('file-name').textContent=name;$('editor').disabled=false;$('empty').hidden=true;$('image-box').hidden=false;
    zoom=1;$('edit-tabs').hidden=false;$('crop-tools').disabled=false;views.forEach(b=>b.disabled=false);
    update();schedule();message('写真全体を使う場合も「切り抜く」で進めます。');
  }
  async function open(file,revealPreview=false){
    if(!file)return;
    if(file.size>40*1024*1024){message('40MB以下の写真を選んでください。');return}
    const token=++loadNumber,url=URL.createObjectURL(file);
    message('写真を読み込んでいます…');
    try{
      const image=new Image();
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url});
      if(token===loadNumber){
        load(image,file.name||'写真');
        if(revealPreview)$('stage').scrollIntoView({block:'nearest'});
      }
    }catch{if(token===loadNumber)message('この画像を開けませんでした。JPEGまたはPNGに変換して試してください。')}
    finally{URL.revokeObjectURL(url)}
  }
  $('photo').onchange=event=>{open(event.target.files[0],true);event.target.value=''};
  $('next-photo').onclick=()=>$('photo').click();
  $('stage').ondragover=event=>{event.preventDefault();$('stage').classList.add('dragging')};
  $('stage').ondragleave=()=>$('stage').classList.remove('dragging');
  $('stage').ondrop=event=>{event.preventDefault();$('stage').classList.remove('dragging');open(event.dataTransfer.files[0])};

  function rotated(max){
    const angle=(settings.turn*90+settings.angle)*Math.PI/180,cos=Math.cos(angle),sin=Math.sin(angle);
    const sw=source.width,sh=source.height;
    const w=Math.abs(cos)*sw+Math.abs(sin)*sh,h=Math.abs(sin)*sw+Math.abs(cos)*sh;
    const s=Math.min(1,max/Math.max(w,h)),image=canvas(Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s)));
    const draw=ctx(image);
    draw.translate(image.width/2,image.height/2);draw.rotate(angle);
    draw.drawImage(source,-sw*s/2,-sh*s/2,sw*s,sh*s);
    return image;
  }
  function geometryFor(max,cache=true){
    const signature=JSON.stringify([max,settings.angle,settings.turn,settings.crop]);
    if(cache&&geometricCache?.signature===signature)return geometricCache;
    const input=rotated(Math.min(max*1.28,3800));
    const [width,height]=E.dimensions(settings.crop,input.width,input.height);
    const scale=Math.min(1,max/Math.max(width,height));
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    const image=canvas(w,h),draw=ctx(image);
    if(JSON.stringify(settings.crop)===JSON.stringify(E.full())){
      draw.drawImage(input,0,0,w,h);
    }else{
      const raw=ctx(input).getImageData(0,0,input.width,input.height),out=draw.createImageData(w,h);
      E.warp(raw.data,input.width,input.height,out.data,w,h,settings.crop);
      draw.putImageData(out,0,0);
    }
    const grainScale=E.clamp(Math.max(input.width,input.height)/Math.max(width,height),1,2.2);
    input.width=0;input.height=0;
    const result={signature,image,grainScale};
    if(cache)geometricCache=result;
    return result;
  }
  function renderImage(max,corrected,keep=true){
    const geometry=geometryFor(max,keep);
    if(!corrected)return geometry.image;
    if(isDelicious(settings.preset)){
      const adjustments={...DEFAULT_ADJ,...deliciousPresets[settings.preset]};
      for(const [control,field] of Object.entries(naturalControls))adjustments[field]=settings[control];
      for(const [control] of deliciousSliders)adjustments[control]=settings[control];
      const output=applyAdjustments(geometry.image,adjustments);
      if(!keep){geometry.image.width=0;geometry.image.height=0;}
      return output;
    }
    if(settings.preset==='natural'){
      const adjustments={...MuseNatural.defaults};
      for(const [control,field] of Object.entries(naturalControls))adjustments[field]=settings[control];
      const output=MuseNatural.applyAdjustments(geometry.image,adjustments);
      if(!keep)geometry.image.width=0;
      return output;
    }
    geometry.raw??=ctx(geometry.image).getImageData(0,0,geometry.image.width,geometry.image.height);
    geometry.profile??=E.paper(geometry.raw.data,geometry.image.width,geometry.image.height);
    const output=keep?canvas(geometry.image.width,geometry.image.height):geometry.image,draw=ctx(output);
    const data=keep?draw.createImageData(output.width,output.height):geometry.raw;
    if(keep)data.data.set(geometry.raw.data);
    E.tone(data.data,output.width,output.height,settings,geometry.profile,geometry.grainScale);
    draw.putImageData(data,0,0);
    return output;
  }
  function stampColor(image){
    if(settings.stampColor==='white')return '#ffffff';
    if(settings.stampColor==='custom')return settings.stampCustom;
    const sample=fit(image,56);
    return S.color(ctx(sample).getImageData(0,0,sample.width,sample.height).data);
  }
  function layout(w,h,max){
    return settings.stampEnabled?S.layout(w,h,settings,max):E.frame(w,h,settings.ratio,settings.border,max);
  }
  function compose(output,image,max,color){
    const f=layout(image.width,image.height,max);
    if(settings.stampEnabled)return S.draw(output,image,f,color||stampColor(image));
    output.width=f.w;output.height=f.h;
    const draw=ctx(output);
    draw.fillStyle='#fff';draw.fillRect(0,0,f.w,f.h);
    draw.imageSmoothingQuality='high';
    draw.drawImage(image,Math.floor((f.w-f.iw)/2),Math.floor((f.h-f.ih)/2),f.iw,f.ih);
    return f;
  }
  function signatureBox(f){
    if(!signature||!settings.signatureEnabled)return null;
    const width=signature.width,height=signature.height;
    const scale=Math.min(f.iw*settings.signatureSize/100/width,f.ih/height);
    const w=width*scale,h=height*scale;
    return {w,h,x:(f.w-f.iw)/2+(f.iw-w)*settings.signatureX/100,y:(f.h-f.ih)/2+(f.ih-h)*settings.signatureY/100};
  }
  function drawSignature(output,frame){
    const mark=signatureBox(frame);
    if(mark){const draw=ctx(output);draw.imageSmoothingQuality='high';draw.drawImage(signature,mark.x,mark.y,mark.w,mark.h)}
  }
  function signatureOverlay(){
    const handle=$('signature-handle'),f=previewFrame,mark=f&&signatureBox(f);
    handle.hidden=!(activeTab==='signature'&&mark);
    if(handle.hidden)return;
    handle.style.left=mark.x/f.w*100+'%';handle.style.top=mark.y/f.h*100+'%';
    handle.style.width=mark.w/f.w*100+'%';handle.style.height=mark.h/f.h*100+'%';
  }
  function showRaw(output,image){
    output.width=image.width;output.height=image.height;
    ctx(output).drawImage(image,0,0);
  }
  function fitDisplay(){
    const image=$('after'),stage=$('stage');
    if(!image.width||!source)return;
    const maxWidth=Math.max(1,stage.clientWidth-48),maxHeight=Math.max(1,stage.clientHeight-48);
    const width=Math.min(maxWidth,maxHeight*image.width/image.height,image.width);
    $('image-box').style.width=Math.max(1,Math.round(width*zoom))+'px';
    $('zoom-fit').textContent=zoom===1?'全体':Math.round(zoom*100)+'%';
    $('zoom-fit').disabled=zoom===1;
    $('zoom-out').disabled=zoom<=.5;$('zoom-in').disabled=zoom>=4;
  }
  function changeZoom(level,from,to=from){
    if(!source)return;
    const stage=$('stage'),box=$('image-box'),viewport=stage.getBoundingClientRect();
    const anchor=from||[viewport.left+viewport.width/2,viewport.top+viewport.height/2];
    to=to||anchor;
    const old=box.getBoundingClientRect();
    const x=(anchor[0]-old.left)/Math.max(1,old.width),y=(anchor[1]-old.top)/Math.max(1,old.height);
    zoom=E.clamp(level,.5,4);fitDisplay();
    const next=box.getBoundingClientRect();
    stage.scrollLeft+=next.left+x*next.width-to[0];
    stage.scrollTop+=next.top+y*next.height-to[1];
  }
  function updateSplit(){
    const value=$('split').value;
    $('before').style.clipPath='inset(0 '+(100-value)+'% 0 0)';
    $('divider').style.left=value+'%';
  }
  function toPreview(x,y){
    if(!cropProjection)return [x,y];
    const {matrix:[a,b,c,d,e,f,g,h],frame}=cropProjection;
    const aa=a-x*g,bb=b-x*h,dd=d-y*g,ee=e-y*h,det=aa*ee-bb*dd;
    const u=((x-c)*ee-bb*(y-f))/det,v=(aa*(y-f)-(x-c)*dd)/det;
    return [(Math.floor((frame.w-frame.iw)/2)+u*frame.iw)/frame.w,
      (Math.floor((frame.h-frame.ih)/2)+v*frame.ih)/frame.h];
  }
  function drawCorners(){
    const output=$('grid'),image=$('after'),draw=ctx(output);
    output.width=image.width;output.height=image.height;
    draw.strokeStyle='#fff';draw.lineWidth=Math.max(2,image.width*.004);draw.setLineDash([8,5]);draw.beginPath();
    const displayCrop=settings.crop.map(([x,y])=>toPreview(x,y));
    displayCrop.forEach(([x,y],i)=>{
      if(i===0)draw.moveTo(x*image.width,y*image.height);else draw.lineTo(x*image.width,y*image.height);
      handles[i].style.left=x*100+'%';handles[i].style.top=y*100+'%';
    });
    draw.closePath();
    if(!cropProjection){draw.save();draw.fillStyle='rgba(26,34,31,.43)';draw.rect(0,0,image.width,image.height);draw.fill('evenodd');draw.restore();}
    draw.beginPath();
    displayCrop.forEach(([x,y],i)=>{if(i===0)draw.moveTo(x*image.width,y*image.height);else draw.lineTo(x*image.width,y*image.height)});
    draw.closePath();draw.stroke();
  }
  function draw(){
    if(!source)return;
    try{
      previewFrame=null;cropProjection=null;
      const output=$('after'),before=$('before'),fullCrop=corners&&!cropPreview,split=!fullCrop&&view==='split';
      output.setAttribute('aria-label',corners?'トリミング範囲':view==='before'?'補正前のプレビュー':'補正後のプレビュー');
      $('image-box').classList.toggle('transparent',settings.stampEnabled&&!fullCrop&&view!=='before');
      before.hidden=!split;$('divider').hidden=!split;$('split-control').hidden=!split;$('corners').hidden=!corners;
      const previewMax=isDelicious(settings.preset)&&!fullCrop ? Number(settings.size)
        : settings.preset==='natural'&&!fullCrop
        ? Math.min(1600,Number(settings.size))
        : Math.min(1150,Math.max(650,Math.ceil($('stage').clientWidth*1.35)));
      if(fullCrop)showRaw(output,rotated(previewMax));
      else if(view==='before')showRaw(output,renderImage(previewMax,false));
      else{
        const image=renderImage(previewMax,true);
        const max=Math.min(previewMax,Number(settings.size));
        const color=settings.stampEnabled?stampColor(image):null;
        previewFrame=compose(output,image,max,color);drawSignature(output,previewFrame);
        if(split){compose(before,renderImage(previewMax,false),max,color);updateSplit()}
      }
      if(corners&&cropPreview){
        const frame=previewFrame||{w:output.width,h:output.height,iw:output.width,ih:output.height};
        cropProjection={matrix:E.matrix(settings.crop),frame};
      }
      if(corners)drawCorners();
      fitDisplay();signatureOverlay();
      const rad=(settings.turn*90+settings.angle)*Math.PI/180,c=Math.abs(Math.cos(rad)),s=Math.abs(Math.sin(rad));
      const [w,h]=E.dimensions(settings.crop,source.width*c+source.height*s,source.width*s+source.height*c);
      const frame=layout(w,h,Number(settings.size));
      $('dimensions').textContent='書き出し目安 '+frame.w+' × '+frame.h+' px';
      rendered=true;
    }catch{rendered=false;message('プレビューを作れませんでした。小さい写真で試してください。')}
  }
  function resetViewport(){
    zoom=1;
    $('stage').scrollLeft=0;
    $('stage').scrollTop=0;
  }
  const showView=mode=>{
    if(corners&&!cropPreview)resetViewport();
    view=mode;corners=false;cropPreview=false;cropProjection=null;update();schedule();
  };
  for(const button of views)button.onclick=()=>showView(button.dataset.view);
  $('zoom-out').onclick=()=>changeZoom(zoom/1.25);
  $('zoom-in').onclick=()=>changeZoom(zoom*1.25);
  $('zoom-fit').onclick=()=>changeZoom(1);
  $('split').oninput=updateSplit;
  window.addEventListener('resize',fitDisplay);
  function applyPreset(name){
    if(settings.layered&&presets[name]&&!usesMuseControls(name)){
      settings.preset=name;
      settings.lookStrength=100;
    }else setPreset(settings,name);
    if(!settings.strength)settings.strength=70;
    commit();showView('after');
    message('');
  }
  $('auto').onclick=()=>applyPreset('natural');
  for(const name of ['ratio','size','format','quality'])$(name).onchange=()=>{settings[name]=$(name).value;commit();showView('after')};
  const showStamp=()=>{commit();showView('after')};
  $('stamp-toggle').onclick=()=>{settings.stampEnabled=!settings.stampEnabled;showStamp()};
  $('stamp-shadow').onclick=()=>{settings.stampShadow=!settings.stampShadow;showStamp()};
  for(const button of stampColors)button.onclick=()=>{settings.stampColor=button.dataset.stampColor;showStamp()};
  $('stamp-custom').oninput=()=>{settings.stampCustom=$('stamp-custom').value;schedule()};
  $('stamp-custom').onchange=showStamp;
  $('angle').oninput=()=>{
    settings.angle=E.clamp(Number($('angle').value),...angles);
    settings.crop=E.full();$('angle-value').value=settings.angle+'°';schedule();
  };
  $('angle').onchange=()=>{commit();message('傾きを変更しました。必要なら四隅を合わせ直してください。')};
  function rotate(turn){
    if(!source||saving)return;
    if(view==='before')view='after';
    settings.turn=(settings.turn+turn+4)%4;
    settings.crop=turn>0?[settings.crop[3],settings.crop[0],settings.crop[1],settings.crop[2]].map(([x,y])=>[1-y,x]):
      [settings.crop[1],settings.crop[2],settings.crop[3],settings.crop[0]].map(([x,y])=>[y,1-x]);
    commit();schedule();
  }
  $('left').onclick=()=>rotate(-1);$('right').onclick=()=>rotate(1);
  function beginCrop(asRectangle){
    if(!source)return;
    if(asRectangle){
      const xs=settings.crop.map(point=>point[0]),ys=settings.crop.map(point=>point[1]);
      settings.crop=box(Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys));
      commit();
    }
    rectangle=asRectangle;corners=true;view='after';update();schedule();message('');
  }
  function selectTab(tab){
    if(!source||saving)return;
    activeTab=tab;
    if(tab==='crop'){if(!corners)cropPreview=true;corners=true;update();draw()}
    else{commit();showView('after')}
  }
  for(const [index,tab] of tabs.entries()){
    const button=$('tab-'+tab);
    button.onclick=()=>selectTab(tab);
    button.onkeydown=event=>{
      const next={ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1}[event.key];
      if(next===undefined)return;
      event.preventDefault();selectTab(tabs[next]);$('tab-'+tabs[next]).focus();
    };
  }
  $('crop-rectangle').onclick=()=>beginCrop(true);
  $('edit-corners').onclick=()=>beginCrop(false);
  $('crop-done').onclick=()=>{selectTab('filter');$('tab-filter').focus({preventScroll:true});message('切り抜いた画像を表示しています。範囲は「トリミング」で広げられます。')};
  $('crop-context').onclick=()=>{
    cropPreview=!cropPreview;resetViewport();update();draw();
  };
  $('clear-crop').onclick=()=>{settings.crop=E.full();commit();schedule()};
  $('detect').onclick=()=>{
    const image=rotated(180),data=ctx(image).getImageData(0,0,image.width,image.height);
    const crop=E.detect(data.data,image.width,image.height);
    if(!crop){message('紙の境目を見つけられませんでした。「四隅を合わせる」で調整できます。');return}
    settings.crop=crop;corners=true;rectangle=false;commit();schedule();
    message('紙の候補に四隅を合わせました。位置を確認して確定できます。');
  };
  function box(x1,y1,x2,y2){
    const l=Math.min(x1,x2),r=Math.max(x1,x2),t=Math.min(y1,y2),b=Math.max(y1,y2);
    return [[l,t],[r,t],[r,b],[l,b]];
  }
  function point(event){
    const rect=$('grid').getBoundingClientRect();
    const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
    if(!cropProjection)return [E.clamp(x,0,1),E.clamp(y,0,1)];
    const {matrix:[a,b,c,d,e,f,g,h],frame}=cropProjection;
    const u=(x*frame.w-Math.floor((frame.w-frame.iw)/2))/frame.iw;
    const v=(y*frame.h-Math.floor((frame.h-frame.ih)/2))/frame.ih;
    const scale=g*u+h*v+1;
    return [(a*u+b*v+c)/scale,(d*u+e*v+f)/scale];
  }
  function commitCrop(){
    commit();
    if(cropPreview)schedule();
  }
  const grid=$('grid');
  let drag=null,pinch=null;
  function touchPair(touches){
    const [a,b]=touches;
    return {mid:[(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2],distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)};
  }
  const stage=$('stage');
  stage.addEventListener('touchstart',event=>{
    if(!source||event.touches.length!==2)return;
    if(event.cancelable)event.preventDefault();
    if(drag){settings.crop=drag.previous;drag=null;if(corners)drawCorners()}
    pinch=touchPair(event.touches);
  },{passive:false});
  stage.addEventListener('touchmove',event=>{
    if(!pinch||event.touches.length!==2)return;
    if(event.cancelable)event.preventDefault();
    const next=touchPair(event.touches);
    if(pinch.distance>0&&next.distance>0)changeZoom(zoom*next.distance/pinch.distance,pinch.mid,next.mid);
    pinch=next;
  },{passive:false});
  const endPinch=event=>{if(event.touches.length===0)pinch=null};
  stage.addEventListener('touchend',endPinch);
  stage.addEventListener('touchcancel',endPinch);
  grid.onpointerdown=event=>{
    if(saving||pinch||!corners||drag||event.button!==0)return;
    const start=point(event),crop=settings.crop;
    if(!crop.every(([x,y],i)=>{
      const [nx,ny]=crop[(i+1)%4];
      return (nx-x)*(start[1]-y)-(ny-y)*(start[0]-x)>=0;
    }))return;
    const xs=crop.map(([x])=>x),ys=crop.map(([,y])=>y);
    drag={id:event.pointerId,start,previous:crop,limits:[-Math.min(...xs),1-Math.max(...xs),-Math.min(...ys),1-Math.max(...ys)]};
    if(event.cancelable)event.preventDefault();
    grid.setPointerCapture(event.pointerId);
  };
  function moveFrame(event){
    const [x,y]=point(event),[left,right,top,bottom]=drag.limits;
    const dx=E.clamp(x-drag.start[0],left,right),dy=E.clamp(y-drag.start[1],top,bottom);
    settings.crop=drag.previous.map(([px,py])=>[E.clamp(px+dx,0,1),E.clamp(py+dy,0,1)]);
    drawCorners();
  }
  grid.onpointermove=event=>{if(drag?.id===event.pointerId)moveFrame(event)};
  grid.onpointerup=event=>{
    if(drag?.id!==event.pointerId)return;
    moveFrame(event);drag=null;commitCrop();
  };
  grid.onpointercancel=grid.onlostpointercapture=event=>{
    if(drag?.id!==event.pointerId)return;
    drag=null;commitCrop();
  };
  function moveCorner(i,x,y){
    if(saving)return;
    let crop=clone(settings.crop);
    x=E.clamp(x,0,1);y=E.clamp(y,0,1);
    if(rectangle){
      const [opX,opY]=crop[(i+2)%4];
      const left=i===0||i===3,top=i<2;
      if((left?opX-x:x-opX)<.055||(top?opY-y:y-opY)<.055)return;
      crop=box(x,y,opX,opY);
    }else crop[i]=[x,y];
    if(!E.valid(crop))return;
    settings.crop=crop;drawCorners();
  }
  for(const [i,handle] of handles.entries()){
    let pointer=null;
    handle.onpointerdown=event=>{
      pointer=event.pointerId;handle.setPointerCapture(pointer);
    };
    handle.onpointermove=event=>{
      if(pinch||event.pointerId!==pointer)return;
      moveCorner(i,...point(event));
    };
    handle.onpointerup=handle.onpointercancel=event=>{
      if(event.pointerId!==pointer)return;
      pointer=null;commitCrop();
    };
    handle.onkeydown=event=>{
      const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
      if(!d)return;
      event.preventDefault();
      const [x,y]=settings.crop[i],m=event.shiftKey?.025:.006;
      moveCorner(i,x+d[0]*m,y+d[1]*m);commitCrop();
    };
  }
  function restore(to){
    if(!stack[to])return;
    step=to;settings=clone(stack[step]);forgetDownload();
    if(rectangle){const [a,b,c,d]=settings.crop;rectangle=a[1]===b[1]&&b[0]===c[0]&&c[1]===d[1]&&d[0]===a[0]}
    try{localStorage.setItem(key,JSON.stringify(encodeSettings(settings)))}catch{}
    update();schedule();
  }
  $('undo').onclick=()=>restore(step-1);$('redo').onclick=()=>restore(step+1);
  $('reset').onclick=()=>{settings=blank();rectangle=true;commit();selectTab('filter');message('元の写真に戻しました。')};
  async function saveImage(fromFilter=false){
    if(!source||saving)return;
    if(!rendered&&!fromFilter)return;
    const quickStatus=$('filter-save-status');
    const report=text=>{
      message(text);
      if(fromFilter){quickStatus.textContent=text;quickStatus.hidden=false;}
    };
    saving=true;$('editor').disabled=true;$('crop-tools').disabled=true;$('left').disabled=$('right').disabled=true;
    const {format,stampEnabled}=settings;
    const token=loadNumber,mime='image/'+format,quality=Number(settings.quality);
    const suffix=format==='jpeg'?'jpg':'png';
    const name=filename.replace(/\.[^.]+$/,'')+(stampEnabled?'-切手.':'-補正.')+suffix;
    report('保存用の画像を作成しています…');
    try{
      await new Promise(resolve=>setTimeout(resolve,30));
      if(token!==loadNumber)return;
      const max=Number(settings.size),output=canvas(1,1);
      const image=renderImage(max,true,false);
      drawSignature(output,compose(output,image,max));image.width=0;image.height=0;
      if(stampEnabled&&format==='jpeg'){
        const draw=ctx(output);
        draw.globalCompositeOperation='destination-over';
        draw.fillStyle='#fff';draw.fillRect(0,0,output.width,output.height);
      }
      const blob=await new Promise(resolve=>output.toBlob(resolve,mime,quality));
      output.width=0;output.height=0;
      if(!blob||blob.type!==mime)throw Error('encoding');
      if(token!==loadNumber)return;
      forgetDownload();activeDownload=URL.createObjectURL(blob);
      const preview=$('export-preview'),link=$('download');
      preview.classList.toggle('transparent',stampEnabled&&format==='png');
      preview.src=activeDownload;link.href=activeDownload;link.download=name;
      $('export-info').textContent=name+'（'+Math.max(1,Math.round(blob.size/1024)).toLocaleString('ja-JP')+' KB）';
      $('export-result').hidden=false;$('next-photo').hidden=false;
      link.click();
      message('ダウンロードを開始しました。保存先はブラウザや「ファイル」アプリで確認できます。');
      if(fromFilter)$('export-result').scrollIntoView({block:'start'});
      geometricCache=null;
    }catch{report('保存用の画像を作れませんでした。長辺を短くして再試行してください。')}
    finally{saving=false;$('editor').disabled=!source;$('crop-tools').disabled=!source;$('left').disabled=$('right').disabled=!source}
  }
  $('save').onclick=()=>saveImage();
  $('filter-save').onclick=()=>saveImage(true);
  $('example').onclick=()=>{
    ++loadNumber;
    const sample=new Image();
    const token=loadNumber;
    sample.onload=()=>{if(token===loadNumber)load(sample,'サンプル・葉っぱの習作.jpg')};
    sample.onerror=()=>message('サンプルを開けませんでした。');
    sample.src='./sample.jpg';
  };
  const signatureStatus=text=>{$('signature-status').textContent=text};
  function signatureStore(mode,operation){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('kamiiro-signatures',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('images');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const database=request.result,transaction=database.transaction('images',mode);
        const entry=operation(transaction.objectStore('images'));
        transaction.oncomplete=()=>{database.close();resolve(entry.result)};
        transaction.onabort=()=>{database.close();reject(transaction.error)};
      };
    });
  }
  async function decodeSignature(value){
    const url=typeof value==='string'?value:URL.createObjectURL(value);
    try{
      const image=new Image();
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url});
      return fit(image,3200);
    }finally{if(typeof value!=='string')URL.revokeObjectURL(url)}
  }
  async function restoreSignature(){
    const token=signatureRequest;
    try{
      let saved;
      try{saved=await signatureStore('readonly',store=>store.get('current'))}catch{}
      if(!saved)saved=localStorage.getItem(signatureKey);
      if(!saved||token!==signatureRequest)return;
      if(typeof saved==='string'&&!saved.startsWith('data:image/png;base64,'))return;
      const image=await decodeSignature(saved);
      if(token!==signatureRequest)return;
      signature=image;signatureStatus('記憶済みのサインを使えます。');update();schedule();
    }catch{}
  }
  $('signature-file').onchange=async event=>{
    const file=event.target.files[0];event.target.value='';
    if(!file)return;
    if(file.size>20*1024*1024){signatureStatus('20MB以下の画像を選んでください。');return}
    const token=++signatureRequest;
    try{
      const image=await decodeSignature(file);
      if(token!==signatureRequest)return;
      signature=image;settings.signatureEnabled=true;commit();showView('after');
      try{
        await signatureStore('readwrite',store=>store.put(file,'current'));
        if(token===signatureRequest)signatureStatus('元の画質でサインをこのブラウザに記憶しました。');
      }catch{if(token===signatureRequest)signatureStatus('端末に記憶できませんでした。開いている間は使えます。')}
    }catch{if(token===signatureRequest)signatureStatus('サイン画像を開けませんでした。')}
  };
  $('signature-toggle').onclick=()=>{
    settings.signatureEnabled=!settings.signatureEnabled;commit();showView('after');
  };
  for(const [name,x] of [['signature-bottom-left',6],['signature-bottom-right',94]]){
    $(name).onclick=()=>{
      settings.signatureX=x;settings.signatureY=94;commit();showView('after');
    };
  }
  $('signature-forget').onclick=async()=>{
    const token=++signatureRequest;
    try{
      localStorage.removeItem(signatureKey);
      if('indexedDB' in window)await signatureStore('readwrite',store=>store.delete('current'));
    }catch{if(token===signatureRequest)signatureStatus('記憶済みのサインを消せませんでした。');return}
    if(token!==signatureRequest)return;
    signature=null;settings.signatureEnabled=false;commit();showView('after');
    signatureStatus('記憶済みのサインを外しました。');
  };
  const markHandle=$('signature-handle');
  let markDrag=null;
  markHandle.onpointerdown=event=>{
    if(saving||pinch||!previewFrame||!signature)return;
    markDrag={id:event.pointerId,x:event.clientX,y:event.clientY,sx:settings.signatureX,sy:settings.signatureY};
    markHandle.setPointerCapture(event.pointerId);
  };
  markHandle.onpointermove=event=>{
    if(pinch||!markDrag||event.pointerId!==markDrag.id||!previewFrame)return;
    const f=previewFrame,mark=signatureBox(f),rect=$('image-box').getBoundingClientRect();
    if(!mark)return;
    settings.signatureX=Math.round(E.clamp(markDrag.sx+(event.clientX-markDrag.x)/rect.width*f.w/Math.max(1,f.iw-mark.w)*100,0,100));
    settings.signatureY=Math.round(E.clamp(markDrag.sy+(event.clientY-markDrag.y)/rect.height*f.h/Math.max(1,f.ih-mark.h)*100,0,100));
    update();signatureOverlay();schedule();
  };
  markHandle.onpointerup=markHandle.onpointercancel=event=>{
    if(event.pointerId===markDrag?.id){markDrag=null;commit()}
  };
  restoreSignature();
  update();
  if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{});
})();
