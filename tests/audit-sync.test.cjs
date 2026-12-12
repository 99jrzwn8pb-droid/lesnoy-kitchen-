'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
let JSDOM;try{({JSDOM}=require('jsdom'));}catch{({JSDOM}=require('/tmp/lesnoy-dom-qa/node_modules/jsdom'));}
const root=require('./site-path.cjs'),Sync=require(root('private-shift-sync.js'));
const D='3747f287-951f-4ac3-8ceb-d5fef0b921ad',ID='cf205712-b915-408f-9bea-81461fa630ba';
const KEY='lesnoy:private-shift-connection:v1',DEVICE='lesnoy:remote-timesheet-device:v1';
function fixture(t,lock,viewer){
 const dom=new JSDOM('<button id="data-menu"></button>',{url:'https://test.invalid/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window;t.after(()=>w.close());w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;
 for(const name of ['core.js','timesheet-core.js'])w.eval(fs.readFileSync(root(name),'utf8'));
 const s=w.LesnoyCore.createState(new w.Date()),b=w.LesnoyTimesheetCore.createBook();s.employees=[{id:'p',name:'Тестовый повар',phone:'СКРЫТО',department:'hot'}];s.weeks[s.selectedWeek]={p:['day','','','','','','']};b.roster=[{id:'p',name:'Тестовый повар',role:'Повар'}];b.people.p={type:'shift',rate:12345};
 w.localStorage.setItem(w.LesnoyCore.STORAGE_KEY,JSON.stringify(s));w.localStorage.setItem(w.LesnoyTimesheetCore.STORAGE_KEY,JSON.stringify(b));
 let poll;w.setInterval=fn=>{poll=fn;return 1;};if(lock)Object.defineProperty(w.navigator,'locks',{value:{request:async(_,opts,fn)=>fn(lock.available?{}:null)}});
 const files=new Map([['timesheet-device.json',{v:1,device:D}]]),writes=[],requests=[];let failWrite=false;
 w.fetch=async(url,init={})=>{requests.push([url,init.method||'GET']);if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',default_branch:'main'})};const file=url.split('/').pop().split('?')[0];if(init.method==='PUT'){if(failWrite){failWrite=false;return {ok:false,status:409};}const data=JSON.parse(init.body);files.set(file,Buffer.from(data.content,'base64').toString('utf8'));writes.push(file);return {ok:true};}if(!files.has(file))return {ok:false,status:404};const data=files.get(file);return {ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(typeof data==='string'?data:JSON.stringify(data)).toString('base64')})};};
 if(viewer)w.LesnoyViewerCrypto=viewer;
 w.eval(fs.readFileSync(root('private-shift-sync.js'),'utf8'));
 const tick=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));};
 return {w,s,b,files,writes,requests,tick,poll:()=>poll(),fail:()=>{failWrite=true;}};
}
test('audit: private snapshot separates green and NG without phones, rates or notes',t=>{
 const h=fixture(t),m=h.b.selectedMonth;h.b.days.p={[m+'-01']:{value:.5,confirmed:true,note:'СКРЫТАЯ ЗАМЕТКА',marked:true},[m+'-02']:{value:1.5,confirmed:false,note:'',marked:'ng'}};
 const result=h.w.LesnoyShiftSnapshot.build(h.w.LesnoyCore,h.w.LesnoyTimesheetCore,h.w.JSON.parse(JSON.stringify(h.s)),h.w.JSON.parse(JSON.stringify(h.b)),m+'-01',m+'-28');assert.equal(result.count,3);assert.match(result.csv,/Отметка/);assert.match(result.csv,/Допсмена/);assert.match(result.csv,/НГ/);assert.doesNotMatch(result.csv,/СКРЫТО|12345|СКРЫТАЯ ЗАМЕТКА/);
});
test('audit: automatic copy propagates deletion of the last shift and retries a failed write',async t=>{
 const h=fixture(t);h.w.localStorage.setItem(KEY,'github_pat_'+'x'.repeat(30));h.w.localStorage.setItem(DEVICE,D);h.fail();h.poll();await h.tick();assert.equal(h.files.has('shifts.csv'),false);h.poll();await h.tick();assert.ok(h.files.get('shifts.csv').includes('Тестовый повар'));
 h.s.weeks={};h.w.localStorage.setItem(h.w.LesnoyCore.STORAGE_KEY,JSON.stringify(h.s));h.poll();await h.tick();assert.equal(h.files.get('shifts.csv').trim().split('\r\n').length,1);const writes=h.writes.length;h.poll();await h.tick();assert.equal(h.writes.length,writes);
});
test('audit: another tab holding the sync lock prevents concurrent outbound work',async t=>{
 const lock={available:false},h=fixture(t,lock);h.w.localStorage.setItem(DEVICE,D);h.w.localStorage.setItem(KEY,'github_pat_'+'x'.repeat(30));h.poll();await h.tick();assert.equal(h.requests.length,0);lock.available=true;h.poll();await h.tick();assert.ok(h.files.has('shifts.csv'));
});
test('audit: command deadlines, device, excessive lifetimes and malformed timestamps are rejected',()=>{
 const command={v:1,id:ID,device:D,expires:new Date(Date.now()+60000).toISOString(),allowFacts:false,edits:[]};assert.equal(Sync.isCommand(command,D),true);
 for(const patch of [{device:'wrong'},{expires:new Date(Date.now()-1).toISOString()},{expires:new Date(Date.now()+86401000).toISOString()},{expires:'December 99, 2026'},{expires:123}])assert.equal(Sync.isCommand({...command,...patch},D),false);
});
test('audit: receipt history prevents replay of an older command after a newer command',async t=>{
 const h=fixture(t);h.w.localStorage.setItem(DEVICE,D);let applied=0;h.w.LesnoyTimesheet={applyRemoteShifts:()=>({state:'applied',changed:++applied})};
 const command={v:1,id:ID,device:D,expires:new Date(Date.now()+60000).toISOString(),allowFacts:false,edits:[]};h.files.set('timesheet-inbox.json',command);
 const run=()=>Sync.remoteStep(h.w,h.w.localStorage,h.w.fetch,'github_pat_'+'x'.repeat(30),D);await run();h.files.set('timesheet-inbox.json',{...command,id:'a93da007-d2e2-44af-8658-cbdfe7a0eab9'});await run();h.files.set('timesheet-inbox.json',command);const receipt=await run();assert.equal(applied,2);assert.equal(receipt.last.id,ID);assert.equal(receipt.last.changed,1);
});
test('audit: a foreign-device receipt does not falsely confirm this device command',async t=>{
 const h=fixture(t);h.w.localStorage.setItem(DEVICE,D);let applied=0;h.w.LesnoyTimesheet={applyRemoteShifts:()=>({state:'applied',changed:++applied})};h.files.set('timesheet-inbox.json',{v:1,id:ID,device:D,expires:new Date(Date.now()+60000).toISOString(),allowFacts:false,edits:[]});h.files.set('timesheet-outbox.json',{id:ID,device:'a93da007-d2e2-44af-8658-cbdfe7a0eab9',state:'applied'});
 const r=await Sync.remoteStep(h.w,h.w.localStorage,h.w.fetch,'github_pat_'+'x'.repeat(30),D);assert.equal(applied,1);assert.equal(r.last.device,D);
});

test('audit: an already-saved command can acknowledge after expiry, but no new expired command is applied',async t=>{
 const h=fixture(t);h.w.localStorage.setItem(DEVICE,D);let applied=0;h.w.LesnoyTimesheet={applyRemoteShifts:()=>({state:'applied',changed:++applied})};const command={v:1,id:ID,device:D,expires:new Date(Date.now()+60000).toISOString(),allowFacts:false,edits:[]};h.files.set('timesheet-inbox.json',command);
 const run=()=>Sync.remoteStep(h.w,h.w.localStorage,h.w.fetch,'github_pat_'+'x'.repeat(30),D);await run();command.expires=new Date(Date.now()-1000).toISOString();const receipt=await run();assert.equal(receipt.last.state,'applied');assert.equal(applied,1);command.id='a93da007-d2e2-44af-8658-cbdfe7a0eab9';assert.equal(await run(),null);assert.equal(applied,1);
});

test('audit: a different registered device cannot overwrite the private snapshot even when it has a valid token',async t=>{
 const h=fixture(t);h.files.set('timesheet-device.json',{v:1,device:'a93da007-d2e2-44af-8658-cbdfe7a0eab9'});h.files.set('shifts.csv','previous registered device snapshot');h.w.localStorage.setItem(KEY,'github_pat_'+'x'.repeat(30));h.w.localStorage.setItem(DEVICE,D);h.w.LesnoyTimesheet={applyRemoteShifts:()=>{throw Error('must not run');}};h.poll();await h.tick();assert.equal(h.files.get('shifts.csv'),'previous registered device snapshot');assert.equal(h.writes.length,0);assert.match(h.w.document.querySelector('.private-sync-status').textContent,/другом браузере/);
});

test('audit: snapshot-only secondary browser cannot overwrite a registered main device copy',async t=>{
 const h=fixture(t);h.files.set('shifts.csv','registered owner snapshot');h.w.localStorage.setItem(KEY,'github_pat_'+'x'.repeat(30));h.poll();await h.tick();assert.equal(h.files.get('shifts.csv'),'registered owner snapshot');assert.equal(h.writes.length,0);assert.match(h.w.document.querySelector('.private-sync-status').textContent,/другим браузером/);
});

test('audit: if the local intent cannot be saved, the remote command never changes data',async t=>{
 const h=fixture(t);h.w.localStorage.setItem(DEVICE,D);let applied=0;h.w.LesnoyTimesheet={applyRemoteShifts:()=>({state:'applied',changed:++applied})};h.files.set('timesheet-inbox.json',{v:1,id:ID,device:D,expires:new Date(Date.now()+60000).toISOString(),allowFacts:false,edits:[]});const storage={getItem:k=>h.w.localStorage.getItem(k),setItem:(k,v)=>{if(k==='lesnoy:remote-timesheet-pending:v1')throw Error('QuotaExceeded');h.w.localStorage.setItem(k,v);},removeItem:k=>h.w.localStorage.removeItem(k)};
 await assert.rejects(Sync.remoteStep(h.w,storage,h.w.fetch,'github_pat_'+'x'.repeat(30),D),/Quota/);assert.equal(applied,0);
});

test('audit: encrypted viewer publishing is preserved and cannot bypass ownership on an unchanged CSV',async t=>{
 const viewer={file:'viewer-snapshot-v1.json',seal:async(code,value)=>({syntheticEnvelope:value})};const h=fixture(t,null,viewer);h.w.localStorage.setItem(KEY,'github_pat_'+'x'.repeat(30));h.w.localStorage.setItem(DEVICE,D);h.w.localStorage.setItem('lesnoy:private-viewer-code:v1','a'.repeat(43));h.poll();await h.tick();assert.ok(h.writes.includes(viewer.file));
 const payload=JSON.parse(h.files.get(viewer.file)).syntheticEnvelope;assert.equal(JSON.parse(payload).schedule.employees[0].phone,'');assert.equal(JSON.parse(payload).timesheet.people.p.rate,12345);
 const count=h.writes.filter(p=>p===viewer.file).length;h.files.set('timesheet-device.json',{v:1,device:'a93da007-d2e2-44af-8658-cbdfe7a0eab9'});const old=h.w.Date.now();h.w.Date.now=()=>old+11000;h.w.localStorage.setItem('lesnoy:private-viewer-code:v1','b'.repeat(43));h.poll();await h.tick();assert.equal(h.writes.filter(p=>p===viewer.file).length,count);assert.match(h.w.document.querySelector('[data-viewer-status]').textContent,/другим браузером/);
});
