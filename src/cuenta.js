/* Guiana Explorer · cuenta del ciclista (registro sin contraseña)
   Igual que el cashback, funciona en dos modos con la misma interfaz:
   - servidor: Supabase Auth (código de 6 cifras por email) + supabase/ciclistas.sql.
   - prueba:   todo en este navegador. El código siempre es 123456.
   Se incrusta en la app al montar (marcador __CUENTA__). Ver docs/CUENTAS.md. */
(function (g) {
  'use strict';
  const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (e) { } };
  const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());
  // Versión del texto de privacidad. Si cambia el texto, cambia esto: se guarda con cada consentimiento.
  const POLITICA = '2026-12-13';
  const limpia = d => ({
    nombre: String(d.nombre || '').trim().slice(0, 80),
    telefono: String(d.telefono || '').replace(/[^0-9+ ]/g, '').trim() || null,
    instagram: String(d.instagram || '').trim().slice(0, 60) || null,
    strava: String(d.strava || '').trim().slice(0, 120) || null,
    novedades: !!d.novedades, prestadores: !!d.prestadores, mayor_14: !!d.mayor_14,
  });
  const valida = (d, nuevo) => {
    if (!d.nombre) return 'nombre';
    if (d.telefono && !/^\+?[0-9 ]{6,20}$/.test(d.telefono)) return 'telefono';
    if (nuevo && !d.mayor_14) return 'privacidad';
    return null;
  };

  /* ================================================================ modo prueba */
  const LOCAL_KEY = 'ge_cl_local_v1';
  function local() {
    const db = () => lsGet(LOCAL_KEY, { email: null, pendiente: null, perfil: null, consent: [] });
    const save = d => lsSet(LOCAL_KEY, d);
    const json = d => ({ ok: true, email: d.email, perfil: d.perfil, ref: null });
    return {
      modo: 'prueba',
      sesion() { const d = db(); return d.email ? { email: d.email } : null; },
      async pedirCodigo(email) { if (!emailOk(email)) return { ok: false, error: 'email' }; const d = db(); d.pendiente = String(email).trim().toLowerCase(); save(d); return { ok: true, prueba: '123456' }; },
      async verificar(email, codigo) {
        const d = db(); if (String(codigo).replace(/\D/g, '') !== '123456' || d.pendiente !== String(email).trim().toLowerCase()) return { ok: false, error: 'codigo' };
        if (d.email !== d.pendiente) { d.perfil = null; d.consent = []; }
        d.email = d.pendiente; d.pendiente = null; save(d); return { ok: true };
      },
      async cuenta() { const d = db(); return d.email ? json(d) : { ok: false, error: 'sin_sesion' }; },
      async guardar(datos) {
        const d = db(); if (!d.email) return { ok: false, error: 'sin_sesion' };
        const x = limpia(datos), nuevo = !d.perfil, e = valida(x, nuevo); if (e) return { ok: false, error: e };
        const ant = d.perfil || {}, f = new Date().toISOString();
        if (nuevo) d.consent.push({ tipo: 'privacidad', valor: true, politica: POLITICA, fecha: f });
        ['novedades', 'prestadores'].forEach(t => { if (nuevo || ant[t] !== x[t]) d.consent.push({ tipo: t, valor: x[t], politica: POLITICA, fecha: f }); });
        d.perfil = { nombre: x.nombre, telefono: x.telefono, instagram: x.instagram, strava: x.strava, novedades: x.novedades, prestadores: x.prestadores, politica: ant.politica || POLITICA, creado: ant.creado || f, actualizado: f };
        save(d); return json(d);
      },
      async vincular() { return { ok: true, fusion: false }; },
      async misDatos() { const d = db(); return { ok: true, generado: new Date().toISOString(), modo: 'prueba', cuenta: json(d), consentimientos: d.consent }; },
      async salir() { const d = db(); d.email = null; save(d); },
      async borrar() { lsDel(LOCAL_KEY); return { ok: true }; },
    };
  }

  /* ================================================================ servidor (Supabase) */
  // Sesión del ciclista: aparte de la del prestador (ge_cb_sesion), por si alguien es las dos cosas en el mismo móvil.
  const SES_KEY = 'ge_cl_sesion';
  function servidor(opc) {
    const U = opc.url.replace(/\/+$/, ''), K = opc.key;
    const ses = () => lsGet(SES_KEY, null);
    const pide = async (ruta, body, t) => {
      try {
        const ac = new AbortController(), to = setTimeout(() => ac.abort(), 15000);
        const r = await fetch(U + ruta, { method: 'POST', signal: ac.signal, cache: 'no-store', headers: { apikey: K, Authorization: 'Bearer ' + (t || K), 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body || {}) });
        clearTimeout(to); return { r, j: await r.json().catch(() => null) };
      } catch (e) { return { r: null, j: null }; }
    };
    const guardaSes = j => { const s = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, email: j.user && j.user.email }; lsSet(SES_KEY, s); return s; };
    const token = async () => {
      let s = ses(); if (!s) return null;
      if (s.expires_at - 60000 < Date.now()) {
        const { r, j } = await pide('/auth/v1/token?grant_type=refresh_token', { refresh_token: s.refresh_token });
        if (!r) return s.access_token;               // sin cobertura: se intenta con el que hay
        if (!r.ok) { lsDel(SES_KEY); return null; }  // sesión caducada o revocada
        s = guardaSes(j);
      }
      return s.access_token;
    };
    const rpc = async (fn, args, conSesion) => {
      const t = conSesion ? await token() : null;
      if (conSesion && !t) return { ok: false, error: 'sin_sesion' };
      const { r, j } = await pide('/rest/v1/rpc/' + fn, args, t);
      if (!r) return { ok: false, error: 'red' };
      if (!r.ok) {
        if (j && (j.code === 'PGRST202' || j.code === '42883' || r.status === 404)) return { ok: false, error: 'no_activado' };
        if (r.status === 401 || r.status === 403) return { ok: false, error: 'sin_sesion' };
        return { ok: false, error: 'servidor', detalle: j && j.message };
      }
      return j;
    };
    return {
      modo: 'servidor',
      sesion() { const s = ses(); return s ? { email: s.email } : null; },
      async pedirCodigo(email) {
        if (!emailOk(email)) return { ok: false, error: 'email' };
        const a = await rpc('cl_activo', {}); if (!a || !a.ok) return a || { ok: false, error: 'red' };
        const { r, j } = await pide('/auth/v1/otp', { email: String(email).trim().toLowerCase(), create_user: true, data: { tipo: 'ciclista' } });
        if (!r) return { ok: false, error: 'red' };
        if (r.status === 429) return { ok: false, error: 'espera' };
        if (!r.ok) return { ok: false, error: 'envio', detalle: j && (j.msg || j.message) };
        return { ok: true };
      },
      async verificar(email, codigo) {
        const { r, j } = await pide('/auth/v1/verify', { type: 'email', email: String(email).trim().toLowerCase(), token: String(codigo).replace(/\D/g, '') });
        if (!r) return { ok: false, error: 'red' };
        if (r.status === 429) return { ok: false, error: 'espera' };
        if (!r.ok || !j || !j.access_token) return { ok: false, error: 'codigo' };
        guardaSes(j); return { ok: true };
      },
      cuenta: () => rpc('cl_cuenta', {}, true),
      async guardar(datos) {
        const x = limpia(datos), e = valida(x, false); if (e) return { ok: false, error: e };
        return rpc('cl_guardar', { p_nombre: x.nombre, p_telefono: x.telefono, p_instagram: x.instagram, p_strava: x.strava, p_novedades: x.novedades, p_prestadores: x.prestadores, p_mayor_14: x.mayor_14, p_politica: POLITICA }, true);
      },
      // Une la llave del cashback de este móvil a la cuenta. Si la cuenta ya tenía otra, el móvil se queda con esa.
      async vincular() {
        const CB = g.GECashback; if (!CB) return { ok: false, error: 'ciclista' };
        let id = await CB.yo(), r = await rpc('cl_vincular', { p_secreto: id.s }, true);
        // La llave de este móvil es de otra persona (móvil compartido): este móvil estrena una llave para esta cuenta.
        if (r && r.error === 'otra_cuenta') { lsDel('ge_cb_id'); id = await CB.yo(); r = await rpc('cl_vincular', { p_secreto: id.s }, true); }
        if (r && r.ok && r.secreto && r.secreto !== id.s) await CB.adoptar(r.secreto);
        return r;
      },
      misDatos: () => rpc('cl_mis_datos', {}, true),
      // Al salir, los tokens se quedan en la cuenta: el móvil estrena una llave nueva (al volver a entrar recupera la de la cuenta).
      async salir() { const s = ses(); lsDel(SES_KEY); lsDel('ge_cb_id'); if (s) pide('/auth/v1/logout', {}, s.access_token); },
      async borrar() { const r = await rpc('cl_borrar', { p_confirmo: 'BORRAR' }, true); if (r && r.ok) lsDel(SES_KEY); return r; },
    };
  }

  const ERRORES = {
    red: 'No hay conexión. Inténtalo otra vez cuando tengas cobertura.',
    no_activado: 'Las cuentas aún no están activadas en el servidor.',
    servidor: 'El servidor ha dado un error. Inténtalo otra vez.',
    sin_sesion: 'Tu sesión ha caducado. Vuelve a entrar con tu email.',
    email: 'Revisa el email: parece que no está bien escrito.',
    codigo: 'El código no es correcto o ha caducado. Pide uno nuevo.',
    espera: 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.',
    envio: 'No hemos podido enviar el código. Inténtalo otra vez en un rato.',
    nombre: 'Escribe tu nombre.',
    telefono: 'Revisa el teléfono: solo números, espacios y el prefijo con +.',
    privacidad: 'Para crear la cuenta tienes que marcar la casilla de edad y privacidad.',
    otra_cuenta: 'La llave de cashback de este móvil es de otra cuenta. Tus tokens siguen en esa cuenta.',
    es_gestor: 'Esta cuenta también es de gestor o prestador: pide el borrado al equipo de Guiana.',
    confirmar: 'Falta confirmar el borrado.',
    ciclista: 'No se ha podido identificar este móvil.',
  };
  g.GECuenta = { local, servidor, POLITICA, emailOk, error: e => ERRORES[e] || ('Error: ' + e) };
})(typeof window !== 'undefined' ? window : globalThis);
