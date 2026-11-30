'use strict';
const directory=new URL('./',self.registration.scope);
const prefix='hirameki-box:'+directory.pathname+':',cacheName=prefix+'2';
const addresses=['./','./index.html','./style.css','./data.js','./lexicon.js','./structures.js','./templates.js','./engine.js','./ui.js'].map(path=>new URL(path,directory).href);
self.addEventListener('install',event=>event.waitUntil(
 caches.open(cacheName).then(cache=>cache.addAll(addresses.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())
));
self.addEventListener('activate',event=>event.waitUntil(
 caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)))).then(()=>self.clients.claim())
));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url),canonical=url.origin+url.pathname;
 if(event.request.method!=='GET'||!addresses.includes(canonical))return;
 event.respondWith(caches.open(cacheName).then(async cache=>{
  if(event.request.mode==='navigate'){
   try{const response=await fetch(event.request);if(response.ok)return response}catch{}
  }
  return await cache.match(canonical)||fetch(event.request);
 }));
});
