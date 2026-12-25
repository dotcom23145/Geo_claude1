// 离线缓存：联网打开时把整套游戏文件存进手机，之后只用本地这一份。
// 每个文件都核对指纹，全部对上才换新版本，不会出现新旧文件混在一起的情况。
const CACHE = 'td-c8dfc3adb3';
const ASSETS = [["./", "fe664acd6d84c7fae0fcf14c23faeb6245583567d81bc1c5c134d77308b74d09"], ["index.html", "fe664acd6d84c7fae0fcf14c23faeb6245583567d81bc1c5c134d77308b74d09"], ["manifest.webmanifest", "a9c97b0859428a9306d21169586504f6ad2a13e46c394a335c1924ec8be861c2"], ["icon-192.png", "5c072068fb9a3ef1f44661dce14e333aaf44dcc0c8fdcc759d4cd96f8beedd20"], ["icon-512.png", "8d6684d4b7ed2bdeafdf6e2fa42abc16930c17d02148f10823b23b6a75225592"], ["icon-maskable-512.png", "061f59eac90b73f671a5187e89b1d131ee886595a073acd6f33a9d9f7fb4988c"], ["apple-touch-icon.png", "83714505a2f666b39e971b41a06846593c40914d146da435f6e6faa70114e7ea"], ["engine_core.js", "1f5816bd30ad71ccc308cc0d01ae5974642250474902a0af21c932f327f56d77"], ["engine_weapons.js", "7ba5e0fd44a2f2ba0f9eeb8276a9e197777e6a1d8dd7ac204b94adfac0fc4894"], ["meta.js", "a331b4f4e519af665b2b0d3f39d5f7e507a4e63c26358beef5b4aac2ff10a224"], ["render.js", "38d17d3e91f3185b9491a4f9ef493ab6da886266b3fced283906eca867599fae"], ["ui.js", "a4a402fd5ee0a0956b2f283cb096a85659230d6b59e61c84c31b3b5618bac5e6"], ["data.json", "5e00fedac262e842e6e87d3c09186bc6fc6520b157e457db1f3a110a386a11cb"]];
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
