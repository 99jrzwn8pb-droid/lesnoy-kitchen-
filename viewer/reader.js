(function(){
'use strict';
const C=window.LesnoyCore,T=window.LesnoyTimesheetCore,V=window.LesnoyViewerCrypto,$=id=>document.getElementById(id);
const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:4});
const money=n=>fmt.format(n)+' ₽';
const status=s=>$('status').textContent=s;
const rememberKey='lesnoy:viewer-unlock:v1';
let passwordMode=false;
let code='',tag='',data=null,busy=false,section='shift',initial=true,epoch=0;
const table=$('table');
function node(parent,type,text,options={}){const e=document.createElement(type);if(text!=null)e.textContent=text;for(const [k,v] of Object.entries(options))e.setAttribute(k,v);parent.append(e);return e;}
function render(){
  if(!data)return;
  const scroll=$('view').querySelector('.table-wrap');const left=scroll.scrollLeft,top=scroll.scrollTop;
  const openNotes=new Set(Array.from($('details').querySelectorAll('details[open]')).map(x=>x.querySelector('summary').textContent));
  const {schedule,timesheet:book}=data;
  const graph=section==='shift';
  $('date-label').hidden=!graph;$('month-label').hidden=graph;
  $('shift').setAttribute('aria-pressed',String(graph));$('sheet').setAttribute('aria-pressed',String(!graph));
  const month=$('month').value, monday=C.monday($('week').value||new Date());
  if(!graph&&!month)return;
  const dates=graph?C.weekDates(monday):Array.from({length:T.dayCount(month)},(_,i)=>T.dateOf(month,i+1));
  const rows=graph?schedule.employees:T.visibleEmployees(book,schedule,month);
  const defs=new Map(schedule.shifts.map(s=>[s.id,s]));
  table.replaceChildren();$('details').replaceChildren();
  const head=node(node(table,'thead'),'tr');node(head,'th','Сотрудник',{scope:'col'});node(head,'th','Должность',{scope:'col'});
  for(const d of dates)node(head,'th',graph?d.slice(-2)+'.'+d.slice(5,7):String(Number(d.slice(-2))),{scope:'col'});
  if(!graph)for(const label of ['Отработано','Ставка / оклад','Выплаты'])node(head,'th',label,{scope:'col'});
  const body=node(table,'tbody');
  for(const p of rows){
    const row=node(body,'tr');node(row,'th',p.name,{scope:'row'});node(row,'td',p.role||'');
    const notes=[];
    dates.forEach((d,i)=>{
      if(graph){
        const def=defs.get(schedule.weeks[monday]?.[p.id]?.[i]);
        node(row,'td',def?.label||'');return;
      }
      const cell=book.days[p.id]?.[d], hue=T.markColor(cell?.marked);
      const mark={green:'допсмена',ng:'НГ',pink:'доставить смену',blue:'голубая отметка',lilac:'сиреневая отметка'}[T.markKey(cell?.marked)];
      const suffix=cell?[cell.confirmed?'факт':'черновик',mark,cell.note].filter(Boolean).join(' · '):'';
      const td=node(row,'td',cell?fmt.format(cell.value)+(cell.note?' •':''):'',suffix?{title:suffix,'aria-label':fmt.format(cell.value)+' · '+suffix}:{});
      if(cell&&!cell.confirmed)td.classList.add('draft');
      if(hue){td.classList.add('marked');td.style.setProperty('--mark','#'+hue);}
      if(cell?.note)notes.push(d.slice(-2)+'-е: '+cell.note);
    });
    if(!graph){
      const x=T.totals(book,p.id,month);
      node(row,'td',fmt.format(x.shifts));node(row,'td',money(x.profile.rate)+(x.profile.type==='salary'?' · оклад':' / смена'));
      node(row,'td',money(x.amount)+(x.override!==undefined?' · вручную':''));
      if(notes.length){
        const label='Примечания · '+p.name;
        const n=node($('details'),'details',null,openNotes.has(label)?{open:''}:{});node(n,'summary',label);
        const ul=node(n,'ul');notes.forEach(t=>node(ul,'li',t));
      }
    }
  }
  if(!graph){
    const foot=node(node(table,'tfoot'),'tr');
    node(foot,'th','Итого ФОТ',{colspan:String(dates.length+4),scope:'row'});node(foot,'td',money(T.monthlyTotal(book,rows,month)));
    for(const [mark,label] of [['green','Дополнительные смены'],['ng','Смены НГ']]){
      const x=T.extraShiftSummary(book,rows,month,mark);
      if(!x.rows.length)continue;
      const title=label+' · '+fmt.format(x.confirmedShifts)+' · '+money(x.amount);
      const el=node($('details'),'details',null,openNotes.has(title)?{open:''}:{});node(el,'summary',title+(x.unpricedPeople?' по известным ставкам':''));const ul=node(el,'ul');
      for(const row of x.rows)node(ul,'li',row.name+': '+fmt.format(row.confirmedShifts)+' · '+(row.amount==null?'нет ставки':money(row.amount))+(row.facts.length?' · '+row.facts.map(f=>f.date.slice(-2)+'-е: '+fmt.format(f.value)).join(', '):''));
    }
  }
  scroll.scrollLeft=left;scroll.scrollTop=top;
}
function stop(message,showForm=true){
  epoch++;code='';tag='';data=null;initial=true;try{localStorage.removeItem(rememberKey);}catch(_){}table.replaceChildren();$('details').replaceChildren();
  $('view').hidden=true;$('unlock').hidden=!showForm;$('code').value='';status(message);
}
async function refresh(){
  if(busy||!code||document.hidden)return;
  busy=true;const id=epoch;
  try{
    const reply=await fetch('/api/snapshot',{cache:'no-store',credentials:'same-origin',redirect:'manual',headers:tag?{'If-None-Match':tag}:{},signal:AbortSignal.timeout(12000)});
    if(id!==epoch)return;
    if(reply.type==='opaqueredirect'||[401,403].includes(reply.status)){stop('Доступ закрыт. Войди снова.',false);if(passwordMode)$('login').hidden=false;return;}
    if(reply.status===404){status('Владелец ещё не включил полную синхронизацию. Проверю снова.');return;}
    if(reply.status===304){status('Данные актуальны · проверено '+new Date().toLocaleTimeString('ru-RU'));return;}
    if(!reply.ok)throw Error('Обновление недоступно.');
    const envelope=await reply.json();
    let x;
    try{x=await V.unlock(code,envelope);}catch(e){if(id===epoch)stop(e.message);return;}
    if(id!==epoch)return;
    if(x.type!=='lesnoy-combined-backup'||x.version!==1)throw Error('Неверный формат закрытой копии.');
    const next={schedule:C.validateState(x.schedule),timesheet:T.validateBook(x.timesheet)};
    if(initial){$('week').value=C.monday(new Date());$('month').value=next.timesheet.selectedMonth;initial=false;}
    data=next;render();tag=reply.headers.get('etag')||'';$('view').hidden=false;
    status('Данные актуальны · проверено '+new Date().toLocaleTimeString('ru-RU'));
  }catch(_){
    if(id===epoch){tag='';status(data?'Нет связи. Показана последняя полученная копия.':'Нет связи. Проверю снова автоматически.');}
  }finally{busy=false;}
}
$('unlock').onsubmit=e=>{e.preventDefault();const input=$('code');const c=input.value.trim();if(!V.codePattern.test(c)){status('Проверь код просмотра.');return;}code=c;epoch++;try{if($('remember').checked)localStorage.setItem(rememberKey,c);else localStorage.removeItem(rememberKey);}catch(_){}input.value='';$('unlock').hidden=true;status('Читаю закрытую копию…');refresh();};
$('shift').onclick=()=>{section='shift';render();};$('sheet').onclick=()=>{section='sheet';render();};
$('week').onchange=$('month').onchange=render;$('lock').onclick=async()=>{
  if(passwordMode){
    stop('Просмотр закрыт.',false);
    try{const r=await fetch('/api/logout',{method:'POST',cache:'no-store',credentials:'same-origin'});if(!r.ok)throw Error();$('login').hidden=false;}
    catch(_){status('Просмотр закрыт. Не удалось завершить сеанс на сервере.');}
    return;
  }
  stop('Просмотр закрыт. Для входа введи код.');
};
document.addEventListener('visibilitychange',refresh);window.addEventListener('online',refresh);window.addEventListener('focus',refresh);
setInterval(refresh,20000);
function startUnlocked(){try{code=localStorage.getItem(rememberKey)||'';}catch(_){}
if(V.codePattern.test(code))refresh();else stop('Введи код просмотра, который дал владелец.');}
$('login').onsubmit=async e=>{
  e.preventDefault();const form=$('login'),button=form.querySelector('button');
  if(button.disabled)return;
  button.disabled=true;const {email,password}=form.elements;const data={email:email.value,password:password.value};password.value='';
  status('Вхожу…');try{
    const r=await fetch('/api/login',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(r.ok){form.hidden=true;startUnlocked();}
    else if(r.status===401)status('Проверь почту и пароль доступа.');
    else if(r.status===429)status('Слишком много попыток. Попробуй позже.');
    else status('Вход временно недоступен.');
  }catch(_){status('Нет связи. Попробуй войти снова.');}
  finally{button.disabled=false;}
};
(async()=>{
  try{
    const r=await fetch('/api/session',{cache:'no-store',credentials:'same-origin',redirect:'manual'});
    if(r.status===401){passwordMode=true;$('login').hidden=false;status('Войди с учётной записью для просмотра.');}
    else if(r.status===204){passwordMode=true;startUnlocked();}
    else if(r.status===404){startUnlocked();}
    else status('Вход временно недоступен. Обнови страницу.');
  }catch(_){status('Нет связи. Обнови страницу.');}
})();
})();
