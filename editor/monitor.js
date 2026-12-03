// Monitorización del destino: flujos, mapas de calor, control de aforo,
// operaciones para "calentar" zonas frías y simulador de flujos de cashback.
//
// DATOS SIMULADOS. Hasta que la app registre recorridos reales, todo sale de
// un modelo con parámetros aproximados (editables en «Parámetros del modelo»).
// El modelo es determinista: el mismo día da siempre las mismas cifras.
// Cuando haya métricas reales, la función `simular` se sustituye por consultas
// a la base de datos y las vistas siguen igual.
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (n, d = 0) => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: d, minimumFractionDigits: d });
  const eur = n => Math.abs(n) >= 1e6 ? nf(n / 1e6, 2) + ' M€' : Math.abs(n) >= 1e4 ? nf(n / 1e3, 0) + ' mil €' : nf(n, 0) + ' €';
  const pct = (n, d = 0) => nf(n * 100, d) + ' %';
  const DIA = 864e5;
  const iso = d => new Date(d).toISOString().slice(0, 10);
  const fmtD = d => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  // leaflet.heat redibuja en el siguiente fotograma: si el mapa ya se ha cerrado
  // (cambio de pantalla), el lienzo mide 0 y lanza un error. Lo evitamos.
  if (window.L && L.HeatLayer) { const r0 = L.HeatLayer.prototype._redraw; L.HeatLayer.prototype._redraw = function () { if (!this._map || !this._canvas || !this._canvas.width || !this._canvas.height) { this._frame = null; return; } return r0.call(this); }; }

  // ------------------------------------------------------------ azar fijo
  function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // ------------------------------------------------------------ parámetros
  // Valores aproximados: sirven para la demo y se recalibran con datos reales.
  const PARAM_DEF = {
    visitantes_dia: [260, 'Visitantes medios al día en el territorio', 'personas'],
    vueltas: [4, 'Bajadas o recorridos por visitante y día', ''],
    gasto: [42, 'Gasto medio por visitante y día en comercios', '€'],
    noches: [1.6, 'Días de estancia media', 'días'],
    compra_app: [0.45, 'Parte del gasto que pasa por la app (QR / cashback)', 'fracción'],
    comision: [0.10, 'Comisión media que paga el comercio adherido', 'fracción'],
    crecimiento: [0.18, 'Crecimiento anual de visitantes', 'fracción'],
    e_recomendacion: [0.15, 'Efecto de recomendar otra zona en la app (a quien la ve)', 'fracción'],
    e_descuento: [0.009, 'Efecto de cada 1 % de descuento en comercios de la zona', 'por punto'],
    e_puntos: [0.05, 'Efecto de cada multiplicador extra de puntos', 'por ×1'],
    e_cashback: [0.012, 'Efecto de cada punto extra de cashback', 'por punto'],
    e_max: [0.45, 'Máximo de visitantes que se puede desplazar', 'fracción'],
    coste_punto: [0.35, 'Coste para la plataforma de cada visitante con puntos dobles', '€'],
    mant_km: [1200, 'Coste de mantener 1 km de trail al año', '€'],
  };
  const PKEY = 'ge-monitor-param-v1';
  const P = () => Object.assign(Object.fromEntries(Object.entries(PARAM_DEF).map(([k, v]) => [k, v[0]])), lsGet(PKEY, {}));

  const ZONAS = { 'gran-corta': 'Gran Corta', 'galaxy-oeste': 'Galaxy Park Oeste', 'galaxy-este': 'Galaxy Park Este', colmena: 'La Colmena' };
  // Atractivo de partida de cada zona (Gran Corta saturada, La Colmena fría).
  const ZFACT = { 'gran-corta': 2.3, 'galaxy-oeste': 1.0, 'galaxy-este': 0.9, colmena: 0.42 };
  const DFACT = { verde: 1.15, azul: 1.3, rojo: .75, negro: .5, acceso: .35 };
  const AFORO = { verde: 45, azul: 35, rojo: 25, negro: 18, acceso: 60 };
  const nombreZona = z => ZONAS[z] || String(z || 'Sin zona').replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
  const aforoDe = t => Number(t.aforo_hora) || AFORO[t.dificultad] || 30;
  const esSubida = t => /subida|acceso/.test((t.tipo || '') + ' ' + (t.sentido || '')) && !/descenso|bajada/.test(t.tipo || '');

  // Reparto horario (8 a 20 h) para laborable y fin de semana.
  const HORAS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const PERFIL_FS = [.01, .04, .09, .13, .14, .12, .08, .07, .1, .1, .07, .04, .01];
  const PERFIL_LAB = [.01, .03, .07, .1, .11, .1, .09, .09, .11, .12, .1, .05, .02];
  const DIAS_SEM = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const FESTIVOS = ['01-01', '01-06', '05-01', '07-25', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'];

  // ------------------------------------------------------------ modelo
  function modelo(destinos, trails) {
    const p = P();
    const clave = destinos.map(d => d.id).sort().join('+');
    const R = rng(hash(clave));
    const ts = trails.filter(t => t.publicado !== false && t.trazado && t.trazado.length > 1).map(t => {
      const zona = t.zona || t.destino_id;
      const zf = ZFACT[zona] != null ? ZFACT[zona] : .6 + (hash(zona) % 80) / 100;
      const w = zf * (DFACT[t.dificultad] || 1) * (esSubida(t) ? .45 : 1) * (.7 + R() * .6);
      return { t, id: t.id, nombre: t.nombre, zona, w, aforo: aforoDe(t), km: Number(t.distancia_km) || 0 };
    });
    const W = ts.reduce((a, x) => a + x.w, 0) || 1;
    ts.forEach(x => { x.cuota = x.w / W; });
    const zonas = {};
    ts.forEach(x => { (zonas[x.zona] = zonas[x.zona] || { id: x.zona, nombre: nombreZona(x.zona), trails: [], cuota: 0, km: 0 }); zonas[x.zona].trails.push(x); zonas[x.zona].cuota += x.cuota; zonas[x.zona].km += x.km; });
    // Visitantes de un día concreto (siempre el mismo para la misma fecha)
    const dia = (fecha) => {
      const f = new Date(fecha); const r = rng(hash(clave + iso(f)));
      const doy = (f - new Date(f.getFullYear(), 0, 0)) / DIA;
      const temporada = .62 + .42 * Math.cos(2 * Math.PI * (doy - 135) / 365) + .3 * Math.exp(-(((doy - 285) / 28) ** 2)) - .18 * Math.exp(-(((doy - 215) / 18) ** 2));
      const ds = (f.getDay() + 6) % 7;
      const sem = [.62, .58, .6, .66, 1.05, 2.45, 2.05][ds];
      const fest = FESTIVOS.includes(iso(f).slice(5)) ? 2.1 : 1;
      const lluvia = r() < (.12 + .16 * Math.cos(2 * Math.PI * (doy - 15) / 365) + .1);
      const tend = 1 + p.crecimiento * ((f - Date.now()) / (365 * DIA));
      const v = p.visitantes_dia * temporada * sem * fest * (lluvia ? .38 : 1) * tend * (.88 + r() * .24);
      return { fecha: iso(f), ds, total: Math.max(0, Math.round(v)), lluvia, festivo: fest > 1, finde: ds >= 5 };
    };
    return { p, ts, zonas: Object.values(zonas).sort((a, b) => b.cuota - a.cuota), dia, clave };
  }

  function periodo(M, dias, fin = Date.now()) {
    const hoy0 = new Date(iso(fin)).getTime();
    const act = [], prev = [];
    for (let i = dias - 1; i >= 0; i--) act.push(M.dia(hoy0 - i * DIA));
    for (let i = 2 * dias - 1; i >= dias; i--) prev.push(M.dia(hoy0 - i * DIA));
    return { act, prev };
  }

  // Carga en la hora punta de cada trail (pasos/hora frente a su aforo)
  function cargas(M, dias, factorZona = {}) {
    const pico = dias.reduce((a, d) => d.total > a.total ? d : a, dias[0]);
    const share = pico.finde || pico.festivo ? Math.max(...PERFIL_FS) : Math.max(...PERFIL_LAB);
    return M.ts.map(x => {
      const k = factorZona[x.zona] != null ? factorZona[x.zona] : 1;
      const hora = pico.total * M.p.vueltas * x.cuota * share * k;
      return { x, hora, carga: hora / x.aforo, pico };
    }).sort((a, b) => b.carga - a.carga);
  }
  const estadoCarga = c => c >= 1 ? ['crit', '■', 'Saturado'] : c >= .7 ? ['warn', '▲', 'Atención'] : ['good', '●', 'Holgado'];
  const chipCarga = c => { const [k, i, l] = estadoCarga(c); return `<span class="st-chip ${k}"><span aria-hidden="true">${i}</span> ${l} · ${pct(c)}</span>`; };

  // ------------------------------------------------------------ tooltip
  function tip() { let t = $('#mon-tip'); if (!t) { t = document.createElement('div'); t.id = 'mon-tip'; t.setAttribute('role', 'tooltip'); document.body.appendChild(t); } return t; }
  function mostrarTip(html, ev) { const t = tip(); t.innerHTML = html; t.hidden = false; const r = t.getBoundingClientRect(); let x = ev.clientX + 14, y = ev.clientY + 14; if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14; if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14; t.style.left = x + 'px'; t.style.top = y + 'px'; }
  function ocultarTip() { const t = $('#mon-tip'); if (t) t.hidden = true; }
  function conTip(el, sel, fn) { el.addEventListener('mousemove', e => { const c = e.target.closest(sel); if (c && el.contains(c)) mostrarTip(fn(c), e); else ocultarTip(); }); el.addEventListener('mouseleave', ocultarTip); }

  // ------------------------------------------------------------ gráficos
  // Líneas con cursor: series [{nombre, cls, datos:[y], discontinua}] sobre etiquetas x
  function lineas(el, { etiquetas, ejeX = null, series, fmtY = v => nf(v), alto = 220, ref = null, banda = null, desdeX = null }) {
    const W = Math.max(320, el.clientWidth || 600), H = alto, m = { l: 44, r: 14, t: 12, b: 26 };
    const vals = series.flatMap(s => s.datos).concat(ref != null ? [ref] : []).concat(banda ? banda.flatMap(b => b.hi) : []);
    const max = Math.max(1, ...vals) * 1.08;
    const n = etiquetas.length, X = i => m.l + (n <= 1 ? 0 : i * (W - m.l - m.r) / (n - 1)), Y = v => m.t + (H - m.t - m.b) * (1 - v / max);
    const ticks = 4, paso = n > 12 ? Math.ceil(n / 8) : 1;
    let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(series.map(x => x.nombre).join(', '))}">`;
    for (let i = 0; i <= ticks; i++) { const v = max / 1.08 * i / ticks; s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${esc(fmtY(v))}</text>`; }
    if (ejeX) ejeX.forEach((e, i) => { if (e && e !== ejeX[i - 1] && i < n - 2) s += `<text x="${X(i)}" y="${H - 6}" text-anchor="start" class="ax">${esc(e)}</text>`; });
    else etiquetas.forEach((e, i) => { if (i % paso === 0 || (i === n - 1 && (n - 1) % paso > paso / 2)) s += `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" class="ax">${esc(e)}</text>`; });
    if (desdeX != null) s += `<rect x="${X(desdeX)}" y="${m.t}" width="${W - m.r - X(desdeX)}" height="${H - m.t - m.b}" class="prevision"/><text x="${X(desdeX) + 6}" y="${m.t + 14}" class="ax">Previsión</text>`;
    if (ref != null) s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(ref)}" y2="${Y(ref)}" class="ref"/><text x="${W - m.r}" y="${Y(ref) - 5}" text-anchor="end" class="ax">Aforo 100 %</text>`;
    (banda || []).forEach(b => { const pts = b.hi.map((v, i) => v == null ? null : `${X(i)},${Y(v)}`).filter(Boolean); const lo = b.lo.map((v, i) => v == null ? null : `${X(i)},${Y(v)}`).filter(Boolean).reverse(); if (pts.length) s += `<polygon points="${pts.concat(lo).join(' ')}" class="banda ${b.cls}"/>`; });
    series.forEach(se => { const d = se.datos.map((v, i) => v == null ? null : `${X(i)},${Y(v)}`).filter(Boolean).join(' L'); s += `<path d="M${d}" class="ln ${se.cls} ${se.discontinua ? 'dash' : ''}"/>`; });
    s += `<line class="cursor" x1="0" x2="0" y1="${m.t}" y2="${H - m.b}" hidden/>${series.map(se => `<circle r="4.5" class="pt ${se.cls}" hidden/>`).join('')}<rect x="${m.l}" y="0" width="${W - m.l - m.r}" height="${H}" fill="transparent" class="hit"/></svg>`;
    el.innerHTML = `<div class="leyenda">${series.map(se => `<span><i class="sw ${se.cls} ${se.discontinua ? 'dash' : ''}"></i>${esc(se.nombre)}</span>`).join('')}</div>` + s;
    const svg = $('svg', el), cur = $('.cursor', svg), pts = $$('.pt', svg);
    $('.hit', svg).addEventListener('mousemove', ev => {
      const r = svg.getBoundingClientRect(); const x = (ev.clientX - r.left) * W / r.width;
      const i = Math.max(0, Math.min(n - 1, Math.round((x - m.l) / ((W - m.l - m.r) / Math.max(1, n - 1)))));
      cur.setAttribute('x1', X(i)); cur.setAttribute('x2', X(i)); cur.hidden = false;
      series.forEach((se, k) => { const v = se.datos[i]; if (v == null) pts[k].setAttribute('hidden', ''); else { pts[k].removeAttribute('hidden'); pts[k].setAttribute('cx', X(i)); pts[k].setAttribute('cy', Y(v)); } });
      mostrarTip(`<b>${esc(etiquetas[i])}</b>${series.map(se => se.datos[i] == null ? '' : `<div><i class="sw ${se.cls}"></i>${esc(se.nombre)}: <b>${esc(fmtY(se.datos[i]))}</b></div>`).join('')}`, ev);
    });
    $('.hit', svg).addEventListener('mouseleave', () => { cur.setAttribute('hidden', ''); pts.forEach(p => p.setAttribute('hidden', '')); ocultarTip(); });
  }

  // Barras horizontales en HTML: filas [{etiqueta, valor, texto, extra, tip, cls}]
  function barras(el, filas, max) {
    const mx = max || Math.max(1, ...filas.map(f => f.valor));
    el.innerHTML = `<div class="barras">${filas.map((f, i) => `<div class="br" data-i="${i}"><div class="br-l">${f.etiqueta}</div><div class="br-t"><div class="br-b ${f.cls || 's1'}" style="width:${Math.max(.5, Math.min(100, f.valor / mx * 100))}%"></div></div><div class="br-v">${f.texto}</div>${f.extra ? `<div class="br-x">${f.extra}</div>` : ''}</div>`).join('')}</div>`;
    conTip(el, '.br', c => filas[+c.dataset.i].tip || '');
  }

  // Matriz día de la semana × hora
  function matriz(el, filas, cols, valores, fmt) {
    const mx = Math.max(1, ...valores.flat());
    el.innerHTML = `<div class="matriz" style="grid-template-columns:42px repeat(${cols.length},minmax(0,1fr))"><span></span>${cols.map(c => `<span class="mx-h">${c}</span>`).join('')}${filas.map((f, i) => `<span class="mx-h l">${f}</span>${valores[i].map((v, j) => `<span class="mx-c" data-i="${i}" data-j="${j}" style="background:color-mix(in oklab, var(--s1) ${Math.round(8 + 92 * v / mx)}%, var(--panel))"></span>`).join('')}`).join('')}</div>
      <div class="mx-esc small muted"><span>Menos</span><i></i><span>Más</span></div>`;
    conTip(el, '.mx-c', c => `<b>${filas[c.dataset.i]} · ${cols[c.dataset.j]}:00</b><div>${fmt(valores[c.dataset.i][c.dataset.j])}</div>`);
  }

  // ------------------------------------------------------------ mapa de calor
  function puntosCalor(M, factorZona = {}) {
    const pts = []; const mx = Math.max(...M.ts.map(x => x.cuota * (factorZona[x.zona] ?? 1)));
    M.ts.forEach(x => {
      const r = rng(hash(x.id)); const tz = x.t.trazado; const k = (x.cuota * (factorZona[x.zona] ?? 1)) / mx;
      for (let i = 0; i < tz.length - 1; i++) {
        const [a, b] = [tz[i], tz[i + 1]]; const n = 3;
        for (let j = 0; j < n; j++) { const u = j / n; pts.push([a[0] + (b[0] - a[0]) * u + (r() - .5) * 6e-5, a[1] + (b[1] - a[1]) * u + (r() - .5) * 6e-5, k * (.75 + r() * .25)]); }
      }
      // concentración en la salida del trail
      for (let j = 0; j < 14; j++) pts.push([tz[0][0] + (r() - .5) * 2e-4, tz[0][1] + (r() - .5) * 2e-4, k]);
    });
    return pts;
  }
  const GRAD_CALOR = { .15: '#fde3c8', .4: '#f8a46b', .65: '#e76624', .85: '#b84a12', 1: '#7a2c05' };

  // ------------------------------------------------------------ vista
  async function vista(v, ctx) {
    const { S, st, D, mapa, toast, esCoord, esAdmin, intentar, sub = 'flujos' } = ctx;
    const d = D();
    const region = d.region || d.id;
    const destinos = st.destinos.filter(x => (x.region || x.id) === region);
    const listas = await Promise.all(destinos.map(x => S.list('trails', { destino_id: x.id })));
    const trails = listas.flat();
    const comercios = (await Promise.all(destinos.map(x => S.list('comercios', { destino_id: x.id })))).flat();
    const M = modelo(destinos, trails);
    if (!M.ts.length) { v.innerHTML = `<h1>Monitorización</h1><div class="card empty">Este territorio aún no tiene trails publicados con trazado.</div>`; return; }
    const TABS = [['flujos', 'Flujos y aforo'], ['calentar', 'Calentar zonas'], ['cashback', 'Flujos de cashback']].concat(esAdmin() ? [['red', 'Red de destinos']] : []);
    const tab = TABS.some(t => t[0] === sub) ? sub : 'flujos';
    v.innerHTML = `<div class="row"><h1 style="margin:0">Monitorización · ${esc(region)}</h1><span class="spacer"></span><span class="badge demo" title="Hasta que la app registre recorridos reales, las cifras salen de un modelo con parámetros aproximados">Datos simulados</span>
        <button class="b ol sm no-print" type="button" id="m-param">Parámetros del modelo</button><button class="b ol sm no-print" type="button" id="m-print">Imprimir informe</button></div>
      <p class="small muted" style="margin:6px 0 14px">${destinos.map(x => esc(x.nombre)).join(' · ')} · ${M.ts.length} trails en ${M.zonas.length} zonas</p>
      <nav class="tabs no-print" aria-label="Apartados">${TABS.map(([k, l]) => `<a href="#/monitor/${k}" class="tab ${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav><div id="m-body"></div>`;
    $('#m-print').onclick = () => window.print();
    $('#m-param').onclick = () => editarParametros(ctx);
    const body = $('#m-body');
    const args = { body, M, ctx, destinos, trails, comercios };
    if (tab === 'flujos') return tFlujos(args);
    if (tab === 'calentar') return tCalentar(args);
    if (tab === 'cashback') return tCashback(args);
    if (tab === 'red') return tRed(args);
  }

  function editarParametros(ctx) {
    const p = P();
    const html = `<p class="small muted">Valores aproximados para la demo. Con la app en uso, estos parámetros se ajustan comparando lo previsto con lo medido en cada operación.</p>
      <form id="f-param" class="form">${Object.entries(PARAM_DEF).map(([k, [, l, u]]) => `<label class="fld">${esc(l)}${u ? ` <span class="h">(${esc(u)})</span>` : ''}<input name="${k}" type="number" step="any" value="${p[k]}"></label>`).join('')}</form>`;
    ctx.modal('Parámetros del modelo', html, [{ t: 'Valores por defecto', cls: 'ol', v: 'reset' }, { t: 'Cancelar', cls: 'ol', v: false }, { t: 'Aplicar', v: true }]).then(r => {
      if (r === 'reset') { lsSet(PKEY, {}); ctx.repintar(); return; }
      if (!r) return;
      const o = {}; Object.keys(PARAM_DEF).forEach(k => { const val = Number($('#f-param [name=' + k + ']')?.value); if (!isNaN(val)) o[k] = val; });
      lsSet(PKEY, o); ctx.repintar();
    });
  }

  // ------------------------------------------------------------ Flujos
  function tFlujos({ body, M, ctx }) {
    const dias = lsGet('ge-mon-dias', 365);
    const { act, prev } = periodo(M, dias);
    const tot = a => a.reduce((s, x) => s + x.total, 0);
    const V = tot(act), Vp = tot(prev) || 1;
    const p = M.p;
    const cg = cargas(M, act);
    const satur = cg.filter(c => c.carga >= 1);
    const gasto = V * p.gasto * p.compra_app;
    const R = rng(hash(M.clave + dias));
    const delta = (a, b) => { const x = (a - b) / (b || 1); return `<span class="delta ${x >= 0 ? 'up' : 'down'}">${x >= 0 ? '▲' : '▼'} ${pct(Math.abs(x))}</span> <span class="muted">vs. periodo anterior</span>`; };
    body.innerHTML = `
      <div class="row no-print" style="margin-bottom:14px"><span class="small muted">Periodo</span><div class="seg" id="m-dias">${[[7, '7 días'], [30, '30 días'], [90, '90 días'], [365, '12 meses']].map(([k, l]) => `<button type="button" data-v="${k}" class="${k === dias ? 'on' : ''}" aria-pressed="${k === dias}">${l}</button>`).join('')}</div></div>
      <div class="grid g4">
        <div class="card kpi"><div class="muted small">Visitantes</div><div class="stat">${nf(V)}</div><div class="small">${delta(V, Vp)}</div></div>
        <div class="card kpi"><div class="muted small">Recorridos registrados</div><div class="stat">${nf(V * p.vueltas)}</div><div class="small muted">${nf(V * p.vueltas / dias)} al día de media</div></div>
        <div class="card kpi"><div class="muted small">Trails saturados en hora punta</div><div class="stat">${satur.length}<span class="muted small"> / ${M.ts.length}</span></div><div class="small">${satur[0] ? chipCarga(satur[0].carga) + ' ' + esc(satur[0].x.nombre) : '<span class="muted">Ninguno</span>'}</div></div>
        <div class="card kpi"><div class="muted small">Gasto en comercios adheridos</div><div class="stat">${eur(gasto)}</div><div class="small muted">Cashback generado: ${eur(gasto * p.comision * .4)}</div></div>
      </div>
      <div class="card"><div class="row"><h2 style="margin:0">Mapa de flujos</h2><span class="spacer"></span><div class="seg no-print" id="m-capa"><button type="button" data-v="calor" class="on" aria-pressed="true">Calor</button><button type="button" data-v="carga" aria-pressed="false">Carga por trail</button><button type="button" data-v="directo" aria-pressed="false">En directo</button></div></div>
        <p class="small muted" id="m-capa-txt" style="margin:6px 0 10px">Densidad de paso de los usuarios de la app en el periodo.</p>
        <div class="map alto" id="m-mapa"></div><div id="m-leyenda-mapa" class="small" style="margin-top:8px"></div></div>
      <div class="grid g2">
        <div class="card"><h2>Visitantes por día</h2><div id="m-linea"></div></div>
        <div class="card"><h2>¿Cuándo hay más gente?</h2><p class="small muted" style="margin-top:-6px">Recorridos por día de la semana y hora, en el periodo.</p><div id="m-matriz"></div></div>
      </div>
      <div class="grid g2">
        <div class="card"><h2>Carga en hora punta por trail</h2><p class="small muted" style="margin-top:-6px">Pasos por hora en el día de más afluencia frente al aforo del trail.</p><div id="m-carga"></div></div>
        <div class="card"><h2>Por zonas</h2><div id="m-zonas"></div><h2 style="margin-top:18px">Procedencia</h2><div id="m-origen"></div></div>
      </div>
      <div class="card"><div class="row"><h2 style="margin:0">Control de flujo</h2><span class="spacer"></span><a class="b sm no-print" href="#/monitor/calentar">Planificar operación para calentar una zona fría ›</a></div>
        <p class="small muted">Cuando un trail supera el aforo, la app propone a los usuarios que van hacia él una alternativa de nivel parecido con menos gente. ${ctx.esCoord() ? 'Puedes ajustar el aforo por hora de cada trail.' : ''}</p>
        <div class="tbl-wrap"><table class="tbl apilada"><thead><tr><th>Trail</th><th>Zona</th><th>Aforo / hora</th><th>Pico</th><th>Estado</th><th>La app propone</th></tr></thead><tbody id="m-flujo"></tbody></table></div></div>
      <p class="small muted">Datos simulados con un modelo de temporada, día de la semana, festivos, lluvia y atractivo de cada zona. Con la app en uso se sustituyen por los recorridos reales (anónimos y agregados).</p>`;
    $('#m-dias').onclick = e => { const b = e.target.closest('button'); if (b) { lsSet('ge-mon-dias', +b.dataset.v); ctx.repintar(); } };

    // línea
    const et = act.map(x => dias > 90 ? new Date(x.fecha).toLocaleDateString('es-ES', { month: 'short' }) : fmtD(x.fecha));
    const agrupar = arr => { if (dias <= 90) return arr.map(x => x.total); const o = []; for (let i = 0; i < arr.length; i += 7) o.push(arr.slice(i, i + 7).reduce((s, x) => s + x.total, 0) / 7); return o; };
    const etq = dias <= 90 ? et : et.filter((_, i) => i % 7 === 0).map((e, i) => 'Semana del ' + fmtD(act[i * 7].fecha));
    const ejeX = dias <= 90 ? null : act.filter((_, i) => i % 7 === 0).map(x => new Date(x.fecha).toLocaleDateString('es-ES', { month: 'short' }));
    lineas($('#m-linea'), { etiquetas: etq, ejeX, series: [{ nombre: dias <= 90 ? 'Este periodo' : 'Este periodo (media semanal)', cls: 's1', datos: agrupar(act) }, { nombre: 'Periodo anterior', cls: 'sprev', discontinua: true, datos: agrupar(prev) }] });

    // matriz
    const val = DIAS_SEM.map((_, ds) => HORAS.map((h, j) => act.filter(x => x.ds === ds).reduce((s, x) => s + x.total * p.vueltas * (x.finde || x.festivo ? PERFIL_FS : PERFIL_LAB)[j], 0)));
    matriz($('#m-matriz'), DIAS_SEM, HORAS.map(h => String(h)), val, v => nf(v) + ' recorridos');

    // carga por trail
    barras($('#m-carga'), cg.slice(0, 10).map(c => { const [k] = estadoCarga(c.carga); return { etiqueta: esc(c.x.nombre), valor: c.carga, cls: 'st-' + k, texto: chipCarga(c.carga), tip: `<b>${esc(c.x.nombre)}</b><div>${nf(c.hora)} pasos/h · aforo ${c.x.aforo}</div><div class="muted">${esc(nombreZona(c.x.zona))} · ${fmtD(c.pico.fecha)}</div>` }; }), Math.max(1.2, cg[0].carga));

    // zonas
    barras($('#m-zonas'), M.zonas.map(z => ({ etiqueta: esc(z.nombre), valor: z.cuota, texto: pct(z.cuota), tip: `<b>${esc(z.nombre)}</b><div>${nf(V * z.cuota)} visitantes · ${z.trails.length} trails</div>` })));
    const ORIG = [['Provincia de León', .33], ['Galicia', .15], ['Asturias', .11], ['Madrid', .12], ['Resto de España', .12], ['Portugal', .07], ['Francia', .04], ['Reino Unido', .03], ['Otros', .03]].map(([n, w]) => [n, w * (.85 + R() * .3)]);
    const so = ORIG.reduce((s, x) => s + x[1], 0);
    barras($('#m-origen'), ORIG.map(([n, w]) => ({ etiqueta: esc(n), valor: w / so, texto: pct(w / so), cls: 's2', tip: `<b>${esc(n)}</b><div>${nf(V * w / so)} visitantes</div>` })));

    // mapa
    const m = ctx.mapa($('#m-mapa'));
    const b = L.latLngBounds(M.ts.flatMap(x => x.t.trazado.map(q => [q[0], q[1]]))); m.fitBounds(b, { padding: [20, 20], animate: false });
    let capa = null; const capaLineas = L.layerGroup().addTo(m);
    M.ts.forEach(x => L.polyline(x.t.trazado.map(q => [q[0], q[1]]), { color: '#0E2E44', weight: 1.5, opacity: .5 }).addTo(capaLineas));
    const pintarCapa = (tipo) => {
      if (capa) { m.removeLayer(capa); capa = null; } ctx.pararTimers();
      $('#m-leyenda-mapa').innerHTML = '';
      if (tipo === 'calor') {
        capa = L.heatLayer(puntosCalor(M), { radius: 16, blur: 18, maxZoom: 15, max: 1, minOpacity: .25, gradient: GRAD_CALOR }).addTo(m);
        $('#m-capa-txt').textContent = 'Densidad de paso de los usuarios de la app en el periodo.';
        $('#m-leyenda-mapa').innerHTML = '<span class="calor-esc"><span>Poco tránsito</span><i></i><span>Mucho tránsito</span></span>';
      } else if (tipo === 'carga') {
        capa = L.layerGroup(cg.map(c => { const [k, i, l] = estadoCarga(c.carga); return L.polyline(c.x.t.trazado.map(q => [q[0], q[1]]), { color: { good: '#0aac23', warn: '#e0a000', crit: '#dc3c3d' }[k], weight: 6, opacity: .95 }).bindTooltip(`${esc(c.x.nombre)}: ${i} ${l} (${pct(c.carga)})`, { sticky: true }); })).addTo(m);
        $('#m-capa-txt').textContent = 'Carga de cada trail en la hora punta del día de más afluencia.';
        $('#m-leyenda-mapa').innerHTML = '<span class="st-chip good">● Holgado &lt; 70 %</span> <span class="st-chip warn">▲ Atención 70–100 %</span> <span class="st-chip crit">■ Saturado &gt; 100 %</span>';
      } else {
        const ahora = new Date(); const h = ahora.getHours();
        const hoyD = M.dia(Date.now()); let n = 0, nota = '';
        const j = HORAS.indexOf(h);
        if (j >= 0) n = Math.round(hoyD.total * (hoyD.finde ? PERFIL_FS : PERFIL_LAB)[j] * 2.2);
        if (n < 60) { const ref = new Date(ahora.getFullYear(), 4, 1).getTime(); let sab = null; for (let i = 0; i < 40; i++) { const dd = M.dia(ref + i * DIA); if (dd.ds === 5 && !dd.lluvia) { sab = dd; break; } } n = Math.round((sab || hoyD).total * PERFIL_FS[4] * 2.2); nota = ' Ahora hay poca actividad: se muestra la simulación de un sábado de mayo a las 12:00.'; }
        const grupo = L.layerGroup().addTo(m); capa = grupo;
        const r = rng(hash('directo' + iso(Date.now())));
        const pick = () => { let u = r(), acc = 0; for (const x of M.ts) { acc += x.cuota; if (u <= acc) return x; } return M.ts[0]; };
        const riders = Array.from({ length: Math.min(n, 400) }, () => { const x = pick(); return { x, u: r(), vel: (.004 + r() * .006) * (esSubida(x.t) ? .5 : 1), mk: L.circleMarker([0, 0], { radius: 4, color: '#fff', weight: 1, fillColor: '#1F6FD1', fillOpacity: 1 }).addTo(grupo) }; });
        const pos = (tz, u) => { const f = u * (tz.length - 1); const i = Math.min(tz.length - 2, Math.floor(f)); const k = f - i; return [tz[i][0] + (tz[i + 1][0] - tz[i][0]) * k, tz[i][1] + (tz[i + 1][1] - tz[i][1]) * k]; };
        const tick = () => { riders.forEach(rd => { rd.u += rd.vel; if (rd.u > 1) { rd.x = pick(); rd.u = 0; } rd.mk.setLatLng(pos(rd.x.t.trazado, rd.u)); }); };
        tick(); ctx.timer(setInterval(tick, 160));
        $('#m-capa-txt').textContent = `Usuarios de la app recorriendo trails ahora mismo: ${nf(n)}.${nota}`;
        const porZona = {}; riders.forEach(rd => { porZona[rd.x.zona] = (porZona[rd.x.zona] || 0) + 1; });
        $('#m-leyenda-mapa').innerHTML = Object.entries(porZona).sort((a, b) => b[1] - a[1]).map(([z, c]) => `<span class="badge">${esc(nombreZona(z))}: ${c}</span>`).join(' ');
      }
    };
    pintarCapa('calor');
    $('#m-capa').onclick = e => { const bt = e.target.closest('button'); if (!bt) return; $$('#m-capa button').forEach(x => { x.classList.toggle('on', x === bt); x.setAttribute('aria-pressed', x === bt); }); pintarCapa(bt.dataset.v); };

    // control de flujo
    const extra = {}; const NIV = ['verde', 'azul', 'rojo', 'negro'];
    const alternativa = c => {
      const cl = o => o.carga + (extra[o.x.id] || 0);
      const mismos = cg.filter(o => o.x.id !== c.x.id && !esSubida(o.x.t) && cl(o) < .7 && Math.abs(NIV.indexOf(o.x.t.dificultad) - NIV.indexOf(c.x.t.dificultad)) <= 1);
      const alt = mismos.sort((a, b) => (a.x.zona === c.x.zona ? 0 : .15) + cl(a) - ((b.x.zona === c.x.zona ? 0 : .15) + cl(b)))[0];
      if (alt) extra[alt.x.id] = (extra[alt.x.id] || 0) + (c.hora - c.x.aforo) / alt.x.aforo;
      return alt;
    };
    $('#m-flujo').innerHTML = cg.filter(c => !esSubida(c.x.t)).map(c => { const alt = c.carga >= 1 ? alternativa(c) : null; return `<tr><td><b>${esc(c.x.nombre)}</b></td><td class="small">${esc(nombreZona(c.x.zona))}</td>
      <td>${ctx.esCoord() ? `<input type="number" min="5" max="500" step="5" value="${c.x.aforo}" data-aforo="${esc(c.x.id)}" style="width:90px" aria-label="Aforo por hora de ${esc(c.x.nombre)}">` : c.x.aforo}</td>
      <td class="small">${nf(c.hora)} /h</td><td>${chipCarga(c.carga)}</td><td class="small">${c.carga >= 1 ? (alt ? `➜ <b>${esc(alt.x.nombre)}</b> <span class="muted">(${esc(nombreZona(alt.x.zona))}, ${pct(alt.carga)})</span>` : '<span class="muted">Sin alternativa de su nivel con hueco</span>') : '<span class="muted">—</span>'}</td></tr>`; }).join('');
    $('#m-flujo').addEventListener('change', async e => {
      const id = e.target.dataset.aforo; if (!id) return; const x = M.ts.find(y => y.id === id); const n = Math.round(+e.target.value); if (!x || !(n > 0)) return;
      const ok = await ctx.intentar(() => ctx.S.save('trails', Object.assign({}, x.t, { aforo_hora: n })), 'Aforo guardado'); if (ok) ctx.repintar();
    });
  }

  // ------------------------------------------------------------ Calentar zonas
  function tCalentar({ body, M, ctx }) {
    const p = M.p;
    if (M.zonas.length < 2) { body.innerHTML = '<div class="card empty">Hace falta más de una zona en el territorio para redistribuir visitantes.</div>'; return; }
    const guardado = lsGet('ge-mon-op', {});
    const cgTodos = cargas(M, periodo(M, 90).act).filter(c => !esSubida(c.x.t));
    const maxZona = z => Math.max(0, ...cgTodos.filter(c => c.x.zona === z).map(c => c.carga));
    const porCarga = M.zonas.slice().sort((a, b) => maxZona(b.id) - maxZona(a.id));
    const op = Object.assign({ origen: porCarga[0].id, destino: porCarga[porCarga.length - 1].id, alcance: 90, descuento: 10, puntos: 2, cashback: 5, semanas: 6, dias: 'finde' }, guardado);
    if (!M.zonas.some(z => z.id === op.origen)) op.origen = M.zonas[0].id;
    if (!M.zonas.some(z => z.id === op.destino) || op.destino === op.origen) op.destino = M.zonas.find(z => z.id !== op.origen).id;
    const optZ = sel => M.zonas.map(z => `<option value="${esc(z.id)}" ${z.id === sel ? 'selected' : ''}>${esc(z.nombre)}</option>`).join('');
    body.innerHTML = `
      <div class="card"><h2>Zona saturada frente a zona fría</h2><p class="small muted" style="margin-top:-6px">Un sábado típico de temporada, antes de cualquier operación.</p><div id="c-contraste" class="grid g2"></div></div>
      <div class="grid op-grid">
        <form class="card form" id="f-op" autocomplete="off">
          <h2 style="margin:0">Operación de calentamiento</h2>
          <div class="grid g2"><label class="fld">Zona saturada (origen)<select name="origen">${optZ(op.origen)}</select></label><label class="fld">Zona a calentar (destino)<select name="destino">${optZ(op.destino)}</select></label></div>
          ${[['alcance', 'Recomendación en la app', 'Usuarios que la ven', 0, 100, 5, '%'], ['descuento', 'Promociones en comercios de la zona', 'Descuento medio', 0, 25, 1, '%'], ['puntos', 'Premios: puntos del juego', 'Multiplicador', 1, 3, .5, '×'], ['cashback', 'Cashback extra en la zona', 'Puntos extra', 0, 10, 1, '%'], ['semanas', 'Duración', 'Semanas', 1, 16, 1, '']].map(([k, l, h, mn, mx, st, u]) => `<label class="fld palanca">${l}<span class="h">${h}: <b data-o="${k}">${op[k]}${u}</b></span><input type="range" name="${k}" min="${mn}" max="${mx}" step="${st}" value="${op[k]}"></label>`).join('')}
          <label class="fld">Días<select name="dias"><option value="finde" ${op.dias === 'finde' ? 'selected' : ''}>Solo fines de semana y festivos</option><option value="todos" ${op.dias === 'todos' ? 'selected' : ''}>Todos los días</option></select></label>
          <p class="small muted" style="margin:0">Las promociones las financian los comercios; el cashback extra y los puntos, la plataforma o la administración.</p>
        </form>
        <div>
          <div class="card"><h2>Previsión</h2><div id="c-kpis" class="grid g3"></div></div>
          <div class="card"><h2>Carga en hora punta, semana a semana</h2><div id="c-linea"></div><p class="small muted" id="c-conf"></p></div>
        </div>
      </div>
      <div class="card"><div class="row"><h2 style="margin:0">Mapa: antes y después</h2><span class="spacer"></span><div class="seg" id="c-ad"><button type="button" data-v="antes" aria-pressed="false">Antes</button><button type="button" data-v="despues" class="on" aria-pressed="true">Después</button></div></div><div class="map" id="c-mapa" style="margin-top:10px"></div></div>
      <div class="card"><h2>Cómo se calcula y cómo mejora</h2><p class="small">Cada palanca desplaza una parte de los visitantes de la zona saturada hacia la fría: <b>recomendación</b> (${pct(p.e_recomendacion)} de quien la ve), <b>descuento</b> (${pct(p.e_descuento, 1)} por punto), <b>puntos</b> (${pct(p.e_puntos)} por ×1 extra) y <b>cashback extra</b> (${pct(p.e_cashback, 1)} por punto). Los efectos se combinan sin sumarse del todo y con un máximo del ${pct(p.e_max)}. La primera semana rinde a la mitad, mientras los usuarios lo descubren.</p>
        <p class="small">Hoy son <b>parámetros aproximados</b>. Con la app en uso, cada operación guarda lo previsto y lo medido; el sistema recalcula los efectos de cada palanca por destino, temporada y tipo de usuario, y la banda de incertidumbre se estrecha. Puedes cambiarlos en «Parámetros del modelo».</p></div>`;

    // sábado típico de temporada: media de los sábados de las 8 últimas semanas de temporada alta (mayo)
    const ref = new Date(new Date().getFullYear(), 4, 1).getTime();
    const sabados = []; for (let i = 0; i < 70 && sabados.length < 6; i++) { const dd = M.dia(ref + i * DIA); if (dd.ds === 5 && !dd.lluvia) sabados.push(dd); }
    const sab = sabados.reduce((a, x) => a.total > x.total ? a : x, sabados[0]);
    const cargaZona = (z, k = 1) => Math.max(...cargas(M, [sab], { [z]: k }).filter(c => c.x.zona === z && !esSubida(c.x.t)).map(c => c.carga), 0);
    const visZona = z => sab.total * M.zonas.find(x => x.id === z).cuota;

    const calc = () => {
      const efectos = [p.e_recomendacion * op.alcance / 100, p.e_descuento * op.descuento, p.e_puntos * (op.puntos - 1), p.e_cashback * op.cashback];
      const s = Math.min(p.e_max, 1 - efectos.reduce((a, e) => a * (1 - Math.max(0, e)), 1));
      const vo = visZona(op.origen), vd = visZona(op.destino);
      const mov = vo * s, nuevos = vd * s * .25;
      const ko = (vo - mov) / vo, kd = (vd + mov + nuevos) / vd;
      const diasOp = op.semanas * (op.dias === 'finde' ? 2.3 : 7);
      const factorDia = op.dias === 'finde' ? 1 : .55; // entre semana hay menos gente
      const despl = (mov + nuevos) * diasOp * factorDia * .92;
      const gastoNuevo = despl * p.gasto * p.compra_app;
      const coste = despl * p.gasto * p.compra_app * op.cashback / 100 + (op.puntos > 1 ? despl * p.coste_punto * (op.puntos - 1) : 0);
      return { s, mov, nuevos, ko, kd, despl, gastoNuevo, coste, antesO: cargaZona(op.origen), antesD: cargaZona(op.destino), despO: cargaZona(op.origen, ko), despD: cargaZona(op.destino, kd) };
    };

    const contraste = () => {
      const zo = M.zonas.find(z => z.id === op.origen), zd = M.zonas.find(z => z.id === op.destino);
      const tarjeta = (z, c, txt) => `<div class="contraste"><div class="row"><b>${esc(z.nombre)}</b><span class="spacer"></span>${chipCarga(c)}</div><div class="stat">${nf(visZona(z.id))}<span class="small muted"> visitantes</span></div><div class="small muted">${z.trails.length} trails · ${nf(z.km, 1)} km · ${txt}</div></div>`;
      $('#c-contraste').innerHTML = tarjeta(zo, cargaZona(zo.id), 'colas en las salidas y desgaste del firme') + tarjeta(zd, cargaZona(zd.id), 'capacidad ociosa y comercios con poca actividad');
    };

    let mapaModo = 'despues';
    const m = ctx.mapa($('#c-mapa'));
    m.fitBounds(L.latLngBounds(M.ts.flatMap(x => x.t.trazado.map(q => [q[0], q[1]]))), { padding: [20, 20], animate: false });
    let capa = null;
    const pintarMapa = (r) => {
      if (capa) m.removeLayer(capa);
      const f = mapaModo === 'antes' ? {} : { [op.origen]: r.ko, [op.destino]: r.kd };
      const cs = cargas(M, [sab], f).filter(c => !esSubida(c.x.t));
      const capas = cs.map(c => { const [k, i, l] = estadoCarga(c.carga); return L.polyline(c.x.t.trazado.map(q => [q[0], q[1]]), { color: { good: '#0aac23', warn: '#e0a000', crit: '#dc3c3d' }[k], weight: 6, opacity: .95 }).bindTooltip(`${esc(c.x.nombre)}: ${i} ${l} (${pct(c.carga)})`, { sticky: true }); });
      const puestos = [];
      M.zonas.forEach(z => {
        const cz = cs.filter(c => c.x.zona === z.id); if (!cz.length) return;
        const mx = Math.max(...cz.map(c => c.carga)); const [k, i, l] = estadoCarga(mx);
        const ll = L.latLngBounds(z.trails.flatMap(x => x.t.trazado.map(q => [q[0], q[1]]))).getCenter();
        const cerca = puestos.some(q => Math.abs(q.lat - ll.lat) < .02 && Math.abs(q.lng - ll.lng) < .03); puestos.push(ll);
        capas.push(L.marker(ll, { opacity: 0, interactive: false, icon: L.divIcon({ className: '', html: '', iconSize: [0, 0] }) }).bindTooltip(`<b>${esc(z.nombre)}</b> ${i} ${pct(mx)}`, { permanent: true, direction: cerca ? 'left' : 'right', offset: [cerca ? -14 : 14, 0], className: 'zona-tt ' + k }));
      });
      capa = L.layerGroup(capas).addTo(m);
    };

    const pintar = () => {
      const r = calc();
      lsSet('ge-mon-op', op);
      contraste();
      $('#c-kpis').innerHTML = `
        <div><div class="muted small">${esc(nombreZona(op.origen))}</div><div class="stat">${pct(r.antesO)} → ${pct(r.despO)}</div>${chipCarga(r.despO)}</div>
        <div><div class="muted small">${esc(nombreZona(op.destino))}</div><div class="stat">${pct(r.antesD)} → ${pct(r.despD)}</div>${chipCarga(r.despD)}</div>
        <div><div class="muted small">Visitantes que cambian de zona</div><div class="stat">${pct(r.s)}</div><div class="small muted">${nf(r.mov)} cada sábado + ${nf(r.nuevos)} nuevos</div></div>
        <div><div class="muted small">Visitas desplazadas en la operación</div><div class="stat">${nf(r.despl)}</div><div class="small muted">${op.semanas} semanas</div></div>
        <div><div class="muted small">Gasto nuevo en comercios de la zona fría</div><div class="stat">${eur(r.gastoNuevo)}</div><div class="small muted">vía app</div></div>
        <div><div class="muted small">Coste de incentivos</div><div class="stat">${eur(r.coste)}</div><div class="small muted">${r.coste > 0 ? nf(r.gastoNuevo / r.coste, 1) + ' € de gasto por € invertido' : 'sin coste directo'}</div></div>
        <div style="grid-column:1/-1" class="small">${r.despD >= 1 ? `<span class="st-chip crit">■ Se pasa</span> La zona destino se saturaría: baja la intensidad o reparte entre varias zonas.` : r.despO >= 1 ? `<span class="st-chip warn">▲ Insuficiente</span> La zona de origen sigue saturada en hora punta: sube alguna palanca o combínalo con limitar aforo.` : `<span class="st-chip good">● Equilibrado</span> Las dos zonas quedan por debajo de su aforo en hora punta.`}</div>`;
      // serie semanal: 2 semanas antes, operación, 2 después (efecto residual 30 %)
      const N = op.semanas + 4, et = [], so = [], sd = [], hiO = [], loO = [], hiD = [], loD = [];
      for (let i = 0; i < N; i++) {
        const w = i - 2; et.push(w < 0 ? `S${w}` : w < op.semanas ? `S${w + 1}` : `+${w - op.semanas + 1}`);
        const rampa = w < 0 ? 0 : w < op.semanas ? (w === 0 ? .5 : w === 1 ? .8 : 1) : .3;
        const ruido = .96 + (hash(op.origen + i) % 9) / 100;
        const o = (r.antesO + (r.despO - r.antesO) * rampa) * ruido, dd = (r.antesD + (r.despD - r.antesD) * rampa) * ruido;
        so.push(o * 100); sd.push(dd * 100);
        const inc = w < 0 ? 0 : .3 * rampa;
        hiO.push(w < 0 ? null : (r.antesO - (r.antesO - o) * (1 - inc)) * 100); loO.push(w < 0 ? null : (r.antesO - (r.antesO - o) * (1 + inc)) * 100);
        hiD.push(w < 0 ? null : (r.antesD + (dd - r.antesD) * (1 + inc)) * 100); loD.push(w < 0 ? null : (r.antesD + (dd - r.antesD) * (1 - inc)) * 100);
      }
      lineas($('#c-linea'), { etiquetas: et, series: [{ nombre: nombreZona(op.origen), cls: 's2', datos: so }, { nombre: nombreZona(op.destino), cls: 's1', datos: sd }], fmtY: v => nf(v) + ' %', ref: 100, banda: [{ cls: 's2', hi: hiO, lo: loO }, { cls: 's1', hi: hiD, lo: loD }], desdeX: 2 });
      $('#c-conf').textContent = 'Banda sombreada: margen de error del ±30 % por usar parámetros aproximados. Se estrecha con cada operación medida.';
      pintarMapa(r);
    };
    const f = $('#f-op');
    f.addEventListener('input', e => {
      const k = e.target.name; if (!k) return;
      op[k] = e.target.type === 'range' ? +e.target.value : e.target.value;
      if (k === 'origen' && op.destino === op.origen) { op.destino = M.zonas.find(z => z.id !== op.origen).id; f.destino.value = op.destino; }
      if (k === 'destino' && op.destino === op.origen) { op.origen = M.zonas.find(z => z.id !== op.destino).id; f.origen.value = op.origen; }
      const o = $(`[data-o="${k}"]`); if (o) o.textContent = op[k] + ({ alcance: '%', descuento: '%', cashback: '%', puntos: '×' }[k] || '');
      pintar();
    });
    $('#c-ad').onclick = e => { const bt = e.target.closest('button'); if (!bt) return; mapaModo = bt.dataset.v; $$('#c-ad button').forEach(x => { x.classList.toggle('on', x === bt); x.setAttribute('aria-pressed', x === bt); }); pintarMapa(calc()); };
    pintar();
  }

  // ------------------------------------------------------------ Cashback
  function tCashback({ body, M, ctx }) {
    const p = M.p;
    const ESCALAS = [5000, 25000, 100000, 500000, 2000000];
    const g = Object.assign({ usuarios: 100000, usuario: 40, experto: 15, coordinador: 5, mantenimiento: 10, recanje: 70 }, lsGet('ge-mon-cb', {}));
    const REPARTO = [['usuario', 'Cashback a los usuarios', 's1'], ['experto', 'Expertos locales', 's2'], ['coordinador', 'Coordinadores', 's3'], ['mantenimiento', 'Mantenimiento de instalaciones', 's6'], ['plataforma', 'Plataforma (operación y crecimiento)', 's7']];
    const kmRed = M.ts.reduce((s, x) => s + x.km, 0);
    body.innerHTML = `
      <div class="card"><h2>De cada compra en un comercio adherido, ¿adónde va el dinero?</h2>
        <p class="small muted" style="margin-top:-6px">El visitante paga en el comercio con la app (QR). El comercio paga una comisión por la venta que le llevamos, y esa comisión se reparte.</p>
        <div class="row no-print" style="margin:6px 0 12px"><span class="small muted">Visitantes al año</span><div class="seg" id="cb-esc">${ESCALAS.map(n => `<button type="button" data-v="${n}" class="${n === g.usuarios ? 'on' : ''}" aria-pressed="${n === g.usuarios}">${n >= 1e6 ? nf(n / 1e6) + ' M' : nf(n / 1e3) + ' mil'}</button>`).join('')}</div></div>
        <div id="cb-flujo"></div></div>
      <div class="grid op-grid">
        <form class="card form" id="f-cb"><h2 style="margin:0">Reparto de la comisión</h2>
          <p class="small muted" style="margin:0">Comisión media: <b>${pct(p.comision)}</b> · gasto por visitante: <b>${nf(p.gasto * p.noches)} €</b> · pasa por la app: <b>${pct(p.compra_app)}</b> <span class="muted">(en «Parámetros del modelo»)</span></p>
          ${REPARTO.slice(0, 4).map(([k, l]) => `<label class="fld palanca">${l}<span class="h">Parte de la comisión: <b data-o="${k}">${g[k]} %</b></span><input type="range" name="${k}" min="0" max="80" step="1" value="${g[k]}"></label>`).join('')}
          <p class="small" id="cb-resto"></p>
          <label class="fld palanca">Cashback que se vuelve a gastar en el destino<span class="h">Parte canjeada en comercios: <b data-o="recanje">${g.recanje} %</b></span><input type="range" name="recanje" min="0" max="100" step="5" value="${g.recanje}"></label>
          <p class="small muted" style="margin:0">Porcentajes de partida para la demo. La parte de los expertos locales aún está por decidir.</p>
        </form>
        <div class="card"><h2>Fondo de mantenimiento</h2><div id="cb-mant"></div></div>
      </div>
      <div class="card"><h2>Según la escala de usuarios (al año)</h2><div class="tbl-wrap"><table class="tbl" id="cb-tabla"></table></div>
        <p class="small muted">Gasto por visitante = ${nf(p.gasto)} €/día × ${nf(p.noches, 1)} días. El cashback canjeado vuelve a los comercios como gasto nuevo, así que el dinero circula dentro del destino.</p></div>`;

    const cuentas = (n) => {
      const gasto = n * p.gasto * p.noches * p.compra_app, com = gasto * p.comision;
      const pl = Math.max(0, 100 - g.usuario - g.experto - g.coordinador - g.mantenimiento);
      const o = { gasto, com, usuario: com * g.usuario / 100, experto: com * g.experto / 100, coordinador: com * g.coordinador / 100, mantenimiento: com * g.mantenimiento / 100, plataforma: com * pl / 100 };
      o.recirculado = o.usuario * g.recanje / 100;
      return o;
    };
    const flujo = () => {
      const c = cuentas(g.usuarios);
      const cw = $('#cb-flujo').clientWidth || 800, estrecho = cw < 600, W = estrecho ? cw : cw, H = 300, bw = 22, x1 = estrecho ? 104 : 150, x2 = estrecho ? W - bw - 8 : W * .52, top = 16, alto = H - 32;
      const pc = c.com / c.gasto; const hC = Math.max(6, alto * pc);
      let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="Flujo de la comisión de los comercios">`;
      // barra de gasto
      s += `<rect x="${x1}" y="${top}" width="${bw}" height="${alto - hC - 2}" rx="4" class="f-neutro"/><rect x="${x1}" y="${top + alto - hC}" width="${bw}" height="${hC}" rx="3" class="f-com"/>`;
      s += `<text x="${x1 - 10}" y="${top + 16}" text-anchor="end" class="lbl"><tspan x="${x1 - 10}" font-weight="700">${eur(c.gasto)}</tspan><tspan x="${x1 - 10}" dy="17">gasto en comercios</tspan><tspan x="${x1 - 10}" dy="17">vía app</tspan></text>`;
      if (!estrecho) s += `<text x="${x1 + bw + 8}" y="${top + 16}" class="lbl muted">${eur(c.gasto - c.com)} se queda en el comercio</text>`;
      s += `<text x="${x1 - 10}" y="${top + alto - hC / 2 + 4}" text-anchor="end" class="lbl" font-weight="700">Comisión ${eur(c.com)}</text>`;
      // abanico hacia la barra de reparto
      s += `<path d="M${x1 + bw},${top + alto - hC} C${(x1 + x2) / 2},${top + alto - hC} ${(x1 + x2) / 2},${top} ${x2},${top} L${x2},${top + alto} C${(x1 + x2) / 2},${top + alto} ${(x1 + x2) / 2},${top + alto} ${x1 + bw},${top + alto} Z" class="f-abanico"/>`;
      let y = top; const items = REPARTO.map(([k, l, cls]) => ({ k, l, cls, v: c[k] }));
      items.forEach(it => { const h = c.com ? alto * it.v / c.com : 0; if (h > 0) { s += `<rect x="${x2}" y="${y}" width="${bw}" height="${Math.max(0, h - 2)}" rx="3" class="fill-${it.cls}" data-k="${it.k}"/>`; const yl = y + h / 2 + 4; if (h > 13 && !estrecho) s += `<text x="${x2 + bw + 10}" y="${yl}" class="lbl"><tspan font-weight="700">${eur(it.v)}</tspan> · ${esc(it.l)} <tspan class="muted">(${pct(it.v / (c.com || 1))})</tspan></text>`; } y += h; });
      s += '</svg>';
      $('#cb-flujo').innerHTML = s + `<div class="leyenda">${items.map(it => `<span><i class="sw ${it.cls}"></i>${esc(it.l)}: <b>${eur(it.v)}</b></span>`).join('')}<span>↻ Cashback que vuelve a los comercios: <b>${eur(c.recirculado)}</b></span>${estrecho ? `<span>Se queda en el comercio: <b>${eur(c.gasto - c.com)}</b></span>` : ''}</div>`;
      const pl = Math.max(0, 100 - g.usuario - g.experto - g.coordinador - g.mantenimiento);
      $('#cb-resto').innerHTML = (g.usuario + g.experto + g.coordinador + g.mantenimiento > 100) ? '<span class="st-chip crit">■ El reparto pasa del 100 %</span>' : `Queda para la plataforma: <b>${pl} %</b>`;
      const kmF = c.mantenimiento / p.mant_km;
      $('#cb-mant').innerHTML = `<div class="stat">${eur(c.mantenimiento)}<span class="small muted"> al año</span></div>
        <p>Con ${nf(g.usuarios)} visitantes al año, el ${g.mantenimiento} % de la comisión mantiene unos <b>${nf(kmF, 1)} km de trail</b> (a ${nf(p.mant_km)} € por km y año).</p>
        <p class="small">Red actual del territorio: ${nf(kmRed, 1)} km → ${kmF >= kmRed ? `<span class="st-chip good">● cubierta al ${pct(Math.min(9.99, kmF / (kmRed || 1)))}</span>` : `<span class="st-chip warn">▲ cubre el ${pct(kmF / (kmRed || 1))}</span>`}</p>
        <p class="small muted">Es dinero que sale del uso, no de presupuesto público: cuantos más usuarios, más mantenimiento sin coste para la administración.</p>`;
      const filas = [['Gasto en comercios vía app', 'gasto'], ['Comisión total', 'com']].concat(REPARTO.map(([k, l]) => [l, k])).concat([['Cashback que vuelve a los comercios', 'recirculado']]);
      const cs = ESCALAS.map(cuentas);
      $('#cb-tabla').innerHTML = `<thead><tr><th>Visitantes al año</th>${ESCALAS.map(n => `<th class="${n === g.usuarios ? 'col-on' : ''}">${nf(n)}</th>`).join('')}</tr></thead><tbody>${filas.map(([l, k]) => `<tr><td>${esc(l)}</td>${cs.map((c, i) => `<td class="${ESCALAS[i] === g.usuarios ? 'col-on' : ''}">${eur(c[k])}</td>`).join('')}</tr>`).join('')}<tr><td>Km de trail que cubre el fondo</td>${cs.map((c, i) => `<td class="${ESCALAS[i] === g.usuarios ? 'col-on' : ''}">${nf(c.mantenimiento / p.mant_km, 0)} km</td>`).join('')}</tr></tbody>`;
    };
    $('#cb-esc').onclick = e => { const b = e.target.closest('button'); if (!b) return; g.usuarios = +b.dataset.v; lsSet('ge-mon-cb', g); $$('#cb-esc button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); flujo(); };
    $('#f-cb').addEventListener('input', e => { const k = e.target.name; if (!k) return; g[k] = +e.target.value; lsSet('ge-mon-cb', g); const o = $(`[data-o="${k}"]`); if (o) o.textContent = g[k] + ' %'; flujo(); });
    flujo();
  }

  // ------------------------------------------------------------ Red (admin)
  async function tRed({ body, ctx }) {
    const { S, st } = ctx;
    const todos = st.destinos;
    const filas = [];
    for (const d of todos) {
      const ts = await S.list('trails', { destino_id: d.id });
      const M = modelo([d], ts); if (!M.ts.length) { filas.push({ d, vacio: true }); continue; }
      const { act, prev } = periodo(M, 30);
      const V = act.reduce((s, x) => s + x.total, 0), Vp = prev.reduce((s, x) => s + x.total, 0) || 1;
      const cg = cargas(M, act);
      const com = await S.list('comercios', { destino_id: d.id });
      filas.push({ d, V, crec: (V - Vp) / Vp, carga: cg[0] ? cg[0].carga : 0, trails: M.ts.length, comercios: com.filter(c => c.estado === 'activo').length, comision: V * M.p.gasto * M.p.compra_app * M.p.comision });
    }
    body.innerHTML = `<div class="card"><h2>Red de destinos (gestor del sistema)</h2><p class="small muted" style="margin-top:-6px">Últimos 30 días. Cada destino es un territorio con su experto local y sus comercios.</p>
      <div class="tbl-wrap"><table class="tbl apilada"><thead><tr><th>Destino</th><th>Región</th><th>Visitantes</th><th>Tendencia</th><th>Pico de carga</th><th>Trails</th><th>Comercios</th><th>Comisión generada</th></tr></thead><tbody>
      ${filas.map(f => f.vacio ? `<tr><td><b>${esc(f.d.nombre)}</b></td><td>${esc(f.d.region || '')}</td><td colspan="6" class="muted">Sin trails publicados todavía</td></tr>` : `<tr><td><b>${esc(f.d.nombre)}</b></td><td class="small">${esc(f.d.region || '')}</td><td>${nf(f.V)}</td><td><span class="delta ${f.crec >= 0 ? 'up' : 'down'}">${f.crec >= 0 ? '▲' : '▼'} ${pct(Math.abs(f.crec))}</span></td><td>${chipCarga(f.carga)}</td><td>${f.trails}</td><td>${f.comercios}</td><td>${eur(f.comision)}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="card"><h2>Cómo escala</h2><p class="small">Cada destino nuevo se da de alta en <a href="#/destinos">Destinos</a>, se le asigna su experto local en <a href="#/equipo">Equipo</a> y empieza a medir desde el primer usuario. La administración de cada territorio entra con un usuario de solo lectura y ve únicamente su monitorización.</p></div>`;
  }

  window.GEMonitor = { vista, modelo, periodo, cargas };
})();
