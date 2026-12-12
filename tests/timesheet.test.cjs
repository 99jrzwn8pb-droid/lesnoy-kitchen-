'use strict';
// DOM integration with the production HTML, event handlers and calculation core.
// Browser layout, native share sheets and touch interactions still require device QA.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let jsdom, canvas;
try { jsdom = require('jsdom'); } catch { jsdom = require('/tmp/lesnoy-dom-qa/node_modules/jsdom'); }
try { canvas = require('@napi-rs/canvas'); } catch { canvas = require('/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas'); }
const {JSDOM, VirtualConsole} = jsdom;
const site = fs.existsSync(path.join(__dirname, '../site/index.html')) ? path.join(__dirname, '../site') : path.join(__dirname, '..');
const Core = require(path.join(site, 'core.js'));
const Monthly = require(path.join(site, 'timesheet-core.js'));
const WEEKLY = 'lesnoy-kitchen:v1';
const MONTHLY = Monthly.STORAGE_KEY;
function fixture() {
  const state = Core.createState(new Date('2026-11-16T12:00:00Z'));
  state.employees = [{id:'test-shift',name:'Тестовый повар',phone:'',department:state.departments[0].id}, {id:'test-salary',name:'Тестовый помощник',phone:'',department:state.departments[0].id}];
  state.selectedWeek = '2026-11-16';
  state.weeks = {'2026-11-16': {'test-shift':['day','','','','','',''], 'test-salary':['','day','','','','','']}};
  return Core.validateState(state);
}
function storageFixture() {
  const book = Monthly.createBook('2026-11');
  book.people = {'test-shift':{type:'shift',rate:1200}, 'test-salary':{type:'salary',rate:41000}};
  return new Map([[WEEKLY, JSON.stringify(fixture())], [MONTHLY, JSON.stringify(book)]]);
}
function harness(t, shared = storageFixture()) {
  const errors = [], downloads = [], shares = [], requests = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(fs.readFileSync(path.join(site,'index.html'),'utf8'), {url:'https://lesnoy.example/kitchen/', runScripts:'outside-only', pretendToBeVisual:true, virtualConsole:vc});
  const w = dom.window;
  let failWrites = false;
  Object.defineProperty(w, 'localStorage', {value:{getItem:key=>shared.get(key) ?? null, setItem(key,value) { if(typeof failWrites==='function' ? failWrites(key,value) : failWrites) throw new Error('QuotaExceededError'); shared.set(key,String(value)); }, removeItem:key=>shared.delete(key)}});
  w.TextDecoder = globalThis.TextDecoder;
  w.confirm = () => true;
  w.alert = () => {};
  w.fetch = (...args) => { requests.push(args); throw new Error('Unexpected network request'); };
  w.HTMLDialogElement.prototype.showModal = function(){ this.setAttribute('open',''); };
  w.HTMLDialogElement.prototype.close = function(){ this.removeAttribute('open'); this.dispatchEvent(new w.Event('close')); };
  w.HTMLElement.prototype.scrollIntoView = function(){};
  w.URL.createObjectURL = blob => {downloads.push(blob); return 'blob:test-'+downloads.length;};
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function(){};
  Object.defineProperty(w.navigator,'canShare',{configurable:true,value:()=>true});
  Object.defineProperty(w.navigator,'share',{configurable:true,value:async payload=>shares.push(payload)});
  const native = new WeakMap();
  function backing(el) { if(!native.has(el)) native.set(el,canvas.createCanvas(el.width,el.height)); const c=native.get(el); if(c.width!==el.width)c.width=el.width;if(c.height!==el.height)c.height=el.height;return c; }
  for (const dimension of ['width','height']) {
    const descriptor=Object.getOwnPropertyDescriptor(w.HTMLCanvasElement.prototype,dimension);
    Object.defineProperty(w.HTMLCanvasElement.prototype,dimension,{...descriptor,set(value){descriptor.set.call(this,value);if(native.has(this))native.get(this)[dimension]=descriptor.get.call(this);}});
  }
  w.HTMLCanvasElement.prototype.getContext = function(kind){ return backing(this).getContext(kind); };
  w.HTMLCanvasElement.prototype.toBlob = function(callback,type='image/png'){ callback(new w.Blob([backing(this).toBuffer(type)],{type})); };
  w.HTMLCanvasElement.prototype.toDataURL = function(type='image/png'){return backing(this).toDataURL(type);};
  for(const id of ['table-scroll','ts-body']) {
    const el=w.document.getElementById(id); if(!el)continue;
    Object.defineProperties(el,{clientWidth:{get:()=>360},clientHeight:{get:()=>460}});
    el.getBoundingClientRect=()=>({left:0,top:0,right:360,bottom:460,width:360,height:460});
    el.setPointerCapture=()=>{};el.releasePointerCapture=()=>{};
  }
  w.addEventListener('error',event=>errors.push(event.error?.message || event.message));
  for(const file of ['core.js','png.js','viewport.js','notice.js','app.js','timesheet-core.js','timesheet-io.js','timesheet-viewport.js','timesheet.js','today-header.js','employee-search.js']) w.eval(fs.readFileSync(path.join(site,file),'utf8')+'\n//# sourceURL='+file);
  t.after(()=>{w.close();assert.deepEqual(errors,[],'No uncaught DOM errors');assert.deepEqual(requests,[],'Monthly editing works offline');});
  const q=selector=>{const el=w.document.querySelector(selector);assert.ok(el,'Expected DOM element '+selector);return el;};
  const click=selector=>q(selector).click();
  const submit=(selector,fields)=>{const form=q(selector);for(const [name,value] of Object.entries(fields)){const el=form.elements.namedItem(name);assert.ok(el,'Expected field '+name);if(el.type==='checkbox')el.checked=value;else el.value=value;}form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));};
  const month=value=>{q('#ts-month').value=value;q('#ts-month').dispatchEvent(new w.Event('change',{bubbles:true}));};
  const read=()=>JSON.parse(JSON.stringify(w.LesnoyTimesheet.getBook()));
  const cell=(id,date)=>`[data-ts-person="${id}"][data-date="${date}"]`;
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  click('#ts-open'); month('2026-11');
  return {w,q,click,submit,month,read,cell,tick,shared,downloads,shares,setFailWrites:value=>{failWrites=value;}};
}

test('monthly navigation and edits preserve the exact saved weekly schedule', t=>{
  const shared=storageFixture(), original=shared.get(WEEKLY), h=harness(t,shared);
  assert.equal(h.q('#schedule-panel').hidden,true);
  h.click('[data-ts-brush="0.5"]');h.click(h.cell('test-shift','2026-11-03'));
  assert.equal(h.read().days['test-shift']['2026-11-03'].value,.5);
  const table=h.q('#ts-table');h.click('#ts-next');assert.equal(h.q('#ts-month').value,'2026-12');assert.equal(h.q('#ts-table'),table,'Navigation preserves the table element');
  h.click('#ts-prev');h.click('#ts-back');assert.equal(h.q('#schedule-panel').hidden,false);
  assert.equal(shared.get(WEEKLY),original,'Monthly actions must not rewrite weekly storage');
});

test('fractional confirmed shifts, draft cells, fixed salary, manual pay and undo use real calculations', t=>{
  const h=harness(t);
  h.q('#ts-brush-confirmed').checked=true;
  h.click('[data-ts-brush="0.5"]');h.click(h.cell('test-shift','2026-11-03'));
  h.click('[data-ts-brush="1.5"]');h.click(h.cell('test-shift','2026-11-04'));
  h.q('#ts-brush-confirmed').checked=false;
  h.click('[data-ts-brush="1"]');h.click(h.cell('test-shift','2026-11-05'));
  let sum=Monthly.totals(h.read(),'test-shift','2026-11');
  assert.equal(sum.shifts,2);assert.equal(sum.draftShifts,1);assert.equal(sum.amount,2400);
  assert.equal(Monthly.totals(h.read(),'test-salary','2026-11').amount,41000);
  h.click(h.cell('test-shift','2026-11-03'));h.submit('#ts-cell-form',{value:'1.5',confirmed:true,note:'Тестовая корректировка'});
  assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,3600);
  h.click('#ts-undo-action');assert.equal(h.read().days['test-shift']['2026-11-03'].value,.5);
  h.click('[data-pay="test-shift"]');h.submit('#ts-pay-form',{amount:'1777.25'});
  assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,1777.25);
  h.click('[data-pay="test-shift"]');h.submit('#ts-pay-form',{amount:''});
  assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,2400);
});

test('weekly import creates drafts once and preserves a confirmed correction', t=>{
  const h=harness(t), original=h.shared.get(WEEKLY);
  h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
  assert.equal(h.read().days['test-shift']['2026-11-16'].confirmed,false);
  h.click(h.cell('test-shift','2026-11-16'));h.submit('#ts-cell-form',{value:'1.5',confirmed:true,note:'Тестовая фактическая смена'});
  h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
  assert.deepEqual(h.read().days['test-shift']['2026-11-16'],{value:1.5,confirmed:true,note:'Тестовая фактическая смена'});
  assert.equal(h.shared.get(WEEKLY),original);
});

test('month-specific profiles survive navigation and reload without altering earlier payroll', t=>{
  const h=harness(t);
  h.click('[data-ts-brush="1"]');h.q('#ts-brush-confirmed').checked=true;h.click(h.cell('test-shift','2026-11-03'));
  h.month('2026-12');h.click('[data-rate="test-shift"]');h.submit('#ts-person-form',{name:'Тестовый повар',role:'Повар',type:'shift',rate:'1500'});
  h.q('#ts-brush-confirmed').checked=true;h.click(h.cell('test-shift','2026-12-03'));
  assert.equal(Monthly.totals(h.read(),'test-shift','2026-12').amount,1500);
  assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,1200);
  const reloaded=harness(t,h.shared);reloaded.month('2026-12');
  assert.equal(Monthly.totals(reloaded.read(),'test-shift','2026-12').amount,1500);
  assert.equal(Monthly.totals(reloaded.read(),'test-shift','2026-11').amount,1200);
});

function realm(h,value) {return h.w.JSON.parse(JSON.stringify(value));}
function bytes(h,blob) {return new Promise((resolve,reject)=>{const reader=new h.w.FileReader();reader.onload=()=>resolve(Buffer.from(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsArrayBuffer(blob);});}

test('malformed restore and duplicate roster IDs leave both stores and the visible book unchanged', async t=>{
  const h=harness(t), book=h.read(), stores=new Map(h.shared);
  const malformed={...book,days:{'test-shift':{'2026-11-03':{value:9,confirmed:true,note:''}}}};
  assert.throws(()=>h.w.LesnoyTimesheet.importData(realm(h,malformed),{skipConfirm:true}));
  const duplicate={...book,roster:[{id:'duplicate',name:'Первый тест',role:''},{id:'duplicate',name:'Второй тест',role:''}]};
  assert.throws(()=>h.w.LesnoyTimesheet.importData(realm(h,duplicate),{skipConfirm:true}));
  await h.w.LesnoyTimesheet.importFile({name:'broken.json',size:8,text:async()=>'{broken'});
  assert.deepEqual(h.read(),book);assert.deepEqual(h.shared,stores);
});

test('combined restore rolls back both stores on partial failure and then restores both on success', t=>{
  const h=harness(t), before=h.read(), stores=new Map(h.shared), incoming=h.read(), schedule=fixture();
  incoming.days['test-shift']={'2026-11-09':{value:1.5,confirmed:true,note:'Из тестовой копии'}};
  schedule.employees[0].name='Другой тестовый повар';
  const combined=realm(h,{type:'lesnoy-combined-backup',version:1,timesheet:incoming,schedule});
  let failed=false;h.setFailWrites(key=>{if(key===WEEKLY&&!failed){failed=true;return true;}return false;});
  assert.throws(()=>h.w.LesnoyTimesheet.importData(combined,{skipConfirm:true,noReload:true}));
  assert.deepEqual(h.shared,stores,'A failed second store write rolls back the first');assert.deepEqual(h.read(),before);
  h.setFailWrites(false);
  assert.equal(h.w.LesnoyTimesheet.importData(combined,{skipConfirm:true,noReload:true}),true);
  assert.equal(JSON.parse(h.shared.get(WEEKLY)).employees[0].name,'Другой тестовый повар');
  assert.equal(h.read().days['test-shift']['2026-11-09'].value,1.5);
});

test('storage failure retains edits in memory and full JSON exports those unsaved edits', async t=>{
  const h=harness(t), saved=h.shared.get(MONTHLY), weekly=h.shared.get(WEEKLY);
  h.setFailWrites(true);h.click('[data-ts-brush="1.5"]');h.click(h.cell('test-shift','2026-11-06'));
  assert.equal(h.read().days['test-shift']['2026-11-06'].value,1.5);
  assert.equal(h.shared.get(MONTHLY),saved);assert.match(h.q('#ts-status').textContent,/Не сохранено/);
  h.click('#ts-backup');const exported=JSON.parse((await bytes(h,h.downloads.at(-1))).toString('utf8'));
  assert.equal(exported.type,'lesnoy-combined-backup');assert.equal(exported.timesheet.days['test-shift']['2026-11-06'].value,1.5);
  assert.deepEqual(exported.schedule,JSON.parse(weekly));assert.equal(h.shared.get(WEEKLY),weekly);
  h.setFailWrites(false);h.click('#ts-retry-save');assert.equal(JSON.parse(h.shared.get(MONTHLY)).days['test-shift']['2026-11-06'].value,1.5);
});

test('PNG preview renders a real full-month image and shares only the image file', async t=>{
  const h=harness(t);h.click('#ts-png');await h.tick();
  assert.equal(h.q('#ts-png-preview').hidden,false,h.q('#ts-png-status').textContent);
  const blob=h.downloads.at(-1), png=await bytes(h,blob);
  assert.equal(blob.type,'image/png');assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  const image=await canvas.loadImage(png);assert.ok(image.width>1000);assert.ok(image.height>100);
  h.click('#ts-png-share');await h.tick();assert.equal(h.shares.length,1);
  assert.deepEqual(Object.keys(h.shares[0]),['files'],'Native share must not add text or a URL');
  assert.equal(h.shares[0].files.length,1);assert.equal(h.shares[0].files[0].type,'image/png');
  assert.deepEqual(await bytes(h,h.shares[0].files[0]),png);
});


test('weekly sync button transfers only the displayed week without changing weekly data',t=>{
 const shared=storageFixture(),state=JSON.parse(shared.get(WEEKLY));
 state.weeks['2026-11-09']={'test-shift':['day','day','day','day','day','day','day']};
 shared.set(WEEKLY,JSON.stringify(state));const h=harness(t,shared),before=shared.get(WEEKLY);
 h.click('#ts-back');h.click('#sync-timesheet');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
 assert.equal(h.q('#schedule-panel').hidden,false);
 assert.equal(h.read().days['test-shift']['2026-11-16'].value,1);
 assert.equal(h.read().days['test-shift']['2026-11-16'].confirmed,false);
 assert.equal(h.read().days['test-shift']['2026-11-09'],undefined);
 assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,0);
 const saved=shared.get(MONTHLY);h.click('#sync-timesheet');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');assert.equal(shared.get(MONTHLY),saved);
 assert.equal(shared.get(WEEKLY),before);
});

test('startup merges an imported zero-rate typo duplicate and persists its archive and weekly link',t=>{
 const state=fixture();state.employees[0].name='Тестовсский Алексей';
 const b=Monthly.createBook('2026-11');b.roster=[{id:'excel_1',name:'Тестовский Алексей',role:'Повар'}];
 b.profiles['2026-11']={excel_1:{type:'shift',rate:1000},'test-shift':{type:'shift',rate:0}};
 b.days['test-shift']={'2026-11-17':{value:1,confirmed:false,note:'Из графика'}};
 const shared=new Map([[WEEKLY,JSON.stringify(state)],[MONTHLY,JSON.stringify(b)]]),h=harness(t,shared);
 assert.equal(h.read().aliases['test-shift'],'excel_1');assert.equal(h.read().days['test-shift'],undefined);
 assert.equal(h.read().days.excel_1['2026-11-17'].value,1);assert.ok(h.read().mergedRows['test-shift']);
 assert.equal(h.w.document.querySelector('#ts-table [data-rate="test-shift"]'),null);
 h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');assert.equal(h.read().roster.length,2);assert.equal(h.read().roster.filter(p=>p.id==='excel_1').length,1);assert.equal(h.read().days.excel_1['2026-11-16'].value,1);
 const reloaded=harness(t,shared);assert.equal(reloaded.read().aliases['test-shift'],'excel_1');
 assert.equal(reloaded.w.document.querySelector('#ts-table [data-rate="test-shift"]'),null);
});


test('monthly background click clears selection and cannot accidentally paint a zero shift',t=>{
 const h=harness(t);h.click('[data-ts-brush="1.5"]');
 const before=h.shared.get(MONTHLY);h.q('#ts-body').dispatchEvent(new h.w.MouseEvent('click',{bubbles:true}));
 assert.equal(h.w.document.querySelector('#ts-palette [aria-pressed="true"]'),null);
 h.click(h.cell('test-shift','2026-11-20'));assert.equal(h.shared.get(MONTHLY),before);
});

test('repeat weekly sync removes a confirmed manually edited transferred cell after reload and preserves independent facts',t=>{
 const shared=storageFixture(),h=harness(t,shared);
 h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
 h.click(h.cell('test-shift','2026-11-16'));
 h.submit('#ts-cell-form',{value:'1,5',confirmed:true,note:'Изменено вручную'});
 h.click('[data-ts-brush="1"]');h.click(h.cell('test-shift','2026-11-18'));
 h.click(h.cell('test-shift','2026-11-18'));
 h.submit('#ts-cell-form',{value:'0,5',confirmed:true,note:'Независимый факт'});
 const reload=harness(t,shared);reload.click('#ts-back');reload.click('#shift-palette [data-brush=""]');
 reload.click('#schedule-body [data-person="test-shift"][data-day="0"]');
 assert.equal(reload.read().days['test-shift']['2026-11-16'].value,1.5,'Deletion waits for the explicit sync button');
 reload.click('#sync-timesheet');if(reload.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))reload.click('#week-transfer-apply');
 assert.equal(reload.read().days['test-shift']['2026-11-16'],undefined);
 assert.equal(reload.read().days['test-shift']['2026-11-18'].value,.5);
 assert.equal(Monthly.totals(reload.read(),'test-shift','2026-11').amount,600);
 assert.equal(harness(t,shared).read().days['test-shift']['2026-11-16'],undefined);
});

test('both arrow pairs share one atomic transfer with exact redo and interleaved weekly edits',t=>{
 const h=harness(t);
 const b=h.shared.get(MONTHLY);
 const data=({updatedAt,...book})=>book;
 h.click('#ts-back');
 assert.equal(h.w.document.querySelector('#cancel-timesheet-transfer, #ts-cancel-week'),null);
 h.click('#sync-timesheet');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');const transferred=h.read();
 assert.equal(transferred.days['test-shift']['2026-11-16'].value,1);
 assert.equal(transferred.days['test-salary']['2026-11-17'].value,1);
 h.click('#sync-timesheet');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply'); // no-op must not add another history step
 const originalWeek=h.w.LesnoySchedule.getState().weeks['2026-11-16']['test-shift'][0];
 h.click('#shift-palette [data-brush=""]');
 h.click('#schedule-body [data-person="test-shift"][data-day="0"]');
 h.click('#week-undo-action');assert.deepEqual(data(h.read()),data(transferred));
 assert.equal(h.w.LesnoySchedule.getState().weeks['2026-11-16']['test-shift'][0],originalWeek);
 assert.equal(h.q('#week-undo-action').title,'Отменить перенос недели');
 h.click('#week-undo-action');assert.deepEqual(h.read().days,JSON.parse(b).days);
 h.click('#ts-open');h.click('#ts-redo-action');assert.deepEqual(data(h.read()),data(transferred));
 h.click('#ts-undo-action');assert.deepEqual(h.read().days,JSON.parse(b).days);
 h.click('#ts-back');h.click('#week-redo-action');assert.deepEqual(data(h.read()),data(transferred));
 h.click('#week-redo-action');assert.equal(h.w.LesnoySchedule.getState().weeks['2026-11-16']['test-shift'][0],'');
});

test('saved transfer can be cancelled by the left arrow after reload and exactly restored by the right arrow',t=>{
 const shared=storageFixture(),h=harness(t,shared);
 h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
 h.click(h.cell('test-shift','2026-11-16'));
 h.submit('#ts-cell-form',{value:'1,5',confirmed:true,note:'Ручная правка переноса'});
 h.click('[data-ts-brush="1"]');h.click(h.cell('test-shift','2026-11-18'));
 const reload=harness(t,shared),before=reload.read();
 reload.click('#ts-back');reload.click('#next-week');assert.equal(reload.q('#week-undo-action').disabled,true);
 reload.click('#prev-week');const weekly=shared.get(WEEKLY);assert.match(reload.q('#week-undo-action').title,/сохранённый перенос/);
 let confirmText;
 reload.w.confirm=text=>{confirmText=text;return false;};
 reload.click('#week-undo-action');assert.deepEqual({...reload.read(),updatedAt:null},{...before,updatedAt:null});
 assert.match(confirmText,/включая изменённые и подтверждённые/);
 reload.w.confirm=()=>true;reload.click('#week-undo-action');
 assert.equal(reload.read().days['test-shift']['2026-11-16'],undefined);
 assert.ok(reload.read().days['test-shift']['2026-11-18']);
 assert.equal(reload.q('#week-undo-action').disabled,true);
 assert.equal(shared.get(WEEKLY),weekly);
 reload.click('#ts-open');reload.click('#ts-redo-action');assert.deepEqual({...reload.read(),updatedAt:null},{...before,updatedAt:null});
});

test('graph arrows never undo a transfer past newer timesheet edits or overwrite another tab',t=>{
 const h=harness(t);
 h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
 h.click('[data-ts-brush="1"]');h.click(h.cell('test-shift','2026-11-18'));
 h.click('#ts-back');assert.equal(h.q('#week-undo-action').disabled,true);
 h.click('#ts-open');h.click('#ts-undo-action'); // undo the later edit first
 h.click('#ts-back');assert.equal(h.q('#week-undo-action').disabled,false);
 h.w.dispatchEvent(new h.w.StorageEvent('storage',{key:MONTHLY}));
 assert.equal(h.q('#week-undo-action').disabled,true);
 assert.equal(h.read().days['test-shift']['2026-11-16'].value,1);
});


test('tapping the selected monthly tool again leaves empty cells and saved payroll unchanged',t=>{
 const h=harness(t),before=h.shared.get(MONTHLY);
 assert.equal(h.w.document.querySelector('#ts-palette [aria-pressed="true"]'),null);
 h.click(h.cell('test-shift','2026-11-05'));assert.equal(h.shared.get(MONTHLY),before);
 h.click('[data-ts-brush="1"]');assert.equal(h.q('[data-ts-brush="1"]').getAttribute('aria-pressed'),'true');
 h.click('[data-ts-brush="1"]');assert.equal(h.w.document.querySelector('#ts-palette [aria-pressed="true"]'),null);
 h.click(h.cell('test-shift','2026-11-05'));assert.equal(h.shared.get(MONTHLY),before);
 h.click('[data-ts-brush="0.5"]');h.click('[data-ts-brush="0.5"]');assert.equal(h.w.document.querySelector('#ts-palette [aria-pressed="true"]'),null);assert.equal(h.shared.get(MONTHLY),before);
});

test('startup saves missing department and row position, survives reload and preserves weekly and payroll data',t=>{
 const shared=storageFixture(),s=JSON.parse(shared.get(WEEKLY)),b=JSON.parse(shared.get(MONTHLY)),role=s.departments[0].name;
 b.roster=[{id:'anchor',name:'Основной повар',role},{id:'other',name:'Другая строка',role:'Другой цех'},{id:'test-shift',name:'Тестовый повар',role:''}];b.days['test-shift']={'2026-11-30':{value:1,confirmed:true,note:''}};shared.set(MONTHLY,JSON.stringify(b));const weekly=shared.get(WEEKLY);
 const h=harness(t,shared),fixed=h.read();assert.deepEqual(fixed.roster.map(p=>p.id),['anchor','test-shift','other']);assert.equal(fixed.roster[1].role,role);assert.deepEqual(fixed.days,b.days);assert.deepEqual(fixed.people,b.people);assert.equal(shared.get(WEEKLY),weekly);assert.equal(JSON.parse(shared.get(MONTHLY)).roster[1].role,role);
 const reloaded=harness(t,shared);assert.deepEqual(reloaded.read().roster,fixed.roster);
});

test('data menus omit employee search; date highlight and colored marking still work', async t=>{
  const h=harness(t);
  const stores=new Map(h.shared);
  for(const section of ['#ts-back','#ts-open']){
    h.click(section); h.click('#data-menu');
    assert.equal(h.w.document.querySelector('#employee-search-open'),null);
    h.click('#close-dialog');
  }
  assert.deepEqual(h.shared,stores,'Opening and closing the menus is read-only');
  const now=new h.w.Date(),month=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0')].join('-');
  h.month(month);
  await h.tick();
  const header=h.q('#ts-table thead th[aria-current="date"]');
  assert.equal(Number(header.textContent),now.getDate());
  const footer=h.q('#ts-table tfoot .ts-repeat th[aria-current="date"]');
  assert.equal(footer.textContent,header.textContent);
  assert.equal(h.w.document.querySelectorAll('#ts-table tfoot .ts-repeat [aria-current="date"]').length,1);
  assert.equal(h.w.document.querySelectorAll('#ts-table tbody [aria-current="date"]').length,0);
  h.month('2026-11');
  h.q('#ts-brush-confirmed').checked=true;
  h.click('[data-ts-brush="1"]');const cell=h.cell('test-shift','2026-11-03');h.click(cell);
  const wages=Monthly.monthlyTotal(h.read(),Monthly.employees(h.read(),fixture()),'2026-11');
  h.q('#ts-green-mark').dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
  const choices=[...h.w.document.querySelectorAll('#ts-dialog [data-mark-color]')].map(button=>[button.dataset.markColor,button.textContent.trim()]);
  assert.deepEqual(choices,[['green','Доп смена'],['pink','Доставить смену'],['ng','НГ']]);
  assert.equal(Monthly.markColor('blue'),'DCEBFA','Existing blue marks are still supported');
  h.click('[data-mark-color="pink"]');h.click(cell);
  assert.equal(h.read().days['test-shift']['2026-11-03'].marked,'pink');
  assert.equal(Monthly.monthlyTotal(h.read(),Monthly.employees(h.read(),fixture()),'2026-11'),wages);
  h.click('#ts-undo-action');assert.equal(h.read().days['test-shift']['2026-11-03'].marked,undefined);
  h.click('#ts-redo-action');assert.equal(h.read().days['test-shift']['2026-11-03'].marked,'pink');
});

test('two fast taps open the mark palette while one tap toggles the brush and holding does not open it', t=>{
  const h=harness(t),btn=h.q('#ts-green-mark');
  const dialog=h.q('#ts-dialog');
  let ms=1000;
  Object.defineProperty(h.w.performance,'now',{value:()=>ms});
  const tap=()=>btn.dispatchEvent(new h.w.MouseEvent('click',{bubbles:true,cancelable:true,detail:1}));
  tap();
  assert.equal(btn.getAttribute('aria-pressed'),'true');
  assert.equal(dialog.open,false);
  ms+=190;tap();
  assert.equal(dialog.open,true);
  assert.equal(btn.getAttribute('aria-pressed'),'false','Cancel restores the pre-gesture mode');
  h.click('#ts-dialog-close');
  ms+=510;tap();ms+=520;tap();
  assert.equal(dialog.open,false,'Spaced taps do not open colors');
  assert.equal(btn.getAttribute('aria-pressed'),'false');
  btn.dispatchEvent(new h.w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
  assert.equal(dialog.open,false,'Holding does not open colors');
  ms+=510;tap();
  h.q('#ts-table').dispatchEvent(new h.w.MouseEvent('pointerdown',{bubbles:true,cancelable:true}));
  ms+=180;tap();
  assert.equal(dialog.open,false,'An intervening interaction cancels the gesture');
  btn.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
  assert.equal(dialog.open,true,'Keyboard access retained');
});

test('the toolbar has no zero brush; a saved zero still renders and can be edited', t=>{
  const h=harness(t);
  const brushes=[...h.w.document.querySelectorAll('#ts-palette [data-ts-brush]')].map(button=>button.dataset.tsBrush);
  assert.deepEqual(brushes,['1','0.5','1.5','erase']);
  h.click('[data-ts-brush="1"]');const cell=h.cell('test-shift','2026-11-03');h.click(cell);
  h.click(cell);h.submit('#ts-cell-form',{value:'0',confirmed:true,note:'Тестовый ноль'});
  assert.equal(h.q(cell).textContent,'0');
  assert.equal(h.read().days['test-shift']['2026-11-03'].value,0);
  assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,0);
});

test('month confirmation previews future dates and payroll without writing until approved', t=>{
 const h=harness(t);
 const NativeDate=h.w.Date;
 h.w.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:['2026-11-05T09:00:00Z']))}};
 const q=h.q;
 q('#ts-brush-confirmed').checked=false;
 h.click('[data-ts-brush="0.5"]');h.click(h.cell('test-shift','2026-11-03'));
 h.click('[data-ts-brush="1.5"]');h.click(h.cell('test-shift','2026-11-06'));
 h.click('[data-ts-brush="1"]');h.click(h.cell('test-salary','2026-11-06'));
 const before=h.read(),original=h.shared.get(MONTHLY);
 h.click('#ts-confirm');
 assert.equal(q('#ts-confirm-future').textContent,'2');
 assert.match(q('#ts-confirm-count').textContent,/^Ячеек: 3/);
 assert.equal(q('#ts-confirm-delta').textContent.replace(/\s/g,''),'+2400₽');
 assert.match(q('#ts-confirm-apply').textContent,/включая будущие/);
 assert.equal(h.shared.get(MONTHLY),original);
 h.click('#ts-dialog [data-ts-close]');
 assert.deepEqual(h.read(),before);
 h.click('#ts-confirm');h.click('#ts-confirm-apply');
 assert.equal(h.read().days['test-shift']['2026-11-06'].confirmed,true);
 assert.equal(Monthly.totals(h.read(),'test-shift','2026-11').amount,2400);
 assert.equal(Monthly.totals(h.read(),'test-salary','2026-11').amount,41000);
 h.click('#ts-confirm');assert.equal(q('#ts-dialog').open,false);
 h.click('#ts-undo-action');assert.deepEqual(h.read().days,before.days);
});

test('month confirmation blocks remote edits while open and recalculates a stale preview',t=>{
 const h=harness(t);
 h.click('[data-ts-brush="1"]');h.q('#ts-brush-confirmed').checked=false;h.click(h.cell('test-shift','2026-11-03'));
 h.click('#ts-confirm');
 const r=h.w.LesnoyTimesheet.applyRemoteShifts(realm(h,[['Тестовый повар','2026-11-04',null,[1,false]]]),false);
 assert.equal(r.state,'busy');
 const incoming=h.read();
 incoming.days['test-shift']['2026-11-04']={value:1,confirmed:false,note:''};
 assert.equal(h.w.LesnoyTimesheet.importData(realm(h,incoming),{skipConfirm:true}),true);
 h.click('#ts-confirm-apply');
 assert.equal(h.q('#ts-dialog').open,true);
 assert.match(h.q('#ts-dialog-body [role=status]').textContent,/Данные изменились/);
 assert.match(h.q('#ts-confirm-count').textContent,/^Ячеек: 2/);
 assert.equal(h.read().days['test-shift']['2026-11-03'].confirmed,false);
 assert.equal(h.read().days['test-shift']['2026-11-04'].confirmed,false);
 h.click('#ts-confirm-apply');assert.equal(h.read().days['test-shift']['2026-11-04'].confirmed,true);
});

function openExtraFromPalette(h){
 h.q('#ts-green-mark').dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
 h.click('#ts-mark-extra-report');
}

test('monthly color palette opens a read-only additional shifts ledger with dates and split totals', t=>{
 const shared=storageFixture(), b=JSON.parse(shared.get(MONTHLY));
 b.days['test-shift']={
  '2026-11-02':{value:1.5,confirmed:true,note:'',marked:true},
  '2026-11-03':{value:0.5,confirmed:false,note:'',marked:true},
  '2026-11-04':{value:3,confirmed:true,note:'',marked:'pink'},
  '2026-12-02':{value:2,confirmed:true,note:'',marked:true}
 };
 shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared);
 h.click('#ts-back');h.click('#data-menu');assert.equal(h.w.document.querySelector('[data-month-action="ts-extra-shifts"]'),null);
 h.click('#close-dialog');h.click('#ts-open');const old=shared.get(MONTHLY);
 const wages=h.q('.ts-grand-total').textContent;
 h.click('#data-menu');assert.equal(h.w.document.querySelector('[data-month-action="ts-extra-shifts"]'),null);
 h.click('#close-dialog');openExtraFromPalette(h);
 assert.equal(h.q('#editor-dialog').open,false);
 assert.equal(h.q('#ts-dialog').open,true);
 assert.equal(h.q('#ts-dialog-close').getAttribute('aria-label'),'Назад к палитре');
 assert.equal(h.q('#ts-extra-fact').textContent,'1,5');
 assert.equal(h.q('#ts-extra-draft').textContent,'0,5');
 assert.match(h.q('.ts-extra-person').textContent,/Тестовый повар.*1\s?200 ₽.*2-е: 1,5.*3-е: 0,5/);
 assert.match(h.q('#ts-extra-pay').textContent,/1\s?800 ₽/);
 assert.doesNotMatch(h.q('.ts-extra-person').textContent,/4-е/);
 h.click('#ts-dialog-close');
 assert.equal(h.q('#ts-dialog-title').textContent,'Цвет отметки');
 assert.equal(h.w.document.activeElement.id,'ts-mark-extra-report');
 h.click('#ts-dialog-close');assert.equal(h.q('#ts-dialog').open,false);
 assert.equal(shared.get(MONTHLY),old);
 assert.equal(h.q('.ts-grand-total').textContent,wages);
 h.click('#ts-next');openExtraFromPalette(h);
 assert.equal(h.q('#ts-extra-fact').textContent,'2');
 assert.equal(h.q('#ts-extra-draft').textContent,'0');
});

test('private extra-shift command saves fact and green mark together, feeds the ledger and leaves schedule unchanged',async t=>{
 const h=harness(t);
 const {remoteStep,isCommand}=require(path.join(site,'private-shift-sync.js'));
 const original=h.shared.get(WEEKLY), device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';
 const deviceKey='lesnoy:remote-timesheet-device:v1';
 h.w.localStorage.setItem(deviceKey,device);
 const id='cf205712-b915-408f-9bea-81461fa630ba';
 const command={v:3,id,device,expires:new Date(Date.now()+60000).toISOString(),extraEdits:realm(h,[['Тестовый повар','2026-11-06',null,[1.5,true]]])};
 const fetcher=async url=>{
  if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',archived:false,default_branch:'main'})};
  const file=url.split('/').pop().split('?')[0];
  const data={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];
  return data?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(data)).toString('base64')})}:{status:404};
 };
 const run=()=>remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);
 assert.equal(isCommand(command,device),true);
 assert.equal(isCommand({...command,edits:[]},device),false);
 assert.equal(isCommand({...command,allowFacts:true},device),false);
 assert.equal(isCommand({...command,extraEdits:[]},device),false);
 h.w.localStorage.removeItem(deviceKey);
 assert.equal(await run(),null);
 h.w.localStorage.setItem(deviceKey,device);
 const result=await run();
 assert.equal(result.last.section,'timesheet-extra');
 assert.equal(result.last.state,'applied');
 assert.equal(result.last.changed,1);
 const saved=JSON.parse(h.shared.get(MONTHLY)).days['test-shift']['2026-11-06'];
 assert.equal(saved.confirmed,true);
 assert.equal(saved.value,1.5);
 assert.equal(Monthly.markKey(saved.marked),'green');
 assert.equal((await run()).last.id,result.last.id);
 assert.equal(h.shared.get(WEEKLY),original);
 openExtraFromPalette(h);
 assert.equal(h.q('#ts-extra-fact').textContent,'1,5');
 assert.match(h.q('#ts-extra-pay').textContent,/1\s?800 ₽/);
});

test('private extra edits preserve existing notes and reject a different mark or stale data without saving any cell',t=>{
 const shared=storageFixture(), b=JSON.parse(shared.get(MONTHLY));
 b.days['test-shift']={
  '2026-11-04':{value:1,confirmed:true,note:'Розовая',marked:'pink'},
  '2026-11-05':{value:1,confirmed:true,note:'Сохранить'}
 };
 shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared), initial=shared.get(MONTHLY);
 const apply=(...edits)=>h.w.LesnoyTimesheet.applyRemoteExtraShifts(realm(h,edits));
 const row=(day,expected,wanted)=>['Тестовый повар','2026-11-'+day,expected,wanted];
 assert.throws(()=>apply(row('03',null,[1,true]),row('04',[1,true],[1,true])),/mark/);
 assert.throws(()=>apply(row('05',null,[1,true])),/conflict/);
 assert.throws(()=>apply(row('05',[1,true],[1.5,true])),/conflict/);
 assert.throws(()=>apply(row('05',[1,true],null)),/invalid/);
 assert.throws(()=>apply(row('05',[1,true],[1,false])),/invalid/);
 assert.equal(shared.get(MONTHLY),initial);
 assert.equal(apply(row('05',[1,true],[1,true])).changed,1);
 assert.equal(apply(row('05',null,[1,true])).changed,0);
 assert.equal(h.read().days['test-shift']['2026-11-05'].note,'Сохранить');
 assert.equal(Monthly.markKey(h.read().days['test-shift']['2026-11-05'].marked),'green');
 assert.equal(Monthly.markKey(h.read().days['test-shift']['2026-11-04'].marked),'pink');
});

test('private New Year command saves a purple fact separately and leaves schedule unchanged',async t=>{
 const h=harness(t);
 const {remoteStep,isCommand}=require(path.join(site,'private-shift-sync.js'));
 const original=h.shared.get(WEEKLY), device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';
 const deviceKey='lesnoy:remote-timesheet-device:v1';
 h.w.localStorage.setItem(deviceKey,device);
 const id='cf205712-b915-408f-9bea-81461fa630ba';
 const command={v:8,id,device,expires:new Date(Date.now()+60000).toISOString(),ngEdits:realm(h,[['Тестовый повар','2026-11-06',null,[1.5,true]]])};
 const fetcher=async url=>{
  if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',archived:false,default_branch:'main'})};
  const file=url.split('/').pop().split('?')[0];
  const data={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];
  return data?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(data)).toString('base64')})}:{status:404};
 };
 const run=()=>remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);
 assert.equal(isCommand(command,device),true);
 assert.equal(isCommand({...command,edits:[]},device),false);
 assert.equal(isCommand({...command,allowFacts:true},device),false);
 assert.equal(isCommand({...command,ngEdits:[]},device),false);
 h.w.localStorage.removeItem(deviceKey);
 assert.equal(await run(),null);
 h.w.localStorage.setItem(deviceKey,device);
 const result=await run();
 assert.equal(result.last.section,'timesheet-ng');
 assert.equal(result.last.state,'applied');
 assert.equal(result.last.changed,1);
 const saved=JSON.parse(h.shared.get(MONTHLY)).days['test-shift']['2026-11-06'];
 assert.equal(saved.confirmed,true);
 assert.equal(saved.value,1.5);
 assert.equal(Monthly.markKey(saved.marked),'ng');
 assert.equal((await run()).last.id,result.last.id);
 assert.equal(h.shared.get(WEEKLY),original);
 openExtraFromPalette(h);
 assert.equal(h.q('#ts-extra-fact').textContent,'0');
 assert.equal(h.q('#ts-ng-fact').textContent,'1,5');
 assert.match(h.q('#ts-ng-pay').textContent,/1\s?800 ₽/);
});

test('private New Year edits preserve existing notes and reject a different mark or stale data without saving any cell',t=>{
 const shared=storageFixture(), b=JSON.parse(shared.get(MONTHLY));
 b.days['test-shift']={
  '2026-11-04':{value:1,confirmed:true,note:'Розовая',marked:'pink'},
  '2026-11-05':{value:1,confirmed:true,note:'Сохранить'}
 };
 shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared), initial=shared.get(MONTHLY);
 const apply=(...edits)=>h.w.LesnoyTimesheet.applyRemoteNewYearShifts(realm(h,edits));
 const row=(day,expected,wanted)=>['Тестовый повар','2026-11-'+day,expected,wanted];
 assert.throws(()=>apply(row('03',null,[1,true]),row('04',[1,true],[1,true])),/mark/);
 assert.throws(()=>apply(row('05',null,[1,true])),/conflict/);
 assert.throws(()=>apply(row('05',[1,true],[1.5,true])),/conflict/);
 assert.throws(()=>apply(row('05',[1,true],null)),/invalid/);
 assert.throws(()=>apply(row('05',[1,true],[1,false])),/invalid/);
 assert.equal(shared.get(MONTHLY),initial);
 assert.equal(apply(row('05',[1,true],[1,true])).changed,1);
 assert.equal(apply(row('05',null,[1,true])).changed,0);
 assert.equal(h.read().days['test-shift']['2026-11-05'].note,'Сохранить');
 assert.equal(Monthly.markKey(h.read().days['test-shift']['2026-11-05'].marked),'ng');
 assert.equal(Monthly.markKey(h.read().days['test-shift']['2026-11-04'].marked),'pink');
});

test('private rate query requires separate consent and returns only the monthly shift rate, without edits',async t=>{
 const h=harness(t);
 const {remoteStep,isCommand}=require(path.join(site,'private-shift-sync.js'));
 const originalMonth=h.shared.get(MONTHLY), originalWeek=h.shared.get(WEEKLY);
 const device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';
 const deviceKey='lesnoy:remote-timesheet-device:v1',consent='lesnoy:remote-shift-rate-consent:v1';
 h.w.localStorage.setItem(deviceKey,device);
 h.month('2026-12');h.click('[data-rate="test-shift"]');h.submit('#ts-person-form',{name:'Тестовый повар',role:'Повар',type:'shift',rate:'1543.25'});
 const before=h.shared.get(MONTHLY);
 let command={v:4,id:'cf205712-b915-408f-9bea-81461fa630ba',device,expires:new Date(Date.now()+60000).toISOString(),rateQuery:['Тестовый повар','2026-12']};
 const fetcher=async url=>{
  if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',archived:false,default_branch:'main'})};
  const file=url.split('/').pop().split('?')[0];
  const data={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];
  return data?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(data)).toString('base64')})}:{status:404};
 };
 const run=()=>remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);
 assert.equal(isCommand(command,device),true);
 assert.equal(isCommand({...command,rateQuery:[['Тестовый повар','2026-12']]},device),false);
 assert.equal(isCommand({...command,rateQuery:['Тестовый повар','2026-13']},device),false);
 assert.equal(isCommand({...command,edits:[]},device),false);
 assert.equal(isCommand({...command,expires:new Date(Date.now()+3600000).toISOString()},device),false);
 assert.equal(await run(),null);
 h.w.localStorage.setItem(consent,'another-device');
 assert.equal(await run(),null);
 h.w.localStorage.setItem(consent,device);
 const out=(await run()).last;
 assert.deepEqual(Object.keys(out).sort(),['at','device','id','section','shiftRate','state','v']);
 assert.equal(out.section,'shift-rate');assert.equal(out.state,'read');assert.equal(out.shiftRate,1543.25);
 command={...command,rateQuery:['Тестовый помощник','2026-12']};
 const nonrate=(await run()).last;
 assert.equal(nonrate.state,'unavailable');assert.equal('shiftRate' in nonrate,false);
 assert.equal(h.shared.get('lesnoy:remote-timesheet-result:v1'),undefined);
 assert.equal(h.shared.get(MONTHLY),before);assert.notEqual(before,originalMonth);
 assert.equal(h.shared.get(WEEKLY),originalWeek);
});

test('bulk rate queries require separate consent and omit salaries, unset rates and all non-rate fields',async t=>{
 const h=harness(t);
 const {remoteStep,isCommand}=require(path.join(site,'private-shift-sync.js'));
 const prev=h.shared.get(MONTHLY),week=h.shared.get(WEEKLY);
 const device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';
 const deviceKey='lesnoy:remote-timesheet-device:v1',single='lesnoy:remote-shift-rate-consent:v1',bulk='lesnoy:remote-shift-rate-list-consent:v1';
 const b=h.read();
 b.roster.push({id:'missing',name:'Без ставки',role:'Повар'},{id:'second',name:'Второй посменный',role:'Повар'});
 b.people.second={type:'shift',rate:1234};
 b.profiles['2026-12']={'test-shift':{type:'shift',rate:2255.15}};
 b.overrides={'test-shift':{'2026-12':88000}};
 assert.equal(h.w.LesnoyTimesheet.importData(realm(h,b),{skipConfirm:true}),true);
 const before=h.shared.get(MONTHLY);
 h.w.localStorage.setItem(deviceKey,device);
 const command={v:5,id:'cf205712-b915-408f-9bea-81461fa630ba',device,expires:new Date(Date.now()+60000).toISOString(),ratesMonth:'2026-12'};
 const fetcher=async url=>{
  if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',archived:false,default_branch:'main'})};
  const file=url.split('/').pop().split('?')[0];
  const data={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];
  return data?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(data)).toString('base64')})}:{status:404};
 };
 const run=()=>remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);
 assert.equal(isCommand(command,device),true);
 assert.equal(isCommand({...command,ratesMonth:['2026-12','2026-11']},device),false);
 assert.equal(isCommand({...command,rateQuery:['Тестовый повар','2026-12']},device),false);
 assert.equal(isCommand({...command,edits:[]},device),false);
 assert.equal(isCommand({...command,expires:new Date(Date.now()+3600000).toISOString()},device),false);
 h.w.localStorage.setItem(single,device);
 assert.equal(await run(),null);
 h.w.localStorage.setItem(bulk,'another-device');
 assert.equal(await run(),null);
 h.w.localStorage.setItem(bulk,device);
 const out=(await run()).last;
 assert.deepEqual(Object.keys(out).sort(),['at','device','id','section','shiftRates','state','v']);
 assert.equal(out.section,'shift-rates');assert.equal(out.state,'read');
 assert.deepEqual(JSON.parse(JSON.stringify(out.shiftRates)).sort(),[['Второй посменный',1234],['Тестовый повар',2255.15]]);
 assert.equal(h.shared.get('lesnoy:remote-timesheet-result:v1'),undefined);
 assert.equal(h.shared.get(MONTHLY),before);assert.notEqual(before,prev);
 assert.equal(h.shared.get(WEEKLY),week);
});

test('timesheet has no add button, and explicit weekly sync adds an unassigned graph employee without shifts or rate',t=>{
 const shared=storageFixture(),b=JSON.parse(shared.get(MONTHLY)),s=JSON.parse(shared.get(WEEKLY));
 b.roster=[{id:'test-shift',name:'Тестовый повар',role:'Заготовка'},{id:'test-salary',name:'Тестовый помощник',role:'Горячий'}];
 s.employees.push({id:'rookie',name:'Тестовый новичок',phone:'',department:s.departments[0].id});
 s.weeks={};shared.set(MONTHLY,JSON.stringify(b));shared.set(WEEKLY,JSON.stringify(s));
 const h=harness(t,shared);
 assert.equal(h.w.document.querySelector('#ts-addemployee,[data-ts-add]'),null);
 assert.equal(h.read().roster.some(x=>x.id==='rookie'),false);
 h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
 assert.equal(h.read().roster.filter(x=>x.id==='rookie').length,1);
 assert.equal(h.read().days.rookie,undefined);
 assert.equal(Monthly.profile(h.read(),'rookie','2026-11').rate,0);
 h.click('#ts-import-week');if(h.w.document.querySelector('#ts-dialog[open] #week-transfer-apply'))h.click('#week-transfer-apply');
 assert.equal(h.read().roster.filter(x=>x.id==='rookie').length,1);
});

test('one private chat addition appears in graph and timesheet and rejects duplicate or unknown department',async t=>{
 const shared=storageFixture(),b=JSON.parse(shared.get(MONTHLY));
 b.roster=[{id:'test-shift',name:'Тестовый повар',role:'Заготовка'},{id:'test-salary',name:'Тестовый помощник',role:'Горячий'}];
 shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared);
 const before=h.read(),original=h.shared.get(MONTHLY);
 const dept=fixture().departments[0].name;
 const apply=(name,d)=>h.w.LesnoySchedule.applyRemoteEmployee(realm(h,[name,d]));
 assert.equal(apply('Тестовый новичок','Неизвестный цех').reason,'department');
 assert.equal(apply('тестовый повар',dept).reason,'duplicate');
 const {remoteStep}=require(path.join(site,'private-shift-sync.js'));
 const device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';
 h.w.localStorage.setItem('lesnoy:remote-timesheet-device:v1',device);
 const command={v:6,id:'cf205712-b915-408f-9bea-81461fa630ba',device,expires:new Date(Date.now()+60000).toISOString(),addEmployee:['Тестовый новичок',dept]};
 const fetcher=async url=>{
  if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',archived:false,default_branch:'main'})};
  const file=url.split('/').pop().split('?')[0],data={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];
  return data?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(data)).toString('base64')})}:{status:404};
 };
 const r=await remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);
 assert.equal(r.last.section,'roster-add');assert.equal(r.last.state,'applied');assert.equal(r.last.changed,1);
 const graph=JSON.parse(h.shared.get(WEEKLY)),p=graph.employees.find(x=>x.name==='Тестовый новичок');
 assert.equal(p.inTimesheet,true);assert.equal(p.phone,'');
 assert.equal(h.w.document.querySelectorAll('#ts-table [data-rate="'+p.id+'"]').length,3);
 assert.equal(Monthly.profile(h.read(),p.id,'2026-11').rate,0);
 assert.equal(h.read().days[p.id],undefined);
 assert.equal(h.shared.get(MONTHLY),original);assert.deepEqual(h.read(),before);
 assert.equal(apply('Тестовый новичок',dept).changed,0);
 const reloaded=harness(t,shared);
 assert.equal(reloaded.w.document.querySelectorAll('#ts-table [data-rate="'+p.id+'"]').length,3);
});

test('НГ is applied from the purple palette and has a distinct subtotal within the same menu',t=>{
 const shared=storageFixture(),b=JSON.parse(shared.get(MONTHLY));
 b.days['test-shift']={
  '2026-11-02':{value:1,confirmed:true,note:'',marked:true},
  '2026-11-03':{value:1.5,confirmed:true,note:''},
  '2026-11-04':{value:.5,confirmed:false,note:'',marked:'ng'},
  '2026-11-05':{value:2,confirmed:true,note:'',marked:'lilac'}
 };
 shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared);
 const before=Monthly.monthlyTotal(h.read(),Monthly.employees(h.read(),fixture()),'2026-11');
 h.q('#ts-green-mark').dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
 assert.equal(h.q('[data-mark-color="ng"]').textContent,'НГ');
 h.click('[data-mark-color="ng"]');
 h.click(h.cell('test-shift','2026-11-03'));
 assert.equal(h.read().days['test-shift']['2026-11-03'].marked,'ng');
 assert.equal(Monthly.monthlyTotal(h.read(),Monthly.employees(h.read(),fixture()),'2026-11'),before);
 const saved=shared.get(MONTHLY);
 openExtraFromPalette(h);
 assert.equal(h.q('#ts-extra-fact').textContent,'1');
 assert.equal(h.q('#ts-ng-title').textContent,'НГ');
 assert.equal(h.q('#ts-ng-fact').textContent,'1,5');
 assert.equal(h.q('#ts-ng-draft').textContent,'0,5');
 assert.equal(h.q('#ts-extra-pay').textContent.replace(/\s/g,''),'1200₽');
 assert.equal(h.q('#ts-ng-pay').textContent.replace(/\s/g,''),'1800₽');
 assert.match(h.q('.ts-extra-ng .ts-extra-person').textContent,/3-е: 1,5/);
 assert.doesNotMatch(h.q('.ts-extra-ng .ts-extra-person').textContent,/5-е:/);
 assert.equal(shared.get(MONTHLY),saved);
});

test('color button becomes active on selection, goes inactive after a tap, and opening the report does not select a brush',t=>{
 const h=harness(t);
 const mark=h.q('#ts-green-mark');
 assert.equal(mark.getAttribute('aria-pressed'),'false');
 assert.match(mark.getAttribute('aria-label'),/цвет не активен/);
 mark.dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
 h.click('[data-mark-color="ng"]');
 assert.equal(mark.getAttribute('aria-pressed'),'true');
 assert.equal(mark.style.getPropertyValue('--ts-mark-color'),'#'+Monthly.MARK_COLORS.ng);
 assert.match(mark.getAttribute('aria-label'),/НГ/);
 h.click('#ts-green-mark');
 assert.equal(mark.getAttribute('aria-pressed'),'false');
 openExtraFromPalette(h);
 assert.equal(mark.getAttribute('aria-pressed'),'false');
 const e=new h.w.Event('cancel',{cancelable:true});
 h.q('#ts-dialog').dispatchEvent(e);
 assert.equal(e.defaultPrevented,true);
 assert.equal(h.q('#ts-dialog-title').textContent,'Цвет отметки');
});

test('transfer preview lists draft additions but writes nothing until Apply', t=>{
 const h=harness(t),before=h.shared.get(MONTHLY),weekly=h.shared.get(WEEKLY);
 h.click('#ts-import-week');
 assert.equal(h.shared.get(MONTHLY),before);
 assert.match(h.q('#week-transfer-preview').textContent,/Добавятся2Изменятся0Удалятся0/);
 assert.match(h.q('.transfer-details').textContent,/Тестовый повар · 16\.11\.2026/);
 assert.match(h.q('#week-transfer-payroll').textContent,/Без изменений/);
 h.click('#ts-dialog-close');assert.equal(h.shared.get(MONTHLY),before);
 h.click('#ts-import-week');h.click('#week-transfer-apply');
 assert.equal(h.read().days['test-shift']['2026-11-16'].confirmed,false);
 assert.equal(h.shared.get(WEEKLY),weekly);
 h.click('#ts-undo-action');assert.equal(h.read().days['test-shift']?.['2026-11-16'],undefined);
});

test('preview warns about a confirmed deletion and reports exact payroll separately for both months', t=>{
 const shared=storageFixture(),s=JSON.parse(shared.get(WEEKLY));
 s.selectedWeek='2026-11-30';
 s.weeks[s.selectedWeek]={'test-shift':['day','day','','','','','']};
 let b=Monthly.importWeek(JSON.parse(shared.get(MONTHLY)),s,s.selectedWeek).book;
 b.days['test-shift']['2026-11-30'].confirmed=true;
 b.days['test-shift']['2026-12-01'].confirmed=true;
 b.days['test-shift']['2026-12-01'].value=1.5;
 b.days['test-shift']['2026-12-02']={value:.5,confirmed:true,note:'Внесено отдельно'};
 s.weeks[s.selectedWeek]['test-shift'].fill('');
 shared.set(WEEKLY,JSON.stringify(s));shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared),before=shared.get(MONTHLY);
 h.click('#ts-back');h.click('#sync-timesheet');
 const payroll=[...h.w.document.querySelectorAll('.transfer-payroll-row')];
 assert.equal(payroll.length,2);
 assert.match(payroll[0].textContent,/ноябрь 2026.*−1\s?200/);
 assert.match(payroll[1].textContent,/декабрь 2026.*−1\s?800/);
 assert.match(h.q('.transfer-warning').textContent,/подтверждённые смены: 2/);
 assert.equal(shared.get(MONTHLY),before);
 h.click('#week-transfer-apply');
 assert.equal(h.read().days['test-shift']['2026-11-30'],undefined);
 assert.equal(h.read().days['test-shift']['2026-12-01'],undefined);
 assert.equal(h.read().days['test-shift']['2026-12-02'].value,.5);
});

test('stale preview cannot write to newer storage or use a changed week',t=>{
 for(const key of [WEEKLY,MONTHLY]){
  const h=harness(t),before=h.shared.get(MONTHLY);
  h.click('#ts-import-week');
  if(key===WEEKLY)h.click('#next-week');
  else {
   const other=h.read();other.days['test-shift']={'2026-11-23':{value:1,confirmed:true,note:'Позже'}};
   h.shared.set(MONTHLY,JSON.stringify(other));
  }
  const expected=h.shared.get(MONTHLY);
  if(key===WEEKLY)assert.equal(expected,before);
  h.click('#week-transfer-apply');
  assert.equal(h.shared.get(MONTHLY),expected);
  assert.equal(h.q('#week-transfer-apply').disabled,true);
  assert.match(h.q('.transfer-stale').textContent,/Ничего не перенесено/);
 }
});

test('private archive hides just a December monthly row, survives reload and leaves signed history intact',async t=>{
 const shared=storageFixture(), b=JSON.parse(shared.get(MONTHLY));
 b.days['test-shift']={'2026-11-04':{value:1,confirmed:true,note:'История'}};
 shared.set(MONTHLY,JSON.stringify(b));
 const h=harness(t,shared), original=shared.get(WEEKLY);
 const {remoteStep,isCommand}=require(path.join(site,'private-shift-sync.js'));
 const device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';
 h.w.localStorage.setItem('lesnoy:remote-timesheet-device:v1',device);
 const command={v:7,id:'cf205712-b915-408f-9bea-81461fa630ba',device,expires:new Date(Date.now()+60000).toISOString(),archiveRow:['Тестовый повар','2026-12']};
 assert.equal(isCommand(command,device),true);
 assert.equal(isCommand({...command,edits:[]},device),false);
 const fetcher=async url=>{
  if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',archived:false,default_branch:'main'})};
  const file=url.split('/').pop().split('?')[0];
  const data={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];
  return data?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(data)).toString('base64')})}:{status:404};
 };
 const result=await remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);
 assert.equal(result.last.section,'timesheet-archive-row'); assert.equal(result.last.state,'applied'); assert.equal(result.last.changed,1);
 assert.ok(h.q(h.cell('test-shift','2026-11-04')));
 assert.equal(h.read().days['test-shift']['2026-11-04'].note,'История');
 h.month('2026-12');assert.equal(h.w.document.querySelector(h.cell('test-shift','2026-12-01')),null);
 assert.ok(h.q(h.cell('test-salary','2026-12-01')));
 const reopened=harness(t,shared);reopened.month('2027-01');assert.equal(reopened.w.document.querySelector(reopened.cell('test-shift','2027-01-01')),null);
 assert.equal(shared.get(WEEKLY),original);
});

test('ФОТ planner counts confirmed future shifts once and saves only a separate local draft', t=>{
 const h=harness(t);
 const NativeDate=h.w.Date;
 h.w.Date=class extends NativeDate{constructor(...a){super(...(a.length?a:['2026-12-12T12:45:00Z']))}};
 h.month('2026-12');
 h.q('#ts-brush-confirmed').checked=true;
 h.click('[data-ts-brush="1"]');h.click(h.cell('test-shift','2026-12-12'));
 h.click(h.cell('test-shift','2026-12-13'));
 const old=h.read(), original=h.shared.get(MONTHLY), weekly=h.shared.get(WEEKLY);
 const amount=selector=>Number(h.q(selector).textContent.replace(/[^0-9]/g,''));
 const change=(selector,value)=>{const el=h.q(selector);el.value=value;el.dispatchEvent(new h.w.Event('input',{bubbles:true}));};
 h.click('#ts-fot-open');
 assert.equal(h.q('#ts-dialog-title').textContent,'План ФОТ');
 assert.equal(amount('[data-fot-base]'),43400);
 assert.equal(h.w.document.querySelectorAll('[data-fot-units]').length,1);
 change('[data-fot-units]','0.5');
 assert.equal(amount('[data-fot-total]'),44000);
 change('#ts-fot-form [name=cap]','43000');
 assert.match(h.q('[data-fot-gap]').textContent,/Выше потолка/);
 h.click('#ts-dialog-close');h.click('#ts-fot-open');
 assert.equal(h.q('[data-fot-units]').value,'0.5');
 assert.equal(amount('[data-fot-total]'),44000);
 h.click('[data-fot-suggest]');
 assert.equal(h.q('[data-fot-units]').value,'0');
 assert.equal(amount('[data-fot-total]'),43400);
 assert.deepEqual(h.read(),old);
 assert.equal(h.shared.get(MONTHLY),original);
 assert.equal(h.shared.get(WEEKLY),weekly);
});
test('audit: salary employees cannot receive new green or NG marks through chat or palette; legacy marks remain readable',t=>{
 const h=harness(t),weekly=h.shared.get(WEEKLY);
 for(const method of ['applyRemoteExtraShifts','applyRemoteNewYearShifts'])assert.throws(()=>h.w.LesnoyTimesheet[method](realm(h,[['Тестовый помощник','2026-11-06',null,[1,true]]])),/salary/);
 assert.equal(h.read().days['test-salary']?.['2026-11-06'],undefined);
 h.q('#ts-brush-confirmed').checked=true;h.click('[data-ts-brush="1"]');h.click(h.cell('test-salary','2026-11-06'));const saved=h.shared.get(MONTHLY);
 for(const color of ['green','ng']){h.q('#ts-green-mark').dispatchEvent(new h.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));h.click('[data-mark-color="'+color+'"]');h.click(h.cell('test-salary','2026-11-06'));assert.equal(h.shared.get(MONTHLY),saved);}
 assert.equal(h.shared.get(WEEKLY),weekly);
});

test('audit: a monthly command retry after a receipt storage failure reports applied without duplicating history',async t=>{
 const h=harness(t),{remoteStep}=require(path.join(site,'private-shift-sync.js')),device='3747f287-951f-4ac3-8ceb-d5fef0b921ad';h.w.localStorage.setItem('lesnoy:remote-timesheet-device:v1',device);
 const command={v:1,id:'cf205712-b915-408f-9bea-81461fa630ba',device,expires:new Date(Date.now()+60000).toISOString(),allowFacts:false,edits:realm(h,[['Тестовый повар','2026-11-05',null,[.5,false]]])};
 const fetcher=async url=>{if(!url.includes('/contents/'))return {ok:true,json:async()=>({id:1459104420,private:true,visibility:'private',default_branch:'main'})};const file=url.split('/').pop().split('?')[0],d={'timesheet-device.json':{v:1,device},'timesheet-inbox.json':command}[file];return d?{ok:true,json:async()=>({path:file,type:'file',encoding:'base64',sha:'test',content:Buffer.from(JSON.stringify(d)).toString('base64')})}:{status:404};};
 h.setFailWrites(key=>key==='lesnoy:remote-timesheet-result:v1');await assert.rejects(remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device),/Quota/);const saved=h.shared.get(MONTHLY);h.setFailWrites(false);
 const retry=await remoteStep(h.w,h.w.localStorage,fetcher,'github_pat_'+'x'.repeat(30),device);assert.equal(retry.last.state,'applied');assert.equal(retry.last.changed,0);assert.equal(h.shared.get(MONTHLY),saved);h.click('#ts-undo-action');assert.equal(h.read().days['test-shift']?.['2026-11-05'],undefined);
});

test('audit: weekly command retry recognizes a canonical overnight interval and remains undoable once',t=>{
 const h=harness(t),edits=realm(h,[['Тестовый повар','2026-11-05',null,'15:30-03:30']]);const apply=()=>h.w.LesnoySchedule.applyRemoteSchedule(edits,{retry:true});
 assert.equal(apply().changed,1);const saved=h.shared.get(WEEKLY);assert.equal(apply().changed,0);assert.equal(h.shared.get(WEEKLY),saved);h.click('#ts-back');h.click('#week-undo-action');assert.equal(h.w.LesnoySchedule.getState().weeks['2026-11-02']?.['test-shift']?.[3]||'','');
});
