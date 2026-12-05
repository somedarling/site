importScripts('engine.bundle.js?v=5');
self.onmessage = async ({data: {project, selected}}) => {
 try {
  const result = await Handwriting.buildFont(project, selected);
  if (result) self.postMessage({result}, [result.buffer]);
  else self.postMessage({result: null});
 } catch (error) {
  self.postMessage({error: error.message || 'フォントを書き出せませんでした。'});
 }
};
