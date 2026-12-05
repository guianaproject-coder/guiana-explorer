# Panel de editores de Guiana Explorer

El panel es la herramienta con la que los guías locales, los coordinadores y la administración gestionan **todo el contenido de la app sin programar y sin depender de nadie**: destinos, trails, avisos del audioguiado, comercios, cotos y cacerías.

- **Dirección:** `/editor/` dentro de la web (con GitHub Pages: `https://guianaproject-coder.github.io/guiana-explorer/editor/`).
- **Funciona en PC, tablet y móvil.** La pantalla «Estado de hoy» está pensada para usarla en el monte desde el móvil.
- **Funciona entero sin IA.** Claude es solo un ayudante opcional (botones ✨).

## Cómo encaja en la plataforma

```
                 ┌──────────── Base de datos (Supabase) ────────────┐
                 │ destinos · trails · avisos · comercios · caza    │
                 │ usuarios y roles · historial · audios e imágenes │
                 └───────▲──────────────────▲──────────────────▲────┘
                         │ escribe          │ lee              │ lee
                ┌────────┴───────┐  ┌───────┴────────┐  ┌──────┴───────┐
                │ Web: /editor/  │  │ Web: la app    │  │ App móvil    │
                │ panel editores │  │ (planificar    │  │ (navegar y   │
                │ con login      │  │  desde el PC)  │  │  audioguiado)│
                └────────────────┘  └────────────────┘  └──────────────┘
```

Una sola web aloja el panel (con usuario y contraseña) y la versión web de la app. La app móvil usa la misma base de datos. Por eso **un trail o un comercio nuevo aparece en la app al momento, sin publicar versión en las tiendas.**

## Quién puede hacer qué

| Rol | Qué puede hacer |
|---|---|
| **Editor local** | Todo el contenido de los destinos que tiene asignados: estado, trails, audioguiado, comercios, caza. |
| **Coordinador** | Lo mismo en varios destinos, editar la ficha de sus destinos y asignarles editores. |
| **Administración** | Crear destinos, dar roles, ver y editar todo. |
| **Administración pública** | Solo lectura de la monitorización de los destinos que tiene asignados (flujos, aforo, zonas, cashback). Pensado para ayuntamientos, comarcas o diputaciones. |
| **Pendiente** | Se ha registrado pero aún no tiene permisos. |

Las reglas están en la propia base de datos (`supabase/schema.sql`), no solo en la pantalla: aunque alguien manipulara la web, no podría tocar un destino que no es suyo. Cada cambio queda en el **Historial** con su autor, y se puede ver qué había antes.

## Qué hay en cada sección

- **Resumen:** cifras del destino, qué falta por hacer y mapa general.
- **Estado de hoy:** abrir, poner en precaución o cerrar el destino y cada trail, con una nota. Se guarda al tocar.
- **Monitorización:** ver más abajo.
- **Trails y rutas:** importar uno o varios GPX/KML/GeoJSON (calcula distancia, desniveles y sentido), completar la ficha, **fotos (la primera es la portada) y vídeo** (YouTube, Vimeo o archivo .mp4), traducciones, cotos que atraviesa, publicar o dejar en borrador. Descarga del GPX.
- **Audioguiado:** las frases que la app dirá en cada punto. Se añaden tocando el mapa sobre el trazado. Tipos: seguridad, pilotaje, dirección, servicio y punto de interés. Se puede subir un audio grabado; si no, la app usa voz sintética.
- **Comercios:** ficha, oferta, descuento y comisión, estado (en conversación, adherido, pausado, baja), ubicación y **cartel con QR para imprimir**. El botón «Buscar negocios cercanos» trae candidatos de OpenStreetMap para empezar a contactarlos.
- **Caza:** anunciar cacerías por fecha y coto. El panel muestra a qué trails afecta cada coto.
- **Destinos y Equipo:** para coordinadores y administración.
- **Datos:** copia de seguridad, importar contenido preparado (por una persona o por Claude) y exportar los archivos que usa la demo actual.

## Monitorización del destino

Trabaja por territorio (todos los destinos de la misma región). **Hoy los datos son simulados**: salen de un modelo con temporada, día de la semana, festivos, lluvia y el atractivo de cada zona. Cuando la app registre recorridos (anónimos y agregados por trail y hora, tabla `metricas_trail`), las mismas pantallas mostrarán datos reales.

- **Flujos y aforo:** visitantes y su evolución frente al periodo anterior, mapa de calor, carga por trail y vista «en directo», cuándo hay más gente (día y hora), reparto por zonas y procedencia. **Control de flujo**: aforo por hora de cada trail (lo ajustan coordinadores y administración) y la alternativa que la app propone cuando un trail se satura.
- **Calentar zonas:** contraste entre la zona saturada y la fría, y planificador de operaciones con palancas (recomendación en la app, promociones de comercios, puntos del juego, cashback extra, duración). Da la **previsión de cambio de flujos** semana a semana con su margen de error, el gasto nuevo en la zona fría y el coste de los incentivos.
- **Flujos de cashback:** adónde va la comisión de cada compra (usuarios, expertos locales, coordinadores, **mantenimiento de instalaciones**, plataforma) a 5 mil, 25 mil, 100 mil, 500 mil y 2 millones de visitantes al año, y cuántos km de trail mantiene el fondo.
- **Red de destinos** (solo administración): todos los destinos de la red de un vistazo.

Todos los supuestos (visitantes, gasto, comisión, efecto de cada palanca, coste de mantener un km…) están en **Parámetros del modelo** y se pueden cambiar en directo durante una presentación. Son aproximados: con la app en uso se recalibran comparando lo previsto con lo medido.

## Fotos y vídeos de muestra

Algunos trails del Bierzo (El Aprendiz, El Picón, Trilobite) llevan fotos y vídeos **de muestra generados** en `assets/muestras/`, marcados como «MUESTRA». No son imágenes reales del destino: sustitúyelos por material real desde la ficha del trail. Se regeneran con `python3 tools/generar-muestras.py`.

## Borrador y publicado

Todo lo nuevo nace como **borrador** y solo lo ve el equipo. Se marca «Publicado» cuando está revisado. La app pública solo lee lo publicado de destinos publicados. Así se cuida el estándar de calidad de cada destino.

## Claude, siempre opcional

Los botones ✨ ayudan a redactar descripciones, convertir una nota en un aviso hablado corto o traducir. Hay dos modos:

1. **Sin configurar nada (por defecto):** el botón prepara el encargo, lo copias en Claude y pegas la respuesta.
2. **Automático:** si se despliega la función `supabase/functions/asistente` con una clave de la API de Claude, la respuesta aparece directamente en el panel. Usa Claude Opus 5.5 con esfuerzo bajo; cada texto cuesta una fracción de céntimo.

En los dos casos el editor revisa el texto antes de guardar. Si Claude no está disponible, el panel sigue funcionando igual.

Para cargas grandes (por ejemplo, un destino nuevo con 30 trails), se puede pedir a Claude en el proyecto que prepare un archivo JSON con el formato de importación y subirlo en **Datos → Importar**.

## Modo demo

El panel está conectado a la base de datos real. El **modo demo** sigue disponible en `editor/?demo` (o con el enlace «Ver la demo» de la pantalla de entrada): se elige un perfil (administración, coordinadora o guía local) y los cambios se guardan solo en ese navegador. Sirve para probarlo y enseñarlo en presentaciones sin tocar los datos reales. Trae precargados los 24 trails, los 7 cotos y las cacerías del piloto de Ride Bierzo.

## Pasar a producción (unos 15 minutos)

1. Crea una cuenta y un proyecto en [supabase.com](https://supabase.com). El plan gratuito basta para el piloto. Elige una región europea (por ejemplo, Frankfurt o París).
2. En el proyecto, abre **SQL Editor**, pega el contenido de `supabase/schema.sql` y pulsa **Run**.
3. En **Settings → API**, copia la *Project URL* y la clave publicable (`sb_publishable_…`) en `editor/config.js`. **Nunca** pongas ahí la clave secreta (`sb_secret_…` o *service_role*).
4. En **Authentication → URL Configuration**, añade la dirección del panel como *Site URL* y en *Redirect URLs*.
5. Abre el panel, pulsa «Crear cuenta de editor» con tu email y confírmalo.
6. Hazte administrador: en el SQL Editor ejecuta `update public.perfiles set rol = 'admin' where email = 'tu@email.com';`
7. En el panel, ve a **Datos → Cargar datos iniciales** para subir los trails de Ride Bierzo.
8. Invita a los guías: que se registren en el panel y asígnales rol y destino en **Equipo**.

Opcional, para el asistente automático: instala la [CLI de Supabase](https://supabase.com/docs/guides/cli), ejecuta `supabase functions deploy asistente` y `supabase secrets set ANTHROPIC_API_KEY=...`, y pon `ASISTENTE_IA: true` en `editor/config.js`.

## Archivos

| Archivo | Qué es |
|---|---|
| `editor/index.html`, `app.js`, `styles.css` | El panel. HTML y JavaScript sin compilación: se edita y se publica tal cual. |
| `editor/store.js` | Lectura y escritura de datos (modo demo o Supabase). |
| `editor/monitor.js` | Monitorización: modelo de datos simulados, gráficos y simuladores. |
| `editor/vendor/leaflet-heat.js` | Mapa de calor (leaflet.heat 0.2.0, licencia BSD-2, incluida en `vendor/`). |
| `editor/geo.js` | Lectura de GPX/KML/GeoJSON, distancias, desniveles y perfil. |
| `editor/config.js` | Configuración: conexión a Supabase y asistente. |
| `editor/semilla.json` | Datos iniciales de Ride Bierzo. Se regenera con `python3 tools/generar-semilla.py`. |
| `supabase/schema.sql` | Tablas, permisos por rol, historial y almacenamiento. |
| `supabase/functions/asistente/` | Asistente de redacción opcional con Claude. |

## Cómo llega a la app

La app pública lee en directo de Supabase lo publicado: estado de destinos y trails, avisos generales, trails nuevos o editados (nombre, ficha, trazado, fotos y vídeo), cotos, cacerías y avisos del audioguiado. No hace falta publicar versión ni exportar archivos.

- Si no hay conexión, o la base de datos aún no tiene destinos publicados, la app sigue con los datos incluidos (`data/`) y `estado.json`.
- Un trail nuevo solo aparece si su **zona** existe ya en la app (Gran Corta, Galaxy oeste/este, La Colmena). Añadir zonas o destinos nuevos todavía requiere tocar `src/template.html`.
- Si un destino ya tiene trails en el panel, los trails que el panel no publica dejan de mostrarse en la app.
- **Datos → Exportar para la app actual** sigue disponible como copia de seguridad.

## Liquidación del cashback

Sección **Liquidación cashback** (administración y coordinadores): cifras de cada prestador por mes, emitir con nº de factura, marcar cobrada y descargar CSV. En la ficha de cada comercio se fija el reparto (ciclista, senderos, plataforma) y quién puede entrar en el modo prestador de la app. Detalles y activación en `docs/CASHBACK.md`.
