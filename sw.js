// 离线缓存：联网打开时把整套游戏文件存进手机，之后只用本地这一份。
// 每个文件都核对指纹，全部对上才换新版本，不会出现新旧文件混在一起的情况。
const CACHE = 'td-23129edcc5';
const ASSETS = [["./", "933a21a61db0b142c0c7a545c1a42019aff4ea1f42330b05ba1721df63186a53"], ["index.html", "933a21a61db0b142c0c7a545c1a42019aff4ea1f42330b05ba1721df63186a53"], ["manifest.webmanifest", "a9c97b0859428a9306d21169586504f6ad2a13e46c394a335c1924ec8be861c2"], ["icon-192.png", "5c072068fb9a3ef1f44661dce14e333aaf44dcc0c8fdcc759d4cd96f8beedd20"], ["icon-512.png", "8d6684d4b7ed2bdeafdf6e2fa42abc16930c17d02148f10823b23b6a75225592"], ["icon-maskable-512.png", "061f59eac90b73f671a5187e89b1d131ee886595a073acd6f33a9d9f7fb4988c"], ["apple-touch-icon.png", "83714505a2f666b39e971b41a06846593c40914d146da435f6e6faa70114e7ea"], ["engine_core.js", "cbaa51ef6463e2329a3d0d4021d55a8dcc5e25d78b7e9881940c8f17682d3865"], ["engine_weapons.js", "067f75e492f6514495a32d27bdea4f5745ffd7ef4b20128e06540f7d921017dd"], ["meta.js", "ec13b9f2e0c1efb037cfc28f425c290f8c7fed1d40d7e85362e31a555925e21b"], ["render.js", "bae10f72bfe41b27a1802af4a865e09ef75d9efb70b1613e1359a7b9d2ecf794"], ["ui.js", "7beb4edc8fb3c90ce3621c062c19aeb775720579292bd51f72c9de873c81faf2"], ["data.json", "5e00fedac262e842e6e87d3c09186bc6fc6520b157e457db1f3a110a386a11cb"]];
async function sha(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const got = await Promise.all(ASSETS.map(async ([u, want]) => {
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (!res.ok) throw new Error('fetch ' + u + ' ' + res.status);
      if ((await sha(await res.clone().arrayBuffer())) !== want) throw new Error('stale ' + u);
      return [u, res];
    }));
    const c = await caches.open(CACHE);
    await Promise.all(got.map(([u, res]) => c.put(u, res)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.indexOf('td-') === 0 && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    if (e.request.mode === 'navigate') { const idx = await c.match('index.html'); if (idx) return idx; }
    return fetch(e.request);
  })());
});
