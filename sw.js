// Keeps what has been loaded, of the studio and of the other parts, for a visit without a connection. With a connection every file is asked for
// again each time, by the tag it came with: what has not changed is answered with a few bytes, and what has changed is there at once.
const KEPT = 'neural-series',
  SERIES = new URL('../', self.location).href; // the folder above: the studio and the parts beside it
const ours = (address) => address.startsWith(SERIES) && /^Neural\w+\//.test(address.slice(SERIES.length));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.delete('neural-studio').then(() => self.clients.claim()))); // an older studio kept its files there
self.addEventListener('fetch', (e) => {
  const address = e.request.url.split(/[?#]/)[0];
  if (e.request.method === 'GET' && ours(address)) e.respondWith(give(address, e));
});

async function give(address, e) {
  const box = await caches.open(KEPT),
    had = await box.match(address),
    tag = had?.headers.get('etag'),
    since = had?.headers.get('last-modified'),
    headers = tag ? { 'If-None-Match': tag } : since ? { 'If-Modified-Since': since } : {};
  try {
    const r = await fetch(address, { headers, cache: 'no-store' });
    if (had && (r.status === 304 || r.status === 429 || r.status >= 500)) return had; // nothing new, or the server is busy
    if (r.ok) e.waitUntil(box.put(address, r.clone()).catch(() => {})); // no room left: then it is fetched again next time
    return r;
  } catch (why) {
    if (had) return had;
    throw why;
  }
}

// What the page has loaded before this worker was there. The browser still has it, so nothing is loaded twice; but only under the whole address, with the sum
// behind the question mark. It is kept without it.
self.addEventListener('message', (e) => {
  if (!Array.isArray(e.data?.keep)) return;
  const keep = async (whole) => {
    const address = whole.split('?')[0],
      box = await caches.open(KEPT);
    if (!ours(address) || (await box.match(address))) return;
    const r = await fetch(whole, { cache: 'force-cache' }).catch(() => null);
    if (r?.ok) await box.put(address, r).catch(() => {});
  };
  e.waitUntil(
    (async () => {
      for (const a of new Set(e.data.keep.map((k) => k.split('#')[0]))) await keep(a);
    })(),
  );
});
