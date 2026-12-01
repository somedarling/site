'use strict';
const root=new URL('./',self.registration.scope), prefix='kamiiro:'+root.pathname+':', key=prefix+'12';
const assets=['./','./index.html','./style.css','./engine.js','./stamp.js','./app.js','./sample.jpg'].map(path=>new URL(path,root).href);
self.addEventListener('install',event=>event.waitUntil(caches.open(key).then(cache=>cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(value=>value.startsWith(prefix)&&value!==key).map(value=>caches.delete(value)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url),path=url.origin+url.pathname;
 if(event.request.method!=='GET'||!assets.includes(path))return;
 event.respondWith(caches.open(key).then(async cache=>(await cache.match(path))||fetch(event.request)));
});
