// Panel de editores de Guiana Explorer.
// Funciona entero sin IA. Claude es solo un ayudante opcional (botones ✨).
(function () {
  'use strict';
  const CFG = window.GE_CONFIG || {};
  const S = window.GEStore.crear();
  const G = window.GEGeo;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } } };

  // ---------------------------------------------------------------- catálogos
  const ESTADOS = { abierto: 'Abierto', precaucion: 'Precaución', cerrado: 'Cerrado' };
  const DIF = { verde: ['Verde', '#2E8B3D'], azul: ['Azul', '#1F6FD1'], rojo: ['Roja', '#D23B2E'], negro: ['Negra', '#1B1B1B'], acceso: ['Acceso / enlace', '#8C7B5A'] };
  const ACTIVIDADES = { mtb: 'MTB', gravel: 'Gravel', carretera: 'Bici de carretera', senderismo: 'Senderismo', trail: 'Trail running', moto: 'Moto', autocaravana: 'Autocaravana', '4x4': '4x4', coche: 'Coche' };
  const SENTIDOS = ['bajada', 'subida', 'solo subida', 'ambos sentidos', 'circular'];
  const AVT = { seg: ['Seguridad', '#D23B2E', '⛔'], pil: ['Pilotaje', '#E9922C', '⚠'], dir: ['Dirección', '#17714A', '➜'], ser: ['Servicio', '#1F6FD1', '☕'], his: ['Punto de interés', '#7A4FB5', '✦'] };
  const CAT = { comer: '☕ Comer y beber', dormir: '🛏 Alojamiento', taller: '🔧 Taller de bicis', tienda: '🛒 Tienda', alquiler: '🚲 Alquiler', guia: '🧭 Guías y actividades', otro: '• Otro' };
  const EST_COM = { contacto: 'En conversación', activo: 'Adherido', pausado: 'Pausado', baja: 'Baja' };
  const ROLES = { pendiente: 'Pendiente', editor: 'Editor local', coordinador: 'Coordinador', admin: 'Administrador', institucion: 'Administración pública (solo monitorización)' };
  const IDIOMAS = { en: 'Inglés', fr: 'Francés', de: 'Alemán', pt: 'Portugués', it: 'Italiano', ro: 'Rumano' };
  const idiomas = (CFG.IDIOMAS || Object.keys(IDIOMAS)).filter(k => IDIOMAS[k]);

  const st = { destinos: [], destino: store.get('ge-ed-destino', null), mapas: [], timers: [] };
  const rol = () => (S.profile && S.profile.rol) || 'pendiente';
  const esAdmin = () => rol() === 'admin';
  const esCoord = () => rol() === 'coordinador' || esAdmin();
  const esInst = () => rol() === 'institucion';
  // Fotos y vídeos: las rutas relativas son relativas a la raíz del sitio (la app), no a /editor/
  const videoHTML = (u, nombre) => {
    if (!u) return '';
    const yt = (u.match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/) || [])[1], vm = (u.match(/vimeo\.com\/(?:video\/)?(\d+)/) || [])[1];
    if (yt) return `<div class="video-prev"><iframe src="https://www.youtube-nocookie.com/embed/${yt}" title="Vídeo de ${esc(nombre)}" allowfullscreen loading="lazy"></iframe></div>`;
    if (vm) return `<div class="video-prev"><iframe src="https://player.vimeo.com/video/${vm}" title="Vídeo de ${esc(nombre)}" allowfullscreen loading="lazy"></iframe></div>`;
    if (/\.(mp4|webm|m4v)(\?|$)/i.test(u) || /^data:video/.test(u)) return `<div class="video-prev"><video src="${esc(urlMedio(u))}" controls playsinline preload="metadata"${/^assets\/muestras\//.test(u) ? ` poster="${esc(urlMedio(u.replace(/\.\w+$/, '-poster.jpg')))}"` : ''}></video></div>`;
    return '<p class="small muted">No se reconoce el enlace: usa YouTube, Vimeo o un archivo .mp4.</p>';
  };
  const urlMedio = u => !u ? '' : /^(https?:|data:|blob:|\/)/.test(u) ? u : '../' + u;
  const D = () => st.destinos.find(d => d.id === st.destino) || null;
  const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const fmtFecha = s => s ? new Date(s).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const fmtDia = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const hoy = () => new Date().toISOString().slice(0, 10);
  const num = v => v === '' || v == null ? null : Number(String(v).replace(',', '.'));

  // ------------------------------------------------------------------ avisos UI
  let toastT;
  function toast(msg, error) { const t = $('#toast'); t.textContent = msg; t.className = error ? 'error' : ''; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, error ? 6000 : 2800); }
  async function intentar(fn, ok) { try { const r = await fn(); if (ok) toast(ok); return r; } catch (e) { console.error(e); toast(e.message || 'Algo ha fallado', true); return undefined; } }

  function modal(titulo, cuerpo, botones = [{ t: 'Cerrar', cls: 'ol' }], sel = '#modal') {
    const dl = $(sel);
    dl.innerHTML = `<div class="md-h"><h2>${esc(titulo)}</h2></div><div class="md-b">${cuerpo}</div><div class="md-f">${botones.map((b, i) => `<button type="button" class="b ${b.cls || ''}" data-mb="${i}">${esc(b.t)}</button>`).join('')}</div>`;
    return new Promise(res => {
      dl.onclick = async e => {
        const b = e.target.closest('[data-mb]'); if (!b) return;
        const bt = botones[+b.dataset.mb];
        if (bt.fn) { const r = await bt.fn(dl); if (r === false || r === undefined) return; res(r); } else res(bt.v ?? null);
        dl.close();
      };
      dl.onclose = () => res(null);
      dl.showModal();
    });
  }
  const confirmar = (titulo, texto, si = 'Sí, borrar') => modal(titulo, `<p>${esc(texto)}</p>`, [{ t: 'Cancelar', cls: 'ol', v: false }, { t: si, cls: 'rojo', v: true }]);

  function descargar(nombre, contenido, tipo = 'application/json') {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([contenido], { type: tipo })); a.download = nombre; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function leerArchivos(accept, multiple = false) {
    return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = () => res(Array.from(i.files || [])); i.click(); });
  }

  // ------------------------------------------------------------------ mapas
  function limpiarMapas() { pararTimers(); st.mapas.forEach(m => { try { m.stop(); m.off(); m.remove(); } catch (e) { } }); st.mapas = []; }
  function pararTimers() { st.timers.forEach(clearInterval); st.timers = []; }
  function mapa(el, centro) {
    const m = L.map(el, { zoomControl: true, scrollWheelZoom: true });
    const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' });
    const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap, SRTM · © OpenTopoMap' });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' });
    osm.addTo(m); L.control.layers({ 'Mapa': osm, 'Topográfico': topo, 'Satélite': sat }, null, { position: 'topright' }).addTo(m);
    const c = centro || (D() && D().lat ? [D().lat, D().lng] : [42.6, -6.6]);
    m.setView(c, 13); st.mapas.push(m); setTimeout(() => { if (st.mapas.includes(m)) m.invalidateSize({ animate: false }); }, 60);
    return m;
  }
  const colorTrail = t => (DIF[t.dificultad] || [0, '#555'])[1];
  function pinAviso(a) { const [, c, i] = AVT[a.tipo] || AVT.his; return L.marker([a.lat, a.lng], { icon: L.divIcon({ className: '', html: `<div class="pin" style="background:${c}">${i}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }); }
  function pinComercio(c) { return L.marker([c.lat, c.lng], { icon: L.divIcon({ className: '', html: `<div class="pin" style="background:${c.estado === 'activo' ? '#17714A' : '#8C7B5A'}">${(CAT[c.categoria] || '•').split(' ')[0]}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }) }); }

  // ------------------------------------------------------------------ asistente IA (opcional)
  const PROMPTS = {
    mejorar: (x) => `Eres el guía local de ${x.destino}. Reescribe este texto para la app de rutas Guiana Explorer. Tono: cercano, claro y práctico, como un guía experto que acompaña al usuario. Nada de exageraciones publicitarias. Máximo ${x.max || 70} palabras, en español. Conserva todos los datos concretos.\n\nDatos de contexto:\n${x.contexto || '-'}\n\nTexto actual:\n${x.texto || '(vacío: escríbelo desde los datos de contexto)'}\n\nDevuelve solo el texto final, sin comillas ni explicaciones.`,
    aviso: (x) => `Eres el guía local de ${x.destino} y vas hablando al oído del usuario mientras recorre la ruta (audioguiado, no audioguía: solo información útil en el momento justo). Convierte esta nota en un aviso hablado de máximo 20 palabras, directo y natural, en español. Si es de seguridad, empieza por la acción.\n\nTipo de aviso: ${x.tipo || '-'}\nContexto: ${x.contexto || '-'}\nNota del editor: ${x.texto}\n\nDevuelve solo la frase que dirá la app.`,
    traducir: (x) => `Traduce al ${IDIOMAS[x.idioma] || x.idioma} este texto de una app de rutas outdoor (${x.destino}). Mantén el tono cercano y los nombres propios de lugares y senderos sin traducir. Usa la terminología habitual del ${x.actividad || 'MTB'} en ese idioma.\n\nTexto:\n${x.texto}\n\nDevuelve solo la traducción.`,
    comercio: (x) => `Redacta en español una ficha breve (máximo 45 palabras) para este negocio dentro de la app Guiana Explorer, pensada para ${x.actividad || 'ciclistas'} que visitan ${x.destino}. Destaca lo útil para ellos y la oferta si la hay. Sin exagerar.\n\nDatos:\n${x.contexto}\n\nDevuelve solo el texto.`,
  };
  async function ia(tarea, datos) {
    const x = Object.assign({ destino: D() ? D().nombre : 'el destino' }, datos);
    if (tarea !== 'mejorar' && tarea !== 'comercio' && !x.texto) { toast('Escribe primero un texto', true); return null; }
    if (CFG.ASISTENTE_IA && S.mode === 'supabase') {
      toast('Claude está escribiendo…');
      const r = await intentar(() => S.ia(Object.assign({ tarea }, x)));
      if (r) { toast('Texto propuesto por Claude. Revísalo antes de guardar.'); return r; }
      return null;
    }
    // Modo manual: el editor copia el encargo, lo pega en Claude y pega la respuesta.
    const prompt = PROMPTS[tarea](x);
    setTimeout(() => {
      const b = $('#ia-copiar'); if (b) b.onclick = async () => { try { await navigator.clipboard.writeText(prompt); toast('Encargo copiado'); } catch (e) { toast('Selecciona el texto y cópialo a mano', true); } window.open('https://claude.ai/new', '_blank', 'noopener'); };
    }, 30);
    return modal('Ayuda de Claude (opcional)', `
      <p class="small muted">El panel no necesita la IA para funcionar. Si quieres ayuda: copia este encargo, pégalo en Claude y pega aquí la respuesta.</p>
      <pre class="prompt">${esc(prompt)}</pre>
      <div class="row" style="margin:10px 0"><button type="button" class="b ia sm" id="ia-copiar">Copiar encargo y abrir Claude</button></div>
      <label class="fld">Respuesta de Claude<textarea id="ia-resp" rows="5" placeholder="Pega aquí el texto"></textarea></label>`,
      [{ t: 'Cancelar', cls: 'ol', v: null }, { t: 'Usar este texto', fn: dl => { const v = $('#ia-resp', dl).value.trim(); if (!v) { toast('Pega primero la respuesta', true); return false; } return v; } }], '#modal-ia');
  }
  function botonIA(tarea, campo, extra = '') { return `<button type="button" class="b ia sm" data-ia="${tarea}" data-campo="${campo}" ${extra} title="Ayuda opcional de Claude">✨ ${tarea === 'traducir' ? 'Traducir' : tarea === 'aviso' ? 'Convertir en aviso' : 'Redactar con Claude'}</button>`; }

  // ------------------------------------------------------------------ arranque
  async function iniciar() {
    await intentar(() => S.init());
    window.addEventListener('hashchange', pintar);
    window.addEventListener('ge-recuperar', pantallaNuevaClave);
    pintar();
  }

  async function cargarDestinos() {
    let ds = await intentar(() => S.list('destinos')) || [];
    if (!esAdmin()) ds = ds.filter(d => S.destinosAsignados.includes(d.id));
    st.destinos = ds.sort((a, b) => a.nombre.localeCompare(b.nombre));
    if (!st.destinos.some(d => d.id === st.destino)) st.destino = st.destinos[0] ? st.destinos[0].id : null;
    store.set('ge-ed-destino', st.destino);
  }

  // ------------------------------------------------------------------ login
  function pantallaLogin() {
    limpiarMapas();
    const demo = S.mode === 'demo';
    $('#app').innerHTML = `<div class="login"><div class="card">
      <div class="brand"><img src="../icon-192.png" alt=""><div>Guiana Explorer<small>Panel de editores</small></div></div>
      <a class="b ol volver-app arriba" href="../">← Volver a la app</a>
      ${demo ? `<p><span class="badge demo">Modo demo</span></p><p class="small muted">Los cambios se guardan solo en este navegador. Elige con qué perfil quieres entrar para ver qué puede hacer cada uno.</p>
        <div class="roles">
          <button type="button" data-demo="demo-admin"><b>Marcos · Administrador</b><span class="small muted">Ve todos los destinos, crea destinos y gestiona el equipo</span></button>
          <button type="button" data-demo="demo-coord"><b>Coordinadora España</b><span class="small muted">Gestiona sus destinos y asigna editores</span></button>
          <button type="button" data-demo="demo-editor"><b>Guía local de Gran Corta</b><span class="small muted">Edita solo su destino: trails, avisos, comercios y caza</span></button>
          <button type="button" data-demo="demo-inst"><b>Administración pública del territorio</b><span class="small muted">Solo ve la monitorización: flujos, aforo, zonas y cashback</span></button>
        </div>${window.GEStore.hayServidor() ? `<p class="small" style="margin-top:14px"><a href="./">Entrar con mi cuenta (datos reales)</a></p>` : ''}` : `
        <form class="form" id="f-login">
          <label class="fld">Email<input type="email" name="email" required autocomplete="username"></label>
          <label class="fld">Contraseña<input type="password" name="password" required autocomplete="current-password" minlength="6"></label>
          <label class="fld" id="l-nombre" hidden>Tu nombre<input name="nombre" autocomplete="name"></label>
          <button class="b" type="submit" id="b-entrar">Entrar</button>
          <div class="row small"><a href="#" id="a-registro">Crear cuenta de editor</a><span class="spacer"></span><a href="#" id="a-olvido">He olvidado mi contraseña</a></div>
        </form>
        <p class="small muted" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">¿Solo quieres enseñarlo? <a href="?demo">Ver la demo</a> con datos de ejemplo, sin cuenta.</p>`}
    </div></div>`;
    if (demo) { $$('[data-demo]').forEach(b => b.onclick = async () => { await S.loginDemo(b.dataset.demo); location.hash = b.dataset.demo === 'demo-inst' ? '#/monitor' : '#/resumen'; pintar(); }); return; }
    let registro = false; const f = $('#f-login');
    $('#a-registro').onclick = e => { e.preventDefault(); registro = !registro; $('#l-nombre').hidden = !registro; $('#b-entrar').textContent = registro ? 'Crear cuenta' : 'Entrar'; e.target.textContent = registro ? 'Ya tengo cuenta' : 'Crear cuenta de editor'; };
    $('#a-olvido').onclick = async e => { e.preventDefault(); const em = f.email.value.trim(); if (!em) return toast('Escribe tu email arriba', true); await intentar(() => S.recuperar(em), 'Te hemos enviado un email para cambiar la contraseña'); };
    f.onsubmit = async e => {
      e.preventDefault(); const em = f.email.value.trim(), pw = f.password.value;
      if (registro) { await intentar(() => S.registro(em, pw, f.nombre.value.trim()), 'Cuenta creada. Revisa tu email para confirmarla y avisa a tu coordinador.'); return; }
      const ok = await intentar(() => S.login(em, pw)); if (ok !== undefined) { location.hash = '#/resumen'; pintar(); }
    };
  }
  function pantallaNuevaClave() {
    modal('Nueva contraseña', `<label class="fld">Escribe tu nueva contraseña<input type="password" id="np" minlength="6" autocomplete="new-password"></label>`, [
      { t: 'Guardar', fn: async dl => { const v = $('#np', dl).value; if (v.length < 6) { toast('Mínimo 6 caracteres', true); return false; } await intentar(() => S.nuevaClave(v), 'Contraseña cambiada'); return true; } }]);
  }
  function pantallaPendiente() {
    $('#app').innerHTML = `<div class="login"><div class="card"><div class="brand"><img src="../icon-192.png" alt=""><div>Guiana Explorer<small>Panel de editores</small></div></div>
      <h2>Tu cuenta está pendiente</h2><p>Ya estás registrado como <b>${esc(S.profile.email)}</b>. Falta que un coordinador o el administrador te asigne un rol y un destino.</p>
      <div class="row"><button class="b ol" type="button" id="salir">Cerrar sesión</button><span class="spacer"></span><a class="b" href="../">← Volver a la app</a></div></div></div>`;
    $('#salir').onclick = async () => { await S.logout(); pintar(); };
  }

  // ------------------------------------------------------------------ esqueleto
  const MENU = [
    ['resumen', '◧', 'Resumen'], ['estado', '◉', 'Estado de hoy'], ['monitor', '📈', 'Monitorización', 'mon'], ['trails', '〰', 'Trails y rutas'], ['audioguiado', '🔊', 'Audioguiado'],
    ['comercios', '🏪', 'Comercios'], ['caza', '🦌', 'Caza'], ['liquidacion', '€', 'Liquidación cashback', 'coord'], '-', ['destinos', '📍', 'Destinos', 'coord'], ['equipo', '👥', 'Equipo', 'coord'],
    ['historial', '🕘', 'Historial'], ['datos', '⇅', 'Datos'], ['ayuda', '?', 'Ayuda'],
  ];
  function esqueleto(seccion) {
    const d = D();
    return `<div class="shell"><nav class="side" id="side" aria-label="Secciones">
      <div class="brand"><img src="../icon-192.png" alt=""><div>Guiana<small>Editores</small></div></div>
      ${MENU.filter(m => !esInst() || (m !== '-' && ['monitor', 'ayuda'].includes(m[0]))).map(m => m === '-' ? '<hr>' : (m[3] === 'coord' && !esCoord()) ? '' : `<a href="#/${m[0]}" class="${seccion === m[0] ? 'on' : ''}"><span class="ico" aria-hidden="true">${m[1]}</span>${m[2]}</a>`).join('')}
      <div class="who"><b>${esc(S.profile.nombre || S.profile.email)}</b>${esc(ROLES[rol()])}<br><button type="button" id="salir">Cerrar sesión</button><a class="volver-side" href="../">← Volver a la app</a></div>
    </nav><div class="main">
      <header class="top"><button type="button" class="b ol sm menu-btn" id="menu" aria-label="Abrir menú">☰</button>
        ${st.destinos.length ? `<label class="row"><span class="small muted">Destino</span><select id="sel-destino">${st.destinos.map(x => `<option value="${esc(x.id)}" ${x.id === st.destino ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select></label>` : ''}
        ${d ? `<span class="badge ${d.estado}">${ESTADOS[d.estado] || d.estado}</span>${d.publicado ? '' : '<span class="badge borrador">Sin publicar</span>'}` : ''}
        <span class="spacer"></span>${S.mode === 'demo' ? '<span class="badge demo" title="Los cambios solo se guardan en este navegador">Modo demo</span>' : ''}<a class="b ol sm" href="../" title="Volver a la app de Guiana Explorer">← App</a>
      </header><main class="content" id="vista"></main></div></div>`;
  }

  async function pintar() {
    limpiarMapas();
    if (!S.profile) return pantallaLogin();
    if (rol() === 'pendiente') return pantallaPendiente();
    await cargarDestinos();
    let [, seccion = 'resumen', p1] = (location.hash || '#/resumen').split('/');
    if (esInst() && !['monitor', 'ayuda'].includes(seccion)) { seccion = 'monitor'; p1 = undefined; }
    if (st.ultimaRuta !== location.hash) { window.scrollTo(0, 0); st.ultimaRuta = location.hash; }
    $('#app').innerHTML = esqueleto(seccion);
    $('#salir').onclick = async () => { await S.logout(); location.hash = ''; pintar(); };
    $('#menu').onclick = () => $('#side').classList.toggle('abierto');
    $('#side').addEventListener('click', e => { if (e.target.closest('a')) $('#side').classList.remove('abierto'); });
    const sd = $('#sel-destino'); if (sd) sd.onchange = () => { st.destino = sd.value; store.set('ge-ed-destino', st.destino); const s = (location.hash.split('/')[1] || 'resumen'); location.hash = '#/' + (['trail', 'comercio', 'destino'].includes(s) ? s + 's' : s); pintar(); };
    const v = $('#vista');
    const sinDestino = !D() && !['destinos', 'equipo', 'ayuda', 'datos', 'historial', 'liquidacion'].includes(seccion);
    if (sinDestino) { v.innerHTML = `<div class="card empty"><h2>No tienes destinos todavía</h2><p>${esAdmin() ? 'Crea el primero en <a href="#/destinos">Destinos</a> o carga los datos iniciales en <a href="#/datos">Datos</a>.' : 'Pide a tu coordinador que te asigne un destino.'}</p></div>`; return; }
    const VISTAS = { monitor: vMonitor, resumen: vResumen, estado: vEstado, trails: vTrails, trail: vTrail, audioguiado: vAudio, comercios: vComercios, comercio: vComercio, caza: vCaza, destinos: vDestinos, destino: vDestino, equipo: vEquipo, historial: vHistorial, datos: vDatos, ayuda: vAyuda, liquidacion: vLiquidacion };
    await (VISTAS[seccion] || vResumen)(v, p1 && decodeURIComponent(p1));
    v.addEventListener('click', manejarIA);
  }

  // Botones ✨ genéricos: rellenan el campo indicado con la respuesta
  async function manejarIA(e) {
    const b = e.target.closest('[data-ia]'); if (!b) return;
    const form = b.closest('form') || document;
    const campo = form.querySelector(`[name="${b.dataset.campo}"]`); if (!campo) return;
    const ctx = b.dataset.ctx ? (form.querySelector(`[name="${b.dataset.ctx}"]`) || {}).value : '';
    const fuente = b.dataset.fuente ? form.querySelector(`[name="${b.dataset.fuente}"]`).value : campo.value;
    const r = await ia(b.dataset.ia, { texto: fuente, idioma: b.dataset.idioma, tipo: b.dataset.tipo || (form.querySelector('[name=tipo]') || {}).value, contexto: contexto(form) + (ctx ? '\n' + ctx : ''), actividad: (form.querySelector('[name=actividad]') || {}).value });
    if (r) { campo.value = r; campo.dispatchEvent(new Event('input', { bubbles: true })); }
  }
  function contexto(form) {
    const f = n => (form.querySelector(`[name="${n}"]`) || {}).value;
    return ['nombre', 'dificultad', 'tipo', 'sentido', 'distancia_km', 'desnivel_negativo_m', 'desnivel_positivo_m', 'elementos', 'categoria', 'oferta', 'horario', 'direccion'].map(n => f(n) ? `${n}: ${f(n)}` : '').filter(Boolean).join('\n');
  }

  // ------------------------------------------------------------------ RESUMEN
  async function vMonitor(v, sub) {
    if (!window.GEMonitor || !window.L || !L.heatLayer) { v.innerHTML = '<div class="card empty">No se ha podido cargar el módulo de monitorización.</div>'; return; }
    await GEMonitor.vista(v, { S, st, D, mapa, toast, modal, intentar, esCoord, esAdmin, sub, repintar: pintar, pararTimers, timer: id => st.timers.push(id) });
  }

  async function vResumen(v) {
    const d = D();
    const [trails, avisos, comercios, cacerias, hist] = await Promise.all([S.list('trails', { destino_id: d.id }), S.list('avisos', { destino_id: d.id }), S.list('comercios', { destino_id: d.id }), S.list('cacerias', { destino_id: d.id }), S.historial(d.id)]);
    const prox = cacerias.filter(c => c.fecha >= hoy()).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const cerr = trails.filter(t => t.estado !== 'abierto');
    v.innerHTML = `<h1>${esc(d.nombre)}</h1>
      <div class="grid g4">
        <a class="card" href="#/trails" style="text-decoration:none;color:inherit"><div class="muted small">Trails publicados</div><div class="stat">${trails.filter(t => t.publicado).length}<span class="muted small"> / ${trails.length}</span></div><div class="small ${cerr.length ? '' : 'muted'}">${cerr.length ? cerr.length + ' cerrados o con precaución' : 'Todos abiertos'}</div></a>
        <a class="card" href="#/audioguiado" style="text-decoration:none;color:inherit"><div class="muted small">Avisos del audioguiado</div><div class="stat">${avisos.length}</div><div class="small muted">${Object.keys(AVT).map(k => `${AVT[k][2]} ${avisos.filter(a => a.tipo === k).length}`).join(' · ')}</div></a>
        <a class="card" href="#/comercios" style="text-decoration:none;color:inherit"><div class="muted small">Comercios adheridos</div><div class="stat">${comercios.filter(c => c.estado === 'activo').length}</div><div class="small muted">${comercios.filter(c => c.estado === 'contacto').length} en conversación</div></a>
        <a class="card" href="#/caza" style="text-decoration:none;color:inherit"><div class="muted small">Próximas cacerías</div><div class="stat">${prox.length}</div><div class="small muted">${prox[0] ? 'La siguiente: ' + fmtDia(prox[0].fecha) : 'Ninguna anunciada'}</div></a>
      </div>
      <div class="grid g2">
        <div class="card"><div class="row"><h2>Qué falta por hacer</h2></div>${pendientes(d, trails, avisos, comercios)}</div>
        <div class="card"><h2>Últimos cambios</h2>${hist.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${hist.slice(0, 8).map(h => `<tr><td class="small">${fmtFecha(h.fecha)}</td><td class="small">${esc(h.email || '')}</td><td class="small">${accionTxt(h)}</td></tr>`).join('')}</tbody></table></div><p class="small"><a href="#/historial">Ver todo el historial</a></p>` : '<p class="muted">Aún no hay cambios.</p>'}</div>
      </div>
      <div class="card"><h2>Mapa del destino</h2><div class="map" id="m-res"></div></div>`;
    const m = mapa($('#m-res')); const b = [];
    trails.forEach(t => { if (t.trazado && t.trazado.length) { const pl = L.polyline(t.trazado.map(q => [q[0], q[1]]), { color: colorTrail(t), weight: 4, opacity: t.estado === 'cerrado' ? .35 : 1, dashArray: t.publicado ? null : '6 6' }).bindTooltip(esc(t.nombre)).on('click', () => location.hash = '#/trail/' + encodeURIComponent(t.id)).addTo(m); b.push(pl.getBounds()); } });
    avisos.forEach(a => pinAviso(a).bindTooltip(esc(a.texto)).addTo(m));
    comercios.filter(c => c.lat).forEach(c => pinComercio(c).bindTooltip(esc(c.nombre)).addTo(m));
    if (b.length) m.fitBounds(b.reduce((x, y) => x.extend(y)), { padding: [20, 20], animate: false });
  }
  function pendientes(d, trails, avisos, comercios) {
    const l = [];
    const sinDesc = trails.filter(t => !t.descripcion); if (sinDesc.length) l.push(`${sinDesc.length} trails sin descripción`);
    const borr = trails.filter(t => !t.publicado); if (borr.length) l.push(`${borr.length} trails en borrador (no se ven en la app)`);
    const sinAv = trails.filter(t => t.publicado && !avisos.some(a => a.trail_id === t.id)); if (sinAv.length) l.push(`${sinAv.length} trails sin avisos propios del guía`);
    const sinTr = trails.filter(t => t.publicado && idiomas.length && !(t.traducciones && t.traducciones.en && t.traducciones.en.descripcion)); if (sinTr.length) l.push(`${sinTr.length} trails sin traducción al inglés`);
    if (!comercios.some(c => c.estado === 'activo')) l.push('Ningún comercio adherido todavía');
    if (!d.publicado) l.push('El destino no está publicado');
    return l.length ? `<ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="muted">Todo en orden.</p>';
  }
  function accionTxt(h) { const a = { INSERT: 'Creó', UPDATE: 'Cambió', DELETE: 'Borró' }[h.accion] || h.accion; const tn = { destinos: 'el destino', trails: 'el trail', avisos: 'un aviso', comercios: 'el comercio', cacerias: 'una cacería', cotos: 'el coto' }[h.tabla] || h.tabla; const nm = (h.despues || h.antes || {}).nombre || (h.despues || h.antes || {}).texto || (h.despues || h.antes || {}).fecha || h.registro; return `${a} ${tn} <b>${esc(String(nm).slice(0, 50))}</b>`; }

  // ------------------------------------------------------------------ ESTADO DE HOY
  const segEstado = (v, attrs = '') => `<div class="seg" role="group" ${attrs}>${Object.entries(ESTADOS).map(([k, l]) => `<button type="button" data-v="${k}" class="${v === k ? 'on' : ''}" aria-pressed="${v === k}">${l}</button>`).join('')}</div>`;
  async function vEstado(v) {
    const d = D();
    const [trails, cacerias] = await Promise.all([S.list('trails', { destino_id: d.id }), S.list('cacerias', { destino_id: d.id })]);
    const prox = cacerias.filter(c => c.fecha >= hoy()).sort((a, b) => a.fecha.localeCompare(b.fecha)).slice(0, 5);
    v.innerHTML = `<h1>Estado de hoy</h1><p class="muted">Lo que cambies aquí aparece en la app al momento.</p>
      <div class="card"><h2>${esc(d.nombre)}</h2><form class="form" id="f-dest">
        <div>${segEstado(d.estado, 'id="seg-dest"')}</div>
        <div class="grid g2"><label class="fld">Nota del estado<input name="nota" value="${esc(d.nota)}" placeholder="Ej.: suelo muy húmedo tras la lluvia"></label>
        <label class="fld">Aviso destacado en la app<input name="aviso" value="${esc(d.aviso)}" placeholder="Ej.: domingo cerrado por carrera"></label></div>
        <div><button class="b" type="submit">Guardar estado del destino</button></div></form></div>
      <div class="card"><div class="row"><h2>Trails</h2><span class="spacer"></span><span class="small muted">Se guarda solo al tocar</span></div>
        <div class="tbl-wrap"><table class="tbl apilada"><thead><tr><th>Trail</th><th>Estado</th><th>Nota para los usuarios</th></tr></thead><tbody>
        ${trails.map(t => `<tr data-id="${esc(t.id)}"><td><span class="dot" style="background:${colorTrail(t)}"></span> <a href="#/trail/${encodeURIComponent(t.id)}">${esc(t.nombre)}</a>${t.publicado ? '' : ' <span class="badge borrador">borrador</span>'}</td><td>${segEstado(t.estado)}</td><td><input class="nota-t" value="${esc(t.estado_nota)}" placeholder="Opcional" aria-label="Nota de ${esc(t.nombre)}"></td></tr>`).join('') || '<tr><td colspan="3" class="empty">Sin trails</td></tr>'}
        </tbody></table></div></div>
      <div class="card"><div class="row"><h2>Próximas cacerías</h2><span class="spacer"></span><a class="b ol sm" href="#/caza">Gestionar caza</a></div>
        ${prox.length ? prox.map(c => `<p>🦌 <b>${fmtDia(c.fecha)}</b> ${c.coto ? '· coto ' + esc(c.coto) : ''} ${c.notas ? '· ' + esc(c.notas) : ''}</p>`).join('') : '<p class="muted">No hay cacerías anunciadas.</p>'}</div>`;
    let estD = d.estado;
    $('#seg-dest').onclick = e => { const b = e.target.closest('button'); if (!b) return; estD = b.dataset.v; $$('#seg-dest button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); };
    $('#f-dest').onsubmit = async e => { e.preventDefault(); const f = e.target; await intentar(() => S.save('destinos', Object.assign({}, d, { estado: estD, nota: f.nota.value.trim(), aviso: f.aviso.value.trim() })), 'Estado del destino guardado'); pintar(); };
    $$('tr[data-id]').forEach(tr => {
      const t = trails.find(x => x.id === tr.dataset.id);
      $('.seg', tr).onclick = async e => { const b = e.target.closest('button'); if (!b) return; t.estado = b.dataset.v; $$('button', tr).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); await intentar(() => S.save('trails', t), `${t.nombre}: ${ESTADOS[t.estado]}`); };
      $('.nota-t', tr).onchange = async e => { t.estado_nota = e.target.value.trim(); await intentar(() => S.save('trails', t), 'Nota guardada'); };
    });
  }

  // ------------------------------------------------------------------ TRAILS
  async function vTrails(v) {
    const d = D();
    const trails = await S.list('trails', { destino_id: d.id });
    const filtro = store.get('ge-ed-ftr', '');
    v.innerHTML = `<div class="row"><h1>Trails y rutas</h1><span class="spacer"></span>
        <button class="b ol" type="button" id="imp">⤒ Importar GPX / KML</button><a class="b" href="#/trail/nuevo">＋ Nuevo trail</a></div>
      <div class="card"><div class="row" style="margin-bottom:10px"><input id="buscar" placeholder="Buscar por nombre o zona" value="${esc(filtro)}" style="max-width:320px" aria-label="Buscar"></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nombre</th><th class="hm">Zona</th><th>Dificultad</th><th class="hm">Distancia</th><th class="hm">Desnivel</th><th>Estado</th><th>App</th></tr></thead><tbody id="tb"></tbody></table></div></div>`;
    const pintarTabla = q => {
      const l = trails.filter(t => !q || (t.nombre + ' ' + (t.zona || '')).toLowerCase().includes(q.toLowerCase()));
      $('#tb').innerHTML = l.map(t => `<tr class="click" data-id="${esc(t.id)}"><td><b>${esc(t.nombre)}</b><div class="small muted">${esc(t.tipo || '')}</div></td><td class="hm">${esc(t.zona || '')}</td><td><span class="dot" style="background:${colorTrail(t)}"></span> ${esc((DIF[t.dificultad] || [t.dificultad || '-'])[0])}</td><td class="hm">${t.distancia_km != null ? t.distancia_km + ' km' : ''}</td><td class="hm small">${t.desnivel_positivo_m != null ? '↗ ' + t.desnivel_positivo_m + ' m ' : ''}${t.desnivel_negativo_m != null ? '↘ ' + t.desnivel_negativo_m + ' m' : ''}</td><td><span class="badge ${t.estado}">${ESTADOS[t.estado]}</span></td><td>${t.publicado ? '<span class="badge ok">Publicado</span>' : '<span class="badge borrador">Borrador</span>'}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">No hay trails. Importa un GPX o crea uno nuevo.</td></tr>';
    };
    pintarTabla(filtro);
    $('#buscar').oninput = e => { store.set('ge-ed-ftr', e.target.value); pintarTabla(e.target.value); };
    $('#tb').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/trail/' + encodeURIComponent(tr.dataset.id); };
    $('#imp').onclick = async () => {
      const files = await leerArchivos('.gpx,.kml,.geojson,.json', true); if (!files.length) return;
      let n = 0; const ids = new Set(trails.map(t => t.id));
      for (const f of files) {
        try {
          const tracks = G.leerArchivo(await f.text(), f.name);
          if (!tracks.length) { toast(`${f.name}: no tiene trazados`, true); continue; }
          for (const tk of tracks) {
            const pts = G.simplificar(tk.puntos); let id = slug(tk.nombre) || 'trail'; let k = 2; while (ids.has(id)) id = slug(tk.nombre) + '-' + k++; ids.add(id);
            await S.save('trails', Object.assign({ id, destino_id: d.id, nombre: tk.nombre || id, actividad: (d.actividades || ['mtb'])[0], dificultad: 'azul', trazado: pts, estado: 'abierto', publicado: false, elementos: [], traducciones: {}, orden: trails.length + n }, G.estadisticas(pts)));
            n++;
          }
        } catch (e) { toast(`${f.name}: ${e.message}`, true); }
      }
      if (n) { toast(`${n} trails importados como borrador. Revisa sus datos y publícalos.`); pintar(); }
    };
  }

  function traduccionesHTML(tr, campos) {
    tr = tr || {};
    return idiomas.map(l => `<details><summary><b>${IDIOMAS[l]}</b> ${campos.some(c => tr[l] && tr[l][c]) ? '<span class="badge ok">hecho</span>' : '<span class="badge borrador">pendiente</span>'}</summary><div class="form" style="margin:10px 0 14px">
      ${campos.map(c => `<label class="fld">${c[0].toUpperCase() + c.slice(1)} (${l})<textarea name="tr_${l}_${c}" rows="2">${esc(tr[l] && tr[l][c])}</textarea></label><div>${botonIA('traducir', `tr_${l}_${c}`, `data-idioma="${l}" data-fuente="${c}"`)}</div>`).join('')}
    </div></details>`).join('');
  }
  function leerTraducciones(f, campos, previo) {
    const tr = Object.assign({}, previo || {});
    idiomas.forEach(l => { campos.forEach(c => { const el = f.querySelector(`[name="tr_${l}_${c}"]`); if (!el) return; tr[l] = Object.assign({}, tr[l] || {}); if (el.value.trim()) tr[l][c] = el.value.trim(); else delete tr[l][c]; }); if (tr[l] && !Object.keys(tr[l]).length) delete tr[l]; });
    return tr;
  }

  async function vTrail(v, id) {
    const d = D(); const nuevo = id === 'nuevo';
    const [trails, cotos, avisosTodos] = await Promise.all([S.list('trails', { destino_id: d.id }), S.list('cotos'), S.list('avisos', { destino_id: d.id })]);
    let t = nuevo ? { id: '', destino_id: d.id, nombre: '', actividad: (d.actividades || ['mtb'])[0], dificultad: 'azul', trazado: [], estado: 'abierto', publicado: false, elementos: [], traducciones: {}, orden: trails.length } : trails.find(x => x.id === id);
    if (!t) { v.innerHTML = `<div class="card empty">No existe este trail en ${esc(d.nombre)}. <a href="#/trails">Volver</a></div>`; return; }
    let tc = nuevo ? [] : await S.trailCotos([t.id]);
    let avisos = avisosTodos.filter(a => a.trail_id === t.id);
    const sel = (name, opts, val) => `<select name="${name}">${Object.entries(opts).map(([k, l]) => `<option value="${esc(k)}" ${k === val ? 'selected' : ''}>${esc(Array.isArray(l) ? l[0] : l)}</option>`).join('')}</select>`;
    v.innerHTML = `<p class="small"><a href="#/trails">← Trails</a></p>
      <div class="row"><h1>${nuevo ? 'Nuevo trail' : esc(t.nombre)}</h1><span class="spacer"></span>${nuevo ? '' : `<span class="badge ${t.publicado ? 'ok' : 'borrador'}">${t.publicado ? 'Publicado' : 'Borrador'}</span>`}</div>
      <div class="editor-split"><form class="form card" id="f-trail" autocomplete="off">
        <div class="grid g2"><label class="fld">Nombre<input name="nombre" required value="${esc(t.nombre)}"></label>
          <label class="fld">Identificador<input name="id" value="${esc(t.id)}" ${nuevo ? '' : 'readonly'} pattern="[a-z0-9\\-]+" placeholder="se genera solo"><span class="h">No se puede cambiar después. Solo minúsculas y guiones.</span></label></div>
        <div class="grid g3"><label class="fld">Actividad${sel('actividad', ACTIVIDADES, t.actividad)}</label><label class="fld">Dificultad${sel('dificultad', DIF, t.dificultad)}</label><label class="fld">Zona<input name="zona" value="${esc(t.zona)}"></label></div>
        <div class="grid g2"><label class="fld">Tipo<input name="tipo" value="${esc(t.tipo)}" placeholder="Ej.: flow trail con saltos"></label><label class="fld">Sentido${sel('sentido', Object.fromEntries(SENTIDOS.map(s => [s, s])), t.sentido)}</label></div>
        <div class="grid g4"><label class="fld">Distancia (km)<input name="distancia_km" inputmode="decimal" value="${esc(t.distancia_km)}"></label><label class="fld">Desnivel + (m)<input name="desnivel_positivo_m" inputmode="numeric" value="${esc(t.desnivel_positivo_m)}"></label><label class="fld">Desnivel − (m)<input name="desnivel_negativo_m" inputmode="numeric" value="${esc(t.desnivel_negativo_m)}"></label><label class="fld">Tiempo medio<input name="tiempo_medio" value="${esc(t.tiempo_medio)}" placeholder="hh:mm:ss"></label></div>
        <div class="grid g2"><label class="fld">Elementos (separados por comas)<input name="elementos" value="${esc((t.elementos || []).join(', '))}" placeholder="peraltes, saltos, drops"></label><label class="fld">ITRS<input name="itrs" value="${esc(t.itrs)}"></label></div>
        <label class="fld">Descripción<textarea name="descripcion" rows="4">${esc(t.descripcion)}</textarea></label><div>${botonIA('mejorar', 'descripcion')}</div>
        <label class="fld">Aviso de seguridad permanente<textarea name="aviso" rows="2">${esc(t.aviso)}</textarea></label>
        <label class="fld">Cómo se llega / acceso<input name="acceso" value="${esc(t.acceso)}"></label>
        <label class="fld">Enlace Trailforks<input name="trailforks_url" type="url" value="${esc(t.trailforks_url)}"></label>
        <fieldset class="card" style="margin:0"><legend class="small muted">Fotos y vídeo</legend>
          <div id="fotos" class="fotos-ed"></div>
          <div class="row" style="margin-top:8px"><button type="button" class="b ol sm" id="foto-subir">⤒ Subir fotos</button><button type="button" class="b ol sm" id="foto-url">＋ Foto desde enlace</button></div>
          <label class="fld" style="margin-top:14px">Vídeo<input name="video_url" value="${esc(t.video_url)}" placeholder="Enlace de YouTube, Vimeo o archivo .mp4" inputmode="url"><span class="h">Lo verá el usuario en la pestaña «Vídeo» de la ficha del trail.</span></label>
          <div class="row" style="margin-top:8px"><button type="button" class="b ol sm" id="video-subir">⤒ Subir vídeo</button></div>
          <div id="video-prev" style="margin-top:10px"></div>
        </fieldset>
        <fieldset class="card" style="margin:0"><legend class="small muted">Estado actual</legend>${segEstado(t.estado, 'id="seg-t"')}<label class="fld" style="margin-top:10px">Nota del estado<input name="estado_nota" value="${esc(t.estado_nota)}"></label></fieldset>
        <details><summary><b>Traducciones</b> <span class="small muted">(la app usa el español si falta un idioma)</span></summary><div style="margin-top:10px">${traduccionesHTML(t.traducciones, ['nombre', 'descripcion', 'aviso'])}</div></details>
        <details ${tc.length ? 'open' : ''}><summary><b>Cotos de caza que atraviesa</b> (${tc.length})</summary><div id="tc" style="margin-top:10px"></div></details>
        <label class="chk"><input type="checkbox" name="publicado" ${t.publicado ? 'checked' : ''}> Publicado: visible en la app</label>
        <div class="row"><button class="b" type="submit">Guardar</button>${nuevo ? '' : `<button class="b ol" type="button" id="gpx">⤓ Descargar GPX</button><span class="spacer"></span><button class="b rojo" type="button" id="borrar">Borrar</button>`}</div>
      </form>
      <div class="pegado">
        <div class="card"><div class="row" style="margin-bottom:10px"><h2 style="margin:0">Trazado</h2><span class="spacer"></span><button class="b ol sm" type="button" id="cargar">⤒ ${t.trazado && t.trazado.length ? 'Sustituir' : 'Cargar'} GPX/KML</button></div>
          <div class="map" id="m-trail"></div><div class="perfil" id="perfil" style="margin-top:10px"></div></div>
        <div class="card" ${nuevo ? 'hidden' : ''}><div class="row"><h2 style="margin:0">Avisos del audioguiado</h2><span class="spacer"></span><button class="b ol sm" type="button" id="add-av">＋ Añadir aviso</button></div>
          <p class="small muted" id="av-ayuda">Son las frases que la app dirá al pasar por cada punto. Pulsa «Añadir aviso» y toca el trazado en el mapa.</p><div id="av-list"></div></div>
      </div></div>`;

    const f = $('#f-trail');
    if (nuevo) f.nombre.oninput = () => { if (!f.id.dataset.tocado) f.id.value = slug(f.nombre.value); };
    if (nuevo) f.id.oninput = () => { f.id.dataset.tocado = 1; };
    let estado = t.estado;
    $('#seg-t').onclick = e => { const b = e.target.closest('button'); if (!b) return; estado = b.dataset.v; $$('#seg-t button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); };

    // cotos
    const pintarTC = () => {
      $('#tc').innerHTML = tc.map((x, i) => { const c = cotos.find(k => k.codigo === x.coto) || {}; return `<div class="row" style="margin-bottom:6px"><span>🦌 <b>${esc(x.coto)}</b> ${esc(c.nombre || '')} <span class="muted small">${esc(c.municipio || '')}</span></span><span class="spacer"></span><input type="number" min="0" max="100" value="${x.porcentaje}" data-tci="${i}" style="width:80px" aria-label="Porcentaje"> %<button type="button" class="b rojo sm" data-tcd="${i}" aria-label="Quitar">✕</button></div>`; }).join('') +
        `<div class="row"><select id="tc-sel"><option value="">Añadir coto…</option>${cotos.filter(c => !tc.some(x => x.coto === c.codigo)).map(c => `<option value="${esc(c.codigo)}">${esc(c.codigo)} · ${esc(c.nombre || '')}</option>`).join('')}</select></div><p class="small muted">El % es la parte del trail dentro del coto. Los cotos se crean en <a href="#/caza">Caza</a>.</p>`;
      $('#tc-sel').onchange = e => { if (e.target.value) { tc.push({ coto: e.target.value, porcentaje: 100 }); pintarTC(); } };
    };
    pintarTC();
    $('#tc').addEventListener('input', e => { if (e.target.dataset.tci) tc[+e.target.dataset.tci].porcentaje = +e.target.value; });
    $('#tc').addEventListener('click', e => { const b = e.target.closest('[data-tcd]'); if (b) { tc.splice(+b.dataset.tcd, 1); pintarTC(); } });

    // fotos y vídeo
    let fotos = (t.fotos || []).map(x => Object.assign({}, x));
    const leerFotos = () => $$('#fotos [data-fi]').forEach(el => { const x = fotos[+el.dataset.fi]; x.pie = $('[data-k=pie]', el).value.trim(); x.credito = $('[data-k=credito]', el).value.trim(); });
    const pintarFotos = () => {
      $('#fotos').innerHTML = fotos.length ? fotos.map((x, i) => `<div class="foto-ed" data-fi="${i}"><div class="foto-img"><img src="${esc(urlMedio(x.url))}" alt="" loading="lazy">${x.muestra ? '<span class="badge demo">Muestra</span>' : ''}${i === 0 ? '<span class="badge">Portada</span>' : ''}</div>
        <input data-k="pie" value="${esc(x.pie)}" placeholder="Pie de foto" aria-label="Pie de la foto ${i + 1}"><input data-k="credito" value="${esc(x.credito)}" placeholder="Autor / créditos" aria-label="Créditos de la foto ${i + 1}">
        <div class="row"><button type="button" class="b ol sm" data-fm="-1" ${i ? '' : 'disabled'} aria-label="Mover a la izquierda">←</button><button type="button" class="b ol sm" data-fm="1" ${i < fotos.length - 1 ? '' : 'disabled'} aria-label="Mover a la derecha">→</button><span class="spacer"></span><button type="button" class="b rojo sm" data-fd aria-label="Quitar foto">Quitar</button></div></div>`).join('')
        : '<p class="small muted" style="margin:0">Sin fotos. La primera será la portada del trail en la app.</p>';
    };
    pintarFotos();
    $('#fotos').addEventListener('click', e => {
      const el = e.target.closest('[data-fi]'); if (!el || !e.target.closest('button')) return; const i = +el.dataset.fi; leerFotos();
      if (e.target.closest('[data-fd]')) fotos.splice(i, 1);
      const mv = e.target.closest('[data-fm]'); if (mv) { const j = i + +mv.dataset.fm; [fotos[i], fotos[j]] = [fotos[j], fotos[i]]; }
      pintarFotos();
    });
    $('#foto-subir').onclick = async () => {
      const files = await leerArchivos('image/*', true); if (!files.length) return; leerFotos();
      for (const fl of files) { const url = await intentar(() => S.subirArchivo(fl, 'fotos')); if (url) fotos.push({ url, pie: '', credito: '' }); }
      pintarFotos(); toast('Fotos añadidas. Pulsa Guardar.');
    };
    $('#foto-url').onclick = async () => {
      const r = await modal('Foto desde enlace', '<label class="fld">Enlace de la imagen<input id="f-url" type="url" placeholder="https://…"></label>', [{ t: 'Cancelar', cls: 'ol', v: null }, { t: 'Añadir', fn: async dl => $('#f-url', dl).value.trim() || false }]);
      if (r) { leerFotos(); fotos.push({ url: r, pie: '', credito: '' }); pintarFotos(); }
    };
    const pintarVideo = () => { $('#video-prev').innerHTML = videoHTML(f.video_url.value.trim(), t.nombre); };
    f.video_url.addEventListener('change', pintarVideo); pintarVideo();
    $('#video-subir').onclick = async () => {
      const [fl] = await leerArchivos('video/mp4,video/webm'); if (!fl) return;
      const url = await intentar(() => S.subirArchivo(fl, 'videos')); if (url) { f.video_url.value = url; pintarVideo(); toast('Vídeo subido. Pulsa Guardar.'); }
    };

    // mapa
    const m = mapa($('#m-trail')); let capa = L.layerGroup().addTo(m), capaAv = L.layerGroup().addTo(m);
    const pintarTrazado = (ajustar) => {
      capa.clearLayers();
      if (t.trazado && t.trazado.length) {
        const ll = t.trazado.map(q => [q[0], q[1]]);
        L.polyline(ll, { color: '#fff', weight: 8, opacity: .9 }).addTo(capa); L.polyline(ll, { color: colorTrail({ dificultad: f.dificultad.value }), weight: 5 }).addTo(capa);
        L.circleMarker(ll[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#17714A', fillOpacity: 1 }).bindTooltip('Inicio').addTo(capa);
        L.circleMarker(ll[ll.length - 1], { radius: 6, color: '#fff', weight: 2, fillColor: '#0E2E44', fillOpacity: 1 }).bindTooltip('Final').addTo(capa);
        if (ajustar) m.fitBounds(L.latLngBounds(ll), { padding: [24, 24], animate: false });
      }
      $('#perfil').innerHTML = t.trazado && t.trazado.length ? G.perfilSVG(t.trazado, avisos.map(a => ({ ll: [a.lat, a.lng], color: AVT[a.tipo][1] }))) : '<p class="muted small">Carga un archivo GPX, KML o GeoJSON con el trazado.</p>';
    };
    const pintarAvisos = () => {
      capaAv.clearLayers(); avisos.forEach(a => pinAviso(a).bindTooltip(esc(a.texto)).on('click', () => editarAviso(a)).addTo(capaAv));
      $('#av-list').innerHTML = avisos.length ? avisos.map(a => ({ a, km: t.trazado.length ? G.distanciaHasta(t.trazado, G.masCercano(t.trazado, [a.lat, a.lng]).i) : 0 })).sort((x, y) => x.km - y.km).map(({ a, km }) => `<div class="aviso-row"><div class="pin" style="background:${AVT[a.tipo][1]}">${AVT[a.tipo][2]}</div><div><div class="small muted">${AVT[a.tipo][0]} · a ${km < 1000 ? Math.round(km) + ' m' : (km / 1000).toFixed(2) + ' km'} del inicio${a.publicado ? '' : ' · borrador'}${a.audio_url ? ' · 🎧 audio propio' : ''}</div>${esc(a.texto)}</div><button type="button" class="b ol sm" data-av="${a.id}">Editar</button></div>`).join('') : '<p class="muted">Todavía no hay avisos del guía en este trail.</p>';
      if (!nuevo) $('#perfil').innerHTML = t.trazado.length ? G.perfilSVG(t.trazado, avisos.map(a => ({ ll: [a.lat, a.lng], color: AVT[a.tipo][1] }))) : $('#perfil').innerHTML;
    };
    pintarTrazado(true); pintarAvisos();
    f.dificultad.onchange = () => pintarTrazado(false);

    const editarAviso = async (a) => { const r = await modalAviso(a, t); if (r === 'borrado') avisos = avisos.filter(x => x.id !== a.id); else if (r) { const i = avisos.findIndex(x => x.id === r.id); if (i >= 0) avisos[i] = r; else avisos.push(r); } pintarAvisos(); };
    $('#av-list').onclick = e => { const b = e.target.closest('[data-av]'); if (b) editarAviso(avisos.find(a => a.id === b.dataset.av)); };
    let modoAdd = false;
    $('#add-av').onclick = () => { if (!t.trazado.length) return toast('Primero carga el trazado', true); modoAdd = !modoAdd; $('#add-av').textContent = modoAdd ? 'Cancelar' : '＋ Añadir aviso'; $('#av-ayuda').innerHTML = modoAdd ? '<b>Toca el mapa sobre el trazado</b> donde la app debe hablar.' : 'Son las frases que la app dirá al pasar por cada punto. Pulsa «Añadir aviso» y toca el trazado en el mapa.'; $('#m-trail').style.cursor = modoAdd ? 'crosshair' : ''; if (modoAdd) $('#m-trail').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    m.on('click', ev => {
      if (!modoAdd) return;
      const { i, dist } = G.masCercano(t.trazado, [ev.latlng.lat, ev.latlng.lng]);
      if (dist > 80) return toast('Toca más cerca del trazado', true);
      modoAdd = false; $('#add-av').click(); $('#add-av').textContent = '＋ Añadir aviso'; modoAdd = false; $('#m-trail').style.cursor = '';
      editarAviso({ destino_id: d.id, trail_id: t.id, tipo: 'dir', lat: t.trazado[i][0], lng: t.trazado[i][1], radio_m: 40, texto: '', publicado: true, traducciones: {} });
    });

    $('#cargar').onclick = async () => {
      const [file] = await leerArchivos('.gpx,.kml,.geojson,.json'); if (!file) return;
      try {
        const tracks = G.leerArchivo(await file.text(), file.name); if (!tracks.length) throw new Error('No hay trazados en el archivo');
        const tk = tracks.length === 1 ? tracks[0] : { nombre: tracks[0].nombre, puntos: tracks.flatMap(x => x.puntos) };
        t.trazado = G.simplificar(tk.puntos); const s = G.estadisticas(t.trazado);
        f.distancia_km.value = s.distancia_km; if (s.desnivel_positivo_m != null) { f.desnivel_positivo_m.value = s.desnivel_positivo_m; f.desnivel_negativo_m.value = s.desnivel_negativo_m; }
        if (s.sentido && !t.sentido) f.sentido.value = s.sentido;
        if (!f.nombre.value && tk.nombre) { f.nombre.value = tk.nombre; f.nombre.dispatchEvent(new Event('input')); }
        pintarTrazado(true); toast(`Trazado cargado: ${t.trazado.length} puntos, ${s.distancia_km} km. Pulsa Guardar.`);
      } catch (e) { toast(e.message, true); }
    };
    if (!nuevo) {
      $('#gpx').onclick = () => descargar(t.id + '.gpx', G.aGPX(t), 'application/gpx+xml');
      $('#borrar').onclick = async () => { if (await confirmar('Borrar trail', `Se borrará «${t.nombre}» y sus ${avisos.length} avisos. No se puede deshacer.`)) { await intentar(() => S.remove('trails', t.id), 'Trail borrado'); location.hash = '#/trails'; } };
    }
    f.onsubmit = async e => {
      e.preventDefault();
      const idv = (f.id.value.trim() || slug(f.nombre.value));
      if (!/^[a-z0-9-]+$/.test(idv)) return toast('El identificador solo admite minúsculas, números y guiones', true);
      if (nuevo && trails.some(x => x.id === idv)) return toast('Ya hay un trail con ese identificador', true);
      if (f.publicado.checked && !t.trazado.length) return toast('No se puede publicar un trail sin trazado', true);
      const row = Object.assign({}, t, {
        id: idv, nombre: f.nombre.value.trim(), actividad: f.actividad.value, dificultad: f.dificultad.value, zona: f.zona.value.trim(), tipo: f.tipo.value.trim(), sentido: f.sentido.value,
        distancia_km: num(f.distancia_km.value), desnivel_positivo_m: num(f.desnivel_positivo_m.value), desnivel_negativo_m: num(f.desnivel_negativo_m.value), tiempo_medio: f.tiempo_medio.value.trim(),
        elementos: f.elementos.value.split(',').map(s => s.trim()).filter(Boolean), itrs: f.itrs.value.trim(), descripcion: f.descripcion.value.trim(), aviso: f.aviso.value.trim(), acceso: f.acceso.value.trim(),
        trailforks_url: f.trailforks_url.value.trim(), video_url: f.video_url.value.trim(), fotos: (leerFotos(), fotos), estado, estado_nota: f.estado_nota.value.trim(), publicado: f.publicado.checked,
        traducciones: leerTraducciones(f, ['nombre', 'descripcion', 'aviso'], t.traducciones),
      });
      const ok = await intentar(async () => { await S.save('trails', row); await S.setTrailCotos(row.id, tc); return true; }, 'Trail guardado');
      if (ok) { if (nuevo) location.hash = '#/trail/' + encodeURIComponent(row.id); else { t = row; pintar(); } }
    };
  }

  async function modalAviso(a, trail) {
    const nuevo = !a.id;
    const r = await modal(nuevo ? 'Nuevo aviso del guía' : 'Editar aviso', `<form class="form" id="f-av">
      <label class="fld">Tipo<select name="tipo">${Object.entries(AVT).map(([k, x]) => `<option value="${k}" ${a.tipo === k ? 'selected' : ''}>${x[2]} ${x[0]}</option>`).join('')}</select></label>
      <label class="fld">Lo que dirá la app<textarea name="texto" rows="3" maxlength="400" placeholder="Ej.: En 100 metros, salto grande. Si no lo conoces, usa la línea de la izquierda.">${esc(a.texto)}</textarea><span class="h">Frases cortas, como un guía que va contigo. La app lo convierte en voz.</span></label>
      <div>${botonIA('aviso', 'texto')}</div>
      <div class="grid g2"><label class="fld">Radio de activación (m)<input name="radio_m" type="number" min="10" max="500" value="${a.radio_m || 40}"></label>
      <label class="fld">Audio grabado (opcional)<input name="audio" type="file" accept="audio/*"><span class="h">${a.audio_url ? '<a href="' + esc(a.audio_url) + '" target="_blank" rel="noopener">Escuchar el actual</a>' : 'Si no hay audio, la app usa voz sintética'}</span></label></div>
      <details><summary><b>Traducciones</b></summary><div style="margin-top:10px">${traduccionesHTML(a.traducciones, ['texto'])}</div></details>
      <label class="chk"><input type="checkbox" name="publicado" ${a.publicado !== false ? 'checked' : ''}> Activo en la app</label>
      <p class="small muted">Punto: ${a.lat.toFixed(5)}, ${a.lng.toFixed(5)}${trail ? ' · trail ' + esc(trail.nombre) : ' · aviso general del destino'}</p></form>`,
      [...(nuevo ? [] : [{ t: 'Borrar', cls: 'rojo', fn: async () => { await intentar(() => S.remove('avisos', a.id), 'Aviso borrado'); return 'borrado'; } }]), { t: 'Cancelar', cls: 'ol', v: null },
      { t: 'Guardar', fn: async dl => {
        const f = $('#f-av', dl); if (!f.texto.value.trim()) { toast('Escribe lo que dirá la app', true); return false; }
        let audio_url = a.audio_url || null;
        if (f.audio.files[0]) { audio_url = await intentar(() => S.subirArchivo(f.audio.files[0], 'audios')); if (!audio_url) return false; }
        return intentar(() => S.save('avisos', Object.assign({}, a, { tipo: f.tipo.value, texto: f.texto.value.trim(), radio_m: +f.radio_m.value || 40, audio_url, publicado: f.publicado.checked, traducciones: leerTraducciones(f, ['texto'], a.traducciones) })), 'Aviso guardado');
      } }]);
    return r;
  }
  // el modal vive fuera de #vista: sus botones ✨ necesitan su propio manejador
  $('#modal').addEventListener('click', manejarIA);

  // ------------------------------------------------------------------ AUDIOGUIADO (vista de destino)
  async function vAudio(v) {
    const d = D();
    const [trails, avisos] = await Promise.all([S.list('trails', { destino_id: d.id }), S.list('avisos', { destino_id: d.id })]);
    const fil = store.get('ge-ed-fav', Object.keys(AVT));
    v.innerHTML = `<div class="row"><h1>Audioguiado</h1><span class="spacer"></span><button class="b" type="button" id="add">＋ Añadir aviso</button></div>
      <p class="muted">Cada aviso es una frase que la app dice al pasar por ese punto. Si tocas cerca de un trail, el aviso queda unido a ese trail. Si no, es un aviso general del destino (por ejemplo, una fuente o un mirador).</p>
      <div class="card"><div class="row" style="margin-bottom:10px">${Object.entries(AVT).map(([k, x]) => `<label class="chk"><input type="checkbox" data-f="${k}" ${fil.includes(k) ? 'checked' : ''}><span class="dot" style="background:${x[1]}"></span>${x[0]}</label>`).join('')}</div><div class="map alto" id="m-av"></div></div>
      <div class="card"><h2>Lista de avisos</h2><div id="lista"></div></div>`;
    const m = mapa($('#m-av')); const b = []; const capa = L.layerGroup().addTo(m);
    trails.forEach(t => { if (t.trazado && t.trazado.length) { const pl = L.polyline(t.trazado.map(q => [q[0], q[1]]), { color: colorTrail(t), weight: 4, opacity: .8 }).bindTooltip(esc(t.nombre)).addTo(m); b.push(pl.getBounds()); } });
    if (b.length) m.fitBounds(b.reduce((x, y) => x.extend(y)), { padding: [20, 20], animate: false });
    const pintarAv = () => {
      const f = $$('[data-f]').filter(x => x.checked).map(x => x.dataset.f); store.set('ge-ed-fav', f);
      capa.clearLayers(); const l = avisos.filter(a => f.includes(a.tipo));
      l.forEach(a => pinAviso(a).bindTooltip(esc(a.texto)).on('click', () => editar(a)).addTo(capa));
      $('#lista').innerHTML = l.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tipo</th><th>Texto</th><th class="hm">Trail</th><th></th></tr></thead><tbody>${l.map(a => `<tr class="click" data-id="${a.id}"><td><span class="pin" style="background:${AVT[a.tipo][1]};display:inline-flex">${AVT[a.tipo][2]}</span></td><td>${esc(a.texto)}${a.publicado ? '' : ' <span class="badge borrador">inactivo</span>'}</td><td class="hm small">${esc((trails.find(t => t.id === a.trail_id) || {}).nombre || 'General del destino')}</td><td>${a.audio_url ? '🎧' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No hay avisos con estos filtros.</p>';
    };
    const editar = async a => { const r = await modalAviso(a, trails.find(t => t.id === a.trail_id)); if (r === 'borrado') avisos.splice(avisos.findIndex(x => x.id === a.id), 1); else if (r) { const i = avisos.findIndex(x => x.id === r.id); if (i >= 0) avisos[i] = r; else avisos.push(r); } pintarAv(); };
    pintarAv();
    $$('[data-f]').forEach(x => x.onchange = pintarAv);
    $('#lista').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) editar(avisos.find(a => a.id === tr.dataset.id)); };
    let modo = false;
    $('#add').onclick = () => { modo = !modo; $('#add').textContent = modo ? 'Cancelar' : '＋ Añadir aviso'; $('#m-av').style.cursor = modo ? 'crosshair' : ''; if (modo) toast('Toca el mapa donde debe hablar la app'); };
    m.on('click', ev => {
      if (!modo) return; modo = false; $('#add').textContent = '＋ Añadir aviso'; $('#m-av').style.cursor = '';
      let ll = [ev.latlng.lat, ev.latlng.lng], trail = null, best = 60;
      trails.forEach(t => { if (!t.trazado || !t.trazado.length) return; const c = G.masCercano(t.trazado, ll); if (c.dist < best) { best = c.dist; trail = t; ll = [t.trazado[c.i][0], t.trazado[c.i][1]]; } });
      editar({ destino_id: d.id, trail_id: trail ? trail.id : null, tipo: trail ? 'dir' : 'his', lat: ll[0], lng: ll[1], radio_m: 40, texto: '', publicado: true, traducciones: {} });
    });
  }

  // ------------------------------------------------------------------ COMERCIOS
  async function vComercios(v) {
    const d = D();
    const cs = await S.list('comercios', { destino_id: d.id });
    v.innerHTML = `<div class="row"><h1>Comercios</h1><span class="spacer"></span><button class="b ol" type="button" id="osm">🔎 Buscar negocios cercanos</button><a class="b" href="#/comercio/nuevo">＋ Nuevo comercio</a></div>
      <p class="muted">Negocios adheridos con oferta para los usuarios. Los que están «en conversación» no se ven en la app.</p>
      <div class="grid g4">${Object.entries(EST_COM).map(([k, l]) => `<div class="card"><div class="small muted">${l}</div><div class="stat">${cs.filter(c => c.estado === k).length}</div></div>`).join('')}</div>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nombre</th><th>Categoría</th><th class="hm">Oferta</th><th>Estado</th><th class="hm">App</th></tr></thead><tbody>
      ${cs.map(c => `<tr class="click" data-id="${c.id}"><td><b>${esc(c.nombre)}</b><div class="small muted">${esc(c.direccion || c.telefono || '')}</div></td><td>${esc(CAT[c.categoria] || c.categoria)}</td><td class="hm">${esc(c.oferta || '')}</td><td><span class="badge ${c.estado}">${EST_COM[c.estado]}</span></td><td class="hm">${c.publicado && c.estado === 'activo' ? '<span class="badge ok">Visible</span>' : '<span class="badge borrador">Oculto</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Aún no hay comercios. Usa «Buscar negocios cercanos» para empezar con los de OpenStreetMap.</td></tr>'}
      </tbody></table></div></div>`;
    $('tbody').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/comercio/' + tr.dataset.id; };
    $('#osm').onclick = () => buscarOSM(d, cs);
  }
  async function buscarOSM(d, existentes) {
    if (!d.lat) return toast('El destino no tiene ubicación. Añádela en Destinos.', true);
    toast('Buscando en OpenStreetMap…');
    const q = `[out:json][timeout:25];(nwr[amenity~"^(bar|cafe|restaurant|pub|fast_food|fuel|bicycle_rental)$"](around:8000,${d.lat},${d.lng});nwr[shop~"^(supermarket|convenience|bakery|bicycle|sports|outdoor)$"](around:8000,${d.lat},${d.lng});nwr[tourism~"^(hotel|guest_house|hostel|apartment|camp_site|chalet|motel)$"](around:8000,${d.lat},${d.lng}););out center tags 300;`;
    let els;
    try { els = (await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q) }).then(r => { if (!r.ok) throw new Error('OpenStreetMap no responde. Prueba en unos minutos.'); return r.json(); })).elements; } catch (e) { return toast(e.message, true); }
    const cat = t => t.tourism ? 'dormir' : t.shop === 'bicycle' ? 'taller' : t.amenity === 'bicycle_rental' ? 'alquiler' : t.shop ? 'tienda' : t.amenity === 'fuel' ? 'tienda' : 'comer';
    const nombres = new Set(existentes.map(c => c.nombre.toLowerCase()));
    const cand = els.filter(e => e.tags && e.tags.name && !nombres.has(e.tags.name.toLowerCase())).map(e => { const t = e.tags; return { nombre: t.name, categoria: cat(t), lat: e.lat ?? e.center.lat, lng: e.lon ?? e.center.lon, telefono: t.phone || t['contact:phone'] || '', web: t.website || t['contact:website'] || '', horario: t.opening_hours || '', direccion: [t['addr:street'], t['addr:housenumber'], t['addr:city']].filter(Boolean).join(' ') }; })
      .map(c => Object.assign(c, { dist: G.hav([d.lat, d.lng], [c.lat, c.lng]) })).sort((a, b) => a.dist - b.dist);
    if (!cand.length) return toast('No hay negocios nuevos en OpenStreetMap en 8 km');
    const r = await modal(`${cand.length} negocios encontrados`, `<p class="small muted">Marca los que quieras añadir como «en conversación». No se verán en la app hasta que los adhieras y publiques.</p>
      <div class="row" style="margin-bottom:8px"><label class="chk"><input type="checkbox" id="osm-all"> Seleccionar todos</label></div>
      ${cand.map((c, i) => `<label class="chk" style="padding:6px 0;border-bottom:1px solid var(--line)"><input type="checkbox" data-i="${i}"><span>${esc(CAT[c.categoria])} · <b>${esc(c.nombre)}</b> <span class="small muted">${(c.dist / 1000).toFixed(1)} km${c.telefono ? ' · ' + esc(c.telefono) : ''}</span></span></label>`).join('')}`,
      [{ t: 'Cancelar', cls: 'ol', v: null }, { t: 'Añadir seleccionados', fn: dl => $$('[data-i]', dl).filter(x => x.checked).map(x => cand[+x.dataset.i]) }]);
    setTimeout(() => { }, 0);
    if (!r || !r.length) return;
    for (const c of r) { delete c.dist; await S.save('comercios', Object.assign(c, { destino_id: d.id, estado: 'contacto', publicado: false, traducciones: {} })); }
    toast(`${r.length} comercios añadidos para contactar`); pintar();
  }
  document.addEventListener('change', e => { if (e.target.id === 'osm-all') $$('#modal [data-i]').forEach(x => { x.checked = e.target.checked; }); });

  async function vComercio(v, id) {
    const d = D(); const nuevo = id === 'nuevo';
    const cs = nuevo ? [] : await S.list('comercios', { destino_id: d.id });
    const c = nuevo ? { destino_id: d.id, nombre: '', categoria: 'comer', estado: 'contacto', publicado: false, traducciones: {} } : cs.find(x => x.id === id);
    if (!c) { v.innerHTML = `<div class="card empty">Comercio no encontrado. <a href="#/comercios">Volver</a></div>`; return; }
    // Reparto del cashback: columnas que crea supabase/cashback.sql (en demo siempre). Sin ellas no se envían al guardar.
    const conReparto = S.mode === 'demo' || 'pct_senderos' in c || (nuevo && cs.some(x => 'pct_senderos' in x));
    if (conReparto) { if (c.pct_senderos == null) c.pct_senderos = 1; if (c.pct_plataforma == null) c.pct_plataforma = 1; }
    v.innerHTML = `<p class="small"><a href="#/comercios">← Comercios</a></p><h1>${nuevo ? 'Nuevo comercio' : esc(c.nombre)}</h1>
      <div class="editor-split"><form class="form card" id="f-com" autocomplete="off">
        <div class="grid g2"><label class="fld">Nombre<input name="nombre" required value="${esc(c.nombre)}"></label><label class="fld">Categoría<select name="categoria">${Object.entries(CAT).map(([k, l]) => `<option value="${k}" ${c.categoria === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
        <div class="grid g2"><label class="fld">Estado<select name="estado">${Object.entries(EST_COM).map(([k, l]) => `<option value="${k}" ${c.estado === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="fld">Horario<input name="horario" value="${esc(c.horario)}" placeholder="Ej.: Mo-Su 09:00-22:00"></label></div>
        <label class="fld">Oferta para usuarios de la app<input name="oferta" value="${esc(c.oferta)}" placeholder="Ej.: 10 % en el menú del día"></label>
        <div class="grid g3"><label class="fld">Descuento al ciclista (%)<input name="descuento_pct" inputmode="decimal" value="${esc(c.descuento_pct)}"><span class="h">El prestador puede cambiarlo en cada venta</span></label><label class="fld">A senderos (%)<input name="pct_senderos" inputmode="decimal" value="${esc(conReparto ? c.pct_senderos : '')}" ${conReparto ? '' : 'disabled placeholder="Activa el cashback"'}><span class="h">Factura mensual</span></label><label class="fld">A la plataforma (%)<input name="pct_plataforma" inputmode="decimal" value="${esc(conReparto ? c.pct_plataforma : '')}" ${conReparto ? '' : 'disabled placeholder="Activa el cashback"'}><span class="h">No se muestra en la app</span></label></div>
        <label class="fld">Descripción en la app<textarea name="descripcion" rows="3">${esc((c.traducciones && c.traducciones.es && c.traducciones.es.descripcion) || '')}</textarea></label><div>${botonIA('comercio', 'descripcion')}</div>
        <div class="grid g2"><label class="fld">Dirección<input name="direccion" value="${esc(c.direccion)}"></label><label class="fld">Teléfono<input name="telefono" type="tel" value="${esc(c.telefono)}"></label></div>
        <div class="grid g2"><label class="fld">Email<input name="email" type="email" value="${esc(c.email)}"></label><label class="fld">Web<input name="web" type="url" value="${esc(c.web)}"></label></div>
        <label class="fld">Notas internas<textarea name="notas_internas" rows="2" placeholder="Solo para el equipo: con quién hablaste, condiciones…">${esc(c.notas_internas)}</textarea></label>
        <label class="chk"><input type="checkbox" name="publicado" ${c.publicado ? 'checked' : ''}> Publicado (se ve en la app si además está «Adherido»)</label>
        <div class="row"><button class="b" type="submit">Guardar</button>${nuevo ? '' : '<span class="spacer"></span><button class="b rojo" type="button" id="borrar">Borrar</button>'}</div>
      </form>
      <div class="pegado"><div class="card"><h2>Ubicación</h2><p class="small muted">Toca el mapa para situar el comercio.</p><div class="map" id="m-com"></div></div>
        ${nuevo ? '' : `<div class="card ficha-qr" id="ficha-qr"><h2>Código QR del comercio</h2><div class="qr" id="qr"></div><p><b>${esc(c.nombre)}</b><br><span class="small muted">Código ${esc(c.codigo || '')}</span></p><p class="small">${esc(c.oferta || '')}</p><button class="b ol no-print" type="button" id="imprimir">🖨 Imprimir cartel</button></div>`}
        ${nuevo ? '' : '<div class="card" id="ficha-pv"><p class="small muted">Cargando…</p></div>'}
      </div></div>`;
    const f = $('#f-com');
    const m = mapa($('#m-com'), c.lat ? [c.lat, c.lng] : null); let mk = c.lat ? pinComercio(c).addTo(m) : null;
    if (c.lat) m.setView([c.lat, c.lng], 16);
    S.list('trails', { destino_id: d.id }).then(ts => ts.forEach(t => t.trazado && t.trazado.length && L.polyline(t.trazado.map(q => [q[0], q[1]]), { color: colorTrail(t), weight: 3, opacity: .5 }).addTo(m)));
    m.on('click', e => { c.lat = +e.latlng.lat.toFixed(6); c.lng = +e.latlng.lng.toFixed(6); if (mk) mk.remove(); mk = pinComercio(Object.assign({}, c, { categoria: f.categoria.value, estado: f.estado.value })).addTo(m); });
    if (!nuevo && window.QRCode && c.codigo) new QRCode($('#qr'), { text: 'GUIANA-COMERCIO:' + c.codigo, width: 180, height: 180 });
    if (!nuevo) tarjetaPrestador($('#ficha-pv'), c);
    if (!nuevo) {
      $('#imprimir').onclick = () => { const w = window.open('', '_blank'); w.document.write(`<!doctype html><title>${esc(c.nombre)}</title><body style="font-family:sans-serif;text-align:center;padding:40px"><h1>Guiana Explorer</h1><p style="font-size:20px">Enseña tu app y ahorra</p>${$('#qr').innerHTML}<h2>${esc(c.nombre)}</h2><p style="font-size:22px">${esc(c.oferta || '')}</p><p>Código ${esc(c.codigo)}</p><script>setTimeout(()=>print(),300)<\/script></body>`); w.document.close(); };
      $('#borrar').onclick = async () => { if (await confirmar('Borrar comercio', `Se borrará «${c.nombre}». Si solo deja de colaborar, mejor cambia su estado a «Baja».`)) { await intentar(() => S.remove('comercios', c.id), 'Comercio borrado'); location.hash = '#/comercios'; } };
    }
    f.onsubmit = async e => {
      e.preventDefault();
      if (f.publicado.checked && f.estado.value === 'activo' && !c.lat) return toast('Sitúa el comercio en el mapa antes de publicarlo', true);
      const tr = Object.assign({}, c.traducciones || {}); tr.es = Object.assign({}, tr.es || {}, { descripcion: f.descripcion.value.trim() }); if (!tr.es.descripcion) delete tr.es;
      const row = Object.assign({}, c, { nombre: f.nombre.value.trim(), categoria: f.categoria.value, estado: f.estado.value, horario: f.horario.value.trim(), oferta: f.oferta.value.trim(), descuento_pct: num(f.descuento_pct.value), direccion: f.direccion.value.trim(), telefono: f.telefono.value.trim(), email: f.email.value.trim(), web: f.web.value.trim(), notas_internas: f.notas_internas.value.trim(), publicado: f.publicado.checked, traducciones: tr });
      if (conReparto) { row.pct_senderos = num(f.pct_senderos.value) ?? 0; row.pct_plataforma = num(f.pct_plataforma.value) ?? 0; }
      const r = await intentar(() => S.save('comercios', row), 'Comercio guardado');
      if (r) { if (nuevo) location.hash = '#/comercio/' + r.id; else pintar(); }
    };
  }

  // ------------------------------------------------------------------ CAZA
  async function vCaza(v) {
    const d = D();
    const [cacerias, cotos, trails] = await Promise.all([S.list('cacerias', { destino_id: d.id }), S.list('cotos'), S.list('trails', { destino_id: d.id })]);
    const tc = await S.trailCotos(trails.map(t => t.id));
    const fut = cacerias.filter(c => c.fecha >= hoy()).sort((a, b) => a.fecha.localeCompare(b.fecha)), pas = cacerias.filter(c => c.fecha < hoy()).sort((a, b) => b.fecha.localeCompare(a.fecha));
    const afectados = cod => tc.filter(x => x.coto === cod).map(x => (trails.find(t => t.id === x.trail_id) || {}).nombre).filter(Boolean);
    v.innerHTML = `<h1>Caza</h1><p class="muted">Las cacerías anunciadas avisan en la app a quien vaya a entrar en un trail que cruza ese coto ese día.</p>
      <div class="card"><h2>Anunciar una cacería</h2><form class="form" id="f-cac"><div class="grid g4">
        <label class="fld">Fecha<input type="date" name="fecha" required min="${hoy()}"></label>
        <label class="fld">Coto<select name="coto"><option value="">Sin concretar</option>${cotos.map(c => `<option value="${esc(c.codigo)}">${esc(c.codigo)} · ${esc(c.nombre || '')}</option>`).join('')}</select></label>
        <label class="fld">Desde<input type="time" name="hora_inicio"></label><label class="fld">Hasta<input type="time" name="hora_fin"></label></div>
        <label class="fld">Notas<input name="notas" placeholder="Ej.: batida de jabalí, zona norte"></label><div><button class="b" type="submit">Anunciar</button></div></form></div>
      <div class="card"><h2>Próximas</h2>${listaCac(fut, cotos, afectados)}</div>
      <div class="card"><div class="row"><h2>Cotos</h2><span class="spacer"></span><button class="b ol sm" type="button" id="nuevo-coto">＋ Añadir coto</button></div>
        <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Código</th><th>Nombre</th><th class="hm">Municipio</th><th>Trails que cruza</th></tr></thead><tbody>
        ${cotos.map(c => { const a = afectados(c.codigo); return `<tr class="click" data-coto="${esc(c.codigo)}"><td><b>${esc(c.codigo)}</b></td><td>${esc(c.nombre || '')}</td><td class="hm">${esc(c.municipio || '')}</td><td class="small">${a.length ? esc(a.slice(0, 6).join(', ')) + (a.length > 6 ? ` y ${a.length - 6} más` : '') : '<span class="muted">ninguno de este destino</span>'}</td></tr>`; }).join('') || '<tr><td colspan="4" class="empty">Sin cotos</td></tr>'}
        </tbody></table></div><p class="small muted">${esc((cotos[0] || {}).fuente || '')}</p></div>
      ${pas.length ? `<details class="card"><summary><b>Cacerías pasadas</b> (${pas.length})</summary>${listaCac(pas.slice(0, 30), cotos, afectados)}</details>` : ''}`;
    $('#f-cac').onsubmit = async e => { e.preventDefault(); const f = e.target; await intentar(() => S.save('cacerias', { destino_id: d.id, fecha: f.fecha.value, coto: f.coto.value || null, hora_inicio: f.hora_inicio.value || null, hora_fin: f.hora_fin.value || null, notas: f.notas.value.trim() }), 'Cacería anunciada'); pintar(); };
    v.addEventListener('click', async e => {
      const b = e.target.closest('[data-cacd]'); if (b) { if (await confirmar('Quitar cacería', 'Se quitará este aviso de cacería.', 'Quitar')) { await intentar(() => S.remove('cacerias', b.dataset.cacd), 'Cacería quitada'); pintar(); } return; }
      const tr = e.target.closest('[data-coto]'); if (tr) return editarCoto(cotos.find(c => c.codigo === tr.dataset.coto));
      if (e.target.id === 'nuevo-coto') editarCoto(null);
    });
  }
  const listaCac = (l, cotos, afectados) => l.length ? l.map(c => { const co = cotos.find(k => k.codigo === c.coto); const a = c.coto ? afectados(c.coto) : []; return `<div class="aviso-row"><div class="pin" style="background:#8C5A2B">🦌</div><div><b>${fmtDia(c.fecha)}</b>${c.hora_inicio ? ` · ${c.hora_inicio.slice(0, 5)}–${(c.hora_fin || '').slice(0, 5)}` : ''} · ${c.coto ? esc(c.coto + ' ' + ((co || {}).nombre || '')) : 'coto sin concretar'}${c.notas ? `<div class="small">${esc(c.notas)}</div>` : ''}${a.length ? `<div class="small muted">Afecta a: ${esc(a.join(', '))}</div>` : ''}</div><button type="button" class="b rojo sm" data-cacd="${esc(c.id)}">Quitar</button></div>`; }).join('') : '<p class="muted">Ninguna.</p>';
  async function editarCoto(c) {
    const nuevo = !c; c = c || { codigo: '', nombre: '', municipio: '', fuente: '' };
    const r = await modal(nuevo ? 'Nuevo coto' : 'Coto ' + c.codigo, `<form class="form" id="f-coto"><label class="fld">Código de matrícula<input name="codigo" value="${esc(c.codigo)}" ${nuevo ? '' : 'readonly'} placeholder="LE-10858" required></label><label class="fld">Nombre<input name="nombre" value="${esc(c.nombre)}"></label><label class="fld">Municipio<input name="municipio" value="${esc(c.municipio)}"></label><label class="fld">Fuente<input name="fuente" value="${esc(c.fuente)}"></label></form>`,
      [...(nuevo || !esCoord() ? [] : [{ t: 'Borrar', cls: 'rojo', fn: async () => { await intentar(() => S.remove('cotos', c.codigo), 'Coto borrado'); return true; } }]), { t: 'Cancelar', cls: 'ol', v: null }, { t: 'Guardar', fn: async dl => { const f = $('#f-coto', dl); if (!f.codigo.value.trim()) { toast('Falta el código', true); return false; } return intentar(() => S.save('cotos', { codigo: f.codigo.value.trim().toUpperCase(), nombre: f.nombre.value.trim(), municipio: f.municipio.value.trim(), fuente: f.fuente.value.trim() }), 'Coto guardado'); } }]);
    if (r) pintar();
  }

  // ------------------------------------------------------------------ DESTINOS
  async function vDestinos(v) {
    if (!esCoord()) { v.innerHTML = '<div class="card empty">Solo coordinadores y administración.</div>'; return; }
    v.innerHTML = `<div class="row"><h1>Destinos</h1><span class="spacer"></span>${esAdmin() ? '<a class="b" href="#/destino/nuevo">＋ Nuevo destino</a>' : ''}</div>
      <p class="muted">Solo se publican destinos que cumplen el estándar de calidad de Guiana.</p>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Destino</th><th class="hm">Región</th><th>Actividades</th><th>Estado</th><th>App</th></tr></thead><tbody>
      ${st.destinos.map(d => `<tr class="click" data-id="${esc(d.id)}"><td><b>${esc(d.nombre)}</b></td><td class="hm">${esc([d.region, d.pais].filter(Boolean).join(' · '))}</td><td class="small">${(d.actividades || []).map(a => ACTIVIDADES[a] || a).join(', ')}</td><td><span class="badge ${d.estado}">${ESTADOS[d.estado]}</span></td><td>${d.publicado ? '<span class="badge ok">Publicado</span>' : '<span class="badge borrador">Borrador</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Sin destinos</td></tr>'}
      </tbody></table></div></div>`;
    $('tbody').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) location.hash = '#/destino/' + encodeURIComponent(tr.dataset.id); };
  }
  async function vDestino(v, id) {
    const nuevo = id === 'nuevo';
    if (nuevo && !esAdmin()) { v.innerHTML = '<div class="card empty">Solo administración puede crear destinos.</div>'; return; }
    const d = nuevo ? { id: '', nombre: '', corto: '', pais: 'ES', region: '', actividades: ['mtb'], estado: 'abierto', publicado: false, traducciones: {} } : st.destinos.find(x => x.id === id);
    if (!d) { v.innerHTML = '<div class="card empty">Destino no encontrado.</div>'; return; }
    v.innerHTML = `<p class="small"><a href="#/destinos">← Destinos</a></p><h1>${nuevo ? 'Nuevo destino' : esc(d.nombre)}</h1>
      <div class="editor-split"><form class="form card" id="f-d" autocomplete="off">
        <div class="grid g2"><label class="fld">Nombre<input name="nombre" required value="${esc(d.nombre)}"></label><label class="fld">Nombre corto<input name="corto" value="${esc(d.corto)}"></label></div>
        <label class="fld">Identificador<input name="id" value="${esc(d.id)}" ${nuevo ? '' : 'readonly'} placeholder="se genera solo"></label>
        <div class="grid g2"><label class="fld">País (código)<input name="pais" value="${esc(d.pais)}" maxlength="2"></label><label class="fld">Región<input name="region" value="${esc(d.region)}"></label></div>
        <fieldset style="border:0;padding:0;margin:0"><legend class="small muted" style="font-weight:600;margin-bottom:6px">Actividades</legend><div class="row">${Object.entries(ACTIVIDADES).map(([k, l]) => `<label class="chk"><input type="checkbox" name="act" value="${k}" ${(d.actividades || []).includes(k) ? 'checked' : ''}>${l}</label>`).join('')}</div></fieldset>
        <label class="fld">Descripción<textarea name="descripcion" rows="4">${esc(d.descripcion)}</textarea></label><div>${botonIA('mejorar', 'descripcion')}</div>
        <label class="fld">Web<input name="web" type="url" value="${esc(d.web)}"></label>
        <details><summary><b>Traducciones</b></summary><div style="margin-top:10px">${traduccionesHTML(d.traducciones, ['descripcion'])}</div></details>
        <label class="chk"><input type="checkbox" name="publicado" ${d.publicado ? 'checked' : ''}> Publicado: el destino aparece en la app</label>
        <div class="row"><button class="b" type="submit">Guardar</button>${!nuevo && esAdmin() ? '<span class="spacer"></span><button class="b rojo" type="button" id="borrar">Borrar destino</button>' : ''}</div>
      </form><div class="pegado"><div class="card"><h2>Centro del destino</h2><p class="small muted">Toca el mapa para fijar el punto de referencia (aparcamiento, centro BTT…).</p><div class="map" id="m-d"></div></div></div></div>`;
    const f = $('#f-d');
    if (nuevo) f.nombre.oninput = () => { f.id.value = slug(f.nombre.value); };
    const m = mapa($('#m-d'), d.lat ? [d.lat, d.lng] : [40.4, -3.7]); if (!d.lat) m.setZoom(6);
    let mk = d.lat ? L.marker([d.lat, d.lng]).addTo(m) : null;
    m.on('click', e => { d.lat = +e.latlng.lat.toFixed(5); d.lng = +e.latlng.lng.toFixed(5); if (mk) mk.remove(); mk = L.marker([d.lat, d.lng]).addTo(m); });
    if (!nuevo && esAdmin()) $('#borrar').onclick = async () => { if (await confirmar('Borrar destino', `Se borrará «${d.nombre}» con todos sus trails, avisos, comercios y cacerías. No se puede deshacer.`)) { await intentar(() => S.remove('destinos', d.id), 'Destino borrado'); location.hash = '#/destinos'; } };
    f.onsubmit = async e => {
      e.preventDefault();
      const idv = f.id.value.trim() || slug(f.nombre.value);
      if (!/^[a-z0-9-]+$/.test(idv)) return toast('Identificador no válido', true);
      const row = Object.assign({}, d, { id: idv, nombre: f.nombre.value.trim(), corto: f.corto.value.trim(), pais: f.pais.value.trim().toUpperCase(), region: f.region.value.trim(), actividades: $$('[name=act]', f).filter(x => x.checked).map(x => x.value), descripcion: f.descripcion.value.trim(), web: f.web.value.trim(), publicado: f.publicado.checked, traducciones: leerTraducciones(f, ['descripcion'], d.traducciones) });
      const r = await intentar(() => S.save('destinos', row), 'Destino guardado');
      if (r) { st.destino = row.id; store.set('ge-ed-destino', row.id); location.hash = '#/destino/' + encodeURIComponent(row.id); pintar(); }
    };
  }

  // ------------------------------------------------------------------ EQUIPO
  async function vEquipo(v) {
    if (!esCoord()) { v.innerHTML = '<div class="card empty">Solo coordinadores y administración.</div>'; return; }
    const { perfiles, asignaciones } = await intentar(() => S.equipo()) || { perfiles: [], asignaciones: [] };
    const dests = st.destinos;
    v.innerHTML = `<h1>Equipo</h1>
      <div class="card"><p><b>Para añadir a alguien:</b> pídele que entre en este panel y pulse «Crear cuenta de editor». Aparecerá aquí como <i>Pendiente</i>. ${esAdmin() ? 'Dale un rol y márcale sus destinos.' : 'Pide a administración que le dé el rol y márcale tus destinos.'}</p></div>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Persona</th><th>Rol</th>${dests.map(d => `<th>${esc(d.corto || d.nombre)}</th>`).join('')}</tr></thead><tbody>
      ${perfiles.map(p => `<tr data-p="${esc(p.id)}"><td><b>${esc(p.nombre || '')}</b><div class="small muted">${esc(p.email || '')}</div></td>
        <td>${esAdmin() && p.id !== S.profile.id ? `<select data-rol aria-label="Rol de ${esc(p.nombre || p.email)}">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${p.rol === k ? 'selected' : ''}>${l}</option>`).join('')}</select>` : `<span class="badge">${ROLES[p.rol]}</span>`}</td>
        ${dests.map(d => `<td><input type="checkbox" data-d="${esc(d.id)}" ${asignaciones.some(a => a.perfil_id === p.id && a.destino_id === d.id) ? 'checked' : ''} ${p.rol === 'admin' || (!esAdmin() && p.id === S.profile.id) ? 'disabled' : ''} aria-label="${esc(d.nombre)}"></td>`).join('')}</tr>`).join('')}
      </tbody></table></div><p class="small muted">Administración ve todos los destinos sin necesidad de marcarlos.</p></div>`;
    v.addEventListener('change', async e => {
      const tr = e.target.closest('tr[data-p]'); if (!tr) return;
      if (e.target.matches('[data-rol]')) await intentar(() => S.setRol(tr.dataset.p, e.target.value), 'Rol actualizado');
      if (e.target.matches('[data-d]')) await intentar(() => S.asignar(tr.dataset.p, e.target.dataset.d, e.target.checked), e.target.checked ? 'Destino asignado' : 'Destino retirado');
    });
  }

  // ------------------------------------------------------------------ HISTORIAL
  async function vHistorial(v) {
    const todos = esAdmin() && store.get('ge-ed-hall', false);
    const hist = await intentar(() => S.historial(todos ? null : st.destino)) || [];
    v.innerHTML = `<div class="row"><h1>Historial de cambios</h1><span class="spacer"></span>${esAdmin() ? `<label class="chk"><input type="checkbox" id="hall" ${todos ? 'checked' : ''}> Todos los destinos</label>` : ''}</div>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th></tr></thead><tbody>
      ${hist.map((h, i) => `<tr class="click" data-i="${i}"><td class="small">${fmtFecha(h.fecha)}</td><td class="small">${esc(h.email || '')}</td><td>${accionTxt(h)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">Sin cambios registrados</td></tr>'}
      </tbody></table></div></div>`;
    const ha = $('#hall'); if (ha) ha.onchange = () => { store.set('ge-ed-hall', ha.checked); pintar(); };
    $('tbody').onclick = e => {
      const tr = e.target.closest('tr[data-i]'); if (!tr) return; const h = hist[+tr.dataset.i];
      const a = h.antes || {}, b = h.despues || {}; const ks = Array.from(new Set([...Object.keys(a), ...Object.keys(b)])).filter(k => !['actualizado', 'actualizado_por', 'trazado'].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      const cambioTrazado = JSON.stringify(a.trazado) !== JSON.stringify(b.trazado) && (a.trazado || b.trazado);
      modal('Detalle del cambio', `<p class="small muted">${fmtFecha(h.fecha)} · ${esc(h.email || '')}</p>${ks.length || cambioTrazado ? `<table class="tbl"><thead><tr><th>Campo</th><th>Antes</th><th>Después</th></tr></thead><tbody>${ks.map(k => `<tr><td><b>${esc(k)}</b></td><td class="small">${esc(fmtV(a[k]))}</td><td class="small">${esc(fmtV(b[k]))}</td></tr>`).join('')}${cambioTrazado ? '<tr><td><b>trazado</b></td><td colspan="2" class="small">Cambió el recorrido</td></tr>' : ''}</tbody></table>` : '<p>Sin diferencias visibles.</p>'}`);
    };
  }
  const fmtV = x => x == null ? '—' : typeof x === 'object' ? JSON.stringify(x).slice(0, 200) : String(x).slice(0, 200);

  // ------------------------------------------------------------------ DATOS
  async function vDatos(v) {
    const d = D();
    v.innerHTML = `<h1>Datos</h1>
      <div class="grid g2">
        <div class="card"><h2>Exportar para la app actual</h2><p class="small muted">Mientras la app no lea directamente de la base de datos, estos dos archivos actualizan la demo publicada: sustituye <code>data/…/app-trails.json</code> y <code>estado.json</code> en el repositorio.</p>
          <div class="row"><button class="b ol" type="button" id="exp-app" ${d ? '' : 'disabled'}>⤓ app-trails.json</button><button class="b ol" type="button" id="exp-estado">⤓ estado.json</button></div></div>
        <div class="card"><h2>Copia de seguridad</h2><p class="small muted">Todo el contenido que puedes ver, en un archivo JSON.</p><button class="b ol" type="button" id="backup">⤓ Descargar copia</button></div>
        <div class="card"><h2>Importar datos</h2><p class="small muted">Sube una copia de seguridad o un archivo preparado (por ejemplo, por Claude) con el mismo formato. Los elementos con el mismo identificador se sustituyen.</p><button class="b ol" type="button" id="importar">⤒ Importar JSON</button></div>
        ${esAdmin() ? `<div class="card"><h2>Datos iniciales de Ride Bierzo</h2><p class="small muted">Carga los 24 trails, cotos y cacerías del piloto. Útil la primera vez que conectas la base de datos.</p><button class="b ol" type="button" id="semilla">Cargar datos iniciales</button>${S.mode === 'demo' ? '<button class="b rojo" type="button" id="reset" style="margin-left:8px">Reiniciar demo</button>' : ''}</div>` : ''}
      </div>
      <div class="card"><h2>Formato de importación</h2><p class="small">Un objeto JSON con cualquiera de estas listas: <code>destinos</code>, <code>trails</code>, <code>avisos</code>, <code>comercios</code>, <code>cotos</code>, <code>trail_cotos</code>, <code>cacerias</code>. Los campos son los de <code>supabase/schema.sql</code>. Así cualquier persona o herramienta puede preparar contenido sin tocar la app.</p></div>`;
    if (d) $('#exp-app').onclick = async () => {
      const ts = (await S.list('trails', { destino_id: d.id })).filter(t => t.publicado);
      descargar(`app-trails-${d.id}.json`, JSON.stringify(ts.map(t => ({ id: t.id, nombre: t.nombre, dificultad: t.dificultad, tipo: t.tipo, sentido: t.sentido, distancia_km: t.distancia_km, desnivel_negativo_m: t.desnivel_negativo_m, desnivel_positivo_m: t.desnivel_positivo_m, tiempo_medio: t.tiempo_medio, elementos: t.elementos, descripcion: t.descripcion, aviso: t.aviso, acceso: t.acceso, trailforks_url: t.trailforks_url, c: t.trazado, dest: t.destino_id, zona: t.zona }))));
    };
    $('#exp-estado').onclick = async () => {
      const o = { destinos: {}, aviso_general: '', trails: {}, actualizado: new Date().toISOString() };
      for (const x of st.destinos) {
        const [ts, cs] = await Promise.all([S.list('trails', { destino_id: x.id }), S.list('cacerias', { destino_id: x.id })]);
        o.destinos[x.id] = { estado: x.estado, nota: x.nota || '', cacerias: cs.filter(c => c.fecha >= hoy()).map(c => ({ fecha: c.fecha, coto: c.coto || '' })) };
        if (x.aviso && !o.aviso_general) o.aviso_general = x.aviso;
        ts.forEach(t => { o.trails[t.id] = { estado: t.estado, aviso: t.estado_nota || '', itrs: t.itrs || '', video: t.video_url || '' }; if (t.fotos && t.fotos.length) o.trails[t.id].fotos = t.fotos; });
      }
      if (o.destinos['gran-corta']) o.destino = o.destinos['gran-corta'];
      descargar('estado.json', JSON.stringify(o, null, 2) + '\n');
    };
    $('#backup').onclick = async () => { const o = await intentar(() => S.volcado()); if (o) descargar(`guiana-copia-${hoy()}.json`, JSON.stringify(o)); };
    $('#importar').onclick = async () => {
      const [file] = await leerArchivos('.json'); if (!file) return;
      let datos; try { datos = JSON.parse(await file.text()); } catch (e) { return toast('El archivo no es un JSON válido', true); }
      const tablas = ['destinos', 'trails', 'avisos', 'comercios', 'cotos', 'trail_cotos', 'cacerias'].filter(t => Array.isArray(datos[t]) && datos[t].length);
      if (!tablas.length) return toast('El archivo no contiene listas reconocibles', true);
      if (await modal('Importar datos', `<p>Se importará:</p><ul>${tablas.map(t => `<li>${datos[t].length} ${t}</li>`).join('')}</ul><p class="small muted">Los elementos que ya existen con el mismo identificador se sustituirán.</p>`, [{ t: 'Cancelar', cls: 'ol', v: false }, { t: 'Importar', v: true }])) {
        await intentar(() => S.importar(datos), 'Datos importados'); pintar();
      }
    };
    const se = $('#semilla'); if (se) se.onclick = async () => { const datos = await fetch('semilla.json').then(r => r.json()); await intentar(() => S.importar(datos), 'Datos iniciales cargados'); pintar(); };
    const rs = $('#reset'); if (rs) rs.onclick = async () => { if (await confirmar('Reiniciar demo', 'Se borrarán los cambios hechos en este navegador y se volverá a los datos iniciales.', 'Reiniciar')) { S.reiniciarDemo(); location.hash = ''; location.reload(); } };
  }

  // ------------------------------------------------------------------ AYUDA
  // ------------------------------------------------------------------ CASHBACK: liquidación mensual
  // Usa el mismo motor que la app (src/cashback.js). En modo demo, el de prueba (prestadores ficticios, este navegador).
  const eur = n => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
  const pctTxt = n => String(Number(n) || 0).replace('.', ',') + ' %';
  let CBK = null;
  function cb() {
    if (CBK) return CBK;
    if (!window.GECashback) return null;
    CBK = S.mode === 'demo' ? GECashback.local() : GECashback.servidor({ url: CFG.SUPABASE_URL, key: CFG.SUPABASE_ANON_KEY, token: async () => { const { data } = await S.sb.auth.getSession(); return data.session ? data.session.access_token : null; } });
    return CBK;
  }
  const cbErr = r => GECashback.error((r && r.error) || 'red');
  const mesTxt = m => new Date(m + 'T12:00').toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const mesMas = (m, d) => { const x = new Date(m + 'T12:00'); x.setMonth(x.getMonth() + d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-01'; };
  const mesHoy = () => { const x = new Date(); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-01'; };
  const csv = filas => '﻿' + filas.map(f => f.map(x => { const s = typeof x === 'number' ? String(x).replace('.', ',') : String(x ?? ''); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(';')).join('\r\n');

  async function vLiquidacion(v) {
    if (!esCoord()) { v.innerHTML = '<div class="card empty">Solo coordinadores y administración.</div>'; return; }
    const m = cb(); if (!m) { v.innerHTML = '<div class="card empty">No se ha podido cargar el motor del cashback.</div>'; return; }
    const mes = st.cbMes || mesMas(mesHoy(), -1); st.cbMes = mes;
    v.innerHTML = '<p class="muted">Cargando…</p>';
    const r = await m.liquidacion(mes);
    if (!r || !r.ok) {
      v.innerHTML = `<h1>Liquidación del cashback</h1><div class="card"><h2>${r && r.error === 'no_activado' ? 'El cashback aún no está activado en la base de datos' : 'No se ha podido cargar'}</h2>
        <p>${r && r.error === 'no_activado' ? 'Hay que ejecutar <code>supabase/cashback.sql</code> en Supabase (ver <code>docs/CASHBACK.md</code>). Mientras tanto puedes verlo funcionando en la <a href="?demo">demo del panel</a>.' : esc(cbErr(r))}</p></div>`;
      return;
    }
    const ps = r.prestadores, sum = k => ps.reduce((a, p) => a + Number(p.cifras[k] || 0), 0);
    const actual = mes >= mesHoy();
    const estado = p => {
      const l = p.liquidacion, c = p.cifras;
      if (l) return `<span class="badge ${l.estado === 'cobrada' ? 'ok' : 'contacto'}">${l.estado === 'cobrada' ? 'Cobrada' : 'Emitida'}</span><div class="small muted">${esc(l.factura)}</div>${Number(l.total) !== Number(c.total) ? '<div class="small" style="color:var(--red)">Los datos cambiaron después de emitir</div>' : ''}`;
      if (actual) return '<span class="badge borrador">Mes en curso</span>';
      if (!c.operaciones) return '<span class="badge borrador">Sin compras</span>';
      return '<span class="badge precaucion">Pendiente de emitir</span>';
    };
    const acciones = p => {
      const l = p.liquidacion;
      if (l && l.estado === 'cobrada') return `<button class="b ol sm" data-acc="emitida_sin_cobrar" data-id="${esc(p.id)}">Deshacer cobro</button>`;
      if (l) return `<button class="b sm" data-acc="cobrada" data-id="${esc(p.id)}">Marcar cobrada</button> <button class="b ol sm" data-acc="abierta" data-id="${esc(p.id)}">Reabrir</button>`;
      if (!actual && p.cifras.operaciones) return `<button class="b sm" data-acc="emitida" data-id="${esc(p.id)}">Emitir</button>`;
      return '';
    };
    const fila = p => { const c = p.liquidacion || p.cifras; return `<tr><td style="min-width:210px"><b>${esc(p.nombre)}</b><div class="small muted">${pctTxt(p.pct_usuario)} ciclista · ${pctTxt(p.pct_senderos)} senderos · ${pctTxt(p.pct_plataforma)} plataforma</div></td>
      <td>${c.operaciones}${p.cifras.rechazadas || p.cifras.caducadas ? `<div class="small muted" title="Rechazadas por el ciclista / sin confirmar a tiempo">${p.cifras.rechazadas} rech. · ${p.cifras.caducadas} cad.</div>` : ''}</td>
      <td>${eur(c.importe)}</td><td class="hm">${eur(c.descuentos)}</td><td>${eur(c.aport_senderos)}</td><td>${eur(c.aport_plataforma)}</td><td class="hm">${eur(c.iva)}</td><td><b>${eur(c.total)}</b></td>
      <td>${estado(p)}</td><td><div class="row" style="flex-wrap:nowrap;justify-content:flex-end">${acciones(p)}<button class="b ol sm" data-csv="${esc(p.id)}" title="Detalle de compras en CSV" aria-label="Descargar las compras de ${esc(p.nombre)}">⤓</button></div></td></tr>`; };
    v.innerHTML = `<div class="row"><h1>Liquidación del cashback</h1><span class="spacer"></span>${S.mode === 'demo' || r.fase === 'pruebas' ? `<span class="badge demo">${S.mode === 'demo' ? 'Demo: prestadores ficticios' : 'Fase de pruebas'}</span>` : ''}</div>
      <div class="row" style="margin-bottom:12px"><button class="b ol sm" type="button" id="lq-prev" aria-label="Mes anterior">‹</button><b style="min-width:150px;text-align:center;text-transform:capitalize">${esc(mesTxt(mes))}</b><button class="b ol sm" type="button" id="lq-next" aria-label="Mes siguiente" ${actual ? 'disabled' : ''}>›</button>
        <span class="spacer"></span><button class="b ol sm" type="button" id="lq-csv-res">⤓ Resumen (CSV)</button><button class="b ol sm" type="button" id="lq-csv">⤓ Todas las compras (CSV)</button></div>
      <p class="small muted">Cada prestador paga una vez al mes su aportación (senderos + plataforma) sobre las compras que el ciclista confirmó. Guiana no cobra a los ciclistas: su descuento ya lo aplicó el prestador en caja. ${actual ? 'Este mes aún está en curso: se liquida a partir del día 1 del mes siguiente.' : ''}</p>
      <div class="grid g4">
        <div class="card"><div class="muted small">Compras confirmadas</div><div class="stat">${sum('operaciones')}</div><div class="small muted">${eur(sum('importe'))} registrados</div></div>
        <div class="card"><div class="muted small">Ahorro de los ciclistas</div><div class="stat">${eur(sum('descuentos'))}</div><div class="small muted">aplicado en caja por los prestadores</div></div>
        <div class="card"><div class="muted small">Fondo de senderos</div><div class="stat" style="color:var(--green)">${eur(sum('aport_senderos'))}</div><div class="small muted">plataforma: ${eur(sum('aport_plataforma'))}</div></div>
        <div class="card"><div class="muted small">A facturar (IVA incl.)</div><div class="stat">${eur(sum('total'))}</div><div class="small muted">${sum('rechazadas')} rechazadas · ${sum('caducadas')} sin confirmar</div></div>
      </div>
      <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Prestador</th><th>Compras</th><th>Ventas</th><th class="hm">Descuentos</th><th>Senderos</th><th>Plataforma</th><th class="hm">IVA ${pctTxt(r.iva_pct)}</th><th>Total</th><th>Estado</th><th></th></tr></thead><tbody>
        ${ps.map(fila).join('') || '<tr><td colspan="10" class="empty">No hay prestadores con compras este mes.</td></tr>'}
      </tbody></table></div>
      <p class="small muted">Las cifras de una liquidación emitida quedan fijas (son las de la factura). El IVA está a confirmar con la gestoría. El cobro por adeudo SEPA llegará después del piloto.</p></div>
      ${S.mode === 'demo' ? `<div class="card"><h2>Probar la liquidación</h2><p class="small muted">En la demo, las compras salen de la app en <a href="../?prueba#ahorro" target="_blank" rel="noopener">modo prueba</a> en este mismo navegador. Para ver el mes pasado con datos, genera compras de ejemplo.</p>
        <div class="row"><button class="b ol" type="button" id="lq-ej">Generar compras de ejemplo del mes pasado</button><button class="b rojo" type="button" id="lq-borrar">Borrar todas las compras de prueba</button></div></div>`
        : (esAdmin() && r.fase === 'pruebas' ? `<div class="card"><h2>Fase de pruebas</h2><p class="small muted">Borra todas las compras, liquidaciones y ciclistas de prueba. Solo funciona mientras <code>cb_config.fase</code> sea «pruebas».</p><button class="b rojo" type="button" id="lq-borrar">Borrar datos de prueba</button></div>` : '')}`;
    $('#lq-prev').onclick = () => { st.cbMes = mesMas(mes, -1); pintar(); };
    $('#lq-next').onclick = () => { st.cbMes = mesMas(mes, 1); pintar(); };
    const ej = $('#lq-ej'); if (ej) ej.onclick = async () => { const x = await m.ejemplo(); st.cbMes = x.mes; toast('Compras de ejemplo generadas'); pintar(); };
    const bo = $('#lq-borrar'); if (bo) bo.onclick = async () => { if (!(await confirmar('Borrar datos de prueba', 'Se borrarán todas las compras, liquidaciones y ciclistas de prueba. No se puede deshacer.'))) return; const x = await m.borrarPruebas(); toast(x && x.ok ? 'Datos de prueba borrados' : cbErr(x), !(x && x.ok)); pintar(); };
    const nombre = id => (ps.find(p => p.id === id) || {}).nombre || '';
    const bajarOps = async pid => {
      const x = await m.opsMes(mes, pid); if (!x || !x.ok) return toast(cbErr(x), true);
      descargar(`cashback-${mes.slice(0, 7)}${pid ? '-' + slug(nombre(pid)) : ''}.csv`, csv([['Fecha', 'Prestador', 'Operación', 'Estado', 'Importe', 'Descuento %', 'Descuento', 'Senderos', 'Plataforma', 'Tokens', 'Motivo del rechazo'],
        ...x.ops.map(o => [fmtFecha(o.creada), o.prestador, o.codigo, o.estado, Number(o.importe), Number(o.pct_usuario), Number(o.descuento), Number(o.aport_senderos), Number(o.aport_plataforma), o.tokens, o.motivo || ''])]), 'text/csv');
    };
    $('#lq-csv').onclick = () => bajarOps(null);
    $('#lq-csv-res').onclick = () => descargar(`liquidacion-${mes.slice(0, 7)}.csv`, csv([['Prestador', 'Compras', 'Ventas', 'Descuentos', 'Senderos', 'Plataforma', 'Base', 'IVA', 'Total', 'Estado', 'Factura'],
      ...ps.map(p => { const c = p.liquidacion || p.cifras; return [p.nombre, c.operaciones, Number(c.importe), Number(c.descuentos), Number(c.aport_senderos), Number(c.aport_plataforma), Number(c.base), Number(c.iva), Number(c.total), p.liquidacion ? p.liquidacion.estado : (actual ? 'mes en curso' : 'pendiente'), p.liquidacion ? p.liquidacion.factura : '']; })]), 'text/csv');
    $('tbody').onclick = async e => {
      const d = e.target.closest('[data-csv]'); if (d) return bajarOps(d.dataset.csv);
      const b = e.target.closest('[data-acc]'); if (!b) return;
      const id = b.dataset.id, acc = b.dataset.acc, p = ps.find(x => x.id === id);
      let factura = null;
      if (acc === 'emitida') {
        factura = await modal('Emitir liquidación', `<p><b>${esc(p.nombre)}</b> · ${esc(mesTxt(mes))}</p><p>Total a facturar: <b>${eur(p.cifras.total)}</b> (${eur(p.cifras.base)} + IVA).</p>
          <label class="fld">Número de factura<input id="lq-fac" placeholder="Si lo dejas vacío se pone uno automático"></label><p class="small muted">Las cifras quedan fijas desde ahora.</p>`,
          [{ t: 'Cancelar', cls: 'ol', v: null }, { t: 'Emitir', fn: dl => ({ f: $('#lq-fac', dl).value.trim() }) }]);
        if (!factura) return; factura = factura.f;
      } else if (acc === 'abierta' && !(await confirmar('Reabrir liquidación', `La liquidación de ${p.nombre} vuelve a quedar pendiente de emitir. Si ya enviaste la factura, anúlala también en tu programa de facturación.`, 'Reabrir'))) return;
      const x = await m.liquidacionEstado(id, mes, acc, factura);
      toast(x && x.ok ? { emitida: 'Liquidación emitida', cobrada: 'Marcada como cobrada', abierta: 'Liquidación reabierta', emitida_sin_cobrar: 'Cobro deshecho' }[acc] : cbErr(x), !(x && x.ok)); pintar();
    };
  }

  // Tarjeta de la ficha del comercio: quién puede entrar en el modo prestador de la app.
  async function tarjetaPrestador(el, c) {
    if (S.mode === 'demo') { el.innerHTML = `<h2>Modo prestador (cashback)</h2><p class="small muted">En la demo los prestadores del cashback son ficticios. Pruébalo en la app en <a href="../?prueba#cobrar" target="_blank" rel="noopener">modo prueba</a>.</p>`; return; }
    const m = cb(); const r = await m.vinculados(c.id);
    if (!r || !r.ok) { el.innerHTML = `<h2>Modo prestador (cashback)</h2><p class="small muted">${r && r.error === 'no_activado' ? 'El cashback aún no está activado en la base de datos (supabase/cashback.sql).' : esc(cbErr(r))}</p>`; return; }
    el.innerHTML = `<h2>Modo prestador (cashback)</h2><p class="small muted">Estas personas entran en la app (Cashback → Modo prestador) con su email y contraseña para registrar compras de ${esc(c.nombre)}.</p>
      <ul>${r.emails.map(e => `<li>${esc(e)} <button class="b ol sm" type="button" data-quitar="${esc(e)}">Quitar</button></li>`).join('') || '<li class="muted">Nadie todavía</li>'}</ul>
      <div class="row"><input id="pv-email" type="email" placeholder="email de la persona" style="flex:1"><button class="b sm" type="button" id="pv-dar">Dar acceso</button></div>
      <p class="small muted">Antes tiene que crear su cuenta en este panel («Crear cuenta») y confirmar el email.</p>`;
    $('#pv-dar', el).onclick = async () => { const e = $('#pv-email', el).value.trim(); if (!e) return; const x = await m.vincular(c.id, e); toast(x && x.ok ? 'Acceso dado' : cbErr(x), !(x && x.ok)); tarjetaPrestador(el, c); };
    el.onclick = async e => { const b = e.target.closest('[data-quitar]'); if (!b) return; const x = await m.vincular(c.id, b.dataset.quitar, true); toast(x && x.ok ? 'Acceso quitado' : cbErr(x), !(x && x.ok)); tarjetaPrestador(el, c); };
  }

  async function vAyuda(v) {
    v.innerHTML = `<h1>Cómo funciona el panel</h1>
      <div class="grid g2">
        <div class="card"><h2>Qué se edita aquí</h2><ul>
          <li><b>Estado de hoy:</b> abrir o cerrar trails y avisar de incidencias. Llega a la app al momento.</li>
          <li><b>Trails:</b> sube un GPX o KML, completa la ficha y publícalo.</li>
          <li><b>Audioguiado:</b> las frases que la app dice en cada punto, como un guía que va contigo.</li>
          <li><b>Comercios:</b> negocios adheridos, su oferta y su cartel con QR.</li>
          <li><b>Caza:</b> cotos y cacerías anunciadas.</li></ul></div>
        <div class="card"><h2>Quién puede hacer qué</h2><ul>
          <li><b>Editor local:</b> todo el contenido de sus destinos.</li>
          <li><b>Coordinador:</b> lo mismo en varios destinos, y asigna editores.</li>
          <li><b>Administración:</b> crea destinos, da roles y ve todo.</li>
          <li><b>Administración pública:</b> solo lectura de la monitorización de su territorio.</li></ul>
          <p class="small muted">Cada cambio queda en el Historial con su autor.</p></div>
        <div class="card"><h2>¿Y Claude?</h2><p>El panel funciona entero sin inteligencia artificial. Los botones <span class="badge" style="color:var(--purple)">✨</span> son una ayuda opcional para redactar, convertir notas en avisos hablados o traducir.</p>
          <p class="small muted">${CFG.ASISTENTE_IA && S.mode === 'supabase' ? 'El asistente automático está activado: Claude responde dentro del panel.' : 'Ahora mismo el botón prepara el encargo para pegarlo en Claude. Si se activa el asistente automático, responderá dentro del panel.'} Revisa siempre el texto antes de guardar.</p></div>
        <div class="card"><h2>Borrador y publicado</h2><p>Todo lo nuevo nace como borrador y solo lo ve el equipo. Marca «Publicado» cuando esté revisado. Así se mantiene el estándar de calidad de cada destino.</p></div>
      </div>`;
  }

  iniciar();
})();
