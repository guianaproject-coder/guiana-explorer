// Guiana Explorer v5: app siempre actualizada; mapas descargados (IGN) servidos desde el móvil
const C='ge-v36',TILES='ge-tiles';
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(['./','./index.html','./manifest.json','./icon-192.png','./estado.json'])))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C&&k!==TILES).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!=='GET')return;const u=new URL(r.url);
  if(u.hostname==='www.ign.es'&&u.pathname.startsWith('/wmts/')){e.respondWith(caches.open(TILES).then(c=>c.match(r.url)).then(hit=>hit||fetch(r)));return}
  if(u.pathname.endsWith('/sw.js'))return;
  const same=u.origin===location.origin;
  if(r.headers.has('range')||/\.(mp4|webm|m4v)$/i.test(u.pathname))return; // vídeo: el navegador pide trozos (Range); que vaya directo a la red
  e.respondWith((same?fetch(r.url,{cache:'no-cache',credentials:'same-origin'}):fetch(r)).then(res=>{if(res.ok&&(res.type==='basic'||res.type==='cors')){const cp=res.clone();caches.open(C).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r,{ignoreSearch:true})))});
