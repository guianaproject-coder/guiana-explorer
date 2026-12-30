# Código fuente de Guiana Explorer (demo)

- `src/template.html`: la app (HTML, CSS y JavaScript). Los marcadores `__LEAFLETCSS__`, `__DATA__`, `__COTOS__` e `__I18N__` se rellenan al montar.
- `src/i18n/`: un diccionario por idioma (`en.json`). Ver «Idiomas».
- `src/leaflet.css`: estilos de Leaflet que se incrustan.
- `src/qrcode.min.js`: generador de códigos QR (qrcode-generator de Kazuhiko Arase, licencia MIT). Se incrusta donde está el marcador `__QR__`.
- `src/build.py`: monta `index.html` uniendo la plantilla con los datos de `data/`.
- `data/`: senderos por zona (Gran Corta, Galaxy Park, La Colmena) y cruce con cotos de caza.
- `assets/`: logotipo.

Montar: desde `src/`, ejecutar `python3 build.py` y copiar el `index.html` resultante a la raíz del repositorio (que es lo que publica GitHub Pages). Al montar, `build.py` dice cuántos textos faltan por traducir en cada idioma.

## Cashback (pestaña Ahorro)

Sistema base: QR del ciclista, modo prestador, confirmación y liquidación mensual. Todo explicado en `docs/CASHBACK.md`.

- `src/cashback.js`: motor compartido por la app (se incrusta donde está `__CASHBACK__`) y el panel (`editor/index.html` lo carga). Modo servidor (Supabase, `supabase/cashback.sql`) y modo prueba (este navegador, prestadores ficticios; `?prueba` en la app, `?demo` en el panel).
- `src/jsqr.min.js`: lector de QR (jsQR, Apache 2.0) que la app descarga solo si el navegador no trae lector propio.
- Vistas de la app: `#ahorro`, `#miqr`, `#confirmar?op=…` (ciclista); `#cobrar`, `#cobrar-mes` (prestador). Bloque «Cashback: sistema base» en `src/template.html`.
- Panel: sección «Liquidación cashback» y tarjeta «Modo prestador» en la ficha del comercio (`editor/app.js`).

## Cuenta del ciclista (`#cuenta`)

Registro sin contraseña (código por email) para no perder los tokens al cambiar de móvil. La app se sigue usando sin cuenta. Todo explicado en `docs/CUENTAS.md`.

- `src/cuenta.js`: motor (servidor Supabase con `supabase/ciclistas.sql`, o modo prueba con el código 123456). Se incrusta donde está `__CUENTA__`.
- `src/cuenta.html`: la pantalla «Tu cuenta» y las tarjetas que invitan a registrarse en `#ahorro`, `#confirmar` y `#ayuda`. `build.py` la mete igual que `extras.html` (`__CUENTA_VIEWS__` y `__CUENTA_JS__`).

## Dos entornos: Explorador y En destino

La app tiene dos entornos (`.app[data-env]`, lo pone `envSet()` al cambiar de vista):

- **Explorador** (`#explorer`, `#territorio`, `#guia`): fuera de destino. Fondo papel, mapa macro esquemático, carrusel de territorios con promociones y ficha de territorio con planificación y mapas sin conexión. «Entrar en Ride Bierzo» muestra la pantalla de llegada; si el permiso de ubicación ya está concedido y estás a menos de 15 km de un trail, aparece sola.
- **En destino** (el resto): el mapa es la portada (`#mapa`), con barra superior (menú, actividad, buscar), «Rutas cerca» (lista ordenada por distancia y trazados en el mapa) y «Servicios». La barra inferior de pestañas se sustituye por el menú lateral, que lleva el acceso al Explorador y «Ayuda y emergencia» (`#ayuda`: 112, compartir ubicación, coordenadas y aviso de llegada, de momento solo en el móvil).

En destino, justo bajo la franja hay una barra fija (`.dbar`) igual en todas las pantallas: menú a la izquierda, «Ride Bierzo · actividad» en el centro, buscador y escudo de ayuda a la derecha. Abajo va solo la acción principal de cada pantalla.

La franja superior (brújula, carrusel, altitud) se mantiene en todo; cambia de color en la ficha de trail (terracota) y en navegación (noche). Si se abrió el modo destino en las últimas 12 horas, la app arranca en `#mapa`.

Audioguía: el briefing inicial se puede saltar tocando el aviso; entonces deja de sonar al empezar (preferencia `brf` en `ge-ag-cfg`) hasta que se pulse «📋 Briefing».

## Idiomas

La app está en español (texto fuente) e inglés. El selector está arriba en el Explorador (ES · EN) y en el menú del destino. También se puede abrir directamente en un idioma con `?lang=en` en el enlace (por ejemplo `https://guianaproject-coder.github.io/guiana-explorer/?lang=en`). Orden: lo que pide el enlace, lo último elegido en la app (se guarda en el móvil), el idioma del móvil (español, catalán, gallego o euskera → español; cualquier otro → inglés).

- **Textos de la interfaz**: en el código se escriben en español dentro de `_('…')`, con huecos `{n}` para los datos (`_('Quedan {d}',{d:…})`). El HTML fijo no hace falta marcarlo: se traduce solo al arrancar. Cambiar de idioma recarga la app.
- **Diccionario**: `src/i18n/<código>.json` = `{"texto en español": "traducción"}`. Lo que falte se ve en español.
- **Contenido de cada trail** (descripción, aviso, acceso, nombre si tiene parte traducible): campo `traducciones` en `data/…`, con la misma forma que usa el panel de editores (`{"en":{"descripcion":"…"}}`). Si el trail viene del panel (Supabase), sus traducciones mandan. Tipo de trail, elementos y sentido salen del diccionario.
- **Audioguía**: los avisos automáticos y el briefing se generan en el idioma elegido y con una voz de ese idioma. Los avisos escritos por el guía en el panel usan su traducción si la tienen.
- **Añadir rumano**: copiar `src/i18n/en.json` a `src/i18n/ro.json`, traducir los valores y montar. El idioma aparece solo en el selector en cuanto su diccionario tiene textos (en `LANGS` ya está `ro`). Para los trails, añadir `"ro"` dentro de `traducciones`.

## Territorios y países

Estructura: país › territorio › destino › zona › sector › senderos. En `src/template.html`, junto a `DEST`:

- `PAISES`: cada país con los servicios oficiales que existen allí (`ign`: mapas del IGN y descarga sin conexión; `caza`: consulta de cotos de la Junta de Castilla y León). Rumanía ya está dada de alta sin esos servicios.
- `TERR`: territorios (Ride Bierzo, Campos Cycling…), con su país, región y destinos.
- `DEST`: cada destino lleva `pais` y `terr`.

Para abrir una zona en Rumanía: datos de los senderos en `data/<zona>/trails.json` (con `dest` y `zona`), el destino en `DEST` con `pais:'RO'`, su territorio en `TERR` y la zona en `DEST[…].zonas`. El aviso de coto en tu posición solo se consulta en países con `caza:'idecyl'`. El tiempo (Open-Meteo) usa ya la zona horaria del lugar.

## Funciones nuevas en `src/extras.html` (dic 2026)

Para no tocar más de lo necesario la plantilla, las pantallas nuevas viven en `src/extras.html`. `build.py` mete la parte de vistas (entre `<!--VISTAS-->` y `<!--SCRIPT-->`) donde está `__EXTRAS_VIEWS__` y el script donde está `__EXTRAS_JS__` (dentro del bloque del script principal, así ve `$`, `byId`, `toast`, `ROUTE`...). `route()` llama a `exOn(v)` al entrar en cada vista.

Vistas: `#programas`, `#programa`, `#autor`, `#certificado`, `#fondo`, `#guardianes`, `#impacto`, `#campos`. Además añade el botón de ayuda (mantener 3 s) y la detección de caída simulada en `#ayuda`, «Cuidado por» en la ficha de Trilobite y el sello en `#gran-corta`. Son pantallas de demostración sin servidor, marcadas «Demo» o «Simulación».

Ficha inferior del mapa (`#sheet`): lleva un asa arriba («▾ Ver mapa» / «▴ Ver detalle»). Tocarla o deslizarla pliega la ficha y deja ver el mapa; al arrastrar el mapa, la ficha se pliega sola.

- **Tiendas de bici del Bierzo** (`data/servicios/bici-bierzo.json`): listado de muestra de tiendas, talleres y alquiler de bici que `build.py` incrusta en `__BICI__`. Se suman a los servicios de OpenStreetMap en la categoría «Bici» (quitando duplicados a menos de 250 m). Ninguna tiene acuerdo con Guiana. Campo `fuente`: `web` (confirmado en su web) o `directorio`; `aprox`: coordenadas de la calle, no del portal.

## Modo prueba de la audioguía (`#prueba`, dic 2026)

Pantalla privada para probar la audioguía con tracks propios. Se abre con `…/guiana-explorer/#prueba`; desde ese momento aparece «Pruebas de audioguía» en el menú de ese aparato.

- **Privacidad**: el track se guarda solo en el aparato (`localStorage`, clave `ge-prueba`). No se sube al repositorio ni a ningún servidor. Para generar la audioguía se consulta la altitud (Open-Meteo, si el archivo no la trae) y los puntos de interés a menos de 80 m (OpenStreetMap vía Overpass, y el resumen de Wikipedia en español si el punto lo enlaza). **No subir nunca tracks personales a `data/`.**
- **Carga**: GPX, KML o KMZ (el KMZ se descomprime en el navegador). También un paquete `.json` exportado desde otro aparato (track + avisos editados), para pasar el trabajo del ordenador al móvil.
- **Automático**: los tracks de prueba se añaden a `T` al arrancar (marcados `prueba`), así que usan la misma ficha, navegación, simulación y audioguía que los senderos. Además de las reglas de siempre, `agBuild` añade giros (45-150°, media vuelta en las idas y vueltas) solo en tracks de prueba, y puntos de interés (`t.poi`): aviso corto en marcha («A tu derecha: …») y la historia larga cuando paras.
- **Editar**: en la ficha, «✎ Editar audioguía». Con ✎ se cambia texto, tipo, punto (metros desde la salida) o se quita cualquier aviso. Un automático editado se guarda como aviso del guía y el automático queda quitado (`ge-ag-ov-<id>`); «Restaurar» lo devuelve.
- **Ficha del segmento**: «✎ Datos de la ficha» cambia nombre, dificultad, sentido, tipo, elementos, descripción, aviso y acceso. «⇄ Invertir sentido» da la vuelta al track (borra sus avisos editados, que dejan de cuadrar).
- **Rutas de prueba** (`ge-prueba-rutas`): segmentos en orden con nombre. Se simulan, navegan con GPS, dan briefing y GPX con las mismas funciones que las rutas de la app. Avisa si hay saltos entre segmentos o si uno parece ir al revés. Los avisos editados en cada segmento se aplican también dentro de la ruta.
- **Ida y vuelta**: crea una copia que va hasta el punto más lejano de la salida y vuelve por el mismo camino.
- **Registro**: cada aviso que suena (posición prevista, posición real, precisión del GPS, velocidad) se guarda en `ge-ag-log` y se descarga en CSV desde `#prueba`.

## Trazador, cruces y órdenes sobre el terreno (dic 2026)

- **Trazador** (`#trazar`, pantalla completa en PC): grafo de caminos de OpenStreetMap (Overpass, se carga por zonas) y ruta por A* con preferencia por pistas y sendas (`OGFX`). Puntos arrastrables, línea recta para sendas que no están en el mapa, cerrar vuelta, invertir. Guarda como segmento de prueba con `t.cruces`.
- **Cruces** (`ogCruces`): nodos con 3 o más ramas por los que pasa el track. Orden si el giro es de 35° o más; «sigue recto / mantente a la…» si otra rama sale parecida o cambias de vía; si no, el cruce queda sin orden. «✚ Detectar cruces» lo hace con cualquier segmento cargado (GPX/KMZ).
- **Roadbook y voz**: `jn()` usa los cruces (`t.cruces` y avisos del guía con `an`) además de los cambios de sendero, así la flecha y la voz apuntan al mismo cruce. En la audioguía, los cruces sustituyen a los giros geométricos de los tracks de prueba.
- **Sobre el terreno**: botón «✚ Marcar» durante la navegación y pantalla `#grabar` (graba con GPS, guarda en `ge-grab` por si se cierra). Panel de 12 botones grandes (`MKB`): flechas, giros cerrados, media vuelta, peligro, interés, agua, parada. Navegando, la orden se guarda como aviso del guía del sendero (`terreno:1`, con `an` para la flecha); grabando, las flechas van a `t.cruces` y el resto a avisos del guía.

## Sentido, traza y puntos durante la ruta (26 dic 2026)

- **Arranque** (`navPlace`, panel `#navr`): se empieza desde cualquier punto a menos de 60 m del trazado, eligiendo sentido. En una circular (`nav.loop`: salida y llegada a menos de 60 m) el trazado se gira (`cutTs`) para salir de ahí y hacer la vuelta entera, o se acaba en la salida original (`nav.fin='orig'`).
- **Sentido**: `navMake()` reconstruye lo que se navega desde `nav.base` + `nav.rev` + `nav.cut`. Al invertir, `flipT` da la vuelta a cruces y flechas (sin el nombre de la vía, que era el del otro sentido) y `agGuiaR` a los avisos del guía. Los cruces detectados desde la versión 35 guardan también la orden del sentido contrario (`rtxt`).
- **Vas al revés** (`navDir`): mide el rumbo real con dos tramos seguidos de 20 m o más. La app nunca da la vuelta a la ruta sola: avisa una vez y ofrece «Cambiar el sentido» o «No avisar más». En sentido único repite cada 30 s hasta que se silencia y no deja invertir.
- **Traza** (`TRK`): se graba siempre al navegar con GPS, en azul sobre la ruta. En curso vive en `localStorage` (`ge-salida`), con el estado de la navegación, y al reabrir la app se ofrece «Seguir desde aquí» (16 h). Al acabar pasa a IndexedDB (`ge-diario`, almacenes `sal` y `med`) y se ve en `#salidas` (mapa, GPX, borrar).
- **Puntos** («✚ Añadir»): «Para mí» se queda en la salida; «Para la guía» además se guarda como aviso del guía en el sendero, en ese aparato. Fotos (2048 px) y notas de voz (3 min) van a `med`. **Nada de esto sale del aparato ni debe subirse al repositorio.**
- El service worker no recarga la app mientras se navega con GPS.
- **Elegir sentido al arrancar**: la app no supone ninguno (el orden del track no dice hacia dónde va el ciclista). Los botones muestran el rumbo; si ya se mueve, `navGuess` propone el suyo.
- **Versión**: `VER` sale de `sw.js` al montar (subir `ge-vNN` antes de `build.py`) y se ve al final del menú. `verCheck` busca una más nueva al abrir o volver a la app.
- **GPS perdido** (`gpsDog`, `navBack`): con la pantalla bloqueada el navegador no da GPS. A los 12 s sin posición se callan las órdenes y se apaga la flecha; al volver se reinicia el GPS, se busca el punto del trazado y se da por pasado lo de atrás.
- **Modo bolsillo** (`#pk`): pantalla negra que ignora toques (se sale deslizando) con la pantalla encendida, para llevar el móvil guardado. Seguir con la pantalla bloqueada exige app nativa.
- **Cruces, no curvas** (Marcos, 26 dic 2026): las curvas del camino no se cantan ni salen en el roadbook (solo curvas muy cerradas bajando, como peligro). Lo principal es el próximo cruce y el rato sin cruces (`nextUp`, `calmTxt`, `etaS`); preaviso a 150 m. En tracks propios los cruces se buscan solos al navegar (`czAuto`, OpenStreetMap). Son una base: si OSM no tiene un camino, ese cruce falta. Si menos del 85 % del track va por caminos del mapa (`czp`), o no se han podido cargar, la app no dice nunca «sin cruces» (`czFull`).
- **Revisión del guía en el terreno**: en «✚ Añadir», el cruce más cercano se da por bueno o se quita (`ge-cz-<id>`), y una flecha «Para la guía» a menos de 35 m lo sustituye. Va en el paquete exportado.
- **Rutas cargadas siempre a la vista** (Marcos, 28 dic 2026): los tracks propios a más de 30 km de un destino (`lejos`) no salen en el mapa general, y al reabrir la app parecía que se habían perdido. Ahora salen al abrir (`misRut`, con «Navegar») y los primeros en «Rutas cerca». Segunda copia en IndexedDB `ge-rutas` (`prCopia`/`prRecup`).
- **Puesta de sol y viento donde estés** (Marcos, 28 dic 2026): `sunset` calcula la hora en el móvil; `wpSet` recibe cada posición. Sin ubicación usa la última de hoy (`ge-pos`, redondeada a ~1 km) o Fabero, y lo indica.

## Zoom del perfil (28 dic 2026)

- `d.v` es la ventana visible en metros (`[0, d.L]` = ruta entera). `pwView` la cambia y `pwAx` recoloca iconos, avisos (`data-at`) y kilómetros.
- **Al planificar**: pellizcar amplía (mínimo 200 m), arrastrar mueve, un toque marca el punto, doble toque amplía ahí o vuelve a la ruta entera (también «Ver entera»). En ordenador, Ctrl + rueda. El tramo visible se resalta en el mapa (`pwHl`). La altura se ajusta al tramo, con 20 m como mínimo.
- **Navegando** (`opt.nav`): sin pellizco. El botón (`npNear`) cambia entre la ruta entera y los próximos 2 km desde tu posición, en el roadbook y en el mapa a la vez. No sale en rutas de menos de 2 km.
- **Mapa libre al navegar** (Marcos, 28 dic 2026): al arrastrar o pellizcar, `nav.free` para el centrado y sale «◎ Centrar» (`navFree`, `meCenter`); no vuelve solo. «Añadir» y «Bolsillo» van en columna a la derecha en el mapa y se esconden con una hoja abierta; en el roadbook siguen abajo.
- **Norte o marcha arriba** (Marcos, 28 dic 2026): botón `#oribtn` al navegar, se recuerda en `ge-orient` (de entrada, norte). Leaflet no gira: `rotSync` gira `#map` con CSS dentro de `#mapw`, y `rotInit` corrige gestos, iconos, globos y etiquetas (usa métodos internos de Leaflet 1.9.4: revisar si se cambia de versión). Los nombres impresos en el mapa base giran con él.
- **Llegar a la ruta** (Marcos, 30 dic 2026): lejos del trazado se elige punto más cercano (de entrada), salida o un punto tocado en el mapa (`nav.dst`, `apUpd`, `apPick`). Distancias en línea recta; «Cómo llegar» abre Google Maps con ese punto. Con salida o punto elegido, cruzar antes el trazado no arranca la navegación.
- **Color de la ruta por pendiente** (Marcos, 30 dic 2026): al navegar y en la ficha de los tracks propios, naranja sube (rojo desde el 9 %), lima llano, celeste baja, en el sentido elegido (`slRuns`, `slLines`). Los senderos publicados siguen con su color de dificultad en el mapa general y en su ficha.

## Senderos cerrados, caza sin datos y otras actividades (30 dic 2026)

- **Cerrados**: `cerrados(ts)` y `cerrH(ts)` pintan el aviso rojo en la ficha, la hoja del mapa y el panel de salida, donde «No entrar» es el botón principal y «Empezar aunque esté cerrado» el secundario. La audioguía lo dice con prioridad de seguridad (`agBuild`, `cerr`); `agCerr` lo hace sonar si empiezas dentro o si lo cierran mientras navegas. `progRender` corta el consejo de primera visita en el primer sendero cerrado.
- **Caza**: en temporada, si `E.actualizado` tiene más de `CZ_DIAS` (4) días, el planificador no dice «no hay cacerías avisadas», sino que faltan datos recientes. Guardar en el panel del gestor renueva la fecha.
- **Actividades sin contenido** en el Explorador: chip `.prox` con `data-toast`. Al abrir una, quitar la clase y el aviso.
