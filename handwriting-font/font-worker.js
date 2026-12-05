importScripts('engine.bundle.js?v=6');
self.onmessage = async ({data: {project, selected}}) => {
 try {
  const result = await Handwriting.buildFont(project, selected, index => {
   if (index % 20 === 0) self.postMessage({progress:index});
  });
  if (result) self.postMessage({result}, [result.buffer]);
  else self.postMessage({result: null});
 } catch (error) {
  self.postMessage({error: error.message || 'フォントを書き出せませんでした。'});
 }
};
