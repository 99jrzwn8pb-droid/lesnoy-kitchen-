/* Месячный табель: отдельное локальное хранилище и расчёты. */
(function () {
'use strict';
const T=window.LesnoyTimesheetCore,C=window.LesnoyCore;
if(!T||!C)return;
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const quantityFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4});
const moneyFormat=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
const monthFormat=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'});
const num=x=>quantityFormat.format(x);
const money=x=>moneyFormat.format(x)+' ₽';
const monthName=m=>monthFormat.format(new Date(m+'-01T12:00:00Z'));
let storage;try{storage=window.localStorage;}catch(_){storage=null;}
const loaded=T.load(storage);
let book=loaded.book,month=book.selectedMonth,active=false,dirty=false,external=false,history=[],future=[],brush=null,view;
let warning=loaded.error||'',exportURL,exportSequence=0,importSequence=0,lastFocus,weeklyPNG,oldStatus;
const dialog=$('ts-dialog');
let dialogBack=null;
const marks={green:'Доп смена',blue:'Голубой',lilac:'Сиреневый',pink:'Доставить смену',ng:'НГ'};
const paletteMarkKeys=['green','pink','ng'];
let markChoice='green';
const markButton=$('ts-green-mark');
markButton.setAttribute('aria-haspopup','dialog');
const schedule=()=>window.LesnoySchedule?window.LesnoySchedule.getState():C.load(storage).state;
const people=()=>T.visibleEmployees(book,schedule(),month);
const cell=(id,date)=>book.days[id]?.[date];
const io=()=>{if(!window.LesnoyTimesheetIO)throw Error('Модуль Excel и PNG не загрузился. Обновите страницу.');return window.LesnoyTimesheetIO;};
function toast(message){window.LesnoyNotice?.show(message,5000);}
function formError(form,error){let p=form.querySelector('.form-error');if(!p){p=document.createElement('p');p.className='form-error';p.setAttribute('role','alert');form.append(p);}p.textContent=error.message||String(error);}
function status(){
 const list=people(),drafts=list.reduce((sum,p)=>sum+T.totals(book,p.id,month).drafts,0);
 $('ts-status').textContent=(dirty?'Не сохранено · ':external?'Другая вкладка · ':warning?'Проверьте сохранение · ':'Сохранено в браузере · ')+list.length+' чел. · ФОТ '+money(T.monthlyTotal(book,list,month))+(drafts?' · Черновиков: '+drafts+' (не входят в оплату)':' · Учтены только подтверждённые смены');
 $('ts-retry-save').hidden=!dirty||external;
 if(active){$('save-status').textContent=external?'Другая вкладка':dirty?'Не сохранено':warning?'Проверьте данные':'Сохранено в браузере';$('save-status').classList.toggle('error',dirty||external||!!warning);}
 const box=$('ts-warning');box.replaceChildren();box.hidden=!warning;
 if(warning){box.append(document.createTextNode(warning+' '));const b=document.createElement('button');b.className='button small';b.textContent='Скачать JSON';b.onclick=backupJSON;box.append(b);if(external){const r=document.createElement('button');r.className='button small';r.textContent='Загрузить другую вкладку';r.onclick=()=>location.reload();box.append(r);}}
}
function persist(){try{if(external)throw Error('Табель изменён в другой вкладке. Загрузите свежие данные.');book=T.save(storage,book);dirty=false;warning='';status();return true;}catch(error){dirty=true;warning=error.message+' Изменения остаются на странице. Скачайте JSON перед закрытием.';status();return false;}}
let fallbackOrder=0;
const nextHistoryOrder=()=>window.LesnoySchedule?.nextHistoryOrder?.()??++fallbackOrder;
function pushHistory(stack,entry){stack.push(entry);if(stack.length>20)stack.shift();}
function rememberChange(before,week=null){pushHistory(history,{snapshot:before,order:nextHistoryOrder(),week});future.length=0;if(week)window.LesnoySchedule?.clearHistoryRedo?.();}
function commit(change,message,remember=true,week=null){
 if(external){toast('Редактирование приостановлено: загрузите изменения из другой вкладки.');return false;}
 const before=T.validateBook(book),next=T.validateBook(book);
 try{change(next);book=T.validateBook(next);}catch(error){toast(error.message);return false;}
 if(remember&&JSON.stringify(before)!==JSON.stringify(book))rememberChange(before,week);
 const saved=persist();render();if(message)toast(message+(saved?'':' Не сохранено — скачайте JSON.'));return true;
}
function closeDialog(){
 if(dialogBack){const back=dialogBack;dialogBack=null;back();return;}
 exportSequence++;dialog.close();
}
function modal(title,html,setup,back=null){
 exportSequence++;if(exportURL){URL.revokeObjectURL(exportURL);exportURL=null;}
 dialogBack=back;
 $('ts-dialog-close').setAttribute('aria-label',back?'Назад к палитре':'Закрыть окно табеля');
 $('ts-dialog-title').textContent=title;$('ts-dialog-body').innerHTML=html;
 if(!dialog.open){lastFocus=document.activeElement;dialog.showModal();}
 if(setup)setup($('ts-dialog-body'));
}
function actions(label='Сохранить',extra=''){return '<div class="form-actions">'+extra+'<button type="button" class="button" data-ts-close>Отмена</button><button type="submit" class="button primary">'+label+'</button></div>';}
function setMonth(value){try{T.checkMonth(value);}catch(error){toast(error.message);$('ts-month').value=month;return;}month=value;commit(next=>next.selectedMonth=value,null,false);fillRecurringDraft(month);}
function heading(day){const date=T.dateOf(month,day),d=new Date(date+'T12:00:00Z').getUTCDay();return{date,label:['Вс','Пн','Вт','Ср','Чт','Пт','Сб'][d]};}
function updateBrushControls(){
 markButton.setAttribute('aria-pressed',String(brush==='green-mark'));markButton.style.setProperty('--ts-mark-color','#'+T.MARK_COLORS[markChoice]);markButton.setAttribute('aria-label',brush==='green-mark'?'Цветная отметка: '+marks[markChoice]:'Цветные отметки: цвет не активен');markButton.title='Двойное касание или ↓: палитра и дополнительные смены.';
 const palette=$('ts-palette');
 if (!palette.firstElementChild) palette.innerHTML=['1','0.5','1.5','erase'].map(v=>'<button class="shift-chip" data-ts-brush="'+v+'" aria-pressed="'+(brush===v)+'"'+(v==='erase'?' aria-label="Удалить смену" title="Удалить смену"':'')+'>'+(v==='erase'?'<span class="erase-icon" aria-hidden="true">⌫</span>':v.replace('.',','))+'</button>').join('');
 for(const button of palette.querySelectorAll('[data-ts-brush]')){
  const pressed=String(brush===button.dataset.tsBrush);
  if(button.getAttribute('aria-pressed')!==pressed)button.setAttribute('aria-pressed',pressed);
 }
}
// Keep the existing DOM and pinned copies when no displayed data changed.
let renderedBook, renderedMonth, renderedRoster;
function render(){
 const list=people(),rosterKey=JSON.stringify(list);
 if(renderedBook===book&&renderedMonth===month&&renderedRoster===rosterKey){
  updateBrushControls();updateHistoryControls();status();
  if(active)initView();
  return;
 }
 const count=T.dayCount(month),g=io().layout(month);
 const calendar=Array.from({length:count},(_,i)=>heading(i+1));
 const cols='<col style="width:'+g.nameWidth+'px"><col style="width:'+g.roleWidth+'px">'+Array(count).fill('<col style="width:'+g.dayWidth+'px">').join('')+'<col style="width:'+g.shiftsWidth+'px"><col style="width:'+g.rateWidth+'px"><col style="width:'+g.payWidth+'px">';
 $('ts-table').style.width=g.width+'px';$('ts-surface').style.width=g.width+'px';
 const weekdays=calendar.map(x=>'<th scope="col" class="ts-dayhead">'+x.label+'</th>').join('');
 const dates=Array.from({length:count},(_,i)=>'<th scope="col" class="ts-dayhead">'+(i+1)+'</th>').join('');
 const head='<thead><tr class="ts-weekdays"><th colspan="2">'+esc(monthName(month))+'</th>'+weekdays+'<th colspan="3">Табель кухни «ЛЕСНОЙ»</th></tr><tr class="ts-labels"><th scope="col">LESNOY</th><th scope="col">Должность</th>'+dates+'<th scope="col">Отработано<br>смен</th><th scope="col">Ставка / оклад</th><th scope="col">Выплаты</th></tr></thead>';
 const rows=list.map(person=>{
  const total=T.totals(book,person.id,month),profile=total.profile;
  const days=calendar.map(({date},i)=>{const x=cell(person.id,date),hue=T.markColor(x?.marked);return '<td class="'+(x&&!x.confirmed?'ts-draft ':'')+(hue?'ts-marked':'')+'"'+(hue?' style="--ts-mark-color:#'+hue+'"':'')+'><button class="ts-cell" data-ts-person="'+esc(person.id)+'" data-date="'+date+'" aria-label="'+esc(person.name+', '+(i+1)+': '+(x?num(x.value)+(x.confirmed?', факт':', черновик')+(hue?', цветная отметка: '+marks[T.markKey(x.marked)]:''):'пусто'))+'" title="'+esc(x?.note||'Пустая ячейка — заполнить; заполненная — изменить')+'">'+(x?num(x.value):'')+'</button></td>';}).join('');
  return '<tr><th class="ts-name" scope="row"><button data-rate="'+esc(person.id)+'" title="Имя, должность и оплата">'+esc(person.name)+'</button></th><td class="ts-role"><button data-rate="'+esc(person.id)+'">'+esc(person.role||'')+'</button></td>'+days+'<td class="ts-total">'+num(total.shifts)+'</td><td><button data-rate="'+esc(person.id)+'" class="ts-money" title="'+(profile.type==='salary'?'Фиксированный оклад за месяц':'Оплата за одну смену')+'">'+num(profile.rate)+(profile.type==='salary'?'<small>оклад</small>':'')+'</button></td><td><button data-pay="'+esc(person.id)+'" class="ts-money" title="'+(total.override!==undefined?'Ручная выплата':'Автоматический расчёт')+'">'+num(total.amount)+(total.override!==undefined?'<small>вручную</small>':'')+'</button></td></tr>';
 }).join('');
 const empty=list.length?'':'<tr><td colspan="'+(count+5)+'" class="ts-empty"><strong>Загрузите свой табель Excel</strong><p>Сотрудники, должности, смены и ставки сохранятся только в этом браузере.</p><button class="button primary" data-ts-import>Импорт Excel / JSON</button></td></tr>';
 $('ts-table').innerHTML='<colgroup>'+cols+'</colgroup>'+head+'<tbody>'+rows+empty+'</tbody><tfoot><tr class="ts-repeat"><th colspan="2"></th>'+dates+'<th colspan="3"></th></tr><tr><th colspan="2">ФОТ за '+esc(monthName(month))+'</th>'+weekdays+'<th colspan="2">Итого</th><th class="ts-grand-total">'+num(T.monthlyTotal(book,list,month))+'</th></tr></tfoot>';
 $('ts-month').value=month;$('ts-month-label').textContent=monthName(month).replace(/\s*г\.$/u,'');updateBrushControls();
 renderedBook=book;renderedMonth=month;renderedRoster=rosterKey;
 updateHistoryControls();status();if(active)initView();view?.refresh();
}
function initView(){if(view||!window.LesnoyTimesheetViewport)return;view=window.LesnoyTimesheetViewport.create({viewport:$('ts-body'),surface:$('ts-surface'),content:$('ts-table'),headerOnlyCopies:true,frozenWidth:335,frozen:$('ts-freeze').checked,headerHeight:()=>$('ts-table').tHead.offsetHeight,onScale:s=>$('ts-zoom-level').textContent=s.percent+'%'});}
const viewKey='lesnoy:visible-section:v1';
function rememberView(section){try{window.sessionStorage.setItem(viewKey,section);}catch(_){/* Optional preference, never block switching. */}}
function restoreView(){let section;try{section=window.sessionStorage.getItem(viewKey);}catch(_){}if(section==='timesheet')open();}
function open(){rememberView('timesheet');if(!active){oldStatus={text:$('save-status').textContent,error:$('save-status').classList.contains('error')};weeklyPNG=$('export-png').onclick;}active=true;$('ts-panel').hidden=false;$('schedule-panel').hidden=true;document.documentElement.classList.add('monthly-active');$('ts-open').setAttribute('aria-pressed','true');$('ts-back').setAttribute('aria-pressed','false');$('export-png').onclick=pngDialog;fillRecurringDraft(month);try{render();}catch(error){warning=error.message;status();}requestAnimationFrame(()=>view?.refresh());}
function close(){rememberView('schedule');if(!active)return;active=false;$('ts-panel').hidden=true;$('schedule-panel').hidden=false;document.documentElement.classList.remove('monthly-active');$('ts-open').setAttribute('aria-pressed','false');$('ts-back').setAttribute('aria-pressed','true');$('export-png').onclick=weeklyPNG;if(oldStatus){$('save-status').textContent=oldStatus.text;$('save-status').classList.toggle('error',oldStatus.error);}window.LesnoySchedule?.refresh();}
function applyCell(id,date,value,confirmed,note){return commit(next=>{const row=next.days[id]||={};if(value===null)delete row[date];else row[date]={value,confirmed,note:note||'',...(row[date]?.marked?{marked:row[date].marked}:{})};});}
function focusCell(id,date){const b=$('ts-table').querySelector('[data-ts-person="'+id+'"][data-date="'+date+'"]');if(b){b.focus({preventScroll:true});view?.reveal(b);}}
function toggleColorMark(id,date){if(!cell(id,date)){toast('Сначала поставь смену в эту ячейку.');return;}if(['green','ng'].includes(markChoice)&&T.markKey(cell(id,date).marked)!==markChoice&&T.profile(book,id,date.slice(0,7)).type==='salary'){toast('Окладникам дополнительные смены не ставятся.');return;}commit(next=>{const x=next.days[id][date];if(T.markKey(x.marked)===markChoice)delete x.marked;else x.marked=T.normalizeMark(markChoice);});focusCell(id,date);}
function extraShiftSection(summary,ng=false){
 const prefix=ng?'ts-ng':'ts-extra';
 const heading=ng?'НГ':'Зелёные допсмены';
 const lineLabel=ng?'Смен НГ':'Допсмен';
 const dates=cells=>cells.map(x=>Number(x.date.slice(-2))+'-е: '+num(x.value)).join(' · ');
 const rows=summary.rows.map(row=>{
  const rate=row.rate!==null?money(row.rate)+' / смена':row.isSalary?'Оклад · ставка за смену не задана':'Ставка не задана';
  return '<li class="ts-extra-person"><div class="ts-extra-person-head"><div><strong>'+esc(row.name)+'</strong><small>'+esc(rate)+'</small></div>'+
   (row.facts.length?'<strong class="ts-extra-amount">'+(row.amount===null?'Не рассчитано':esc(money(row.amount)))+'</strong>':'')+'</div>'+
   (row.facts.length?'<p><b>'+lineLabel+': '+num(row.confirmedShifts)+'</b><br>'+esc(dates(row.facts))+'</p>':'')+
   (row.drafts.length?'<p><b>Черновики: '+num(row.draftShifts)+'</b><br>'+esc(dates(row.drafts))+'</p>':'')+'</li>';
 }).join('');
 const payable=summary.rows.some(row=>row.facts.length&&row.amount!==null);
 const total=summary.unpricedPeople&&!payable?'Не рассчитано':money(summary.amount);
 return '<section class="ts-extra-group'+(ng?' ts-extra-ng':'')+'" aria-labelledby="'+prefix+'-title"><h3 id="'+prefix+'-title">'+heading+'</h3>'+
  '<div class="ts-extra-totals"><span>Факт <b id="'+prefix+'-fact">'+num(summary.confirmedShifts)+'</b></span>'+
  '<span>Черновики <b id="'+prefix+'-draft">'+num(summary.draftShifts)+'</b></span></div>'+
  (rows?'<ul class="ts-extra-list" aria-label="По сотрудникам">'+rows+'</ul>':'<p class="dialog-note">'+(ng?'В этом месяце пока нет отметок «НГ».':'В этом месяце пока нет зелёных отметок на сменах.')+'</p>')+
  '<p class="ts-extra-total-pay"><strong>'+(summary.unpricedPeople?(ng?'Итого НГ по известным ставкам':'Итого по известным ставкам'):(ng?'Итого за НГ':'Итого за допсмены'))+'</strong><b id="'+prefix+'-pay">'+esc(total)+'</b></p>'+
  (summary.unpricedPeople?'<p class="dialog-note">В сумму не вошли сотрудники без ставки за смену: '+num(summary.unpricedPeople)+'.</p>':'')+'</section>';
}
function openExtraShifts(back){
 if(!active)return;
 const list=people();
 const regular=T.extraShiftSummary(book,list,month),ng=T.extraShiftSummary(book,list,month,'ng');
 modal('Дополнительные смены','<p class="ts-extra-month">'+esc(monthName(month))+'</p>'+
   extraShiftSection(regular)+extraShiftSection(ng,true)+
   '<p class="dialog-note">Суммы только за подтверждённые смены. «НГ» не входит в итог зелёных допсмен. Сводка не меняет общий итог и ФОТ.</p>',()=> $('ts-dialog-close').focus({preventScroll:true}),back);
}

// The planner reads the displayed tab and never writes to the timesheet book.
function fotDraft(rows, daysLeft, cap, reserve) {
 const budget=Math.max(0,cap-reserve-rows.reduce((sum,r)=>sum+r.base,0));
 const half=r=>Math.ceil(r.rate*50-1e-8);
 const want=rows.map(r=>r.fixed||!r.rate?0:Math.min(Math.max(0,daysLeft*3-2*r.future),Math.max(0,2*r.fact*daysLeft/Math.max(1,r.day)-2*r.future)));
 const price=want.reduce((sum,v,i)=>sum+v*half(rows[i]),0);
 const share=want.map(n=>price>0?n*Math.min(1,budget/price):0);
 const units=share.map((v,i)=>Math.max(0,Math.min(Math.floor(daysLeft*3-2*rows[i].future),Math.floor(v))));
 let left=budget-units.reduce((sum,n,i)=>sum+n*half(rows[i]),0);
 [...units.keys()].sort((a,b)=>(share[b]-units[b])-(share[a]-units[a])).forEach(i=>{
  if(share[i]>units[i]&&units[i]+1<=daysLeft*3-2*rows[i].future&&half(rows[i])<=left){units[i]++;left-=half(rows[i]);}
 });
 return units.map(n=>Math.max(0,n)/2);
}
function openFotPlan(){
 if(!active)return;
 const m=month,key='lesnoy:fot-draft:v1:'+m, days=T.dayCount(m);
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const day=today.slice(0,7)===m?Number(today.slice(8)):today.slice(0,7)>m?days:0;
 const remaining=days-day, list=people();
 const rows=list.map(({id,name})=>{
  const p=T.profile(book,id,m),tot=T.totals(book,id,m);
  const fixed=p.type==='salary'||tot.override!==undefined;
  const fact=Object.entries(book.days[id]||{}).filter(([date,x])=>x.confirmed&&date.startsWith(m+'-')&&Number(date.slice(8))<=day).reduce((sum,[,x])=>sum+x.value,0);
  return {id,name,rate:p.rate,fixed,manual:tot.override!==undefined,day,fact,future:Math.max(0,tot.shifts-fact),base:Math.round(tot.amount*100)};
 });
 const missing=rows.filter(r=>!r.fixed&&!(r.rate>0));
 let saved=null;try{saved=JSON.parse(storage?.getItem(key)||'null');}catch(_){}
 const matching=saved?.day===day&&saved?.ids?.length===rows.length&&rows.every((r,i)=>saved.ids[i]===r.id);
 const cap=Number.isInteger(saved?.cap)&&saved.cap>=0&&saved.cap<=100000000? saved.cap:2000000;
 const reserve=Number.isInteger(saved?.reserve)&&saved.reserve>=0&&saved.reserve<=100000000? saved.reserve:20000;
 const suggested=fotDraft(rows,remaining,cap*100,reserve*100);
 const editable=r=>!r.fixed&&r.rate>0&&remaining>0;
 const values=rows.map((r,i)=>matching&&editable(r)&&Number.isFinite(saved.plan?.[i])&&saved.plan[i]>=0&&saved.plan[i]<=Math.max(0,Math.floor(remaining*3-2*r.future)/2)&&Number.isInteger(2*saved.plan[i])? saved.plan[i]:suggested[i]);
 const line=(r,i)=>{
  const amount=esc(money(r.base/100));
  const detail=r.manual?'Ручная сумма на месяц':r.fixed?'Оклад за месяц':num(r.fact)+' факт до '+day+'-го'+(r.future?' · '+num(r.future)+' учтено после':'')+' · '+(r.rate?money(r.rate)+' / смена':'нет ставки');
  return '<li class="ts-extra-person"><div class="ts-extra-person-head"><div><strong>'+esc(r.name)+'</strong><small>'+esc(detail)+'</small></div><strong data-fot-amount="'+i+'">'+amount+'</strong></div>'+
   (editable(r)?'<label class="field">Ещё смен сверх уже внесённых<input type="number" min="0" max="'+Math.max(0,Math.floor(remaining*3-2*r.future)/2)+'" step="0.5" inputmode="decimal" data-fot-units="'+i+'" value="'+values[i]+'" required></label>':'')+'</li>';
 };
 const span=day===0?'Весь месяц':remaining?'Новые смены: '+(day+1)+'–'+days+' числа':'Месяц закончился';
 modal('План ФОТ','<p><strong>'+esc(monthName(m))+'</strong> · '+esc(span)+'</p>'+
  '<form class="form-grid" id="ts-fot-form"><label class="field">Потолок, ₽<input type="number" name="cap" min="0" max="100000000" step="1" inputmode="numeric" value="'+cap+'" required></label>'+
  '<label class="field">Желаемый запас, ₽<input type="number" name="reserve" min="0" max="100000000" step="1" inputmode="numeric" value="'+reserve+'" required></label>'+
  '<div class="key-guide" aria-live="polite"><p>Уже учтено в табеле: <b data-fot-base></b></p><p>План на месяц: <b data-fot-total></b></p><p data-fot-gap></p></div>'+
  (missing.length?'<p class="warning">Итог неполный: у '+missing.length+' чел. нет ставки. Не используй его как подтверждение лимита.</p>':'')+
  '<p class="dialog-note">Оклады, ручные суммы и подтверждённые смены уже включены. Меняются только будущие смены в черновике, не табель. Черновик хранится на этом устройстве.</p>'+
  '<button class="button" type="button" data-fot-suggest>Разложить по темпу</button>'+
  '<ul class="ts-extra-list">'+rows.map(line).join('')+'</ul></form>',body=>{
   const form=body.querySelector('form'),inputs=[...form.querySelectorAll('[data-fot-units]')];
   const amounts=[...form.querySelectorAll('[data-fot-amount]')];
   const base=rows.reduce((n,r)=>n+r.base,0);
   const fromForm=()=>rows.map((r,i)=>Number(inputs.find(x=>Number(x.dataset.fotUnits)===i)?.value||0));
   function update(persist){
    const gap=form.querySelector('[data-fot-gap]');
    form.querySelector('[data-fot-base]').textContent=money(base/100);
    if(!form.checkValidity()){
     form.querySelector('[data-fot-total]').textContent='—';gap.textContent='Проверь поля: неотрицательные суммы и смены с шагом 0,5.';gap.classList.add('warning');return;
    }
    const plan=fromForm(), ceiling=Number(form.elements.cap.value), buffer=Number(form.elements.reserve.value);
    const total=rows.reduce((sum,r,i)=>{
     const n=r.base+Math.round(r.rate*plan[i]*100);amounts[i].textContent=money(n/100);return sum+n;
    },0);
    const left=ceiling-total/100;
    form.querySelector('[data-fot-total]').textContent=money(total/100);
    gap.textContent=left<0?'Выше потолка: '+money(-left):'Остаток до потолка: '+money(left)+(left<buffer?' · меньше желаемого запаса':'');
    gap.classList.toggle('warning',left<buffer);
    if(persist)try{storage?.setItem(key,JSON.stringify({day,ids:rows.map(r=>r.id),cap:ceiling,reserve:buffer,plan}));}catch(_){}
   }
   form.oninput=()=>update(true);
   form.onsubmit=e=>e.preventDefault();
   form.querySelector('[data-fot-suggest]').onclick=()=>{
    if(!form.elements.cap.reportValidity()||!form.elements.reserve.reportValidity())return;
    const plan=fotDraft(rows,remaining,Number(form.elements.cap.value)*100,Number(form.elements.reserve.value)*100);
    inputs.forEach(el=>{el.value=plan[Number(el.dataset.fotUnits)];});update(true);
   };
   update(false);$('ts-dialog-close').focus({preventScroll:true});
  });
}

function showMarkPalette(returning=false){
 if(!active)return;
 modal('Цвет отметки','<div class="ts-color-palette">'+paletteMarkKeys.map(key=>'<button type="button" class="button" data-mark-color="'+key+'" aria-pressed="'+(key===markChoice)+'"><span aria-hidden="true" style="--ts-mark-color:#'+T.MARK_COLORS[key]+'"></span>'+esc(marks[key])+'</button>').join('')+'</div><p class="dialog-note">Нажми ячейку со сменой, чтобы её пометить. Повторное нажатие тем же цветом снимет отметку.</p><button type="button" id="ts-mark-extra-report" class="button">Дополнительные смены</button>',body=>{
  const report=body.querySelector('#ts-mark-extra-report');
  report.onclick=()=>openExtraShifts(()=>showMarkPalette(true));
  body.querySelectorAll('[data-mark-color]').forEach(button=>button.onclick=()=>{
   markChoice=button.dataset.markColor;brush='green-mark';
   const landscapeToggle=$('mobile-menu-toggle');
   if(landscapeToggle?.getAttribute('aria-expanded')==='true'){lastFocus=landscapeToggle;landscapeToggle.click();}
   closeDialog();updateBrushControls();
  });
  lastFocus=markButton;
  (returning?report:body.querySelector('[aria-pressed="true"]'))?.focus();
 });
}
function openMarkPalette(){if(!dialog.open)showMarkPalette();}
function editCell(id,date){
 const person=people().find(p=>p.id===id);if(!person)return;const old=cell(id,date);
 modal(person.name+' · '+date.split('-').reverse().join('.'),'<form id="ts-cell-form" class="form-grid"><label class="field">Количество смен<input name="value" inputmode="decimal" autocomplete="off" value="'+esc(old?String(old.value).replace('.',','):'1')+'" required></label><label class="ts-check"><input name="confirmed" type="checkbox" '+(!old||old.confirmed?'checked':'')+'>Подтверждённый факт (учитывается в оплате)</label><label class="field">Примечание<input name="note" maxlength="200" value="'+esc(old?.note||'')+'"></label><p class="dialog-note">Можно указать дробную смену: 0,5 или 1,5. Оклад не зависит от числа смен.</p>'+actions('Сохранить','<button type="button" id="ts-delete-cell" class="button danger">Удалить смену</button>')+'</form>',body=>{
  const f=body.querySelector('form');f.onsubmit=e=>{e.preventDefault();const raw=f.elements.value.value.trim(),value=Number(raw.replace(',','.'));if(!raw||!Number.isFinite(value)||value<0||value>3)return formError(f,Error('Введите число от 0 до 3, например 1,5.'));if(applyCell(id,date,value,f.elements.confirmed.checked,f.elements.note.value.trim())){closeDialog();focusCell(id,date);}};
  body.querySelector('#ts-delete-cell').onclick=()=>{if(applyCell(id,date,null)){closeDialog();focusCell(id,date);}};
 });
}
function editPerson(id){
 const existing=id&&people().find(p=>p.id===id),p=id?T.profile(book,id,month):{type:'shift',rate:0};
 modal(existing?'Сотрудник и оплата':'Добавить сотрудника','<form id="ts-person-form" class="form-grid"><label class="field">Фамилия и имя<input name="name" maxlength="100" value="'+esc(existing?.name||'')+'" required></label><label class="field">Должность<input name="role" maxlength="100" value="'+esc(existing?.role||'')+'"></label><label class="field">Тип оплаты<select name="type"><option value="shift" '+(p.type==='shift'?'selected':'')+'>За смену</option><option value="salary" '+(p.type==='salary'?'selected':'')+'>Фиксированный оклад</option></select></label><label class="field">Ставка / оклад за '+esc(monthName(month))+'<input name="rate" inputmode="decimal" value="'+p.rate+'" required></label><p class="dialog-note">Оплата меняется только за выбранный месяц. Недельный график сохраняется отдельно.</p>'+actions()+'</form>',body=>{
  const f=body.querySelector('form');f.onsubmit=e=>{e.preventDefault();const name=f.elements.name.value.trim(),role=f.elements.role.value.trim(),raw=f.elements.rate.value.trim(),rate=Number(raw.replace(',','.'));if(!name||!raw||!Number.isFinite(rate)||rate<0||rate>10000000)return formError(f,Error('Заполните имя и укажите сумму от 0 до 10 000 000.'));if(people().some(x=>x.id!==id&&T.normalizeName(x.name)===T.normalizeName(name)))return formError(f,Error('Такое имя уже есть в табеле. Уточните фамилию и имя.'));
   const personId=id||'ts-'+(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));
   if(commit(next=>{const row=next.roster.find(x=>x.id===personId);if(row){row.name=name;row.role=role;}else next.roster.push({id:personId,name,role});(next.profiles[month]||={})[personId]={type:f.elements.type.value,rate};},'Сотрудник сохранён'))closeDialog();
  };
 });
}
function editPay(id){
 const person=people().find(p=>p.id===id);if(!person)return;const total=T.totals(book,id,month);
 modal('Выплата · '+person.name,'<form id="ts-pay-form" class="form-grid"><p class="dialog-note">Автоматический расчёт: '+money(total.automaticAmount)+'. Пустое поле возвращает автоматический расчёт.</p><label class="field">Ручная выплата за месяц<input name="amount" inputmode="decimal" value="'+esc(total.override===undefined?'':total.override)+'"></label>'+actions()+'</form>',body=>{const f=body.querySelector('form');f.onsubmit=e=>{e.preventDefault();const raw=f.elements.amount.value.trim(),amount=Number(raw.replace(',','.'));if(raw&&(!Number.isFinite(amount)||amount<0||amount>10000000))return formError(f,Error('Введите сумму от 0 до 10 000 000.'));if(commit(next=>{const row=next.overrides[id]||={};if(raw)row[month]=amount;else delete row[month];},'Выплата сохранена'))closeDialog();};});
}
function historicTransferAvailable(){
 if(history.length||future.length||external)return false;
 try{const current=schedule();return T.weekTransferEntries(book,current,current.selectedWeek).length>0;}catch(_){return false;}
}
function transferHistoryChoice(direction){
 if(external)return null;
 const entry=(direction==='undo'?history:future).at(-1);
 if(entry?.week)return{order:entry.order,label:direction==='undo'?'Отменить перенос недели':'Вернуть перенос недели'};
 if(direction==='undo'&&historicTransferAvailable())return{order:-1,label:'Отменить сохранённый перенос открытой недели'};
 return null;
}
function updateHistoryControls(){
 for(const direction of ['undo','redo']){
  const button=$('ts-'+direction+'-action'),entry=(direction==='undo'?history:future).at(-1),transfer=transferHistoryChoice(direction);
  const label=transfer?.label||(direction==='undo'?'Отменить действие':'Вернуть действие');
  button.disabled=external||(!entry&&!transfer);button.title=label;button.setAttribute('aria-label',label);
 }
 window.LesnoySchedule?.updateHistoryControls?.();
}
function navigateHistory(direction){
 if(external)return;
 const [from,to]=direction==='undo'?[history,future]:[future,history];
 if(!from.length){if(direction==='undo'&&historicTransferAvailable())cancelOpenWeekTransfer();return;}
 const entry=from.pop();
 pushHistory(to,{snapshot:book,order:nextHistoryOrder(),week:entry.week});
 book=entry.snapshot;month=book.selectedMonth;
 const message=entry.week?(direction==='undo'?'Перенос недели отменён':'Перенос недели возвращён'):(direction==='undo'?'Изменение табеля отменено':'Изменение табеля возвращено');
 const saved=persist();render();toast(message+(saved?'':' Не сохранено — скачайте JSON.'));
}
function undo(){navigateHistory('undo');}
function redo(){navigateHistory('redo');}
function weekTransferSnapshot(){
 return [storage?.getItem(C.STORAGE_KEY),storage?.getItem(T.STORAGE_KEY)];
}
function syncOpenWeek(){
 try{
  if(external){toast('Табель изменён в другой вкладке. Сначала обновите страницу.');return;}
  const current=schedule(),week=current.selectedWeek,source=weekTransferSnapshot();
  const stamp=JSON.stringify([book,current]);
  const roster=T.syncWeeklyRoster(book,current),result=T.importWeek(roster.book,current,week);
  if(!result.changes.length&&!roster.added){toast('Изменений нет: табель уже соответствует переносу недели.');return;}
  const dates=C.weekDates(week),months=[...new Set(dates.map(date=>date.slice(0,7)))];
  const beforePeople=T.employees(book,current),afterPeople=T.employees(result.book,current);
  const names=new Map(afterPeople.map(p=>[p.id,p.name]));
  const dateLabel=date=>date.split('-').reverse().join('.');
  const beforeAfter=value=>value?num(value.value)+' ('+(value.confirmed?'факт':'черновик')+')':'нет смены';
  const edits=result.changes.filter(x=>JSON.stringify(x.before)!==JSON.stringify(x.after));
  const groups=[
   ['Добавятся',edits.filter(x=>!x.before&&x.after)],
   ['Изменятся',edits.filter(x=>x.before&&x.after)],
   ['Удалятся',edits.filter(x=>x.before&&!x.after)]
  ];
  const deltaLabel=delta=>delta===0?'Без изменений':(delta>0?'+':'−')+money(Math.abs(delta));
  const payroll=months.map(m=>{
   const before=T.monthlyTotal(book,beforePeople,m),after=T.monthlyTotal(result.book,afterPeople,m);
   const delta=(Math.round(after*100)-Math.round(before*100))/100;
   return '<div class="transfer-payroll-row"><strong>'+esc(monthName(m))+'</strong><span>ФОТ: '+money(before)+' → '+money(after)+'</span><b>'+deltaLabel(delta)+'</b></div>';
  }).join('');
  const details=groups.map(([label,rows])=>'<div class="transfer-category"><strong>'+label+'</strong><b>'+num(rows.length)+'</b></div>').join('');
  const changes=groups.filter(([,rows])=>rows.length).map(([label,rows])=>
   '<li><strong>'+label+'</strong><ul>'+rows.map(x=>'<li class="transfer-cell"><span>'+esc(names.get(x.id)||x.id)+' · '+dateLabel(x.date)+'</span><span>'+beforeAfter(x.before)+' → '+beforeAfter(x.after)+'</span></li>').join('')+'</ul></li>').join('');
  const newNames=roster.added?result.book.roster.filter(p=>!book.roster.some(old=>old.id===p.id)).map(p=>p.name):[];
  const confirmedRemovals=edits.filter(x=>x.before?.confirmed&&!x.after).length;
  modal('Перенос недели в табель',
   '<section id="week-transfer-preview" class="transfer-preview"><p class="transfer-period">'+dateLabel(dates[0])+' — '+dateLabel(dates[6])+'</p>'+
   '<div class="transfer-summary">'+details+'</div><div id="week-transfer-payroll" class="transfer-payroll">'+payroll+'</div>'+
   (confirmedRemovals?'<p class="transfer-warning" role="note">Будут удалены ранее перенесённые подтверждённые смены: '+num(confirmedRemovals)+'.</p>':'')+
   '<p class="dialog-note">Новые смены добавятся черновиками и не войдут в оплату до подтверждения. Смены, внесённые отдельно в табель, не перезаписываются.</p>'+
   (newNames.length?'<p class="dialog-note">Добавятся в список сотрудников: '+newNames.map(esc).join(', ')+'.</p>':'')+
   (changes?'<details class="transfer-details"'+(edits.length<=5?' open':'')+'><summary>По сотрудникам и датам · '+num(edits.length)+'</summary><ul>'+changes+'</ul></details>':'')+
   '<div class="form-actions"><button type="button" class="button" data-ts-close>Отмена</button><button type="button" id="week-transfer-apply" class="button primary">Применить</button></div></section>',body=>{
    $('ts-dialog-close').focus({preventScroll:true});
    body.querySelector('#week-transfer-apply').onclick=()=>{
     try{
      if(external||stamp!==JSON.stringify([book,schedule()])||JSON.stringify(source)!==JSON.stringify(weekTransferSnapshot())){
       const button=body.querySelector('#week-transfer-apply');
       if(!body.querySelector('.transfer-stale')){
        const message=document.createElement('p');message.className='transfer-warning transfer-stale';message.setAttribute('role','alert');
        message.textContent='Данные изменились после расчёта. Ничего не перенесено. Закройте окно и обновите страницу перед повтором.';
        button.parentElement.before(message);
       }
       button.disabled=true;return;
      }
      if(commit(next=>{Object.assign(next,result.book);next.selectedMonth=week.slice(0,7);},'Перенесено черновиков: '+result.added+' · Удалено смен: '+result.removed+(roster.added?' · Сотрудников добавлено: '+roster.added:''),true,week)){
       month=week.slice(0,7);render();closeDialog();
      }
     }catch(error){toast('Не удалось перенести неделю: '+error.message);}
    };
   });
 }catch(error){toast('Не удалось подготовить перенос недели: '+error.message);}
}
function cancelOpenWeekTransfer(){
 try{const current=schedule(),week=current.selectedWeek,result=T.cancelWeekTransfer(book,current,week);
  if(!result.changed){toast('Для этой недели нет переносов, которые можно отменить.');return;}
  const dates=C.weekDates(week),range=dates[0].split('-').reverse().join('.')+' — '+dates[6].split('-').reverse().join('.');
  if(!confirm('Отменить все переносы недели '+range+'? Из табеля будут удалены все перенесённые смены этой недели, включая изменённые и подтверждённые. Отдельно внесённые смены сохранятся.'))return;
  const before=T.validateBook(book),latest=T.load(storage);
  if(latest.error||JSON.stringify(latest.book)!==JSON.stringify(before)){
   toast('Табель изменился или не сохранён. Проверьте данные перед отменой переноса.');return;
  }
  // A saved transfer without session history starts in the undone state; redo restores the exact cells.
  if(commit(next=>Object.assign(next,result.book),'Все переносы недели отменены · Удалено смен: '+result.removed,false)){
   pushHistory(future,{snapshot:before,order:nextHistoryOrder(),week});updateHistoryControls();
  }
 }catch(error){toast('Не удалось отменить перенос: '+error.message);}
}
const confirmationDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'});
function currentConfirmationDay(){
 const p=Object.fromEntries(confirmationDay.formatToParts(new Date()).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}
function confirmMonth(refreshNotice=false){
 if(external){toast('Табель изменён в другой вкладке. Сначала загрузи её данные.');return;}
 const selected=month,today=currentConfirmationDay(),roster=people(),ids=roster.map(x=>x.id);
 const stamp=JSON.stringify(book),preview=T.validateBook(book),edits=[];
 let future=0,units=0;
 for(const [id,row] of Object.entries(preview.days)){
  for(const [date,x] of Object.entries(row)){
   if(x.confirmed||!date.startsWith(selected+'-'))continue;
   edits.push([id,date]);units+=x.value;if(date>today)future++;
   x.confirmed=true;
  }
 }
 if(!edits.length){if(dialog.open)closeDialog();toast('В этом месяце нет черновиков для подтверждения.');return;}
 const before=T.monthlyTotal(book,ids,selected),after=T.monthlyTotal(preview,ids,selected);
 const delta=(Math.round(after*100)-Math.round(before*100))/100;
 const change=delta===0?'Без изменений':(delta>0?'+':'−')+money(Math.abs(delta));
 const futureNote=future?'<p class="warning" role="alert">Есть будущие даты: '+num(future)+' из '+num(edits.length)+'. Если продолжить, они тоже станут фактом.</p>':'';
 const notice=refreshNotice===true?'<p class="dialog-note" role="status">Данные изменились. Проверь обновлённый расчёт.</p>':'';
 modal('Подтвердить месяц','<p><strong>'+esc(monthName(selected))+'</strong></p>'+notice+'<dl class="key-guide"><dt>К подтверждению</dt><dd id="ts-confirm-count">Ячеек: '+num(edits.length)+' · смен: '+num(units)+'</dd><dt>Будущие даты</dt><dd id="ts-confirm-future">'+num(future)+'</dd><dt>ФОТ сейчас</dt><dd id="ts-confirm-before">'+money(before)+'</dd><dt>ФОТ после</dt><dd id="ts-confirm-after">'+money(after)+'</dd><dt>Разница</dt><dd id="ts-confirm-delta">'+change+'</dd></dl>'+futureNote+'<div class="form-actions"><button type="button" class="button" data-ts-close>Отмена</button><button type="button" class="button primary" id="ts-confirm-apply">'+(future?'Подтвердить все, включая будущие':'Подтвердить черновики')+'</button></div>',body=>{
  body.querySelector('#ts-confirm-apply').onclick=()=>{
   if(external){closeDialog();toast('Табель изменён в другой вкладке. Сначала загрузи её данные.');return;}
   if(selected!==month||today!==currentConfirmationDay()||stamp!==JSON.stringify(book)||JSON.stringify(ids)!==JSON.stringify(people().map(x=>x.id))){confirmMonth(true);return;}
   if(commit(next=>{for(const [id,date] of edits)next.days[id][date].confirmed=true;},'Смены месяца подтверждены'))closeDialog();
  };
 });
}
function download(name,data,type){const blob=data instanceof Blob?data:new Blob([data],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
function backupJSON(){download('Лесной-график-и-табель-'+month+'.json',JSON.stringify({type:'lesnoy-combined-backup',version:1,schedule:C.validateState(schedule()),timesheet:T.validateBook(book)},null,2),'application/json');}
function exportCSV(){const list=people(),count=T.dayCount(month),rows=[['Сотрудник','Должность',...Array.from({length:count},(_,i)=>i+1),'Смены','Ставка / оклад','Выплаты']];for(const p of list)rows.push([p.name,p.role||'',...Array.from({length:count},(_,i)=>{const x=cell(p.id,T.dateOf(month,i+1));return x?.confirmed?x.value:'';}),T.totals(book,p.id,month).shifts,T.profile(book,p.id,month).rate,T.totals(book,p.id,month).amount]);rows.push(['ФОТ',...Array(count+3).fill(''),T.monthlyTotal(book,list,month)]);const quote=v=>'"'+String(typeof v==='string'&&/^[=+@\-\t\r]/.test(v)?"'"+v:v).replace(/"/g,'""')+'"';download('Лесной-табель-'+month+'.csv','\ufeff'+rows.map(r=>r.map(quote).join(';')).join('\r\n'),'text/csv;charset=utf-8');}
async function exportExcel(){const button=$('ts-export');button.disabled=true;try{const r=await io().exportExcel(T.validateBook(book),C.validateState(schedule()),month);download(r.filename,r.blob);toast('Excel готов: формулы и оформление сохранены');}catch(error){toast('Не удалось создать Excel: '+error.message);}finally{button.disabled=false;}}
function pngDialog(){
 modal('PNG табеля','<img id="ts-png-preview" class="png-preview" alt="Полный месячный табель" hidden><p id="ts-png-status" class="dialog-note">Создаю полную таблицу…</p><div class="png-actions"><button id="ts-png-share" class="button primary" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 13V2m-4 4 4-4 4 4M5 9H3v8h14V9h-2"/></svg><span>Поделиться</span></button><a id="ts-png-download" class="button small" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5"/></svg><span>Скачать</span></a></div>');
 const generate=async()=>{
  const seq=++exportSequence;$('ts-png-preview').hidden=true;$('ts-png-download').hidden=true;$('ts-png-share').hidden=true;$('ts-png-status').textContent='Создаю полную таблицу…';
  try{const r=await io().exportPNG(T.validateBook(book),C.validateState(schedule()),month,{printQuality:true});if(seq!==exportSequence||!dialog.open)return;
   if(exportURL)URL.revokeObjectURL(exportURL);exportURL=URL.createObjectURL(r.blob);$('ts-png-preview').src=exportURL;$('ts-png-preview').hidden=false;$('ts-png-status').textContent='Весь табель'+' · '+r.width+' × '+r.height+' px';$('ts-png-download').href=exportURL;$('ts-png-download').download=r.filename;$('ts-png-download').hidden=false;
   const file=new File([r.blob],r.filename,{type:'image/png'});let canShare=false;try{canShare=!!navigator.canShare?.({files:[file]});}catch(_){}$('ts-png-share').hidden=!canShare;$('ts-png-share').onclick=async()=>{try{await navigator.share({files:[file]});}catch(error){if(error.name!=='AbortError')toast('Сохраните PNG и прикрепите картинку в Telegram.');}};
  }catch(error){if(seq===exportSequence)$('ts-png-status').textContent='Ошибка PNG: '+error.message;}
 };
 generate();
}
function restoreCombined(nextBook,nextSchedule){
 const keys=[C.STORAGE_KEY,C.BACKUP_KEY,T.STORAGE_KEY,T.BACKUP_KEY],previous=keys.map(k=>[k,storage.getItem(k)]);
 try{T.save(storage,nextBook);C.save(storage,nextSchedule);}catch(error){let failed=false;for(const[k,v]of previous)try{if(v===null)storage.removeItem(k);else storage.setItem(k,v);}catch(_){failed=true;}if(failed)throw Error('Не удалось восстановить оба раздела. Скачайте текущий JSON и проверьте хранилище.');throw error;}
}
function importData(parsed,options={}){
 const combined=parsed?.type==='lesnoy-combined-backup';if(combined&&parsed.version!==1)throw Error('Версия полной копии не поддерживается.');
 const nextSchedule=combined?C.validateState(parsed.schedule):null;
 const next=T.mergeImportedDuplicates(T.validateBook(combined?parsed.timesheet:parsed?.type==='lesnoy-timesheet-backup'?parsed.timesheet:parsed),nextSchedule||schedule());
 if(!options.skipConfirm&&!confirm(combined?'Заменить недельный график И табель полной резервной копией? Текущие данные будут заменены.':'Загрузить этот табель? Недельный график останется без изменений. Текущий табель будет заменён.'))return false;
 if(external)throw Error('Сначала загрузите изменения другой вкладки.');
 if(combined){restoreCombined(next,nextSchedule);book=next;dirty=false;month=book.selectedMonth;history=[];future=[];render();if(!options.noReload)location.reload();}
 else{if(!commit(target=>Object.assign(target,next),'Табель импортирован'))return false;month=book.selectedMonth;render();}return true;
}
async function importFile(file,forcedMonth){
 if(!file)return;if(file.size>10*1024*1024)return toast('Файл больше 10 МБ. Выберите исходный табель или JSON.');const seq=++importSequence;
 try{if(/\.xlsx$/i.test(file.name)){
  const beforeImport=JSON.stringify(book);const result=await io().importExcel(await file.arrayBuffer(),file.name,T.validateBook(book),C.validateState(schedule()),forcedMonth?{month:forcedMonth}:{});if(seq!==importSequence)return;
  modal('Импорт Excel','<p>Месяц: <strong>'+esc(monthName(result.month))+'</strong></p><p>Сотрудников в файле: '+result.sourceCount+'. Ячеек смен: '+result.importedCells+'.</p><p class="dialog-note">Указанные строки этого месяца будут заменены данными Excel. Другие месяцы и недельный график сохранятся.</p>'+(result.warnings.length?'<p class="warning">'+result.warnings.map(esc).join('<br>')+'</p>':'')+'<div class="form-actions"><button class="button" data-ts-close>Отмена</button><button id="ts-import-apply" class="button primary">Загрузить табель</button></div>',body=>{body.querySelector('#ts-import-apply').onclick=()=>{if(beforeImport!==JSON.stringify(book)){importFile(file,forcedMonth);return;}if(commit(next=>Object.assign(next,result.book),'Данные Excel перенесены')){month=result.month;book.selectedMonth=month;persist();render();closeDialog();}};});
 }else{const parsed=JSON.parse(await file.text());if(seq===importSequence)importData(parsed);}}
 catch(error){if(error.code==='MONTH_REQUIRED')modal('Выберите месяц Excel','<form id="ts-import-month-form" class="form-grid"><p class="dialog-note">Не удалось определить месяц из имени файла. Укажите месяц табеля.</p><label class="field">Месяц<input name="month" type="month" min="1900-01" max="2199-12" value="'+month+'" required></label>'+actions('Продолжить')+'</form>',body=>body.querySelector('form').onsubmit=e=>{e.preventDefault();const value=e.currentTarget.elements.month.value;closeDialog();importFile(file,value);});else toast('Файл не импортирован: '+error.message);}
}
function paste(event){
 const target=event.target.closest('[data-ts-person][data-date]');if(!target||dialog.open)return;const text=event.clipboardData?.getData('text/plain');if(!text||text.length>40000)return;event.preventDefault();
 const grid=text.replace(/\r\n?/g,'\n').replace(/\n+$/,'').split('\n').map(r=>r.split('\t').map(x=>x.trim())),list=people(),start=list.findIndex(p=>p.id===target.dataset.tsPerson),day=Number(target.dataset.date.slice(8));
 if(start<0||start+grid.length>list.length||grid.some(r=>day+r.length-1>T.dayCount(month)))return toast('Диапазон выходит за границы табеля.');
 if(grid.flat().some(v=>v!==''&&(!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(v)||Number(v.replace(',','.'))>3)))return toast('Вставьте числа от 0 до 3 или пустые ячейки.');
 commit(next=>grid.forEach((r,i)=>{const row=next.days[list[start+i].id]||={};r.forEach((v,j)=>{const date=T.dateOf(month,day+j);if(v==='')delete row[date];else row[date]={value:Number(v.replace(',','.')),confirmed:$('ts-brush-confirmed').checked,note:'',...(row[date]?.marked?{marked:row[date].marked}:{})};});}),'Диапазон вставлен');focusCell(target.dataset.tsPerson,target.dataset.date);
}
$('ts-open').onclick=open;$('ts-back').onclick=close;
$('ts-month').onchange=e=>setMonth(e.target.value);$('ts-prev').onclick=()=>{try{setMonth(T.addMonths(month,-1));}catch(e){toast(e.message);}};$('ts-next').onclick=()=>{try{setMonth(T.addMonths(month,1));}catch(e){toast(e.message);}};
const MARK_DOUBLE_TAP_MS=350;
let markTap=null;
document.addEventListener('pointerdown',e=>{if(!markButton.contains(e.target))markTap=null;},true);
markButton.addEventListener('contextmenu',e=>{e.preventDefault();markTap=null;});
markButton.addEventListener('keydown',e=>{
 if(e.key==='ArrowDown'||e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey)){
  e.preventDefault();markTap=null;openMarkPalette();
 }
});
markButton.onclick=e=>{
 const isTap=e.detail>0||e.pointerType==='touch'||e.pointerType==='pen';
 const now=performance.now();
 if(isTap&&markTap&&now-markTap.at<=MARK_DOUBLE_TAP_MS){
  const before=markTap.brush;
  markTap=null;brush=before;e.preventDefault();updateBrushControls();openMarkPalette();return;
 }
 markTap=isTap?{at:now,brush}:null;
 brush=brush==='green-mark'?null:'green-mark';updateBrushControls();
};
$('ts-fot-open')?.addEventListener('click',openFotPlan);
$('ts-palette').onclick=e=>{const b=e.target.closest('[data-ts-brush]');if(b){brush=brush===b.dataset.tsBrush?null:b.dataset.tsBrush;updateBrushControls();}};
document.addEventListener('lesnoy:schedulechange',updateHistoryControls);
$('ts-undo-action').onclick=undo;$('ts-redo-action').onclick=redo;$('ts-import-week').onclick=syncOpenWeek;$('sync-timesheet').onclick=syncOpenWeek;$('ts-confirm').onclick=confirmMonth;
$('ts-export').onclick=exportExcel;$('ts-png').onclick=pngDialog;$('ts-backup').onclick=backupJSON;$('ts-csv').onclick=exportCSV;$('ts-retry-save').onclick=persist;
$('ts-restore').onclick=()=>$('ts-file').click();$('ts-file').onchange=e=>{const file=e.target.files[0];e.target.value='';importFile(file);};
$('ts-zoom-in').onclick=()=>view?.zoomBy(1.2);$('ts-zoom-out').onclick=()=>view?.zoomBy(1/1.2);$('ts-zoom-fit').onclick=()=>view?.fit();$('ts-freeze').onchange=e=>view?.setFrozen(e.target.checked);
$('ts-body').addEventListener('click',e=>{
 if(view?.isClickBlocked()){e.preventDefault();e.stopImmediatePropagation();return;}const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-ts-import'))$('ts-file').click();else if(b.dataset.rate)editPerson(b.dataset.rate);else if(b.dataset.pay)editPay(b.dataset.pay);else if(b.dataset.tsPerson){if(brush===null&&!cell(b.dataset.tsPerson,b.dataset.date))return;if(brush==='green-mark')toggleColorMark(b.dataset.tsPerson,b.dataset.date);else if(brush==='erase')applyCell(b.dataset.tsPerson,b.dataset.date,null);else if(cell(b.dataset.tsPerson,b.dataset.date))editCell(b.dataset.tsPerson,b.dataset.date);else{applyCell(b.dataset.tsPerson,b.dataset.date,Number(brush),$('ts-brush-confirmed').checked,'');focusCell(b.dataset.tsPerson,b.dataset.date);}}
});
$('ts-body').addEventListener('keydown',e=>{const b=e.target.closest('[data-ts-person][data-date]');if(!b)return;const list=people(),row=list.findIndex(p=>p.id===b.dataset.tsPerson),day=Number(b.dataset.date.slice(8)),arrows={ArrowLeft:[row,day-1],ArrowRight:[row,day+1],ArrowUp:[row-1,day],ArrowDown:[row+1,day]};if(arrows[e.key]){e.preventDefault();const[r,d]=arrows[e.key];if(list[r]&&d>=1&&d<=T.dayCount(month))focusCell(list[r].id,T.dateOf(month,d));}else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();applyCell(b.dataset.tsPerson,b.dataset.date,null);focusCell(b.dataset.tsPerson,b.dataset.date);}else if(e.key==='F2'){e.preventDefault();editCell(b.dataset.tsPerson,b.dataset.date);}});
$('ts-body').addEventListener('paste',paste);
document.addEventListener('click',e=>{if(active&&!e.defaultPrevented&&!e.target.closest('button,a,input,select,textarea,label,summary,dialog,[role=button]')&&brush!==null){brush=null;updateBrushControls();}});
document.addEventListener('keydown',e=>{
 if(!active||e.defaultPrevented||!(e.metaKey||e.ctrlKey)||e.altKey||dialog.open||e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
 const key=e.key.toLowerCase();
 if(key==='z'){e.preventDefault();e.shiftKey?redo():undo();}
 else if(key==='y'&&!e.shiftKey){e.preventDefault();redo();}
});
$('ts-dialog-close').onclick=closeDialog;$('ts-dialog-body').onclick=e=>{if(e.target.closest('[data-ts-close]'))closeDialog();};
dialog.addEventListener('cancel',e=>{if(dialogBack){e.preventDefault();closeDialog();}});
dialog.addEventListener('close',()=>{dialogBack=null;exportSequence++;if(exportURL){URL.revokeObjectURL(exportURL);exportURL=null;}if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
window.addEventListener('storage',e=>{if(e.key===T.STORAGE_KEY||e.key===null){external=true;warning='Табель изменён в другой вкладке. Редактирование приостановлено, чтобы не перезаписать изменения.';if(active)render();else updateHistoryControls();}});
if(!loaded.error){const repaired=T.mergeImportedDuplicates(book,schedule());if(JSON.stringify(repaired)!==JSON.stringify(book)){book=repaired;persist();}}
updateHistoryControls();

/* Private remote edits: compare selected cells before assigning any changes. */
function applyRemoteShifts(edits, allowFacts, requestedMark=null, retry=false) {
 if(!storage||dirty||external||loaded.error||dialog.open) return {state:'busy'};
 if(!Array.isArray(edits)||edits.length>500||typeof allowFacts!=='boolean')throw Error('invalid');
 const latest=T.load(storage);
 if(latest.error||latest.recovered||JSON.stringify(latest.book)!==JSON.stringify(T.validateBook(book)))return {state:'busy'};
 const before=T.validateBook(book), next=T.validateBook(book), roster=people(), found=new Set();
 const valid=x=>x===null||(Array.isArray(x)&&x.length===2&&Number.isFinite(x[0])&&x[0]>=0&&x[0]<=3&&typeof x[1]==='boolean');
 let changed=0;
 for(const e of edits){
  if(!Array.isArray(e)||e.length!==4)throw Error('invalid');
  const [name,date,expected,wanted]=e;
  if(typeof name!=='string'||!valid(expected)||!valid(wanted))throw Error('invalid');
  if(requestedMark&&(!wanted||![0.5,1,1.5].includes(wanted[0])||wanted[1]!==true))throw Error('invalid');
  T.parseDate(date);
  const hits=roster.filter(p=>p.name===name);
  if(hits.length!==1)throw Error('employee');
  const id=hits[0].id,key=id+'|'+date;
  if(found.has(key))throw Error('duplicate');
  found.add(key);
  const old=cell(id,date), oldState=old?[old.value,old.confirmed]:null;
  const same=JSON.stringify(oldState)===JSON.stringify(wanted);
  const mark=T.markKey(old?.marked);
  if(requestedMark&&T.profile(book,id,date.slice(0,7)).type==='salary')throw Error('salary');
  if(same&&((requestedMark&&mark===requestedMark)||retry))continue; // Safe local retry after a receipt failure.
  if(JSON.stringify(oldState)!==JSON.stringify(expected))throw Error('conflict');
  if(requestedMark&&mark&&mark!==requestedMark)throw Error('mark');
  if(requestedMark&&old&&old.value!==wanted[0])throw Error('conflict');
  if(same&&!requestedMark)continue;
  if(!allowFacts&&(old?.confirmed||wanted?.[1]))throw Error('fact');
  if(wanted===null&&old?.note)throw Error('note');
  const row=next.days[id]||={};
  if(wanted===null){delete row[date];if(next.scheduleSources[id])delete next.scheduleSources[id][date];}
  else row[date]={value:wanted[0],confirmed:wanted[1],note:old?.note||'',...(requestedMark?{marked:T.normalizeMark(requestedMark)}:old?.marked?{marked:old.marked}:{})};
  changed++;
 }
 if(changed){
  book=T.save(storage,next);
  rememberChange(before);
  try{render();toast('Табель обновлён из чата: '+changed);}catch(_){/* Saved even if rendering failed. */}
 }
 return {state:'applied',changed};
}

function applyRemoteArchiveRow(name,from){
 if(!storage||dirty||external||loaded.error||dialog.open)return {state:'busy'};
 const latest=T.load(storage);
 if(latest.error||latest.recovered||JSON.stringify(latest.book)!==JSON.stringify(T.validateBook(book)))return {state:'busy'};
 const before=T.validateBook(book), result=T.archiveEmptyRow(book,schedule(),name,from);
 if(result.changed){
  book=T.save(storage,result.book);
  rememberChange(before);
  try{render();toast('Строка убрана из табеля. История сохранена.');}catch(_){}
 }
 return {state:'applied',changed:result.changed};
}

/* Single shift rate, same month profile as the extra-shift ledger. No writes. */
function readRemoteShiftRate(name, requestedMonth){
 if(!storage||dirty||external||loaded.error)return {state:'busy'};
 T.checkMonth(requestedMonth);
 const latest=T.load(storage);
 if(latest.error||latest.recovered||JSON.stringify(latest.book)!==JSON.stringify(T.validateBook(book)))return {state:'busy'};
 const matches=people().filter(p=>p.name===name);
 if(matches.length!==1)return {state:'unavailable'};
 const p=T.profile(latest.book,matches[0].id,requestedMonth);
 return p.type==='shift'&&p.rate>0?{state:'read',shiftRate:p.rate}:{state:'unavailable'};
}

function readRemoteShiftRates(requestedMonth){
 if(!storage||dirty||external||loaded.error)return {state:'busy'};
 T.checkMonth(requestedMonth);
 const latest=T.load(storage);
 if(latest.error||latest.recovered||JSON.stringify(latest.book)!==JSON.stringify(T.validateBook(book)))return {state:'busy'};
 const shiftRates=[];
 for(const {id,name} of people()){
  const p=T.profile(latest.book,id,requestedMonth);
  if(p.type==='shift'&&Number.isFinite(p.rate)&&p.rate>0)shiftRates.push([name,p.rate]);
 }
 return {state:'read',shiftRates};
}

window.LesnoyTimesheet={refreshRoster:()=>{if(active)render();},canAcceptRoster:()=>!dirty&&!external&&!loaded.error,readRemoteShiftRate,readRemoteShiftRates,applyRemoteArchiveRow,applyRemoteShifts:(edits,allowFacts,options)=>applyRemoteShifts(edits,allowFacts,null,options?.retry===true),applyRemoteExtraShifts:edits=>applyRemoteShifts(edits,true,'green'),applyRemoteNewYearShifts:edits=>applyRemoteShifts(edits,true,'ng'),transferHistoryChoice,runTransferHistory:direction=>{if(transferHistoryChoice(direction))navigateHistory(direction);},clearTransferRedo:()=>{if(future.some(entry=>entry.week)){future.length=0;updateHistoryControls();}},getBook:()=>T.validateBook(book),getMonth:()=>month,open,close,importData,importFile,revealEmployee:button=>view?view.reveal(button):button.scrollIntoView({block:'nearest',inline:'nearest'})};
updateHistoryControls();

/* Scoped draft transfers do not replace the month or modify roster/payroll. */
function resolveDraftPatch(payload){
 if(!payload||!Array.isArray(payload.r)||payload.r.length<1||payload.r.length>75)throw Error('Неверный формат правок.');
 const m=payload.m;T.checkMonth(m);
 let n=null; const all=people(), found=new Set(), changes=[]; let total=0;
 for(const entry of payload.r){
  if(!Array.isArray(entry)||entry.length!==3)throw Error('Неверный формат строки.');
  const [name, before, after]=entry;
  if(typeof name!=='string'||typeof before!=='string'||typeof after!=='string'||!/^[01]{1,31}$/.test(before)||!/^[01]{1,31}$/.test(after)||before.length!==after.length||after.length>T.dayCount(m)||(n!==null&&after.length!==n))throw Error('Неверные даты или значения.');
  n=after.length;
  const matches=all.filter(p=>p.name===name);
  if(matches.length!==1||found.has(matches[0].id))throw Error('Сотрудник не найден однозначно: '+name);
  const id=matches[0].id;found.add(id);
  for(let di=0;di<n;di++){
   const date=T.dateOf(m,di+1),current=cell(id,date), prior=before[di]==='1'?1:null, wanted=after[di]==='1'?1:null;
   total+=wanted||0;
   const value=current?.value??null;
   if(value===wanted)continue;
   if(value!==prior||current?.confirmed||current?.note)throw Error('Табель изменился: '+name+', '+(di+1)+' число. Ничего не применено.');
   changes.push({id,date,value:wanted});
  }
 }
 return {m,n,changes,total};
}
function openDraftPatch(){
 const prefix='#timesheet-draft-v1=';
 if(!location.hash.startsWith(prefix))return;
 const encoded=location.hash.slice(prefix.length);
 window.history.replaceState(window.history.state,'',location.pathname+location.search);
 try{
  if(!/^[A-Za-z0-9_-]{1,16000}$/.test(encoded))throw Error('Неверная ссылка.');
  const bytes=Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(external||dirty||loaded.error)throw Error('Обновите вкладку с табелем перед применением.');
  const initial=resolveDraftPatch(payload);
  if(!initial.changes.length){toast('Эти смены уже стоят в табеле.');return;}
  modal('Точечные правки табеля','<p>'+esc(monthName(initial.m))+', дни 1–'+initial.n+'. Изменений: '+initial.changes.length+'. Смен по источнику: '+initial.total+'.</p><p class="dialog-note">Новые смены сохранятся черновиками. Остальные даты, график и ставки не меняются.</p><div class="form-actions"><button class="button" data-ts-close>Отмена</button><button type="button" id="ts-apply-draft-link" class="button primary">Применить правки</button></div>',body=>{
   body.querySelector('#ts-apply-draft-link').onclick=()=>{
    try{
     if(external||dirty)throw Error('Сначала обновите вкладку с табелем.');
     const p=resolveDraftPatch(payload);
     if(!p.changes.length){closeDialog();toast('Эти смены уже стоят в табеле.');return;}
     const previous=month;month=p.m;
     if(!commit(next=>{
      next.selectedMonth=p.m;
      for(const {id,date,value} of p.changes){const row=next.days[id]||={};if(value===null)delete row[date];else row[date]={value,confirmed:false,note:'',...(row[date]?.marked?{marked:row[date].marked}:{})};}
     },'Табель: правки применены ('+p.changes.length+')')){month=previous;return;}
     closeDialog();open();
    }catch(error){closeDialog();toast(error.message);}
   };
  });
 }catch(error){toast(error.message||'Не удалось открыть правки табеля.');}
}
window.addEventListener('hashchange',openDraftPatch);
openDraftPatch();

/* Private, device-local weekday templates; no names or rules in the public code. */
const recurringDraftKey='lesnoy.timesheet.recurringDraft.v1',recurringPrefix='#timesheet-recurring-v1=';
function parseRecurringDraft(value){
 if(!value||!Array.isArray(value.r)||value.r.length<1||value.r.length>30||typeof value.from!=='string')throw Error('Неверные правила автозаполнения.');
 T.checkMonth(value.from);
 const names=new Set();
 const rules=value.r.map(entry=>{
  if(!Array.isArray(entry)||entry.length!==2)throw Error('Неверная строка правила.');
  const [name,off]=entry;
  if(typeof name!=='string'||!name.trim()||name.length>100||names.has(name)||!Array.isArray(off)||off.length<1||off.length>6||off.some(d=>!Number.isInteger(d)||d<0||d>6)||new Set(off).size!==off.length)throw Error('Неверные выходные или повтор сотрудника.');
  names.add(name);return [name,off];
 });
 return {from:value.from,r:rules};
}
function loadRecurringDraft(){
 const raw=storage?.getItem(recurringDraftKey);if(!raw)return null;
 const parsed=JSON.parse(raw),rules=parseRecurringDraft(parsed);
 if(!Array.isArray(parsed.done))throw Error('Не удалось прочитать отмеченные месяцы.');
 return {...rules,done:parsed.done.filter(m=>typeof m==='string'&&/^\d{4}-\d{2}$/.test(m))};
}
function recurringDraftPlan(rule,m){
 const all=people(), seen=new Set(), cells=[];
 for(const [name,off] of rule.r){
  const matches=all.filter(p=>p.name===name);
  if(matches.length!==1||seen.has(matches[0].id))throw Error('Сотрудник не найден однозначно: '+name);
  const id=matches[0].id;seen.add(id);
  for(let day=1;day<=T.dayCount(m);day++){
   const date=T.dateOf(m,day);
   if(!off.includes(new Date(date+'T12:00:00Z').getUTCDay())&&!cell(id,date))cells.push({id,date});
  }
 }
 return cells;
}
function fillRecurringDraft(m){
 try{
  if(dirty||external||loaded.error)return;
  const cfg=loadRecurringDraft();if(!cfg||m<cfg.from||cfg.done.includes(m))return;
  const cells=recurringDraftPlan(cfg,m);
  if(cells.length&&!commit(next=>{
   for(const {id,date} of cells)(next.days[id]||={})[date]={value:1,confirmed:false,note:''};
  },'Автозаполнение: '+cells.length+' черновиков'))return;
  if(dirty)return;
  storage.setItem(recurringDraftKey,JSON.stringify({...cfg,done:[...cfg.done,m]}));
 }catch(e){toast(e.message||'Автозаполнение не выполнено.');}
}
function mergeEarlierRecurring(before,cfg){
 if(!before)return {...cfg,done:[]};
 const normalized=r=>JSON.stringify(r.map(([n,d])=>[n,[...d].sort((a,b)=>a-b)]).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0));
 if(normalized(before.r)!==normalized(cfg.r))throw Error('На устройстве уже действуют другие правила. Они не изменены.');
 if(cfg.from>=before.from)return null;
 return {...cfg,done:before.done};
}
function recurringSetup(message=''){
 let status='Автозаполнение пока не включено на этом устройстве.';
 try{const current=loadRecurringDraft();if(current)status='Автозаполнение включено с '+monthName(current.from)+'.';}catch(e){status=e.message;}
 modal('Автозаполнение табеля','<p>'+esc(status)+'</p>'+(message?'<p role="alert">'+esc(message)+'</p>':'')+'<form id="ts-recurring-form"><label>Код из чата или ссылка<textarea id="ts-recurring-code" rows="3" maxlength="16200" autocapitalize="off" spellcheck="false" style="width:100%;margin-top:8px"></textarea></label><div class="form-actions"><button type="button" class="button" data-ts-close>Закрыть</button><button type="submit" class="button primary">Проверить</button></div></form>',body=>{
  body.querySelector('#ts-recurring-form').onsubmit=e=>{
   e.preventDefault();
   const value=body.querySelector('#ts-recurring-code').value.trim(), pos=value.indexOf(recurringPrefix);
   previewRecurringDraft(pos<0?value:value.slice(pos+recurringPrefix.length));
  };
 });
}
function openRecurringDraft(){
 if(!location.hash.startsWith(recurringPrefix))return;
 const encoded=location.hash.slice(recurringPrefix.length);
 window.history.replaceState(window.history.state,'',location.pathname+location.search);
 previewRecurringDraft(encoded);
}
function previewRecurringDraft(encoded){
 try{
   if(!/^[A-Za-z0-9_-]{1,16000}$/.test(encoded))throw Error('Вставьте код целиком или ссылку с кодом.');
   if(!storage||dirty||external||loaded.error)throw Error('Не удалось прочитать текущее состояние табеля. Обновите страницу и повторите.');
   const bytes=Uint8Array.from(atob(encoded.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const cfg=parseRecurringDraft(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)));
  const before=loadRecurringDraft(), merged=mergeEarlierRecurring(before,cfg);if(!merged){recurringSetup();return;}
  const count=merged.done.includes(cfg.from)?0:recurringDraftPlan(cfg,cfg.from).length;
  const weekdays=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
  const list=cfg.r.map(([n,d])=>'<li>'+esc(n)+': '+esc(d.map(i=>weekdays[i]).join(', '))+'</li>').join('');
  modal('Автозаполнение табеля','<p>С '+esc(monthName(cfg.from))+'. Первый месяц: '+count+' новых черновиков.</p><ul>'+list+'</ul><p class="dialog-note">Следующие месяцы заполнятся при открытии на этом устройстве. Имеющиеся ячейки не меняются.</p><div class="form-actions"><button class="button" data-ts-close>Отмена</button><button type="button" id="ts-enable-recurring" class="button primary">'+(before?'Перенести старт':'Включить автозаполнение')+'</button></div>',body=>{
   body.querySelector('#ts-enable-recurring').onclick=()=>{
    try{
     const current=loadRecurringDraft();if(dirty||external||JSON.stringify(current)!==JSON.stringify(before))throw Error('Табель изменился. Откройте ссылку заново.');
     recurringDraftPlan(cfg,cfg.from);
     storage.setItem(recurringDraftKey,JSON.stringify(merged));
     closeDialog();fillRecurringDraft(cfg.from);open();
    }catch(e){recurringSetup(e.message||'Автозаполнение не выполнено.');}
   };
  });
 }catch(e){recurringSetup(e.message||'Не удалось открыть правила.');}
}
$('ts-recurring-menu').onclick=()=>recurringSetup();
window.addEventListener('hashchange',openRecurringDraft);
openRecurringDraft();
restoreView();
})();
