const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../timesheet-core');
const name='Тестовый сотрудник';
const id='person-a';
const schedule={employees:[{id,name,inTimesheet:true},{id:'person-b',name:'Другой сотрудник',inTimesheet:true}]};
test('Month archive keeps old cells, schedule and snapshot roster; hides row December onward',()=>{
 const b=T.createBook('2026-12');
 b.days[id]={'2026-11-30':{value:1,confirmed:true,note:'История'}};
 const old=structuredClone(b), oldSchedule=structuredClone(schedule);
 const a=T.archiveEmptyRow(b,schedule,name,'2026-12');
 const restored=T.validateBook(JSON.parse(JSON.stringify(a.book)));
 assert.deepEqual(b,old); assert.deepEqual(schedule,oldSchedule);
 assert.equal(a.changed,1); assert.equal(restored.days[id]['2026-11-30'].note,'История');
 for(const month of ['2026-12','2027-01']) assert.deepEqual(T.visibleEmployees(restored,schedule,month).map(x=>x.id),['person-b']);
 assert.equal(T.visibleEmployees(restored,schedule,'2026-11').length,2);
 assert.equal(T.employees(restored,schedule).length,2);
 assert.equal(T.archiveEmptyRow(restored,schedule,name,'2026-12').changed,0);
 assert.throws(()=>T.archiveEmptyRow(restored,schedule,name,'2027-01'),/conflict/);
 assert.throws(()=>T.archiveEmptyRow(restored,schedule,'Неизвестный','2026-12'),/employee/);
 restored.days[id]['2027-02-01']={value:0,confirmed:true,note:'Новые данные'};
 assert.equal(T.visibleEmployees(restored,schedule,'2027-02').length,2);
});
test('Rejects an archive that could hide notes, shifts or payroll',()=>{
 for(const patch of [
  b=>b.days[id]={'2026-12-01':{value:0,confirmed:true,note:'Не трогать'}},
  b=>b.overrides[id]={'2027-01':100},
  b=>b.profiles['2026-11']={[id]:{type:'salary',rate:200}},
  b=>b.profiles['2027-01']={[id]:{type:'salary',rate:200}}
 ]) {const b=T.createBook('2026-12');patch(b);assert.throws(()=>T.archiveEmptyRow(b,schedule,name,'2026-12'),/row-data/);}
});
