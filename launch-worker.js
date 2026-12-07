/* Only refresh the HTML shell of the installed app. No app data or asset caches. */
'use strict';
const start = new URL(self.registration.scope);
const index = new URL('index.html', start);
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== start.origin || (url.pathname !== start.pathname && url.pathname !== index.pathname)) return;
  event.respondWith(fetch(request, {cache:'reload'}).catch(() => fetch(request, {cache:'force-cache'})));
});
