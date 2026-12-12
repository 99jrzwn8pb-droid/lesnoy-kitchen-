(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.LesnoyViewerCrypto=factory();
})(globalThis,function(){
  'use strict';
  const version=1,max=700000,file='viewer-snapshot-v1.json',enc=new TextEncoder();
  const context=enc.encode('lesnoy:private-viewer:1459104420:v1');
  function to64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
  const from64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
  const codePattern=/^[A-Za-z0-9_-]{43}$/;
  function generate(){return to64(crypto.getRandomValues(new Uint8Array(32))).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'');}
  async function key(code,usage){
    if(!codePattern.test(code))throw Error('Неверный код просмотра.');
    return crypto.subtle.importKey('raw',from64(code.replaceAll('_','/').replaceAll('-','+')+'='),'AES-GCM',false,[usage]);
  }
  async function seal(code,serialized){
    const data=enc.encode(serialized);
    if(data.length>max)throw Error('Полная копия слишком большая. Закрытое обновление не выполнено.');
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const box=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context},await key(code,'encrypt'),data);
    return {version,iv:to64(iv),box:to64(new Uint8Array(box))};
  }
  function valid(x){
    return !!x&&x.version===version&&typeof x.iv==='string'&&/^[A-Za-z0-9+/]{16}$/.test(x.iv)&&
      typeof x.box==='string'&&x.box.length<=Math.ceil((max+16)/3)*4&&x.box.length>=24&&x.box.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(x.box)&&Object.keys(x).length===3;
  }
  async function unlock(code,x){
    if(!valid(x))throw Error('Закрытая копия повреждена.');
    let data;
    try{data=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(x.iv),additionalData:context},await key(code,'decrypt'),from64(x.box));}
    catch(_){throw Error('Код не подходит. Попроси владельца проверить код просмотра.');}
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  }
  return {file,generate,seal,valid,unlock,codePattern};
});
