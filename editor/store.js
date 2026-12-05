// Capa de datos del panel. La misma interfaz funciona en dos modos:
//  - demo: guarda en localStorage de este navegador (para probar).
//  - supabase: base de datos compartida, con usuarios, roles e historial.
(function () {
  const CFG = window.GE_CONFIG || {};
  const KEYS = { destinos: 'id', trails: 'id', avisos: 'id', comercios: 'id', cotos: 'codigo', cacerias: 'id', perfiles: 'id' };
  const UUID_TABLES = ['avisos', 'comercios', 'cacerias'];
  const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || '');
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const codigo = () => Math.random().toString(36).slice(2, 10).toUpperCase().padEnd(8, '0');

  // ------------------------------------------------------------------ demo
  const DEMO_KEY = 'ge-editor-demo-v1';
  function demoStore() {
    let db = null;
    const save = () => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(db)); } catch (e) { console.warn('No se pudo guardar en el navegador', e); } };
    const log = (tabla, registro, destino_id, accion, antes, despues) => {
      db.historial.unshift({ id: Date.now() + Math.random(), tabla, registro, destino_id, accion, email: S.profile.email, fecha: new Date().toISOString(), antes, despues });
      db.historial = db.historial.slice(0, 500);
    };
    const S = {
      mode: 'demo', profile: null, destinosAsignados: [],
      async vincularUsuario() { return { ok: false, error: 'demo' }; },
      async init() {
        try { db = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null'); } catch (e) { db = null; }
        if (!db) { db = await fetch('semilla.json').then(r => r.json()); db.historial = []; db.perfiles = DEMO_USERS(); db.version = 2; save(); }
        db.historial = db.historial || []; db.perfiles = db.perfiles || DEMO_USERS(); db.perfil_destinos = db.perfil_destinos || DEMO_ASIG();
        // Actualiza demos guardadas antes de la versión 2: perfil de administración pública y fotos/vídeos de muestra
        if ((db.version || 1) < 2) {
          if (!db.perfiles.some(p => p.id === 'demo-inst')) { db.perfiles.push(DEMO_USERS().find(p => p.id === 'demo-inst')); db.perfil_destinos.push(...DEMO_ASIG().filter(a => a.perfil_id === 'demo-inst')); }
          try {
            const sem = await fetch('semilla.json').then(r => r.json());
            for (const t of sem.trails) { const x = (db.trails || []).find(y => y.id === t.id); if (x && t.fotos && t.fotos.length && !(x.fotos && x.fotos.length)) { x.fotos = t.fotos; if (!x.video_url) x.video_url = t.video_url; } }
          } catch (e) { }
          db.version = 2; save();
        }
        try { const u = JSON.parse(sessionStorage.getItem('ge-demo-user') || 'null'); if (u) this._setUser(u); } catch (e) { }
      },
      _setUser(id) {
        this.profile = db.perfiles.find(p => p.id === id) || null;
        this.destinosAsignados = this.profile ? db.perfil_destinos.filter(a => a.perfil_id === id).map(a => a.destino_id) : [];
      },
      async loginDemo(id) { this._setUser(id); try { sessionStorage.setItem('ge-demo-user', JSON.stringify(id)); } catch (e) { } },
      async logout() { this.profile = null; try { sessionStorage.removeItem('ge-demo-user'); } catch (e) { } },
      async list(tabla, filtro = {}) {
        let rows = (db[tabla] || []).slice();
        for (const [k, v] of Object.entries(filtro)) rows = rows.filter(r => r[k] === v);
        return JSON.parse(JSON.stringify(rows));
      },
      async save(tabla, row) {
        const k = KEYS[tabla]; db[tabla] = db[tabla] || [];
        if (!row[k]) row[k] = UUID_TABLES.includes(tabla) ? uuid() : row[k];
        if (tabla === 'comercios' && !row.codigo) row.codigo = codigo();
        row.actualizado = new Date().toISOString();
        const i = db[tabla].findIndex(r => r[k] === row[k]);
        const antes = i >= 0 ? db[tabla][i] : null;
        if (i >= 0) db[tabla][i] = Object.assign({}, db[tabla][i], row); else db[tabla].push(row);
        log(tabla, row[k], tabla === 'destinos' ? row.id : row.destino_id, i >= 0 ? 'UPDATE' : 'INSERT', antes, row);
        save(); return JSON.parse(JSON.stringify(i >= 0 ? db[tabla][i] : row));
      },
      async remove(tabla, id) {
        const k = KEYS[tabla]; const r = (db[tabla] || []).find(x => x[k] === id);
        db[tabla] = (db[tabla] || []).filter(x => x[k] !== id);
        if (tabla === 'trails') { db.avisos = db.avisos.filter(a => a.trail_id !== id); db.trail_cotos = db.trail_cotos.filter(a => a.trail_id !== id); }
        if (tabla === 'destinos') for (const t of ['trails', 'avisos', 'comercios', 'cacerias']) db[t] = db[t].filter(x => x.destino_id !== id);
        if (r) log(tabla, id, tabla === 'destinos' ? id : r.destino_id, 'DELETE', r, null);
        save();
      },
      async trailCotos(trailIds) { return db.trail_cotos.filter(x => trailIds.includes(x.trail_id)); },
      async setTrailCotos(trailId, lista) { db.trail_cotos = db.trail_cotos.filter(x => x.trail_id !== trailId).concat(lista.map(x => ({ trail_id: trailId, coto: x.coto, porcentaje: x.porcentaje }))); save(); },
      async historial(destino) { return db.historial.filter(h => !destino || h.destino_id === destino || h.destino_id == null).slice(0, 200); },
      async equipo() { return { perfiles: db.perfiles, asignaciones: db.perfil_destinos }; },
      async setRol(id, rol) { const p = db.perfiles.find(x => x.id === id); if (p) p.rol = rol; save(); },
      async asignar(perfil_id, destino_id, on) {
        db.perfil_destinos = db.perfil_destinos.filter(a => !(a.perfil_id === perfil_id && a.destino_id === destino_id));
        if (on) db.perfil_destinos.push({ perfil_id, destino_id }); save();
      },
      async subirArchivo(file) { return new Promise((ok, ko) => { if (file.size > 1.5e6) return ko(new Error('En modo demo solo caben archivos de menos de 1,5 MB')); const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(file); }); },
      async importar(datos) { for (const t of ['destinos', 'trails', 'avisos', 'comercios', 'cotos', 'cacerias', 'trail_cotos']) if (datos[t]) { const k = KEYS[t]; db[t] = db[t] || []; for (const r of datos[t]) { const i = k ? db[t].findIndex(x => x[k] === r[k]) : -1; if (i >= 0) db[t][i] = r; else db[t].push(r); } } save(); },
      async volcado() { const o = {}; for (const t of ['destinos', 'trails', 'avisos', 'comercios', 'cotos', 'trail_cotos', 'cacerias']) o[t] = db[t] || []; return JSON.parse(JSON.stringify(o)); },
      reiniciarDemo() { localStorage.removeItem(DEMO_KEY); sessionStorage.removeItem('ge-demo-user'); },
      async ia() { throw new Error('sin-servidor'); },
    };
    return S;
  }
  const DEMO_USERS = () => [
    { id: 'demo-admin', email: 'marcos@demo', nombre: 'Marcos (admin)', rol: 'admin', activo: true },
    { id: 'demo-coord', email: 'coordinacion.es@demo', nombre: 'Coordinadora España', rol: 'coordinador', activo: true },
    { id: 'demo-editor', email: 'guia.bierzo@demo', nombre: 'Guía local Gran Corta', rol: 'editor', activo: true },
    { id: 'demo-inst', email: 'turismo.territorio@demo', nombre: 'Técnico de turismo del territorio', rol: 'institucion', activo: true },
    { id: 'demo-pend', email: 'nuevo.guia@demo', nombre: 'Guía nuevo (pendiente)', rol: 'pendiente', activo: true },
  ];
  const DEMO_ASIG = () => [
    { perfil_id: 'demo-coord', destino_id: 'gran-corta' }, { perfil_id: 'demo-coord', destino_id: 'puerta-de-ancares' },
    { perfil_id: 'demo-editor', destino_id: 'gran-corta' },
    { perfil_id: 'demo-inst', destino_id: 'gran-corta' }, { perfil_id: 'demo-inst', destino_id: 'puerta-de-ancares' },
  ];

  // -------------------------------------------------------------- supabase
  function supaStore() {
    const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    const chk = ({ data, error }) => { if (error) throw new Error(traducirError(error.message)); return data; };
    const S = {
      mode: 'supabase', sb, profile: null, destinosAsignados: [],
      async init() { const { data } = await sb.auth.getSession(); if (data.session) await this._cargarPerfil(); },
      async _cargarPerfil() {
        const { data: u } = await sb.auth.getUser(); if (!u.user) { this.profile = null; return; }
        this.profile = chk(await sb.from('perfiles').select('*').eq('id', u.user.id).maybeSingle()) || { id: u.user.id, email: u.user.email, rol: 'pendiente' };
        this.destinosAsignados = (chk(await sb.from('perfil_destinos').select('destino_id').eq('perfil_id', u.user.id)) || []).map(x => x.destino_id);
      },
      async login(email, password) { chk(await sb.auth.signInWithPassword({ email, password })); await this._cargarPerfil(); },
      async registro(email, password, nombre) { chk(await sb.auth.signUp({ email, password, options: { data: { nombre }, emailRedirectTo: location.href.split('#')[0] } })); },
      async recuperar(email) { chk(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] })); },
      async nuevaClave(password) { chk(await sb.auth.updateUser({ password })); },
      async logout() { await sb.auth.signOut(); this.profile = null; },
      async list(tabla, filtro = {}) {
        let q = sb.from(tabla).select('*');
        for (const [k, v] of Object.entries(filtro)) q = q.eq(k, v);
        if (tabla === 'trails') q = q.order('orden').order('nombre');
        else if (tabla === 'cacerias') q = q.order('fecha');
        else if (tabla === 'destinos' || tabla === 'comercios') q = q.order('nombre');
        return chk(await q) || [];
      },
      async save(tabla, row) {
        const r = Object.assign({}, row); delete r.actualizado; delete r.actualizado_por;
        if (UUID_TABLES.includes(tabla) && r.id && !isUuid(r.id)) delete r.id;
        return chk(await sb.from(tabla).upsert(r).select().single());
      },
      async remove(tabla, id) { chk(await sb.from(tabla).delete().eq(KEYS[tabla], id)); },
      async trailCotos(trailIds) { if (!trailIds.length) return []; return chk(await sb.from('trail_cotos').select('*').in('trail_id', trailIds)) || []; },
      async setTrailCotos(trailId, lista) {
        chk(await sb.from('trail_cotos').delete().eq('trail_id', trailId));
        if (lista.length) chk(await sb.from('trail_cotos').insert(lista.map(x => ({ trail_id: trailId, coto: x.coto, porcentaje: x.porcentaje }))));
      },
      async historial(destino) {
        let q = sb.from('historial').select('*').order('fecha', { ascending: false }).limit(200);
        if (destino) q = q.eq('destino_id', destino);
        return chk(await q) || [];
      },
      async equipo() { return { perfiles: chk(await sb.from('perfiles').select('*').order('creado')) || [], asignaciones: chk(await sb.from('perfil_destinos').select('*')) || [] }; },
      async vincularUsuario(comercio, email) { return chk(await sb.rpc('vincular_usuario_comercio', { p_comercio: comercio, p_email: email })); },
      async setRol(id, rol) { chk(await sb.from('perfiles').update({ rol }).eq('id', id)); },
      async asignar(perfil_id, destino_id, on) {
        if (on) chk(await sb.from('perfil_destinos').upsert({ perfil_id, destino_id }));
        else chk(await sb.from('perfil_destinos').delete().eq('perfil_id', perfil_id).eq('destino_id', destino_id));
      },
      async subirArchivo(file, carpeta = 'audios') {
        const ruta = `${carpeta}/${Date.now()}-${file.name.replace(/[^\w.\-]+/g, '_')}`;
        chk(await sb.storage.from('medios').upload(ruta, file, { upsert: false }));
        return sb.storage.from('medios').getPublicUrl(ruta).data.publicUrl;
      },
      async importar(datos) {
        const orden = ['destinos', 'cotos', 'trails', 'trail_cotos', 'avisos', 'comercios', 'cacerias'];
        for (const t of orden) {
          if (!datos[t] || !datos[t].length) continue;
          const filas = datos[t].map(r => { const x = Object.assign({}, r); delete x.actualizado; delete x.actualizado_por; if (UUID_TABLES.includes(t) && !isUuid(x.id)) delete x.id; return x; });
          for (let i = 0; i < filas.length; i += 200) chk(await sb.from(t).upsert(filas.slice(i, i + 200), { defaultToNull: false }));
        }
      },
      async volcado() {
        const o = {};
        for (const t of ['destinos', 'trails', 'avisos', 'comercios', 'cotos', 'trail_cotos', 'cacerias']) o[t] = chk(await sb.from(t).select('*')) || [];
        return o;
      },
      async ia(body) {
        const { data, error } = await sb.functions.invoke('asistente', { body });
        if (error) throw new Error(error.message || 'El asistente no respondió');
        return data.texto;
      },
    };
    sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') window.dispatchEvent(new CustomEvent('ge-recuperar')); });
    return S;
  }

  function traducirError(m) {
    if (/Invalid login/i.test(m)) return 'Email o contraseña incorrectos';
    if (/row-level security|permission denied/i.test(m)) return 'No tienes permiso para cambiar esto. Pide acceso al coordinador.';
    if (/Email not confirmed/i.test(m)) return 'Confirma tu email: te hemos enviado un enlace';
    if (/duplicate key/i.test(m)) return 'Ya existe un elemento con ese identificador';
    return m;
  }

  window.GEStore = {
    crear() { return CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase && !this.pideDemo() ? supaStore() : demoStore(); },
    // editor/?demo fuerza el modo demo aunque haya base de datos configurada
    pideDemo() { return new URLSearchParams(location.search).has('demo'); },
    hayServidor() { return !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY); },
    uuid, isUuid,
  };
})();
