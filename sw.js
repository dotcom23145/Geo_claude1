// 离线缓存：联网打开时把整套游戏文件存进手机，之后只用本地这一份。
// 每个文件都核对指纹，全部对上才换新版本，不会出现新旧文件混在一起的情况。
const CACHE = 'td-42fc7c3d14';
const ASSETS = [["./", "8c00bdc2298f89c9fad15c90ede36189332bee96003231a1434dfb335aed4932"], ["index.html", "8c00bdc2298f89c9fad15c90ede36189332bee96003231a1434dfb335aed4932"], ["manifest.webmanifest", "a9c97b0859428a9306d21169586504f6ad2a13e46c394a335c1924ec8be861c2"], ["icon-192.png", "5c072068fb9a3ef1f44661dce14e333aaf44dcc0c8fdcc759d4cd96f8beedd20"], ["icon-512.png", "8d6684d4b7ed2bdeafdf6e2fa42abc16930c17d02148f10823b23b6a75225592"], ["icon-maskable-512.png", "061f59eac90b73f671a5187e89b1d131ee886595a073acd6f33a9d9f7fb4988c"], ["apple-touch-icon.png", "83714505a2f666b39e971b41a06846593c40914d146da435f6e6faa70114e7ea"], ["engine_core.js", "1f5816bd30ad71ccc308cc0d01ae5974642250474902a0af21c932f327f56d77"], ["engine_weapons.js", "f150e6d11af3842fc2bda5804b64bdf1ad8e7fe9beec6c6de106820b5147df66"], ["meta.js", "1a32988da5bddb242c7b9535ddc573b52c90e4c262dc6ea4683b27d7da9d3310"], ["render.js", "d34b1c49a0724a740a16988f60b2e53380b1f718bafba31f43cdcb0c05512beb"], ["ui.js", "3f5cb34b831fc64ba1a01441d66b045eb935a7e9428fa6707f83414e742b4201"], ["data.json", "5e00fedac262e842e6e87d3c09186bc6fc6520b157e457db1f3a110a386a11cb"]];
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
