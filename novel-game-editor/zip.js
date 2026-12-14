'use strict';

const StoredZip = (() => {
 const encoder=new TextEncoder(), max=0xffffffff;
 const table=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
  return n>>>0;
 });
 async function crc32(blob) {
  let value=0xffffffff;
  for(let offset=0;offset<blob.size;offset+=1024*1024){
   const data=new Uint8Array(await blob.slice(offset,offset+1024*1024).arrayBuffer());
   for(const byte of data)value=(value>>>8)^table[(value^byte)&255];
  }
  return (value^0xffffffff)>>>0;
 }
 function field(length) {
  const data=new Uint8Array(length), view=new DataView(data.buffer);
  return {data,u16:(p,v)=>view.setUint16(p,v,true),u32:(p,v)=>view.setUint32(p,v,true)};
 }
 async function write(files,progress=()=>{}) {
  if(files.length>=65535)throw Error('ZIPのファイル数が上限に達しました。');
  const local=[], central=[], names=new Set();
  let offset=0,directorySize=0;
  for(const [index,[name,blob]] of files.entries()){
   const path=encoder.encode(name);
   if(!path.length||path.length>=65535||names.has(name))throw Error('ZIPのファイル名が不正です。');
   names.add(name);
   if(blob.size>=max||offset+30+path.length+blob.size>=max)throw Error('ZIPが約4 GBの上限を超えています。');
   const crc=await crc32(blob);
   const h=field(30);h.u32(0,0x04034b50);h.u16(4,20);h.u16(6,0x800);h.u16(12,33);
   h.u32(14,crc);h.u32(18,blob.size);h.u32(22,blob.size);h.u16(26,path.length);
   const c=field(46);c.u32(0,0x02014b50);c.u16(4,20);c.u16(6,20);c.u16(8,0x800);c.u16(14,33);
   c.u32(16,crc);c.u32(20,blob.size);c.u32(24,blob.size);c.u16(28,path.length);c.u32(42,offset);
   local.push(h.data,path,blob);central.push(c.data,path);
   offset+=h.data.length+path.length+blob.size;
   directorySize+=c.data.length+path.length;
   progress(index+1,files.length);
  }
  if(offset+directorySize+22>=max)throw Error('ZIPが約4 GBの上限を超えています。');
  const end=field(22);end.u32(0,0x06054b50);end.u16(8,files.length);end.u16(10,files.length);
  end.u32(12,directorySize);end.u32(16,offset);
  return new Blob([...local,...central,end.data],{type:'application/zip'});
 }
 return {write};
})();
