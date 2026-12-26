'use strict';
// Retire the previous multi-file app cache without touching artwork in IndexedDB.
const scope = new URL(self.registration.scope);
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
 const prefix = 'kami-sketch:' + scope.pathname + ':';
 const names = await caches.keys();
 await Promise.all(names.filter(name => name.startsWith(prefix)).map(name => caches.delete(name)));
 await self.registration.unregister();
})()));
