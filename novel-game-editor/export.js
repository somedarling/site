'use strict';

const NovelExport = (() => {
 const resources=['model.js','media.js','pack.js','transitions.js','reader.js','player.js'];
 const blob=(content,type='text/plain;charset=utf-8')=>new Blob([content],{type});
 async function read(name){
  const result=await fetch('./'+name);
  if(!result.ok)throw Error('プレイヤーのファイル「'+name+'」を読み出せませんでした。');
  return result;
 }
 async function shell(){
  const raw=await (await read('index.html')).text();
  const original=new DOMParser().parseFromString(raw,'text/html');
  const player=original.querySelector('#reader'), panel=original.querySelector('#reader-panel');
  if(!player||!panel)throw Error('プレイヤーの画面を用意できませんでした。');
  player.querySelector('#reader-close').hidden=true;
  const tags=['key.js',...resources].map(name=>'<script src="./'+name+'" defer></script>').join('\n');
  return '<!doctype html>\n<html lang="ja"><head><meta charset="utf-8">'+
   '<meta name="viewport" content="width=device-width,initial-scale=1">'+
   '<meta name="theme-color" content="#292b2c">'+
   '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src \'self\' blob:; media-src \'self\' blob:; font-src \'self\' blob:; object-src \'none\'; base-uri \'none\'; form-action \'none\'">'+
   '<title>ノベルプレイヤー</title><link rel="stylesheet" href="./player.css">\n'+tags+
   '</head><body class="standalone"><main class="standalone-status" id="standalone-status">'+
   '<p role="status" id="standalone-message">作品を読み込んでいます…</p>'+
   '<noscript>この作品を読むには JavaScript を有効にしてください。</noscript></main>'+
   player.outerHTML+panel.outerHTML+'</body></html>';
 }
 async function build(input,progress){
  const project=NovelMedia.normalize(structuredClone(input));
  const warnings=Novel.issues(project);
  if(warnings.length)throw Error(warnings[0].text);
  NovelMedia.validateAssets(project);
  const used=NovelMedia.used(project);
  project.assets=project.assets.filter(asset=>used.has(asset.id));
  progress('プレイヤーを準備中…');
  const [html,style,files]=await Promise.all([
   shell(),read('style.css').then(r=>r.blob()),
   Promise.all(resources.map(async name=>[name,await (await read(name)).blob()]))
  ]);
  progress('シナリオと素材を暗号化中…');
  const encrypted=await ReleasePack.pack(project,id=>Manuscripts.asset(project.id,id),
   (written,total)=>progress('素材を暗号化中… '+Math.floor(written/total*100)+'%'));
  const key='const ReleaseConfig = '+JSON.stringify({key:encrypted.key,revision:Novel.id()})+';\n';
  const instructions='作品の公開方法\n\n'+
   'ZIPを展開し、すべてのファイルを同じフォルダに置きます。HTTPSの静的ホスティングや、PCのlocalhostからindex.htmlを開けます。\n'+
   'PCで確認するときは、展開先で python -m http.server 8090 を実行し、http://localhost:8090/ を開いてください。\n\n'+
   '本文や素材はgame.packに格納しています。再生に必要な鍵は同梱しているため、ブラウザ上での抽出を完全には防げません。\n';
  progress('ZIPを作成中…');
  return StoredZip.write([
   ['index.html',blob(html,'text/html')],['player.css',style],...files,
   ['key.js',blob(key,'text/javascript')],['game.pack',encrypted.data],['公開方法.txt',blob(instructions)]
  ],(i,total)=>progress('ZIPを作成中… '+i+' / '+total));
 }
 return {build};
})();
