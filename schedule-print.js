/* Weekly schedule as text and lines for the system print dialog, never a PNG. */
(() => {
  'use strict';
  const root = document.documentElement;
  const byId = id => document.getElementById(id);
  const printMode = 'lesnoy-printing-week';
  const sheetId = 'lesnoy-week-print-sheet';

  function buildSheet(source) {
    const sheet = document.createElement('section');
    sheet.id = sheetId;
    sheet.setAttribute('aria-hidden', 'true');
    const table = source.cloneNode(true);
    table.removeAttribute('id');
    table.removeAttribute('style');
    table.querySelectorAll('caption,tfoot,.empty-department,.empty-guide').forEach(node => node.remove());
    table.querySelectorAll('.department-row').forEach(row => {
      const next = row.nextElementSibling;
      if ((!next || next.classList.contains('department-row')) && !row.querySelector('[data-filled="true"]')) row.remove();
    });
    table.querySelectorAll('[id],[style]').forEach(node => {
      node.removeAttribute('id'); node.removeAttribute('style');
    });
    table.querySelectorAll('button,a').forEach(control => {
      const text = document.createElement('span');
      text.className = control.className;
      text.replaceChildren(...control.childNodes);
      control.replaceWith(text);
    });
    sheet.append(table);
    return sheet;
  }

  function printWeek() {
    const source = byId('schedule');
    if (!source || byId('schedule-panel')?.hidden) return;
    byId(sheetId)?.remove();
    const sheet = buildSheet(source);
    document.body.append(sheet);
    root.classList.add(printMode);
    // Close the export dialog before Safari enters its print preview.
    const dialog = byId('editor-dialog');
    if (dialog?.open) dialog.close();
    window.print();
  }

  window.addEventListener('afterprint', () => {
    root.classList.remove(printMode);
    byId(sheetId)?.remove();
  });
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('#export-png,#data-menu');
    const dialog = byId('editor-dialog');
    if (!trigger || byId('schedule-panel')?.hidden || !dialog?.open) return;
    const menu = trigger.id === 'export-png'
      ? dialog.querySelector('.png-actions')
      : dialog.querySelector('.data-menu-main');
    if (!menu || menu.querySelector('[data-print-week]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button';
    button.setAttribute('data-print-week', '');
    button.textContent = 'Печать А4';
    button.addEventListener('click', printWeek);
    menu.append(button);
  });
})();
