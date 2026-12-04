// サービスワーカー：アプリのファイルをスマホに保存して、電波がなくても開けるようにする。
// ファイルを変えたら VERSION を上げること（js/app.js の APP_VERSION と同じ値。上げないと、スマホに古いファイルが残る）。

const VERSION = '0.4.0';
const CACHE = `slotnavi-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './js/app.js',
  './js/chart.js',
  './js/engine.js',
  './js/events.js',
  './js/icons.js',
  './js/labels.js',
  './js/spec.js',
  './js/storage.js',
  './js/ui.js',
  './js/view-at.js',
  './js/view-bonus.js',
  './js/view-normal.js',
  './js/view-result.js',
  './js/view-settings.js',
  './js/view-total.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // 消すのは、このアプリ（slotnavi-）の古いキャッシュだけ（同じドメインの完済ナビ・スタディナビには触れない）
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('slotnavi-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      try {
        return await fetch(req);
      } catch (err) {
        if (req.mode === 'navigate') {
          const index = await cache.match('./index.html');
          if (index) return index;
        }
        throw err;
      }
    })(),
  );
});
