/* Highlight only today's visible calendar headings; no edits to shift data. */
(function () {
  'use strict';
  const headingClass = 'lesnoy-today-date';
  const week = document.getElementById('schedule-head');
  const timesheet = document.getElementById('ts-body');
  const monthInput = document.getElementById('ts-month');
  if (!week || !timesheet || !monthInput) return;
  const pad = (n) => String(n).padStart(2, '0');
  // Same local calendar day as the schedule's “Current week” control.
  function localDate(now) {
    return [now.getFullYear(),pad(now.getMonth()+1),pad(now.getDate())].join('-');
  }
  function mark(heading, isToday) {
    heading.classList.toggle(headingClass, isToday);
    if (isToday) {
      if (heading.getAttribute('aria-current') !== 'date')
        heading.setAttribute('aria-current','date');
    } else if (heading.getAttribute('aria-current') === 'date') {
      heading.removeAttribute('aria-current');
    }
  }
  function refresh() {
    const today = localDate(new Date());
    const month = monthInput.value;
    for (const cell of week.querySelectorAll('.sheet-dates-row > th')) {
      const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(cell.textContent.trim());
      mark(cell, !!match && match[3]+'-'+match[2]+'-'+match[1] === today);
    }
    // Frozen header copies are inside this viewport and can be rebuilt after us.
    for (const cell of timesheet.querySelectorAll('thead .ts-labels > th.ts-dayhead, tfoot .ts-repeat > th.ts-dayhead')) {
      const day = /^\d{1,2}$/.test(cell.textContent.trim()) ? Number(cell.textContent) : 0;
      mark(cell, day > 0 && month+'-'+pad(day) === today);
    }
  }
  // Watches DOM changes, not attribute writes by this script.
  if (typeof MutationObserver === 'function') {
    const observer = new MutationObserver(refresh);
    for (const root of [week,timesheet]) observer.observe(root, {childList:true,subtree:true});
  }
  monthInput.addEventListener('change', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  window.addEventListener('pageshow', refresh);
  window.setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  refresh();
})();
