/* Полный экран таблицы при повороте телефона. Данные не изменяет. */
(function () {
  'use strict';
  const media = window.matchMedia('(orientation: landscape) and (max-height: 600px) and (max-width: 1100px) and (pointer: coarse)');
  const phone = window.matchMedia('(max-width: 600px) and (orientation: portrait)');
  const rotate = document.getElementById('rotate-sheet');
  const root = document.documentElement;
  const menu = document.getElementById('mobile-menu');
  const toggle = document.getElementById('mobile-menu-toggle');
  const shade = document.getElementById('mobile-menu-shade');
  const main = document.querySelector('main');
  const entries = [];
  let landscape = false, manual = false, virtual = false;
  for (const [selector,panel] of [
    ['.topbar','common'],['#storage-warning','common'],
    ['#schedule-panel .week-toolbar','week'],['#schedule-panel .paint-toolbar','week'],
    ['#schedule-panel .table-hint','week'],['#schedule-panel .table-bottom','week'],
    ['.ts-controls','month'],['.ts-paint','month'],['.ts-view-controls','month'],
    ['#ts-warning','month'],['.ts-bottom','month']
  ]) {
    const node = document.querySelector(selector);
    if (node) entries.push({node,panel,marker:document.createComment('Место панели')});
  }
  function setOpen(open) {
    open = landscape && open;
    menu.hidden = !open; shade.hidden = !open; main.inert = open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.textContent = open ? '×' : '☰';
    toggle.setAttribute('aria-label',open ? 'Закрыть меню таблицы' : 'Меню таблицы');
  }
  function fit() {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const monthly = !document.getElementById('ts-panel').hidden;
      document.getElementById(monthly ? 'ts-zoom-fit' : 'zoom-fit').click();
    }));
  }
  function update() {
    const turned = manual && phone.matches && !media.matches;
    const next = media.matches || turned;
    const buttonLabel = manual ? 'Вернуть вертикальный режим' : 'Горизонтальный режим';
    rotate.hidden = !(phone.matches || (media.matches && manual));
    rotate.setAttribute('aria-pressed',String(manual));
    rotate.setAttribute('aria-label',buttonLabel);
    rotate.title = buttonLabel;
    if (next === landscape && turned === virtual) return;
    const move = next !== landscape;
    if (move) document.dispatchEvent(new Event('lesnoy:menu-before-move'));
    landscape = next; virtual = turned;
    root.classList.toggle('landscape-sheet',next);
    root.classList.toggle('virtual-landscape',turned);
    if (move && next) {
      for (const entry of entries) {
        entry.node.before(entry.marker);
        entry.node.dataset.mobilePanel = entry.panel;
        menu.append(entry.node);
      }
    } else if (move) {
      for (const entry of entries) {
        entry.marker.replaceWith(entry.node);
        delete entry.node.dataset.mobilePanel;
      }
    }
    toggle.hidden = !next;
    if (move) {
      setOpen(false);
      document.dispatchEvent(new Event('lesnoy:menu-moved'));
    } else document.dispatchEvent(new Event('lesnoy:orientation-layout'));
    fit();
  }
  rotate.onclick = () => {
    manual = !manual;
    update();
    (landscape ? toggle : rotate).focus({preventScroll:true});
  };
  toggle.onclick = () => setOpen(menu.hidden);
  shade.onclick = () => { setOpen(false); toggle.focus({preventScroll:true}); };
  menu.addEventListener('click',event => {
    if (event.target.closest('[data-brush],[data-ts-brush],#ts-open,#ts-back')) {
      setOpen(false); toggle.focus({preventScroll:true});
    }
  });
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && !menu.hidden && !document.querySelector('dialog[open]')) {
      setOpen(false); toggle.focus({preventScroll:true});
    }
  });
  for (const query of [media,phone]) {
    if (query.addEventListener) query.addEventListener('change',update);
    else query.addListener(update);
  }
  window.addEventListener('pageshow',update);
  update();
})();
