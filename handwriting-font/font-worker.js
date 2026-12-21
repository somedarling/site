importScripts('engine.bundle.js?v=23');
self.onmessage = async ({data: {project, selected}}) => {
 let db;
 try {
  if (selected.some(char => project.glyphs[char]?.imageKey)) db = await Handwriting.openProjectStorage();
  let lastReport = -Infinity;
  const result = await Handwriting.buildFont(project, selected, progress => {
   const now = performance.now();
   if (progress.stage === 'generate' || progress.processed === selected.length || now - lastReport >= 100) {
    lastReport = now;
    self.postMessage({progress});
   }
  }, key => Handwriting.readStoredImage(db,key));
  if (result) self.postMessage({result}, [result.buffer]);
  else self.postMessage({result: null});
 } catch (error) {
  self.postMessage({error: error.message || 'フォントを書き出せませんでした。'});
 } finally { db?.close(); }
};
