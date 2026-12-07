/* Weekly PDF and system Share; no dependency on window.print() in a Home Screen app. */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const words = node => (node?.textContent || '').replace(/\s+/gu,' ').trim();
  let active;
  function collect() {
    const source = byId('schedule');
    const days = [...source.querySelector('.sheet-days-row').cells];
    const dateCells = [...source.querySelector('.sheet-dates-row').cells];
    const rows = [...source.tBodies[0].rows].flatMap((row,i,all) => {
      if (row.matches('.empty-department,.empty-guide')) return [];
      const department = row.classList.contains('department-row');
      const name = words(row.cells[0]);
      const shifts = [...row.querySelectorAll('.shift-cell')].map(cell =>
        [words(cell.querySelector('.time-start')),words(cell.querySelector('.time-end'))]);
      // Keep notes on otherwise empty departments without printing placeholder rows.
      if (department && !shifts.some(pair=>pair.some(Boolean)) &&
          (!all[i+1] || !all[i+1].matches('tr:not(.empty-department,.empty-guide,.department-row)'))) return [];
      return [{department,name,phone:department?'':words(row.cells[1]),shifts}];
    });
    const date = words(dateCells[0]).split('.').reverse().join('-');
    return {title:words(source.querySelector('.sheet-title-row th')),nameLabel:words(days[0]),
      phoneLabel:words(days[1]),days:days.slice(2).map(words),dates:dateCells.map(words),rows,
      filename:'ЛЕСНОЙ — График '+date+'.pdf'};
  }

  function open(modal) {
    if (byId('schedule-panel')?.hidden) return;
    const snapshot = collect();
    active?.();
    modal('Печать А4', `<p class="dialog-note" id="schedule-pdf-status" role="status">Готовлю PDF этой недели…</p>
      <div class="png-actions">
        <button type="button" class="button primary" id="schedule-pdf-share" hidden>Поделиться PDF</button>
        <a class="button" id="schedule-pdf-download" hidden>Сохранить PDF</a>
        <button type="button" class="button" id="schedule-pdf-retry" hidden>Попробовать ещё раз</button>
      </div>`, body => {
      const dialog=byId('editor-dialog'), status=body.querySelector('#schedule-pdf-status');
      const share=body.querySelector('#schedule-pdf-share'), download=body.querySelector('#schedule-pdf-download');
      const retry=body.querySelector('#schedule-pdf-retry');
      let url, closed=false;
      const cleanup = () => {
        if (closed) return;
        closed=true;
        dialog.removeEventListener('close',cleanup);
        // Allow a just-started download to finish even if the dialog has been dismissed.
        if (url) setTimeout(()=>URL.revokeObjectURL(url),60_000);
        if (active===cleanup) active=null;
      };
      active=cleanup;
      dialog.addEventListener('close',cleanup);
      const current = () => !closed && dialog.open && status.isConnected;
      async function generate() {
        retry.hidden=true;
        status.textContent='Готовлю PDF этой недели…';
        try {
          const blob=await window.LesnoySchedulePDF.create(snapshot);
          if (!current()) return;
          const file=new File([blob],snapshot.filename,{type:'application/pdf'});
          url=URL.createObjectURL(blob);
          download.href=url;
          download.download=file.name;
          download.hidden=false;
          const payload={files:[file]};
          let canShare=false;
          try { canShare=typeof navigator.share==='function' && !!navigator.canShare?.(payload); } catch (_) {}
          share.hidden=!canShare;
          status.textContent=canShare
            ? 'PDF готов. Нажми «Поделиться PDF» и выбери «Печать».'
            : 'PDF готов. Сохрани его, затем открой файл и выбери «Печать».';
          share.onclick=async () => {
            try {
              // No asynchronous work before share: this tap supplies iOS user activation.
              const result=navigator.share(payload);
              if (!result || typeof result.then!=='function') throw new Error('share unavailable');
              await result;
            } catch (error) {
              if (current() && error.name!=='AbortError') status.textContent='Не удалось открыть меню. Сохрани PDF и напечатай его из «Файлов».';
            }
          };
        } catch (_) {
          if (!current()) return;
          status.textContent='Не удалось подготовить PDF. Проверь подключение к интернету и попробуй снова.';
          retry.hidden=false;
        }
      }
      retry.onclick=generate;
      generate();
    });
  }
  window.LesnoySchedulePrint=Object.freeze({open});
})();
