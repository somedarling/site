'use strict';

const Manuscripts = (() => {
 let connection;
 function open() {
  return connection ??= new Promise((resolve,reject)=>{
   const request = indexedDB.open('tsuzuri-novel-editor',2);
   request.onupgradeneeded = event => {
    const db = request.result;
    if (event.oldVersion < 1) db.createObjectStore('works',{keyPath:'id'});
    db.createObjectStore('media');
   };
   request.onsuccess = () => {
    const db = request.result;
    db.onversionchange = () => {db.close();connection = null;};
    resolve(db);
   };
   request.onerror = () => {connection = null;reject(request.error);};
  });
 }
 async function transaction(stores,mode,action) {
  const db = await open();
  return new Promise((resolve,reject)=>{
   const tx = db.transaction(stores,mode);
   const request = action(tx);
   tx.oncomplete = () => resolve(request?.result);
   tx.onabort = () => reject(tx.error ?? Error('端末に保存できませんでした。'));
  });
 }
 const key = (work,id) => [work,id];
 return {
  list:()=>transaction('works','readonly',tx=>tx.objectStore('works').getAll()),
  put:work=>transaction('works','readwrite',tx=>tx.objectStore('works').put(work)),
  asset:(work,id)=>transaction('media','readonly',tx=>tx.objectStore('media').get(key(work,id))),
  updateMedia:(work,items=[],removed=[])=>transaction(['works','media'],'readwrite',tx=>{
   const media=tx.objectStore('media');
   for (const [id,blob] of items) media.put(blob,key(work.id,id));
   for (const id of removed) media.delete(key(work.id,id));
   tx.objectStore('works').put(work);
  }),
  remove:id=>transaction(['works','media'],'readwrite',tx=>{
   tx.objectStore('works').delete(id);
   tx.objectStore('media').delete(IDBKeyRange.bound([id],[id,[]]));
  })
 };
})();
