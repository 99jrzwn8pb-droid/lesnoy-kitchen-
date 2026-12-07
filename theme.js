(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'lesnoy-ui-theme-v1';
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const dayColor = themeColor?.content || '#ffffff';
  let night = false;
  try { night = localStorage.getItem(key) === 'night'; } catch {}
  function apply() {
    if (night) root.dataset.lesnoyTheme = 'night';
    else delete root.dataset.lesnoyTheme;
    if (themeColor) themeColor.content = night ? '#212121' : dayColor;
  }
  apply();
  const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (installed && 'serviceWorker' in navigator) {
    // Limit the worker to app document navigation so editing and export are unaffected.
    navigator.serviceWorker.register('./launch-worker.js', {scope:'./', updateViaCache:'none'}).catch(() => {});
  }
  // Reset only the visual scroll position when a popup opens or switches panels.
  document.addEventListener('DOMContentLoaded', () => {
    for (const id of ['editor-dialog','ts-dialog','private-sync-dialog']) {
      const dialog = document.getElementById(id);
      const content = dialog?.querySelector(':scope > :is(#dialog-body,#ts-dialog-body,.private-sync-form)');
      if (!content) continue;
      const view = new MutationObserver(() => {
        if (dialog.open) content.scrollTop = 0;
      });
      view.observe(dialog,{attributes:true,attributeFilter:['open']});
      view.observe(content,{childList:true});
    }
  },{once:true});
  document.addEventListener('click', event => {
    const brand = event.target.closest?.('a.brand');
    if (brand && event.button === 0 && !event.defaultPrevented &&
        !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      // The Home Screen start URL and /index.html can be cached independently.
      const fresh = new URL(brand.href);
      fresh.searchParams.set('refresh', String(Date.now()));
      event.preventDefault();
      location.replace(fresh.href);
      return;
    }
    if (!event.target.closest?.('#data-menu')) return;
    const menu = document.querySelector('#editor-dialog[open] .data-menu-main');
    if (!menu || menu.querySelector('#lesnoy-theme-toggle')) return;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'lesnoy-theme-toggle';
    toggle.className = 'button';
    toggle.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20.9 13.4A8.8 8.8 0 0 1 10.6 3.1a9 9 0 1 0 10.3 10.3Z"/></svg><span>Ночная тема</span>';
    toggle.setAttribute('aria-pressed', String(night));
    toggle.addEventListener('click', () => {
      night = !night;
      apply();
      toggle.setAttribute('aria-pressed', String(night));
      try {
        if (night) localStorage.setItem(key, 'night');
        else localStorage.removeItem(key);
      } catch {}
    });
    menu.prepend(toggle);
  });
})();
