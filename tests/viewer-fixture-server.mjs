import http from 'node:http';
import fs from 'node:fs/promises';
import {router} from '../viewer/worker.mjs';
import C from '../core.js';
import T from '../timesheet-core.js';
import V from '../viewer-crypto.js';

const code=V.generate(),week=C.monday(new Date()),month=week.slice(0,7),testdate=C.addDays(week,1);
const schedule=C.createState(week);
schedule.employees=[{id:'p-test',name:'Тестовый повар',phone:'',department:schedule.departments[0].id},{id:'s-test',name:'Тестовый оклад',phone:'',department:schedule.departments[0].id}];
schedule.weeks[week]={'p-test':['day','','','','','','']};
const book=T.createBook(month);
book.people={'p-test':{type:'shift',rate:5400},'s-test':{type:'salary',rate:50000}};
book.days={'p-test':{[week]:{value:1,confirmed:true,note:'Примечание синтетической смены'}}};
book.overrides={'p-test':{[month]:6750}};
const token='github_pat_fixtureONLYnotAREALtoken98765';
let files=new Map(),seq=0,revoked=false;
const pApi='https://api.github.com/repos/99jrzwn8pb-droid/-lesnoy-kitchen';
const meta={id:1459104420,private:true,visibility:'private',default_branch:'main',archived:false};
const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',png:'image/png',svg:'image/svg+xml'};
function raw(x){return x?Buffer.from(x.content,'base64').toString('utf8'):null;}
async function fixtureFetch(url,init){
  if(url===pApi)return Response.json(meta);
  if(!url.startsWith(pApi+'/contents/'))throw Error('wrong target in fixture');
  const name=url.slice((pApi+'/contents/').length).split('?')[0];const old=files.get(name);
  if(init.headers.Accept==='application/vnd.github.raw+json')return !old?new Response(null,{status:404}):init.headers['If-None-Match']===JSON.stringify(old.sha)?new Response(null,{status:304}):new Response(raw(old),{headers:{etag:JSON.stringify(old.sha)}});
  if(init.method==='PUT'){
    const {sha,content}=JSON.parse(init.body);
    if(sha!==old?.sha)return new Response(null,{status:409});
    files.set(name,{path:name,type:'file',encoding:'base64',sha:'rev-'+(++seq),content});
    return Response.json({ok:true});
  }
  return old?Response.json(old):new Response(null,{status:404});
}
const localAsset=async(root,path)=>{
  if(path==='/')path='/index.html';
  if(!/^\/(?:vendor\/)?[a-zA-Z0-9._-]+$/.test(path))return new Response(null,{status:404});
  try {const b=await fs.readFile(new URL('.'+path,root));return new Response(b,{headers:{'Content-Type':types[path.split('.').pop()]||'application/octet-stream'}});}
  catch{return new Response(null,{status:404});}
};
const owner=http.createServer(async(req,res)=>{
  const u=new URL(req.url,'http://localhost:38941'),path=u.pathname;
  if(path==='/fixture/bootstrap'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({schedule,book,code,testdate,keys:[C.STORAGE_KEY,T.STORAGE_KEY],token}));}
  if(path==='/fixture/revoke'){revoked=true;return res.end();}
  if(path==='/fixture/github'||path.startsWith('/fixture/github/')){
    const body=[];for await(const chunk of req)body.push(chunk);
    const r=await fixtureFetch(pApi+path.slice('/fixture/github'.length)+u.search,{method:req.method,headers:{},body:Buffer.concat(body).toString()});res.writeHead(r.status,Object.fromEntries(r.headers));return res.end(Buffer.from(await r.arrayBuffer()));
  }
  const r=await localAsset(new URL('../',import.meta.url),path);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
});
const reader=http.createServer(async(req,res)=>{
  const r=await router(new Request('http://localhost:38942'+req.url,{method:req.method,headers:req.headers}),{
    GITHUB_READ_TOKEN:'synthetic-fixture-only',
    ASSETS:{fetch:async r=>localAsset(new URL('../viewer/dist/',import.meta.url),new URL(r.url).pathname)}
  },{fetcher:fixtureFetch,authorize:r=>!revoked&&r.headers.get('cookie')==='fixture_view=1'});
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
});
owner.listen(38941,'127.0.0.1');reader.listen(38942,'127.0.0.1');
