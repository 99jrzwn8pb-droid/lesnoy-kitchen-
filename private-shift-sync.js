(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LesnoyShiftSnapshot = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  function csv(value) {
    let v = String(value).replace(/[\r\n\x00-\x1f]/g, ' ');
    if (/^\s*[=+@-]/.test(v)) v = "'" + v;
    return '"' + v.replaceAll('"', '""') + '"';
  }
  function build(C, T, schedule, book, from, through, allTimesheet = false) {
    if (!datePattern.test(from) || !datePattern.test(through) || from > through) throw new Error('Проверь даты.');
    schedule = C.validateState(schedule);
    book = T.validateBook(book);
    const rows = [];
    const inRange = date => date >= from && date <= through;
    const scheduleNames = new Map(schedule.employees.map(p => [p.id, p.name]));
    const labels = new Map(schedule.shifts.map(s => [s.id, s.label]));
    for (const [week, people] of Object.entries(schedule.weeks)) {
      const dates = C.weekDates(week);
      for (const [id, shifts] of Object.entries(people)) shifts.forEach((value,i) => {
        if (value && inRange(dates[i])) rows.push(['График', scheduleNames.get(id), dates[i], labels.get(value), 'План', '']);
      });
    }
    const names = new Map(T.employees(book, schedule).map(p => [p.id, p.name]));
    for (const [id, days] of Object.entries(book.days)) {
      for (const [date, cell] of Object.entries(days)) {
        if (!allTimesheet && !inRange(date)) continue;
        if (!names.has(id)) throw new Error('В табеле есть смена без строки сотрудника. Копия не обновлена.');
        rows.push(['Табель', names.get(id), date, cell.value, cell.confirmed ? 'Факт' : 'Черновик', T.markKey(cell.marked) === 'green' ? 'Допсмена' : T.markKey(cell.marked) === 'ng' ? 'НГ' : '']);
      }
    }
    rows.sort((a,b) => a[2].localeCompare(b[2]) || a[0].localeCompare(b[0]) || a[1].localeCompare(b[1], 'ru'));
    return {count: rows.length, csv: [['Раздел','Сотрудник','Дата','Смена','Статус','Отметка'], ...rows].map(r=>r.map(csv).join(',')).join('\r\n')+'\r\n'};
  }
  return {build};
});
(function(root,factory){
  const api=factory();
  if (typeof module==='object' && module.exports) module.exports=api;
  else if (root.document) api.mount(root);
})(typeof globalThis==='object'?globalThis:this,function(){
  'use strict';
  // This is a fixed, separate private repository. Never send to a target
  // supplied by the page, the browser's storage or a remote response.
  const REPO='https://api.github.com/repos/99jrzwn8pb-droid/-lesnoy-kitchen';
  const FILE=REPO+'/contents/shifts.csv';
  const REPO_ID=1459104420;
  const KEY='lesnoy:private-shift-connection:v1';
  const TOKEN=/^github_pat_[A-Za-z0-9_]{20,300}$/;
  function encode(s){
    const bytes=new TextEncoder().encode(s);let raw='';
    for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(raw);
  }
  async function request(fetcher,url,token,init={}){
    return fetcher(url,{...init,cache:'no-store',redirect:'error',credentials:'omit',
      referrerPolicy:'no-referrer',signal:AbortSignal.timeout(12000),
      headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',...(init.headers||{})}});
  }
  async function store(fetcher,token,csv) {
    if(!TOKEN.test(token))throw Error('Нужен ключ GitHub с доступом только к закрытому хранилищу.');
    const repo=await request(fetcher,REPO,token);
    if(!repo.ok)throw Error('Нет доступа к закрытому хранилищу. Проверь ключ GitHub.');
    const meta=await repo.json();
    if(meta.id!==REPO_ID||meta.private!==true||meta.visibility!=='private'||meta.archived||meta.default_branch!=='main'){
      throw Error('Закрытость хранилища не подтверждена. Смены не отправлены.');
    }
    const get=await request(fetcher,FILE+'?ref=main',token);
    if(!get.ok && get.status!==404)throw Error('Не удалось проверить прошлую копию.');
    const existing=get.ok ? await get.json() : null;
    if(existing && (existing.path!=='shifts.csv'||existing.type!=='file'||existing.encoding!=='base64'||!existing.sha)){
      throw Error('Неожиданный формат файла. Смены не отправлены.');
    }
    const content=encode(csv);
    if(existing && existing.content.replace(/\s/g,'')===content)return;
    const payload={message:'Update private shift snapshot',branch:'main',content};
    if(existing)payload.sha=existing.sha;
    const put=await request(fetcher,FILE,token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(!put.ok)throw Error([401,403].includes(put.status)?'У ключа нет права записи. Проверь разрешение Contents: Read and write.':'Копия не обновилась. Повторю после следующей проверки.');
    const read=await request(fetcher,FILE+'?ref=main',token);
    if(!read.ok || ((await read.json()).content||'').replace(/\s/g,'')!==content)throw Error('Не удалось подтвердить запись закрытой копии.');
  }

  const DEVICE='lesnoy:remote-timesheet-device:v1';
  const RATE_OPT='lesnoy:remote-shift-rate-consent:v1';
  const RATES_OPT='lesnoy:remote-shift-rate-list-consent:v1';
  const RATE_MONTH=/^(19\d{2}|20\d{2}|21\d{2})-(0[1-9]|1[0-2])$/;
  const LAST='lesnoy:remote-timesheet-result:v1';
  const RECEIPTS='lesnoy:remote-timesheet-receipts:v1';
  const PENDING='lesnoy:remote-timesheet-pending:v1';
  function readReceipts(storage){
    try{const rows=JSON.parse(storage.getItem(RECEIPTS));if(Array.isArray(rows))return rows.filter(x=>x&&UUID.test(x.id)&&UUID.test(x.device)&&['applied','rejected'].includes(x.state)&&Number.isFinite(Date.parse(x.at))).slice(-256);}catch(_){}return [];
  }
  const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  const deviceFile='timesheet-device.json', inbox='timesheet-inbox.json', outbox='timesheet-outbox.json';
  async function checkRepo(fetcher,token){
    if(!TOKEN.test(token))throw Error('Нужен ключ GitHub для закрытого хранилища.');
    const res=await request(fetcher,REPO,token);
    if(!res.ok)throw Error('Нет доступа к закрытому хранилищу. Проверь ключ GitHub.');
    const m=await res.json();
    if(m.id!==REPO_ID||m.private!==true||m.visibility!=='private'||m.archived||m.default_branch!=='main')throw Error('Закрытость хранилища не подтверждена.');
  }
  async function getJSON(fetcher,token,path) {
    const res=await request(fetcher,REPO+'/contents/'+path+'?ref=main',token);
    if(res.status===404)return null;
    if(!res.ok)throw Error('Не удалось проверить очередь правок.');
    const x=await res.json();
    if(x.path!==path||x.type!=='file'||x.encoding!=='base64'||!x.sha||typeof x.content!=='string'||x.content.length>150000)throw Error('Неверный формат закрытой очереди.');
    const bytes=Uint8Array.from(atob(x.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
    return {sha:x.sha,data:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};
  }
  async function putJSON(fetcher,token,path,data,sha) {
    const body={branch:'main',message:'Update private timesheet sync state',content:encode(JSON.stringify(data)+'\n')};
    if(sha)body.sha=sha;
    const res=await request(fetcher,REPO+'/contents/'+path,token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!res.ok)throw Error('Не удалось записать состояние правок.');
  }
  const VIEW_KEY='lesnoy:private-viewer-code:v1';
  async function updateViewer(fetcher,token,box,serialized){
    // Recheck the target before each upload. The reader service never has write access.
    await checkRepo(fetcher,token);
    const url=REPO+'/contents/'+box.file;
    const get=await request(fetcher,url+'?ref=main',token);
    if(!get.ok&&get.status!==404)throw Error('Не удалось проверить закрытую копию для просмотра.');
    const old=get.ok?await get.json():null;
    if(old&&(old.path!==box.file||old.type!=='file'||!old.sha))throw Error('Неожиданный формат закрытой копии.');
    const data=await box.seal(serialized.code,serialized.value);
    const content=encode(JSON.stringify(data));
    const body={branch:'main',message:'Update encrypted viewer snapshot',content,...(old?{sha:old.sha}:{})};
    const saved=await request(fetcher,url,token,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!saved.ok)throw Error('Закрытая копия для просмотра не обновилась. Повторю автоматически.');
    const read=await request(fetcher,url+'?ref=main',token);
    if(!read.ok||((await read.json()).content||'').replace(/\s/g,'')!==content)throw Error('Запись полной копии пока не подтверждена.');
  }
  function isCommand(c,d) {
    if(!c||!UUID.test(c.id)||c.device!==d)return false;
    const monthly=c.v===1&&Array.isArray(c.edits)&&c.edits.length<=500&&typeof c.allowFacts==='boolean'&&!Object.hasOwn(c,'scheduleEdits');
    const weekly=c.v===2&&Array.isArray(c.scheduleEdits)&&c.scheduleEdits.length<=75&&!Object.hasOwn(c,'edits')&&!Object.hasOwn(c,'allowFacts');
    const extra=c.v===3&&Array.isArray(c.extraEdits)&&c.extraEdits.length>0&&c.extraEdits.length<=75&&!Object.hasOwn(c,'edits')&&!Object.hasOwn(c,'scheduleEdits')&&!Object.hasOwn(c,'allowFacts');
    const q=c.rateQuery, rate=c.v===4&&Array.isArray(q)&&q.length===2&&typeof q[0]==='string'&&q[0].trim()===q[0]&&q[0].length>0&&q[0].length<=120&&typeof q[1]==='string'&&RATE_MONTH.test(q[1])
      &&Object.keys(c).every(k=>['v','id','device','expires','rateQuery'].includes(k));
    const rates=c.v===5&&typeof c.ratesMonth==='string'&&RATE_MONTH.test(c.ratesMonth)
      &&Object.keys(c).every(k=>['v','id','device','expires','ratesMonth'].includes(k));
    const person=c.v===6&&Array.isArray(c.addEmployee)&&c.addEmployee.length===2
      &&Object.keys(c).every(k=>['v','id','device','expires','addEmployee'].includes(k));
    const archive=c.v===7&&Array.isArray(c.archiveRow)&&c.archiveRow.length===2&&typeof c.archiveRow[0]==='string'&&c.archiveRow[0].trim()===c.archiveRow[0]&&c.archiveRow[0].length>0&&c.archiveRow[0].length<=100&&typeof c.archiveRow[1]==='string'&&RATE_MONTH.test(c.archiveRow[1])&&Object.keys(c).every(k=>['v','id','device','expires','archiveRow'].includes(k));
    const newYear=c.v===8&&Array.isArray(c.ngEdits)&&c.ngEdits.length>0&&c.ngEdits.length<=75
      &&Object.keys(c).every(k=>['v','id','device','expires','ngEdits'].includes(k));
    if((!monthly&&!weekly&&!extra&&!rate&&!rates&&!person&&!archive&&!newYear)||(!archive&&Object.hasOwn(c,'archiveRow'))||(!newYear&&Object.hasOwn(c,'ngEdits'))||(!extra&&Object.hasOwn(c,'extraEdits'))||(!rate&&Object.hasOwn(c,'rateQuery'))||(!rates&&Object.hasOwn(c,'ratesMonth'))||(!person&&Object.hasOwn(c,'addEmployee')))return false;
    const now=Date.now(), expires=Date.parse(c.expires);
    return typeof c.expires==='string'&&Number.isFinite(expires)&&new Date(expires).toISOString()===c.expires&&now<expires&&expires-now<=(rate||rates?900000:86400000);
  }
  async function remoteStep(win,storage,fetcher,token,d) {
    if(!UUID.test(d)||typeof win.LesnoyTimesheet?.applyRemoteShifts!=='function')return null;
    await checkRepo(fetcher,token);
    if(storage.getItem(DEVICE)!==d)return null;
    const registered=await getJSON(fetcher,token,deviceFile);
    if(!registered)await putJSON(fetcher,token,deviceFile,{v:1,device:d},null);
    else if(registered.data?.v!==1||registered.data?.device!==d){const error=Error('Правки подключены в другом браузере. Здесь смены не менялись.');error.code='DEVICE_MISMATCH';throw error;}
    const command=(await getJSON(fetcher,token,inbox))?.data;
    if(!command||!UUID.test(command.id)||command.device!==d||storage.getItem(DEVICE)!==d||win.document.visibilityState!=='visible')return null;
    const remote=await getJSON(fetcher,token,outbox);
    if(remote?.data?.id===command.id&&remote.data.device===d&&['applied','rejected','read','unavailable'].includes(remote.data.state))return null;
    if(storage.getItem(DEVICE)!==d||win.document.visibilityState!=='visible')return null;
    let last=null;
    try{last=JSON.parse(storage.getItem(LAST));}catch(_){}
    const cached=readReceipts(storage).find(x=>x.id===command.id&&x.device===d);
    if(cached)return {last:cached,sha:remote?.sha};
    if(last?.id===command.id&&last?.device===d)return {last,sha:remote?.sha};
    if(!isCommand(command,d))return null;
    if(command.v===5){
      if(storage.getItem(RATES_OPT)!==d||typeof win.LesnoyTimesheet.readRemoteShiftRates!=='function')return null;
      const result=win.LesnoyTimesheet.readRemoteShiftRates(command.ratesMonth);
      if(result.state!=='read')return null;
      const last={v:1,id:command.id,device:d,section:'shift-rates',state:'read',at:new Date().toISOString(),shiftRates:result.shiftRates};
      return {last,sha:remote?.sha,expires:command.expires};
    }
    if(command.v===4){
      if(storage.getItem(RATE_OPT)!==d||typeof win.LesnoyTimesheet.readRemoteShiftRate!=='function')return null;
      const result=win.LesnoyTimesheet.readRemoteShiftRate(...command.rateQuery);
      if(result.state==='busy')return null;
      const ok=result.state==='read'&&Number.isFinite(result.shiftRate)&&result.shiftRate>0;
      const last={v:1,id:command.id,device:d,section:'shift-rate',state:ok?'read':'unavailable',at:new Date().toISOString()};
      if(ok)last.shiftRate=result.shiftRate;
      return {last,sha:remote?.sha,expires:command.expires};
    }
    const weekly=command.v===2, extra=command.v===3, person=command.v===6, archive=command.v===7, newYear=command.v===8;
    if(archive&&typeof win.LesnoyTimesheet.applyRemoteArchiveRow!=='function')return null;
    if(person&&typeof win.LesnoySchedule?.applyRemoteEmployee!=='function')return null;
    if(weekly&&typeof win.LesnoySchedule?.applyRemoteSchedule!=='function')return null;
    if(newYear&&typeof win.LesnoyTimesheet.applyRemoteNewYearShifts!=='function')return null;
    if(extra&&typeof win.LesnoyTimesheet.applyRemoteExtraShifts!=='function')return null;
    let pending=null;try{pending=JSON.parse(storage.getItem(PENDING));}catch(_){}
    const payload=JSON.stringify(command),retry=pending?.id===command.id&&pending?.device===d&&pending?.payload===payload;
    if(pending?.id===command.id&&pending?.device===d&&!retry)throw Error('Команда с этим id изменилась. Нужна новая команда.');
    storage.setItem(PENDING,JSON.stringify({id:command.id,device:d,payload}));
    let result;
    try{result=archive?win.LesnoyTimesheet.applyRemoteArchiveRow(...command.archiveRow):person?win.LesnoySchedule.applyRemoteEmployee(command.addEmployee):newYear?win.LesnoyTimesheet.applyRemoteNewYearShifts(command.ngEdits):extra?win.LesnoyTimesheet.applyRemoteExtraShifts(command.extraEdits):weekly?win.LesnoySchedule.applyRemoteSchedule(command.scheduleEdits,{retry}):win.LesnoyTimesheet.applyRemoteShifts(command.edits,command.allowFacts,{retry});}
    catch(e){result={state:'rejected',reason:['invalid','employee','duplicate','conflict','fact','note','capacity','mark','row-data','salary','department'].includes(e.message)?e.message:'save'};}
    if(result.state==='busy')return null;
    last={v:1,id:command.id,device:d,state:result.state,changed:result.changed??0,at:new Date().toISOString()};
    if(weekly)last.section='schedule';
    if(newYear)last.section='timesheet-ng';
    if(extra)last.section='timesheet-extra';
    if(person)last.section='roster-add';
    if(archive)last.section='timesheet-archive-row';
    if(result.reason)last.reason=result.reason;
    storage.setItem(LAST,JSON.stringify(last));
    storage.setItem(RECEIPTS,JSON.stringify([...readReceipts(storage).filter(x=>x.id!==last.id||x.device!==d),last].slice(-256)));
    storage.removeItem(PENDING);
    return {last,sha:remote?.sha};
  }

  function mount(win){
    const doc=win.document,C=win.LesnoyCore,T=win.LesnoyTimesheetCore,P=win.LesnoyShiftSnapshot;
    if(!C||!T||!P||!doc.getElementById('data-menu'))return;
    let storage;try{storage=win.localStorage;storage.getItem(KEY);}catch(_){return;}
    const button=doc.createElement('button');button.type='button';button.id='private-shift-sync-control';button.hidden=true;
    doc.body.append(button);
    const viewer=win.LesnoyViewerCrypto;
    const dialog=doc.createElement('dialog');
    dialog.id='private-sync-dialog';
    dialog.setAttribute('aria-labelledby','private-sync-title');
    dialog.innerHTML=`<div class="dialog-top">
      <h2 id="private-sync-title" tabindex="-1" autofocus>Синхронизация смен</h2>
      <button id="private-sync-close" type="button" class="button square subtle" aria-label="Закрыть окно" data-sync-close>×</button>
    </div>
    <form class="form-grid private-sync-form">
      <p class="dialog-note">Закрытая копия графика и табеля за прошлый, текущий и следующий месяц. При разрешённых правках из чата копируется весь сохранённый табель. Сохраняются имена, даты, смены, статус и отдельные отметки допсмен / НГ. Телефоны, ставки, выплаты и заметки в копию не входят. GitHub хранит историю версий.</p>
      <label class="field">Ключ GitHub для закрытого хранилища<input name="key" type="password" maxlength="400" autocomplete="off"></label>
      <p class="dialog-note">Подключай только на своём рабочем iPhone. Ключ останется в этом браузере, никому его не пересылай.</p>
      <p class="private-sync-status" role="status" aria-live="polite"></p>
      <div class="private-sync-options">
        <label class="ts-check"><input type="checkbox" name="remote"> Разрешить правки графика и табеля из чата на этом iPhone</label>
        <p class="dialog-note">Точечные правки, зелёные допсмены и отметки «НГ» подтягиваются, пока сайт открыт.</p>
        <label class="ts-check"><input type="checkbox" name="rate"> Разрешить запрос ставки за смену из чата</label>
        <p class="dialog-note">Только ставка одного сотрудника за запрошенный месяц, пока сайт открыт. Ответ может остаться в истории закрытого GitHub. Оклады и выплаты не передаются.</p>
        <label class="ts-check"><input type="checkbox" name="rates"> Разрешить список посменных ставок по запросу</label>
        <p class="dialog-note">Только имена и ставки за один запрошенный месяц. Оклады и выплаты не передаются. Список может остаться в истории закрытого GitHub.</p>
      </div>
      <details data-viewer hidden>
        <summary>Полный просмотр для коллеги</summary>
        <p class="dialog-note">Отдельная зашифрованная копия включает ставки, оклады, выплаты и примечания. Включай только после настройки отдельного входа. Код передавай только тому, кому разрешён полный просмотр.</p>
        <div class="form-actions"><button type="button" class="button" data-viewer-action>Включить полную копию</button><button type="button" class="button" data-viewer-copy hidden>Скопировать код просмотра</button></div>
        <label class="field" data-viewer-reveal hidden>Код просмотра<input name="viewerCode" readonly autocomplete="off"></label>
        <p class="dialog-note" aria-live="polite" data-viewer-status></p>
      </details>
      <div class="form-actions"><button type="button" class="button" data-sync-stop>Отключить</button><button type="submit" class="button primary">Подключить</button></div>
    </form>`;
    doc.body.append(dialog);
    const form=dialog.querySelector('form'),status=form.querySelector('[role=status]'),input=form.elements.key,submit=form.querySelector('[type=submit]');
    const remoteToggle=form.elements.remote,rateToggle=form.elements.rate,ratesToggle=form.elements.rates;let running=false,last='',observed='',badKey=false,lastIssue='',lastPoll=0;
    function show(message){lastIssue=message;status.textContent=message;button.title=message;}
    const viewPanel=form.querySelector('[data-viewer]'),viewAction=form.querySelector('[data-viewer-action]'),viewCopy=form.querySelector('[data-viewer-copy]'),viewReveal=form.querySelector('[data-viewer-reveal]'),viewStatus=form.querySelector('[data-viewer-status]');
    let lastViewValue='',lastViewCode='',lastViewAttempt=0;
    function refreshViewer(){
      const code=storage.getItem(VIEW_KEY)||'';
      viewPanel.hidden=!viewer||!getToken();
      viewAction.textContent=code?'Остановить обновление копии':'Включить полную копию';
      viewCopy.hidden=!code;
    }
    viewAction.onclick=()=>{
      if(running||!getToken()||!viewer)return;
      if(storage.getItem(VIEW_KEY)){
        storage.removeItem(VIEW_KEY);viewReveal.hidden=true;form.elements.viewerCode.value='';
        viewStatus.textContent='Обновление остановлено. Чтобы закрыть доступ к последней копии, отключи коллегу в настройках отдельного входа.';
      }else{
        storage.setItem(VIEW_KEY,viewer.generate());
        viewStatus.textContent='Готовлю зашифрованную копию…';
      }
      lastViewAttempt=0;lastViewValue='';lastViewCode='';refreshViewer();run();
    };
    viewCopy.onclick=async()=>{
      const code=storage.getItem(VIEW_KEY);if(!code)return;
      try{await win.navigator.clipboard.writeText(code);viewStatus.textContent='Код скопирован.';}
      catch(_){viewReveal.hidden=false;form.elements.viewerCode.value=code;form.elements.viewerCode.select();}
    };
    function getToken(){try{return storage.getItem(KEY)||'';}catch(_){return '';}}
    function loaded(){
      const a=storage.getItem(C.STORAGE_KEY),b=storage.getItem(T.STORAGE_KEY);
      if(!a||!b)throw Error('Здесь нет сохранённых данных графика или табеля. Открой сайт в том же браузере, где ведёшь смены.');
      return [a,b];
    }
    async function sync(token,connect=false){
      if(!token||running||(!connect&&badKey))return;
      running=true;submit.disabled=true;
      try{
        const task=()=>syncBody(token,connect);
        if(win.navigator?.locks?.request)await win.navigator.locks.request('lesnoy-private-shift-sync',{ifAvailable:true},lock=>lock?task():null);else await task();
      }finally{running=false;submit.disabled=false;}
    }
    async function syncBody(token,connect){
      try{
        const fetcher=win.fetch.bind(win),device=storage.getItem(DEVICE);let receipt=null,remoteIssue='';
        if(!connect&&device&&doc.visibilityState==='visible'&&Date.now()-lastPoll>=30000){lastPoll=Date.now();try{receipt=await remoteStep(win,storage,fetcher,token,device);}catch(e){remoteIssue=e.message;show(remoteIssue);if(e.code==='DEVICE_MISMATCH')return;}}
        if(['shift-rate','shift-rates'].includes(receipt?.last.section)){
          const opt=receipt.last.section==='shift-rate'?RATE_OPT:RATES_OPT;
          if(storage.getItem(DEVICE)===device&&storage.getItem(opt)===device&&doc.visibilityState==='visible'&&Date.now()<Date.parse(receipt.expires)){
            await putJSON(fetcher,token,outbox,receipt.last,receipt.sha);
            show('Запрос ставки обработан.');
          }
          receipt=null; // Do not put rates in CSV or the local edit receipt cache.
        }
        const [a,b]=loaded();
        const now=new Date(),month=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
        const prev=T.addMonths(month,-1),next=T.addMonths(month,1);
        const stamp=month+'\n'+a+'\n'+b+'\n'+(device||'');
        const publish=async()=>{
          const code=viewer&&storage.getItem(VIEW_KEY);if(!code||Date.now()-lastViewAttempt<10000)return;
          const schedule=C.validateState(JSON.parse(a));
          for(const person of schedule.employees)person.phone='';
          const value=JSON.stringify({type:'lesnoy-combined-backup',version:1,schedule,timesheet:T.validateBook(JSON.parse(b))});
          if(lastViewValue===value&&lastViewCode===code)return;
          lastViewAttempt=Date.now();
          try{
            await checkRepo(fetcher,token);
            const owner=await getJSON(fetcher,token,deviceFile);
            if(owner&&(owner.data?.v!==1||owner.data.device!==device))throw Error('Полная копия закреплена за другим браузером. Обновление не отправлено.');
            await updateViewer(fetcher,token,viewer,{code,value});
            lastViewValue=value;lastViewCode=code;
            viewStatus.textContent='Полная копия обновлена: '+new Date().toLocaleString('ru-RU');
          }catch(e){viewStatus.textContent=e.name==='Error'?e.message:'Полная копия не обновилась. Повторю автоматически.';}
        };
        if(!connect && !receipt && stamp===observed){await publish();return;}
        const {count,csv}=P.build(C,T,JSON.parse(a),JSON.parse(b),prev+'-01',T.dateOf(next,T.dayCount(next)),!!device);
        if(!count&&!device&&!last)throw Error('Нет смен за выбранный период. Закрытая копия не перезаписана.');
        if(connect||csv!==last||receipt?.last.changed){
          await checkRepo(fetcher,token);
          const owner=await getJSON(fetcher,token,deviceFile);
          if(owner&&(owner.data?.v!==1||owner.data.device!==device))throw Error('Копия закреплена за другим браузером. Здесь закрытая копия не перезаписана.');
          await store(fetcher,token,csv);
        }
        if(receipt)await putJSON(fetcher,token,outbox,receipt.last,receipt.sha);
        if(connect)storage.setItem(KEY,token);
        refreshViewer();
        await publish();
        observed=stamp;last=csv;badKey=false;show(remoteIssue||'Последняя синхронизация: '+new Date().toLocaleString('ru-RU'));
      }catch(e){
        const msg=e.name==='AbortError'||e.name==='TimeoutError'||e.name==='TypeError'?'Нет связи с GitHub. Локальные смены не затронуты.':e.message;
        badKey=msg.startsWith('Нет доступа');
        show(msg);
      }
    }
    form.onsubmit=e=>{e.preventDefault();const token=input.value.trim();input.value='';show('Проверяю закрытое хранилище…');sync(token,true);};
    form.querySelector('[data-sync-stop]').onclick=()=>{if(running)return;storage.removeItem(KEY);storage.removeItem(DEVICE);storage.removeItem(RATE_OPT);storage.removeItem(RATES_OPT);remoteToggle.checked=false;rateToggle.checked=false;rateToggle.disabled=true;ratesToggle.checked=false;ratesToggle.disabled=true;last='';observed='';badKey=false;show('Синхронизация отключена. Ранее сохранённая копия остаётся в закрытом хранилище.');};
    dialog.querySelector('[data-sync-close]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>{input.value='';form.elements.viewerCode.value='';viewReveal.hidden=true;});
    remoteToggle.onchange=()=>{
      if(remoteToggle.checked){
        if(!getToken()){remoteToggle.checked=false;show('Сначала подключи закрытую синхронизацию смен.');return;}
        if(!storage.getItem(DEVICE))storage.setItem(DEVICE,win.crypto.randomUUID());
      }else {storage.removeItem(DEVICE);storage.removeItem(RATE_OPT);storage.removeItem(RATES_OPT);rateToggle.checked=false;ratesToggle.checked=false;}
      rateToggle.disabled=ratesToggle.disabled=!remoteToggle.checked;
      lastPoll=0;observed='';run();
    };
    const setRateOpt=(toggle,key)=>{
      const d=storage.getItem(DEVICE);
      if(toggle.checked&&d&&getToken())storage.setItem(key,d);
      else {storage.removeItem(key);toggle.checked=false;}
      lastPoll=0;run();
    };
    rateToggle.onchange=()=>setRateOpt(rateToggle,RATE_OPT);
    ratesToggle.onchange=()=>setRateOpt(ratesToggle,RATES_OPT);
    button.onclick=()=>{const d=storage.getItem(DEVICE);remoteToggle.checked=!!d;rateToggle.disabled=ratesToggle.disabled=!d;rateToggle.checked=!!d&&storage.getItem(RATE_OPT)===d;ratesToggle.checked=!!d&&storage.getItem(RATES_OPT)===d;status.textContent=lastIssue||(getToken()?'Синхронизация подключена.':'Синхронизация выключена.');refreshViewer();dialog.showModal();};
    const run=()=>sync(getToken());
    win.addEventListener('online',run);
    doc.addEventListener('visibilitychange',run);
    win.setInterval(run,5000);
    run();
  }
  return {store,mount,isCommand,remoteStep,updateViewer};
});