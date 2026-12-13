/* Guiana Explorer · motor del cashback (sistema base)
   La misma interfaz funciona en dos modos:
   - servidor: Supabase (supabase/cashback.sql). Ciclista y prestador en móviles distintos.
   - prueba:   todo en este navegador (localStorage), con prestadores ficticios. Sirve para
               probar el circuito completo en un solo móvil o en el panel con ?demo.
   La lógica del modo prueba copia la del servidor: mismos cálculos, mismos errores.
   La usan la app (se incrusta al montar) y el panel de gestores (editor/, carga ../src/cashback.js). */
(function (g) {
  'use strict';
  const enc = s => new TextEncoder().encode(s);
  const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
  const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const r1 = n => Math.round((Number(n) + Number.EPSILON) * 10) / 10;
  const uuid = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
  const cod = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
  const ventana = (t = Date.now()) => Math.floor(t / 60000);
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };

  /* ---------- QR del ciclista: "ref-código", el código cambia cada minuto ---------- */
  async function refDe(secreto) { return hex(await crypto.subtle.digest('SHA-256', enc(String(secreto).toLowerCase()))).slice(0, 8); }
  async function codigoQR(secreto, ref, w) {
    const k = await crypto.subtle.importKey('raw', enc(String(secreto).toLowerCase()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc(ref + ':' + w)));
    return String((h[0] * 16777216 + h[1] * 65536 + h[2] * 256 + h[3]) % 1000000).padStart(6, '0');
  }
  // Acepta el enlace completo del QR, "ref-código" o lo que teclee el prestador ("1ab19a64 060 288").
  function leerQR(txt) {
    let s = String(txt || '');
    const m0 = s.match(/[?&#]c=([^&#\s]*)/); if (m0) s = decodeURIComponent(m0[1]);
    const m = s.toLowerCase().match(/([0-9a-f]{8})[^0-9a-f]*([0-9]{3})[^0-9]?([0-9]{3})/);
    return m ? { ref: m[1], codigo: m[2] + m[3], texto: m[1] + '-' + m[2] + m[3] } : null;
  }

  /* ---------- identidad del ciclista en este móvil (sin cuenta) ---------- */
  const ID_KEY = 'ge_cb_id';
  async function yo() {
    let id = lsGet(ID_KEY, null);
    if (!id || !id.s) { const s = uuid(); id = { s, ref: await refDe(s) }; lsSet(ID_KEY, id); }
    return id;
  }
  // Al entrar en su cuenta desde otro móvil, el ciclista recupera la llave de la cuenta (y con ella sus tokens).
  async function adoptar(s) { const id = { s: String(s), ref: await refDe(s) }; lsSet(ID_KEY, id); return id; }
  async function miQR(base) {
    const id = await yo(), w = ventana(), c = await codigoQR(id.s, id.ref, w);
    const texto = id.ref + '-' + c;
    return { ref: id.ref, codigo: c, texto, url: (base || '') + '#cobrar?c=' + texto, renueva: (w + 1) * 60000 };
  }

  /* ---------- parámetros (iguales a cb_config) ---------- */
  const CFG = { fase: 'pruebas', qr_validez_min: 10, confirmar_min: 15, max_importe: 1000, max_pct_usuario: 10, max_ops_dia: 6, max_ops_prestador_dia: 3, max_fallos_hora: 30, tokens_por_euro: 100, vigencia_dias: 365, iva_pct: 21 };

  /* ================================================================ modo prueba */
  const LOCAL_KEY = 'ge_cb_local_v1';
  const PRESTADORES_FICTICIOS = () => [
    { id: 'p-meson', nombre: 'Mesón La Corta (ficticio)', destino_id: 'gran-corta', estado: 'activo', pct_usuario: 2, pct_senderos: 1, pct_plataforma: 1 },
    { id: 'p-albergue', nombre: 'Albergue Fabero (ficticio)', destino_id: 'gran-corta', estado: 'activo', pct_usuario: 3, pct_senderos: 1, pct_plataforma: 1 },
    { id: 'p-taller', nombre: 'Taller Bici Bierzo (ficticio)', destino_id: 'gran-corta', estado: 'activo', pct_usuario: 2, pct_senderos: 1.5, pct_plataforma: 1 },
  ];
  function local() {
    let db = null;
    const cargar = () => {
      db = lsGet(LOCAL_KEY, null);
      if (!db || !Array.isArray(db.ops)) db = { v: 1, prestadores: PRESTADORES_FICTICIOS(), ciclistas: {}, ops: [], liq: {}, fallos: [], yo: null };
      return db;
    };
    const guardar = () => lsSet(LOCAL_KEY, db);
    const P = id => db.prestadores.find(p => p.id === id);
    const opJson = o => Object.assign({}, o, { prestador: (P(o.prestador_id) || {}).nombre || '—', pagar: r2(o.importe - o.descuento), caduca: new Date(Date.parse(o.creada) + CFG.confirmar_min * 60000).toISOString() });
    const caducar = () => { const lim = Date.now() - CFG.confirmar_min * 60000; db.ops.forEach(o => { if (o.estado === 'pendiente' && Date.parse(o.creada) < lim) { o.estado = 'caducada'; o.resuelta = new Date().toISOString(); } }); };
    const mesDe = m => { const d = m ? new Date(m + (m.length === 7 ? '-01' : '') + 'T12:00') : new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01'; };
    const mesLocal = iso => { const d = new Date(iso); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-01'; };
    const cifras = (pid, mes) => {
      const os = db.ops.filter(o => o.prestador_id === pid && mesLocal(o.creada) === mes), ok = os.filter(o => o.estado === 'confirmada');
      const s = k => r2(ok.reduce((a, o) => a + o[k], 0)), base = r2(s('aport_senderos') + s('aport_plataforma')), iva = r2(base * CFG.iva_pct / 100);
      const n = e => os.filter(o => o.estado === e).length;
      return { operaciones: ok.length, importe: s('importe'), descuentos: s('descuento'), aport_senderos: s('aport_senderos'), aport_plataforma: s('aport_plataforma'), base, iva, total: r2(base + iva), rechazadas: n('rechazada'), caducadas: n('caducada'), anuladas: n('anulada'), pendientes: n('pendiente'), ciclistas: new Set(ok.map(o => o.ciclista)).size };
    };
    const hoyIni = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const api = {
      modo: 'prueba', fase: CFG.fase,
      /* ciclista */
      async alta() { cargar(); const id = await yo(); if (!db.ciclistas[id.ref]) { db.ciclistas[id.ref] = { secreto: id.s, tokens: 0, tokens_caducados: 0, ultimo_consumo: null }; guardar(); } return { ok: true, ref: id.ref, fase: CFG.fase }; },
      async resumen() {
        cargar(); await api.alta(); const id = await yo(), cl = db.ciclistas[id.ref]; caducar(); guardar();
        const vence = cl.ultimo_consumo ? Date.parse(cl.ultimo_consumo) + CFG.vigencia_dias * 864e5 : null, vig = vence && vence >= Date.now();
        const mias = db.ops.filter(o => o.ciclista === id.ref), ok = mias.filter(o => o.estado === 'confirmada');
        return { ok: true, ref: id.ref, fase: CFG.fase, tokens: vig ? cl.tokens : 0, tokens_caducados: cl.tokens_caducados + (vig ? 0 : cl.tokens), vence: vig ? new Date(vence).toISOString() : null,
          ahorro_total: r2(ok.reduce((a, o) => a + o.descuento, 0)), aportado_senderos: r2(ok.reduce((a, o) => a + o.aport_senderos, 0)), compras: ok.length,
          pendientes: mias.filter(o => o.estado === 'pendiente').sort((a, b) => a.creada < b.creada ? -1 : 1).map(opJson),
          ops: mias.filter(o => o.estado !== 'pendiente').sort((a, b) => a.creada < b.creada ? 1 : -1).slice(0, 20).map(opJson) };
      },
      async responder(opId, si, motivo) {
        cargar(); const id = await yo(), cl = db.ciclistas[id.ref]; if (!cl) return { ok: false, error: 'ciclista' }; caducar();
        const o = db.ops.find(x => x.id === opId && x.ciclista === id.ref); if (!o) return { ok: false, error: 'no_existe' };
        if (o.estado !== 'pendiente') { guardar(); return { ok: false, error: o.estado, op: opJson(o) }; }
        o.resuelta = new Date().toISOString();
        if (si) {
          o.estado = 'confirmada';
          const cad = cl.ultimo_consumo && Date.parse(cl.ultimo_consumo) + CFG.vigencia_dias * 864e5 < Date.now();
          if (cad) { cl.tokens_caducados += cl.tokens; cl.tokens = 0; }
          cl.tokens += o.tokens; cl.ultimo_consumo = o.resuelta;
        } else { o.estado = 'rechazada'; o.motivo = String(motivo || 'importe').slice(0, 40); }
        guardar(); return { ok: true, op: opJson(o) };
      },
      /* prestador: en modo prueba se elige uno ficticio */
      sesion() { cargar(); return db.yo ? { email: (P(db.yo) || {}).nombre } : null; },
      async prestadores() { cargar(); return db.prestadores.map(p => ({ id: p.id, nombre: p.nombre })); },
      async entrar(id) { cargar(); if (!P(id)) return { ok: false, error: 'sin_prestador' }; db.yo = id; guardar(); return { ok: true }; },
      async salir() { cargar(); db.yo = null; guardar(); },
      async prestadorInfo() {
        cargar(); const p = P(db.yo); if (!p) return { ok: false, error: 'sin_prestador' };
        return { ok: true, id: p.id, nombre: p.nombre, activo: p.estado === 'activo', fase: CFG.fase, pct_usuario: p.pct_usuario, pct_senderos: p.pct_senderos, pct_plataforma: p.pct_plataforma, max_pct: CFG.max_pct_usuario, max_importe: CFG.max_importe, confirmar_min: CFG.confirmar_min };
      },
      async registrar(qr, importe, pct) {
        cargar(); const p = P(db.yo); if (!p) return { ok: false, error: 'sin_prestador' };
        if (p.estado !== 'activo') return { ok: false, error: 'prestador_inactivo' };
        const hora = Date.now() - 36e5; db.fallos = db.fallos.filter(f => f.t > hora);
        if (db.fallos.filter(f => f.p === p.id).length >= CFG.max_fallos_hora) return { ok: false, error: 'bloqueado' };
        const q = leerQR(qr); if (!q) return { ok: false, error: 'qr_invalido' };
        const fallo = e => { db.fallos.push({ p: p.id, t: Date.now() }); guardar(); return { ok: false, error: e }; };
        const cl = db.ciclistas[q.ref]; if (!cl) return fallo('ciclista_desconocido');
        const w0 = ventana(); let vent = null;
        for (let w = w0 + 1; w >= w0 - CFG.qr_validez_min; w--) if (await codigoQR(cl.secreto, q.ref, w) === q.codigo) { vent = w; break; }
        if (vent == null) {
          for (let w = w0 - CFG.qr_validez_min - 1; w >= w0 - 24 * 60; w--) if (await codigoQR(cl.secreto, q.ref, w) === q.codigo) return fallo('qr_caducado');
          return fallo('qr_invalido');
        }
        caducar();
        if (db.ops.some(o => o.ciclista === q.ref && o.qr_ventana === vent && (o.estado === 'pendiente' || o.estado === 'confirmada'))) { guardar(); return { ok: false, error: 'qr_usado' }; }
        const imp = r2(importe); if (!(imp > 0) || imp > CFG.max_importe) return { ok: false, error: 'importe' };
        const pc = r1(pct == null ? p.pct_usuario : pct); if (!(pc >= 0) || pc > CFG.max_pct_usuario) return { ok: false, error: 'descuento' };
        const hoy = hoyIni(), vivas = db.ops.filter(o => o.ciclista === q.ref && Date.parse(o.creada) >= hoy && (o.estado === 'pendiente' || o.estado === 'confirmada'));
        if (vivas.length >= CFG.max_ops_dia) return { ok: false, error: 'limite_dia' };
        if (vivas.filter(o => o.prestador_id === p.id).length >= CFG.max_ops_prestador_dia) return { ok: false, error: 'limite_prestador' };
        const sen = r2(imp * p.pct_senderos / 100);
        const o = { id: uuid(), codigo: cod(6), prestador_id: p.id, ciclista: q.ref, qr_ventana: vent, importe: imp, pct_usuario: pc, descuento: r2(imp * pc / 100),
          pct_senderos: p.pct_senderos, aport_senderos: sen, pct_plataforma: p.pct_plataforma, aport_plataforma: r2(imp * p.pct_plataforma / 100),
          tokens: Math.round(sen * CFG.tokens_por_euro), estado: 'pendiente', motivo: null, creada: new Date().toISOString(), resuelta: null };
        db.ops.push(o); guardar(); return { ok: true, op: opJson(o) };
      },
      async estado(opId) { cargar(); caducar(); guardar(); const o = db.ops.find(x => x.id === opId && x.prestador_id === db.yo); return o ? { ok: true, op: opJson(o) } : { ok: false, error: 'no_existe' }; },
      async anular(opId) { cargar(); const o = db.ops.find(x => x.id === opId && x.prestador_id === db.yo && x.estado === 'pendiente'); if (!o) return { ok: false, error: 'no_pendiente' }; o.estado = 'anulada'; o.resuelta = new Date().toISOString(); guardar(); return { ok: true, op: opJson(o) }; },
      async mesPrestador(m) {
        cargar(); if (!P(db.yo)) return { ok: false, error: 'sin_prestador' }; caducar(); guardar(); const mes = mesDe(m), l = db.liq[db.yo + '|' + mes];
        return { ok: true, mes, cifras: cifras(db.yo, mes), liquidacion: l ? { estado: l.estado, factura: l.factura, total: l.total, emitida: l.emitida, cobrada: l.cobrada } : null,
          ops: db.ops.filter(o => o.prestador_id === db.yo && mesLocal(o.creada) === mes).sort((a, b) => a.creada < b.creada ? 1 : -1).map(opJson) };
      },
      /* liquidación (en modo prueba no hay roles: cualquiera la ve) */
      async liquidacion(m) {
        cargar(); caducar(); guardar(); const mes = mesDe(m);
        return { ok: true, mes, cerrable: mes < mesDe(), iva_pct: CFG.iva_pct, fase: CFG.fase,
          prestadores: db.prestadores.map(p => ({ id: p.id, nombre: p.nombre, destino_id: p.destino_id, email: null, estado: p.estado, pct_usuario: p.pct_usuario, pct_senderos: p.pct_senderos, pct_plataforma: p.pct_plataforma, cifras: cifras(p.id, mes), liquidacion: db.liq[p.id + '|' + mes] || null })).sort((a, b) => a.nombre.localeCompare(b.nombre)) };
      },
      async liquidacionEstado(pid, m, estado, factura) {
        cargar(); const p = P(pid); if (!p) return { ok: false, error: 'permiso' }; const mes = mesDe(m), k = pid + '|' + mes, l = db.liq[k];
        if (estado === 'emitida') {
          if (mes >= mesDe()) return { ok: false, error: 'mes_abierto' };
          if (l) return { ok: false, error: 'ya_emitida' };
          caducar(); const cf = cifras(pid, mes); if (!cf.operaciones) return { ok: false, error: 'sin_operaciones' };
          db.liq[k] = Object.assign({ estado: 'emitida', factura: String(factura || '').trim().slice(0, 40) || 'GE-' + mes.slice(0, 4) + mes.slice(5, 7) + '-' + pid.replace(/\W/g, '').slice(-6).toUpperCase(), emitida: new Date().toISOString(), cobrada: null }, cf);
        } else if (estado === 'cobrada') { if (!l) return { ok: false, error: 'no_emitida' }; l.estado = 'cobrada'; l.cobrada = new Date().toISOString(); }
        else if (estado === 'emitida_sin_cobrar') { if (l) { l.estado = 'emitida'; l.cobrada = null; } }
        else if (estado === 'abierta') { if (l && l.estado === 'cobrada') return { ok: false, error: 'cobrada' }; delete db.liq[k]; }
        else return { ok: false, error: 'estado' };
        guardar(); return { ok: true };
      },
      async opsMes(m, pid) { cargar(); const mes = mesDe(m); return { ok: true, ops: db.ops.filter(o => mesLocal(o.creada) === mes && (!pid || o.prestador_id === pid)).sort((a, b) => a.creada < b.creada ? -1 : 1).map(opJson) }; },
      async borrarPruebas() { const yo0 = (cargar(), db.yo); db = null; localStorage.removeItem(LOCAL_KEY); cargar(); db.yo = yo0; guardar(); return { ok: true }; },
      // Solo modo prueba: rellena el mes pasado con compras ficticias para ver la liquidación con datos.
      async ejemplo() {
        cargar(); const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); const y = d.getFullYear(), mo = d.getMonth(), dias = new Date(y, mo + 1, 0).getDate();
        const rnd = (a, b) => a + Math.random() * (b - a);
        db.prestadores.forEach((p, i) => {
          for (let k = 0; k < 9 + i * 5; k++) {
            const imp = r2(rnd(8, i === 1 ? 140 : 60)), sen = r2(imp * p.pct_senderos / 100), f = new Date(y, mo, 1 + Math.floor(rnd(0, dias)), 9 + Math.floor(rnd(0, 12)), Math.floor(rnd(0, 60)));
            const est = k % 11 === 5 ? 'rechazada' : k % 13 === 7 ? 'caducada' : 'confirmada';
            db.ops.push({ id: uuid(), codigo: cod(6), prestador_id: p.id, ciclista: 'ej' + Math.floor(rnd(0, 18)), qr_ventana: 0, importe: imp, pct_usuario: p.pct_usuario, descuento: r2(imp * p.pct_usuario / 100),
              pct_senderos: p.pct_senderos, aport_senderos: sen, pct_plataforma: p.pct_plataforma, aport_plataforma: r2(imp * p.pct_plataforma / 100), tokens: Math.round(sen * CFG.tokens_por_euro),
              estado: est, motivo: est === 'rechazada' ? 'importe' : null, creada: f.toISOString(), resuelta: new Date(f.getTime() + 60000).toISOString() });
          }
        });
        guardar(); return { ok: true, mes: y + '-' + String(mo + 1).padStart(2, '0') + '-01' };
      },
    };
    return api;
  }

  /* ================================================================ servidor (Supabase) */
  const SES_KEY = 'ge_cb_sesion';
  function servidor(opc) {
    const U = opc.url.replace(/\/+$/, ''), K = opc.key;
    // Sesión del prestador: la app usa la API de Auth directamente; el panel le pasa la suya (opc.token).
    const ses = () => lsGet(SES_KEY, null);
    const auth = async (tipo, body) => {
      const r = await fetch(U + '/auth/v1/token?grant_type=' + tipo, { method: 'POST', headers: { apikey: K, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.error_description || j.msg || 'login'), { code: r.status === 400 ? 'credenciales' : 'red' });
      const s = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, email: j.user && j.user.email };
      lsSet(SES_KEY, s); return s;
    };
    const token = async () => {
      if (opc.token) return opc.token();
      let s = ses(); if (!s) return null;
      if (s.expires_at - 60000 < Date.now()) { try { s = await auth('refresh_token', { refresh_token: s.refresh_token }); } catch (e) { if (e.code === 'credenciales') localStorage.removeItem(SES_KEY); return null; } }
      return s.access_token;
    };
    const rpc = async (fn, args, conSesion) => {
      const t = conSesion ? await token() : null;
      if (conSesion && !t) return { ok: false, error: 'sin_sesion' };
      let r;
      try {
        const ac = new AbortController(), to = setTimeout(() => ac.abort(), 12000);
        r = await fetch(U + '/rest/v1/rpc/' + fn, { method: 'POST', signal: ac.signal, cache: 'no-store', headers: { apikey: K, Authorization: 'Bearer ' + (t || K), 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(args || {}) });
        clearTimeout(to);
      } catch (e) { return { ok: false, error: 'red' }; }
      const j = await r.json().catch(() => null);
      if (!r.ok) {
        if (j && (j.code === 'PGRST202' || j.code === '42883' || r.status === 404)) return { ok: false, error: 'no_activado' };
        if (r.status === 401 || r.status === 403) return { ok: false, error: 'sin_sesion' };
        return { ok: false, error: 'servidor', detalle: j && j.message };
      }
      return j;
    };
    const api = {
      modo: 'servidor',
      async alta() { const id = await yo(); return rpc('cb_alta', { p_secreto: id.s }); },
      async resumen() { const id = await yo(); return rpc('cb_resumen', { p_secreto: id.s }); },
      async responder(op, si, motivo) { const id = await yo(); return rpc('cb_responder', { p_secreto: id.s, p_op: op, p_ok: !!si, p_motivo: motivo || null }); },
      sesion() { if (opc.token) return { email: '' }; const s = ses(); return s ? { email: s.email } : null; },
      async entrar(email, clave) { try { await auth('password', { email: String(email).trim(), password: clave }); return { ok: true }; } catch (e) { return { ok: false, error: e.code || 'red' }; } },
      async salir() { const s = ses(); localStorage.removeItem(SES_KEY); if (s) fetch(U + '/auth/v1/logout', { method: 'POST', headers: { apikey: K, Authorization: 'Bearer ' + s.access_token } }).catch(() => { }); },
      prestadorInfo: () => rpc('cb_prestador_info', {}, true),
      registrar: (qr, importe, pct) => rpc('cb_registrar', { p_qr: String(qr), p_importe: importe, p_pct: pct == null ? null : pct }, true),
      estado: op => rpc('cb_estado', { p_op: op }, true),
      anular: op => rpc('cb_anular', { p_op: op }, true),
      mesPrestador: mes => rpc('cb_mes_prestador', { p_mes: mes || null }, true),
      liquidacion: mes => rpc('cb_liquidacion', { p_mes: mes || null }, true),
      liquidacionEstado: (pid, mes, estado, factura) => rpc('cb_liquidacion_estado', { p_comercio: pid, p_mes: mes, p_estado: estado, p_factura: factura || null }, true),
      opsMes: (mes, pid) => rpc('cb_ops_mes', { p_mes: mes || null, p_comercio: pid || null }, true),
      vincular: (pid, email, quitar) => rpc('cb_vincular', { p_comercio: pid, p_email: email, p_quitar: !!quitar }, true),
      vinculados: pid => rpc('cb_vinculados', { p_comercio: pid }, true),
      borrarPruebas: () => rpc('cb_borrar_pruebas', { p_confirmo: 'BORRAR' }, true),
    };
    return api;
  }

  /* ---------- textos de error para personas ---------- */
  const ERRORES = {
    red: 'No hay conexión. Inténtalo otra vez en un momento.',
    no_activado: 'El cashback aún no está activado en el servidor.',
    servidor: 'El servidor ha dado un error. Inténtalo otra vez.',
    sin_sesion: 'Tienes que entrar con tu usuario de prestador.',
    sin_prestador: 'Tu usuario no está vinculado a ningún prestador. Pídeselo al equipo de Guiana.',
    credenciales: 'Email o contraseña incorrectos.',
    prestador_inactivo: 'Este prestador no está activo en la red.',
    bloqueado: 'Demasiados QR erróneos en la última hora. Espera un poco o llama al equipo de Guiana.',
    qr_invalido: 'Ese QR no es válido. Pide al ciclista que abra «Mi QR» en la app.',
    qr_caducado: 'Ese QR ha caducado. Pide al ciclista que lo vuelva a abrir: se renueva solo.',
    qr_usado: 'Ese QR ya se ha usado para otra compra. Pide al ciclista que espere a que se renueve (menos de un minuto).',
    ciclista_desconocido: 'No encontramos a este ciclista. Tiene que abrir la app con cobertura una vez para activar su QR.',
    importe: 'El importe no es válido.',
    descuento: 'El descuento no es válido.',
    limite_dia: 'Este ciclista ya ha registrado hoy el máximo de compras.',
    limite_prestador: 'Este ciclista ya ha registrado hoy el máximo de compras en tu local.',
    no_existe: 'No encontramos esa compra.',
    no_pendiente: 'Esa compra ya no está pendiente.',
    ciclista: 'No se ha podido identificar este móvil.',
    confirmada: 'Esta compra ya estaba confirmada.', rechazada: 'Esta compra ya estaba rechazada.', caducada: 'Pasó el plazo para confirmar esta compra. Pide al prestador que la vuelva a registrar.', anulada: 'El prestador anuló esta compra.',
    permiso: 'No tienes permiso para esto.', mes_abierto: 'El mes todavía no ha terminado: se liquida a partir del día 1 del mes siguiente.',
    ya_emitida: 'Esa liquidación ya está emitida.', sin_operaciones: 'No hay compras confirmadas ese mes.', no_emitida: 'Primero hay que emitir la liquidación.', cobrada: 'Ya está cobrada: no se puede reabrir.',
    sin_usuario: 'No hay ninguna cuenta con ese email. Esa persona tiene que crear su cuenta primero en el panel.',
    fase: 'Solo se puede borrar en fase de pruebas.',
  };
  const error = e => ERRORES[e] || ('Error: ' + e);

  g.GECashback = { local, servidor, leerQR, miQR, yo, adoptar, refDe, codigoQR, ventana, error, CFG };
})(typeof window !== 'undefined' ? window : globalThis);
