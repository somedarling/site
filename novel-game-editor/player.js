'use strict';

(async ()=>{
 const status=document.getElementById('standalone-status');
 const message=document.getElementById('standalone-message');
 const reader=document.getElementById('reader');
 reader.addEventListener('cancel',event=>event.preventDefault());
 try {
  if(location.protocol==='file:'){
   throw Error('作品フォルダをHTTPSの静的サイト、またはPCのlocalhostで開いてください。');
  }
  const source=ReleasePack.httpSource('./game.pack?release='+encodeURIComponent(ReleaseConfig.revision));
  const {project,asset}=await ReleasePack.unpack(source,ReleaseConfig.key);
  document.title=project.title;
  NovelReader.open(project,undefined,{asset,standalone:true});
  status.hidden=true;
 }catch(error){
  message.textContent=error.message||'作品を読み込めませんでした。';
 }
})();
