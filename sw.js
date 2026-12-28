// Service worker: la app abre al instante con la copia del teléfono, haya o no señal.
// Las versiones nuevas se descargan completas en segundo plano y la app avisa cuando están listas.
const VERSION = '1.6.5', CACHE = 'corte-cafe-v' + VERSION;
const ARCHIVOS = ['./index.html', './manifest.json', './icon-192.png', './icon-512.png', './fondo.jpg'];
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const rs = await Promise.all(ARCHIVOS.map(u => fetch(new Request(u, {cache:'reload'}))));
    if (rs.some(r => !r.ok)) throw new Error('Descarga incompleta');
    // Si GitHub todavía entrega la página anterior, no se instala: se reintenta en la próxima apertura.
    if (!(await rs[0].clone().text()).includes("const VERSION = '" + VERSION + "'")) throw new Error('Página de otra versión');
    await Promise.all(rs.map((r, i) => c.put(ARCHIVOS[i], r)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('corte-cafe-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // las llamadas a Google no se tocan
  const pagina = e.request.mode === 'navigate';
  e.respondWith(caches.open(CACHE).then(c => c.match(pagina ? './index.html' : e.request, {ignoreSearch:true})).then(r => r || fetch(e.request)));
});
