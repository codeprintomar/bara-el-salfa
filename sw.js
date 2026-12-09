/* برا السالفة — service worker
   HTML: network-first (تحديث فوري)، باقي الملفات: cache-first.
   غيّر VERSION مع كل نشر. */
const VERSION = '3.2.0';
const CACHE = 'bara-' + VERSION;
const ASSETS = [
  './', './index.html', './styles.css', './app.js', './words.js',
  './manifest.json', './fonts.css',
  './fonts/cairo-400-arabic.woff2', './fonts/cairo-400-latin.woff2',
  './fonts/cairo-700-arabic.woff2', './fonts/cairo-700-latin.woff2',
  './fonts/cairo-900-arabic.woff2', './fonts/cairo-900-latin.woff2',
  './fonts/tajawal-700-arabic.woff2', './fonts/tajawal-700-latin.woff2',
  './fonts/tajawal-900-arabic.woff2', './fonts/tajawal-900-latin.woff2',
  './icons/icon-192.png', './icons/icon-512.png',
  './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  // الملفات اللي بتتغير مع كل نسخة: من الشبكة الأول، والكاش لو مفيش نت
  const freshFirst = sameOrigin && /\.(html|js|css|json)$/.test(url.pathname) || req.mode === 'navigate';

  if (freshFirst) {
    e.respondWith(
      fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
    );
    return;
  }

  // الخطوط والأيقونات: من الكاش الأول
  e.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
