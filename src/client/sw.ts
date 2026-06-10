/// <reference lib="webworker" />
declare let self: ServiceWorkerGlobalScope;

import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst } from 'workbox-strategies';

self.skipWaiting();
clientsClaim();

// App shell: precached at install, so the UI opens offline.
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));

// Offline list view: serve the freshest cached copy of the core reads when
// the network is unreachable.
registerRoute(
  ({ url, request }) =>
    request.method === 'GET' &&
    ['/api/books', '/api/auth/status', '/api/libraries', '/api/settings'].includes(url.pathname),
  new NetworkFirst({ cacheName: 'api-cache', networkTimeoutSeconds: 5 }),
);

// Web push: show the notification and deep-link into Libby on tap.
self.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; url?: string } = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // non-JSON payload
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Library2Libby', {
      body: data.body ?? '',
      icon: '/icons/icon-192.png',
      data: { url: data.url ?? '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | undefined)?.url;
  if (url) event.waitUntil(self.clients.openWindow(url));
});
