importScripts('engine.bundle.js?v=20');
self.onmessage = async ({data: {project, selected}}) => {
 let db;
 try {
  if (selected.some(char => project.glyphs[char]?.imageKey)) db = await Handwriting.openProjectStorage();
  const result = await Handwriting.buildFont(project, selected, index => {
   if (index % 20 === 0) self.postMessage({progress:index});
  }, key => Handwriting.readStoredImage(db,key));
  if (result) self.postMessage({result}, [result.buffer]);
  else self.postMessage({result: null});
 } catch (error) {
  self.postMessage({error: error.message || 'フォントを書き出せませんでした。'});
 } finally { db?.close(); }
};
