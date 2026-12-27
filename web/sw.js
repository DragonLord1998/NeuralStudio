// Keeps every file of the studio for the next visit, also for one without a connection. tools/build_site.py writes the list with the sums of all files
// into this one; a new version fetches only what has changed. Files are kept when somebody has needed them, nothing is fetched on suspicion.
const FILES = {};
const KEPT = 'neural-studio',
  root = new URL('.', self.location).href;

const nameOf = (address) => {
  if (!address.startsWith(root)) return null;
  const name = decodeURI(address.slice(root.length).split(/[?#]/)[0]) || 'index.html';
  return name in FILES ? name : null;
};
const key = (name) => `${root}${name}?kept=${FILES[name]}`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      const box = await caches.open(KEPT),
        now = new Set(Object.keys(FILES).map(key));
      for (const r of await box.keys()) if (!now.has(r.url)) await box.delete(r);
      await self.clients.claim();
    })(),
  ),
);

self.addEventListener('fetch', (e) => {
  const name = e.request.method === 'GET' && nameOf(e.request.url);
  if (name) e.respondWith(give(name, e));
});
async function give(name, e) {
  const box = await caches.open(KEPT),
    had = await box.match(key(name));
  if (had) return had;
  const r = await fetch(root + name, { cache: 'no-cache' });
  if (r.ok) e.waitUntil(box.put(key(name), r.clone()).catch(() => {})); // no room left: then it is fetched again next time
  return r;
}

// What the page has loaded before this worker was there. The browser still has it, so nothing is loaded twice.
self.addEventListener('message', (e) => {
  if (!Array.isArray(e.data?.keep)) return;
  e.waitUntil(
    (async () => {
      const box = await caches.open(KEPT);
      for (const address of e.data.keep) {
        const name = nameOf(address);
        if (!name || (await box.match(key(name)))) continue;
        const r = await fetch(root + name, { cache: 'force-cache' }).catch(() => null);
        if (r?.ok) await box.put(key(name), r).catch(() => {});
      }
    })(),
  );
});
