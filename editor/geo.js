// Utilidades geográficas: leer GPX/KML/GeoJSON, calcular distancia y desnivel,
// simplificar trazados y dibujar el perfil de altura.
(function () {
  const R = 6371008.8, rad = d => d * Math.PI / 180;
  const hav = (a, b) => { const dl = rad(b[0] - a[0]), dn = rad(b[1] - a[1]); const h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
  const r5 = v => Math.round(v * 1e5) / 1e5;

  // Devuelve [{nombre, puntos:[[lat,lng,alt],...]}]
  function leerArchivo(texto, nombreArchivo) {
    const n = (nombreArchivo || '').toLowerCase();
    if (n.endsWith('.json') || n.endsWith('.geojson') || /^\s*[{[]/.test(texto)) return leerGeoJSON(JSON.parse(texto));
    const xml = new DOMParser().parseFromString(texto, 'application/xml');
    if (xml.querySelector('parsererror')) throw new Error('El archivo no es un GPX/KML válido');
    if (xml.getElementsByTagName('gpx').length) return leerGPX(xml, nombreArchivo);
    if (xml.getElementsByTagName('kml').length || xml.getElementsByTagName('Placemark').length) return leerKML(xml);
    throw new Error('Formato no reconocido. Usa GPX, KML o GeoJSON.');
  }
  function txt(el, tag) { const x = el.getElementsByTagName(tag)[0]; return x ? x.textContent.trim() : ''; }
  function leerGPX(xml, nombreArchivo) {
    const out = [];
    const pts = (nodes) => Array.from(nodes).map(p => { const e = p.getElementsByTagName('ele')[0]; return [r5(+p.getAttribute('lat')), r5(+p.getAttribute('lon')), e ? Math.round(+e.textContent) : null]; });
    for (const trk of xml.getElementsByTagName('trk')) out.push({ nombre: txt(trk, 'name'), puntos: pts(trk.getElementsByTagName('trkpt')) });
    for (const rte of xml.getElementsByTagName('rte')) out.push({ nombre: txt(rte, 'name'), puntos: pts(rte.getElementsByTagName('rtept')) });
    const res = out.filter(x => x.puntos.length > 1);
    const meta = txt(xml, 'name') || (nombreArchivo || '').replace(/\.[^.]+$/, '');
    res.forEach(r => { if (!r.nombre) r.nombre = meta; });
    return res;
  }
  function leerKML(xml) {
    const out = [];
    for (const pm of xml.getElementsByTagName('Placemark')) {
      for (const ls of pm.getElementsByTagName('LineString')) {
        const c = txt(ls, 'coordinates').split(/\s+/).filter(Boolean).map(s => { const [lng, lat, alt] = s.split(',').map(Number); return [r5(lat), r5(lng), isFinite(alt) ? Math.round(alt) : null]; });
        out.push({ nombre: txt(pm, 'name'), puntos: c });
      }
    }
    return out.filter(x => x.puntos.length > 1);
  }
  function leerGeoJSON(g) {
    const out = [];
    const feats = g.type === 'FeatureCollection' ? g.features : g.type === 'Feature' ? [g] : [{ type: 'Feature', geometry: g, properties: {} }];
    for (const f of feats) {
      const geom = f.geometry || {}, nombre = (f.properties || {}).nombre || (f.properties || {}).name || '';
      const lines = geom.type === 'LineString' ? [geom.coordinates] : geom.type === 'MultiLineString' ? geom.coordinates : [];
      for (const l of lines) out.push({ nombre, puntos: l.map(([lng, lat, alt]) => [r5(lat), r5(lng), alt != null ? Math.round(alt) : null]) });
    }
    return out.filter(x => x.puntos.length > 1);
  }

  // Quita puntos a menos de `min` metros del anterior (ahorra datos en la app)
  function simplificar(p, min = 4) {
    if (p.length < 3) return p;
    const o = [p[0]];
    for (let i = 1; i < p.length - 1; i++) if (hav(o[o.length - 1], p[i]) >= min) o.push(p[i]);
    o.push(p[p.length - 1]);
    return o;
  }

  function estadisticas(p) {
    let d = 0, up = 0, down = 0, ref = null;
    for (let i = 1; i < p.length; i++) d += hav(p[i - 1], p[i]);
    // desnivel con umbral de 3 m para no sumar ruido del GPS
    for (const q of p) { if (q[2] == null) continue; if (ref == null) { ref = q[2]; continue; } const dz = q[2] - ref; if (dz >= 3) { up += dz; ref = q[2]; } else if (dz <= -3) { down -= dz; ref = q[2]; } }
    const conAlt = p.some(q => q[2] != null);
    let sentido = '';
    if (conAlt) sentido = down > up * 2 ? 'bajada' : up > down * 2 ? 'subida' : 'ambos sentidos';
    return { distancia_km: Math.round(d / 10) / 100, desnivel_positivo_m: conAlt ? Math.round(up) : null, desnivel_negativo_m: conAlt ? Math.round(down) : null, sentido };
  }

  // Punto del trazado más cercano a ll: {i, dist}
  function masCercano(p, ll) { let bi = -1, bd = Infinity; p.forEach((q, i) => { const d = hav(q, ll); if (d < bd) { bd = d; bi = i; } }); return { i: bi, dist: bd }; }
  function distanciaHasta(p, i) { let d = 0; for (let k = 1; k <= i && k < p.length; k++) d += hav(p[k - 1], p[k]); return d; }

  function perfilSVG(p, marcas = []) {
    const pts = p.filter(q => q[2] != null);
    if (pts.length < 2) return '<p class="muted small">Este trazado no tiene altitud.</p>';
    const xs = [0]; for (let i = 1; i < p.length; i++) xs.push(xs[i - 1] + hav(p[i - 1], p[i]));
    const tot = xs[xs.length - 1] || 1, zs = p.map(q => q[2]).filter(z => z != null), mn = Math.min(...zs), mx = Math.max(...zs), rg = Math.max(10, mx - mn);
    const W = 600, H = 90, X = x => (x / tot * W).toFixed(1), Y = z => (H - 6 - (z - mn) / rg * (H - 16)).toFixed(1);
    let d = ''; p.forEach((q, i) => { if (q[2] != null) d += (d ? 'L' : 'M') + X(xs[i]) + ' ' + Y(q[2]); });
    const m = marcas.map(mk => { const { i } = masCercano(p, mk.ll); return `<circle cx="${X(xs[i])}" cy="${Y(p[i][2] ?? mn)}" r="4" fill="${mk.color}" stroke="#fff" stroke-width="1.5"/>`; }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Perfil de altura: de ${Math.round(mn)} a ${Math.round(mx)} metros"><path d="${d} L${W} ${H} L0 ${H} Z" fill="currentColor" opacity=".14"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>${m}</svg><div class="row small muted"><span>Inicio ${p[0][2] ?? '–'} m</span><span class="spacer"></span><span>Mín ${Math.round(mn)} m · Máx ${Math.round(mx)} m · ${(tot / 1000).toFixed(2)} km</span><span class="spacer"></span><span>Final ${p[p.length - 1][2] ?? '–'} m</span></div>`;
  }

  function aGPX(t) {
    const esc = s => String(s || '').replace(/[<&>]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;' }[c]));
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Guiana Explorer" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${esc(t.nombre)}</name><trkseg>\n` +
      (t.trazado || []).map(q => `<trkpt lat="${q[0]}" lon="${q[1]}">${q[2] != null ? `<ele>${q[2]}</ele>` : ''}</trkpt>`).join('\n') + '\n</trkseg></trk></gpx>\n';
  }

  window.GEGeo = { hav, leerArchivo, simplificar, estadisticas, masCercano, distanciaHasta, perfilSVG, aGPX };
})();
