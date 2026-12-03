'use strict';
const prefix = 'baseball-vas:' + self.registration.scope + ':';
const cacheName = prefix + 'v1';
const sdkPath = 'https://www.gstatic.com/firebasejs/13.3.0/';
const shell = ['./', './index.html', './style.css', './firebase-config.js', './survey.js', './storage.js',
  './firebase-service.js', './csv-export.js', './admin.js', './response.js', './app.js', './manifest.json',
  './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', function (event) {
  event.waitUntil(caches.open(cacheName).then(function (cache) {
    return cache.addAll(shell.map(function (asset) { return new Request(asset, { cache: 'reload' }); }));
  }));
});
self.addEventListener('activate', function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (key) { return key.indexOf(prefix) === 0 && key !== cacheName; })
      .map(function (key) { return caches.delete(key); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.mode === 'navigate' && url.origin === scope.origin &&
      (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')) {
    event.respondWith(caches.open(cacheName).then(function (cache) { return cache.match('./index.html'); }));
    return;
  }
  if (shell.some(function (asset) { return new URL(asset, self.registration.scope).href === request.url; })) {
    event.respondWith(caches.open(cacheName).then(function (cache) { return cache.match(request); })
      .then(function (hit) { return hit || fetch(request); }));
    return;
  }
  if (request.url.indexOf(sdkPath) === 0 && /firebase-(app|auth|firestore)-compat\.js$/.test(request.url)) {
    event.respondWith(caches.open(cacheName).then(async function (cache) {
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(function () {});
      return response;
    }));
  }
});
