'use strict';

const ReleasePack = (() => {
 const magic='TSZGCM01', headerSize=20, blockSize=1024*1024, tagSize=16;
 const bytes=new TextEncoder(), utf8=new TextDecoder('utf-8',{fatal:true});
 const marker=bytes.encode(magic);

 function secureCrypto() {
  if(!globalThis.crypto?.subtle)throw Error('作品の暗号化と再生には HTTPS または localhost での起動が必要です。');
  return crypto;
 }
 async function keyFor(raw) {
  return secureCrypto().subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']);
 }
 function cipherParams(header,sequence) {
  const iv=new Uint8Array(12);
  iv.set(header.subarray(8,16));
  new DataView(iv.buffer).setUint32(8,sequence);
  const additionalData=new Uint8Array(header.length+4);
  additionalData.set(header);
  new DataView(additionalData.buffer).setUint32(header.length,sequence);
  return {name:'AES-GCM',iv,additionalData,tagLength:128};
 }
 const countBlocks=size=>Math.ceil(size/blockSize);
 const storedSize=size=>size+countBlocks(size)*tagSize;
 function describe(project) {
  let offset=0,seq=1;
  const entries=project.assets.map(asset=>{
   const info={id:asset.id,offset,sequence:seq};
   offset+=storedSize(asset.size);
   seq+=countBlocks(asset.size);
   return info;
  });
  if (seq>0x100000000||!Number.isSafeInteger(offset)) throw Error('暗号化データのサイズが上限に達しました。');
  return entries;
 }
 async function pack(project,lookup,progress=()=>{}) {
  const web=secureCrypto();
  const raw=web.getRandomValues(new Uint8Array(32)), key=await keyFor(raw);
  const entries=describe(project), header=new Uint8Array(headerSize);
  header.set(marker);header.set(web.getRandomValues(new Uint8Array(8)),8);
  const manifest=bytes.encode(JSON.stringify({format:magic,version:1,project:Novel.backup(project),entries}));
  if(manifest.length+tagSize>0xffffffff)throw Error('シナリオ情報が大きすぎます。');
  new DataView(header.buffer).setUint32(16,manifest.length+tagSize);
  const seal=(plain,seq)=>web.subtle.encrypt(cipherParams(header,seq),key,plain);
  const output=[header,await seal(manifest,0)];
  const total=project.assets.reduce((n,a)=>n+a.size,0);
  let written=0;
  for(const [i,asset] of project.assets.entries()){
   const blob=await lookup(asset.id);
   if (!blob||blob.size!==asset.size) throw Error('素材「'+asset.name+'」を読み出せませんでした。');
   for(let pos=0,seq=entries[i].sequence;pos<blob.size;pos+=blockSize,seq++){
    const plain=await blob.slice(pos,pos+blockSize).arrayBuffer();
    output.push(await seal(plain,seq));
    written+=plain.byteLength;
    progress(written,total);
   }
  }
  return {key:btoa(String.fromCharCode(...raw)),data:new Blob(output)};
 }
 // A host with Range support sends only the blocks requested. With HTTP 200
 // we keep the encrypted response as a Blob and reuse it for later reads.
 function httpSource(url) {
  let full, size;
  return {
   get size(){return size;},
   async read(start,end){
    if(full)return exact(full.slice(start,end).arrayBuffer(),end-start);
    const response=await fetch(url,{headers:{Range:'bytes='+start+'-'+(end-1)}});
    if(response.status===206){
     const part=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range')||'');
     if(!part||+part[1]!==start||+part[2]!==end-1||!Number.isSafeInteger(+part[3])||
        +part[3]<end||(size!==undefined&&size!==+part[3]))throw Error('配布データの範囲情報が不正です。');
     size=+part[3];
     return exact(response.arrayBuffer(),end-start);
    }
    if(response.status!==200)throw Error('game.pack を読み込めません。作品一式を同じフォルダに配置してください。');
    const blob=await response.blob();
    if(size!==undefined&&size!==blob.size)throw Error('配布データのサイズが変更されました。');
    full=blob;size=blob.size;
    return exact(full.slice(start,end).arrayBuffer(),end-start);
   }
  };
 }
 async function exact(buffer,expected){
  const data=await buffer;
  if(data.byteLength!==expected)throw Error('配布データが途中で切れています。');
  return data;
 }
 async function unpack(source,encodedKey) {
  const web=secureCrypto(), header=new Uint8Array(await source.read(0,headerSize));
  if(!marker.every((value,i)=>header[i]===value))throw Error('game.pack の形式が異なります。');
  const raw=Uint8Array.from(atob(encodedKey),c=>c.charCodeAt(0));
  if(raw.length!==32)throw Error('作品の復号鍵が不正です。');
  const key=await keyFor(raw);
  const manifestSize=new DataView(header.buffer).getUint32(16);
  const start=headerSize+manifestSize;
  if (manifestSize<=tagSize||start>source.size)throw Error('作品の情報が途中で切れています。');
  async function open(buffer,sequence) {
   try{return await web.subtle.decrypt(cipherParams(header,sequence),key,buffer);}
   catch{throw Error('作品データを復号できません。ZIPを展開し直してください。');}
  }
  const manifest=JSON.parse(utf8.decode(await open(await source.read(headerSize,start),0)));
  if (manifest?.format!==magic||manifest.version!==1||!Array.isArray(manifest.entries))throw Error('作品の形式に対応していません。');
  const project=Novel.restore(manifest.project,{newSlot:false});
  const expected=describe(project), records=new Map();
  let end=start;
  for(const [i,h] of expected.entries()){
   const item=manifest.entries[i],asset=project.assets[i];
   if(!item||item.id!==h.id||item.offset!==h.offset||item.sequence!==h.sequence)throw Error('配布データの素材一覧が不正です。');
   end+=storedSize(asset.size);
   records.set(asset.id,{...h,asset});
  }
  if(end!==source.size||expected.length!==manifest.entries.length)throw Error('配布データの長さが一致しません。');
  return {
   project,
   async asset(id){
    const item=records.get(id);
    if(!item)return null;
    const {asset,sequence}=item;
    const pieces=[];
    for(let n=0,pos=start+item.offset;n<countBlocks(asset.size);n++){
     const length=Math.min(blockSize,asset.size-n*blockSize)+tagSize;
     pieces.push(await open(await source.read(pos,pos+length),sequence+n));
     pos+=length;
    }
    return new Blob(pieces,{type:asset.mime});
   }
  };
 }
 return {pack,unpack,httpSource};
})();
