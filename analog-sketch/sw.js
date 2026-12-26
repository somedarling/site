'use strict';
const scope=new URL(self.registration.scope);
const key='kami-sketch:'+scope.pathname+':31-selection-toggle';
const urls=['./','./index.html','./runtime-v31/style.css','./runtime-v31/water.js','./runtime-v31/graphite.js','./runtime-v31/dry-media.js','./runtime-v31/gradient.js','./runtime-v31/selection.js','./runtime-v31/engine.js','./runtime-v31/color-picker.js','./runtime-v31/layer-color.js','./runtime-v31/app.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'].map(path=>new URL(path,scope).href);
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(key).then(cache=>cache.addAll(urls)).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
 event.waitUntil(caches.keys().then(list=>Promise.all(list.filter(name=>name.startsWith('kami-sketch:'+scope.pathname+':')&&name!==key).map(name=>caches.delete(name)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);url.search='';
 if(!urls.includes(url.href))return;
 event.respondWith(caches.open(key).then(async cache=>{
  if(event.request.mode==='navigate'){
   try{const response=await fetch(event.request);if(response.ok)return response;}catch{}
   return (await cache.match(new URL('./',scope).href))||Response.error();
  }
  return (await cache.match(url.href))||fetch(event.request);
 }));
});
