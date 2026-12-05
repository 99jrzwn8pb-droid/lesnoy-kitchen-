/* Local employee locator for the weekly schedule and monthly timesheet. */
(function(root){
  'use strict';
  const limit=12;
  const normalize=value=>String(value??'').normalize('NFC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').trim();
  const tokens=value=>normalize(value).split(/[\s-]+/u).filter(Boolean);
  function rank(name,query){
    const words=tokens(name), needles=tokens(query);
    if(!needles.length||!needles.every(needle=>words.some(word=>word.startsWith(needle))))return Infinity;
    if(normalize(name)===normalize(query))return 0;
    if(words[0]===needles[0])return 1;
    return words[0]?.startsWith(needles[0])?2:3;
  }
  function matches(rows,query){
    return rows.map(row=>({row,score:rank(row.name,query)}))
      .filter(x=>Number.isFinite(x.score)).sort((a,b)=>a.score-b.score).map(x=>x.row);
  }
  let highlighted,flashTimer;
  function open(modal,close){
    const doc=root.document;
    const monthly=!doc.getElementById('ts-panel').hidden;
    const selector=monthly?'#ts-table th.ts-name button[data-rate]':'#schedule-body th.employee-cell button[data-employee]';
    const key=monthly?'rate':'employee';
    const rows=()=>Array.from(doc.querySelectorAll(selector),node=>({id:node.dataset[key],name:node.textContent.trim(),node}));
    const staged=rows();
    modal('Найти сотрудника', '<form class="employee-search-form"><label class="field">Фамилия или имя<input name="employee-query" type="search" inputmode="search" autocomplete="off" placeholder="Например, фамилия"></label><p class="dialog-note" role="status"></p><ul class="employee-search-results"></ul></form>',body=>{
      const form=body.querySelector('form'),input=body.querySelector('input'), note=body.querySelector('[role=status]'),list=body.querySelector('ul');
      let shown=[];
      function jump(id){
        close();
        const toggle=doc.getElementById('mobile-menu-toggle');
        if(toggle?.getAttribute('aria-expanded')==='true')toggle.click();
        root.requestAnimationFrame(()=>root.requestAnimationFrame(()=>{
          const node=rows().find(row=>row.id===id)?.node;
          if(!node)return;
          root.clearTimeout(flashTimer);
          highlighted?.classList.remove('employee-search-hit');
          highlighted=node;node.classList.add('employee-search-hit');
          node.focus({preventScroll:true});
          const view=monthly?root.LesnoyTimesheet:root.LesnoySchedule;
          if(typeof view?.revealEmployee==='function')view.revealEmployee(node);
          else node.scrollIntoView({block:'nearest',inline:'nearest'});
          flashTimer=root.setTimeout(()=>node.classList.remove('employee-search-hit'),4200);
        }));
      }
      function render(){
        const query=input.value;
        const found=matches(staged,query);
        shown=found.slice(0,limit);
        list.replaceChildren();
        note.textContent=!staged.length?'Здесь пока нет сотрудников.':!tokens(query).length?'Введи начало фамилии.':!found.length?'Никого не нашла.':found.length>limit?'Совпадений много. Уточни фамилию.':'Выбери сотрудника, чтобы перейти к его строке.';
        for(const row of shown){
          const li=doc.createElement('li'),button=doc.createElement('button');
          button.type='button';button.className='button';button.textContent=row.name;
          button.onclick=()=>jump(row.id);li.append(button);list.append(li);
        }
      }
      input.addEventListener('input',render);
      form.addEventListener('submit',event=>{
        event.preventDefault();
        if(shown.length===1) jump(shown[0].id);
        else if(shown.length)list.querySelector('button')?.focus();
      });
      render();
    });
  }
  root.LesnoyEmployeeSearch={open};
  if(typeof module!=='undefined'&&module.exports)module.exports={normalize,rank,matches,open};
})(typeof window!=='undefined'?window:globalThis);
