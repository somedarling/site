'use strict';
const NovelTypeset=(()=>{
 const symbols=/｜([^｜《》［］\n]+)《([^｜《》［］\n]+)》|［＃縦中横：([^｜《》［］\n]+)］/gu;
 const graphemes=typeof Intl.Segmenter==='function'?new Intl.Segmenter('ja',{granularity:'grapheme'}):null;
 const chars=text=>graphemes?Array.from(graphemes.segment(text),item=>item.segment):Array.from(text);
 const annotation=text=>text&&text.trim()&&!/[｜《》［］\r\n]/u.test(text);
 function tokens(line){
  const result=[];
  const plain=text=>{for(const value of chars(text))result.push({value,units:1})};
  let end=0;
  for(const match of line.matchAll(symbols)){
   plain(line.slice(end,match.index));
   const [,base,ruby,tcy]=match;
   if(ruby&&annotation(base)&&annotation(ruby)){
    result.push({value:base,ruby,units:Math.max(chars(base).length,Math.ceil(chars(ruby).length/2))});
   }else if(tcy&&annotation(tcy)&&chars(tcy).length<=4){
    result.push({value:tcy,tcy:true,units:1});
   }else plain(match[0]);
   end=match.index+match[0].length;
  }
  plain(line.slice(end));return result;
 }
 const noStart=/^[、。，．？！：；・ー々…‥）〕］｝〉》」』】〙〗〟’”ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/u;
 const noEnd=/[（〔［｛〈《「『【〘〖〝‘“]$/u;
 function columns(line,max){
  const items=tokens(line),result=[];
  if(!items.length)return [[]];
  // Keep annotation groups together; exceptionally long groups can be shown as literal text.
  const safe=items.flatMap(t=>t.units>max?chars(t.ruby?'｜'+t.value+'《'+t.ruby+'》':t.value).map(value=>({value,units:1})):t);
  let first=0;
  while(first<safe.length){
   let n=first,tally=0;
   while(n<safe.length&&tally+safe[n].units<=max)tally+=safe[n++].units;
   if(n<safe.length){
    let split=n;
    while(split>first+1&&(noStart.test(safe[split].value)||noEnd.test(safe[split-1].value)))split--;
    if(!noStart.test(safe[split].value)&&!noEnd.test(safe[split-1].value))n=split;
   }
   result.push(safe.slice(first,n));first=n;
  }
  return result;
 }
 const specs={
  A:{size:'A6',font:10,line:1.85,margin:14,columns:0,frame:'none',heading:false,title:false,numbers:false,width:105,height:148},
  B:{size:'B6',font:10,line:1.85,margin:16,columns:0,frame:'none',heading:false,title:true,numbers:true,width:128,height:182},
  C:{size:'A6',font:10,line:1.95,margin:16,columns:0,frame:'corner',heading:true,title:true,numbers:true,width:105,height:148}
 };
 function metrics(options){
  const {width,height}=options.size==='B6'?specs.B:specs.A;
  const em=options.font*25.4/72,pitch=em*options.line;
  const cells=Math.floor((height-options.margin*2)/em);
  const maxColumns=Math.floor((width-options.margin*2)/pitch);
  return {width,height,cells,maxColumns,columns:Math.min(options.columns||maxColumns,maxColumns)};
 }
 function paginate(drafts,options,limit=Infinity){
  const m=metrics(options),pages=[];
  for(const draft of drafts){
   let page;
   function start(title=''){page={title,columns:[]};pages.push(page)}
   start(draft.title||'無題の原稿');
   let pageBreak=false;
   for(const line of draft.body.replace(/\r\n?/g,'\n').split('\n')){
    if(pages.length>limit)return pages;
    if(line==='［＃改ページ］'){
     if(page.columns.length)pageBreak=true;
     continue;
    }
    for(const col of columns(line,m.cells)){
     if(pageBreak||page.columns.length>=m.columns){start();pageBreak=false;}
     if(pages.length>limit)return pages;
     page.columns.push(col);
    }
   }
  }
  return pages;
 }
 function matches(drafts,query){
  if(!query)return [];
  const results=[];
  for(const {id,body} of drafts){
   let start=0;
   while((start=body.indexOf(query,start))>=0){
    results.push({id,start,end:start+query.length});start+=query.length;
   }
  }
  return results;
 }
 function replaced(body,spans,value){
  let offset=0;const parts=[];
  for(const {start,end} of spans){parts.push(body.slice(offset,start),value);offset=end}
  parts.push(body.slice(offset));return parts.join('');
 }
 return {tokens,chars,annotation,columns,metrics,paginate,specs,matches,replaced};
})();
if(typeof module!=='undefined')module.exports=NovelTypeset;
