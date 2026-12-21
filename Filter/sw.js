'use strict';
const root=new URL('./',self.registration.scope);
const prefix='kamiiro:'+root.pathname+':',key=prefix+'32';
const documents=['./','./index.html'].map(path=>new URL(path,root).href);
const files=['./style.css?v=32','./engine.js?v=32','./stamp.js?v=32','./muse-natural.js?v=32','./delicious-filter.js?v=32','./app.js?v=32','./sample.jpg'].map(path=>new URL(path,root).href);
self.addEventListener('install',event=>event.waitUntil(
  caches.open(key).then(cache=>cache.addAll([...documents,...files].map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting())
));
self.addEventListener('activate',event=>event.waitUntil(
  caches.keys().then(keys=>Promise.all(keys.filter(value=>value.startsWith(prefix)&&value!==key).map(value=>caches.delete(value)))).then(()=>self.clients.claim())
));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url),page=url.origin+url.pathname;
  if(event.request.method!=='GET')return;
  if(event.request.mode==='navigate'&&documents.includes(page)){
    event.respondWith(fetch(event.request,{cache:'no-cache'}).then(response=>{
      if(!response.ok)throw Error('navigation');
      return response;
    }).catch(async()=> (await caches.open(key)).match(page)));
  }else if(files.includes(url.href)){
    event.respondWith(caches.open(key).then(async cache=>(await cache.match(url.href))||fetch(event.request)));
  }
});
