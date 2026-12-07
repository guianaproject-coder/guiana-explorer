# Código fuente de Guiana Explorer (demo)

- `src/template.html`: la app (HTML, CSS y JavaScript). Los marcadores `__LEAFLETCSS__`, `__DATA__` y `__COTOS__` se rellenan al montar.
- `src/leaflet.css`: estilos de Leaflet que se incrustan.
- `src/qrcode.min.js`: generador de códigos QR (qrcode-generator de Kazuhiko Arase, licencia MIT). Se incrusta donde está el marcador `__QR__`.
- `src/build.py`: monta `index.html` uniendo la plantilla con los datos de `data/`.
- `data/`: senderos por zona (Gran Corta, Galaxy Park, La Colmena) y cruce con cotos de caza.
- `assets/`: logotipo.

Montar: desde `src/`, ejecutar `python3 build.py` y copiar el `index.html` resultante a la raíz del repositorio (que es lo que publica GitHub Pages).

## Pestaña Ahorro (calculadora de descuentos)

Demo sin servidor: los datos se guardan solo en el móvil (localStorage, clave `ge_ahorro_v1`). Está en `src/template.html`, bloque «Ahorro: calculadora de descuentos».

- `#ahorro`, `#premios`, `#confirmar?...`: lado cliente.
- `#comercio`, `#comercio-mes`, `#comercio-especie`: lado comercio.
- El QR contiene un enlace `#confirmar?c=comercio&i=importe&d=descuento&k=tipo&id=operacion&t=hora`. Caduca a los 15 minutos y cada `id` solo se confirma una vez en cada móvil.
- Al no haber servidor, el comercio no ve la confirmación y el enlace se puede manipular. Para producción hay que validar y guardar cada operación en la base de datos.

## Dos entornos: Explorador y En destino

La app tiene dos entornos (`.app[data-env]`, lo pone `envSet()` al cambiar de vista):

- **Explorador** (`#explorer`, `#territorio`, `#guia`): fuera de destino. Fondo papel, mapa macro esquemático, carrusel de territorios con promociones y ficha de territorio con planificación y mapas sin conexión. «Entrar en Ride Bierzo» muestra la pantalla de llegada; si el permiso de ubicación ya está concedido y estás a menos de 15 km de un trail, aparece sola.
- **En destino** (el resto): el mapa es la portada (`#mapa`), con barra superior (menú, actividad, buscar), «Rutas cerca» (lista ordenada por distancia y trazados en el mapa) y «Servicios». La barra inferior de pestañas se sustituye por el menú lateral, que lleva el acceso al Explorador y «Ayuda y emergencia» (`#ayuda`: 112, compartir ubicación, coordenadas y aviso de llegada, de momento solo en el móvil).

En destino, justo bajo la franja hay una barra fija (`.dbar`) igual en todas las pantallas: menú a la izquierda, «Ride Bierzo · actividad» en el centro, buscador y escudo de ayuda a la derecha. Abajo va solo la acción principal de cada pantalla.

La franja superior (brújula, carrusel, altitud) se mantiene en todo; cambia de color en la ficha de trail (terracota) y en navegación (noche). Si se abrió el modo destino en las últimas 12 horas, la app arranca en `#mapa`.

Audioguía: el briefing inicial se puede saltar tocando el aviso; entonces deja de sonar al empezar (preferencia `brf` en `ge-ag-cfg`) hasta que se pulse «📋 Briefing».

## Funciones nuevas en `src/extras.html` (dic 2026)

Para no tocar más de lo necesario la plantilla, las pantallas nuevas viven en `src/extras.html`. `build.py` mete la parte de vistas (entre `<!--VISTAS-->` y `<!--SCRIPT-->`) donde está `__EXTRAS_VIEWS__` y el script donde está `__EXTRAS_JS__` (dentro del bloque del script principal, así ve `$`, `byId`, `toast`, `ROUTE`...). `route()` llama a `exOn(v)` al entrar en cada vista.

Vistas: `#programas`, `#programa`, `#autor`, `#certificado`, `#fondo`, `#guardianes`, `#impacto`, `#campos`. Además añade el botón de ayuda (mantener 3 s) y la detección de caída simulada en `#ayuda`, «Cuidado por» en la ficha de Trilobite y el sello en `#gran-corta`. Son pantallas de demostración sin servidor, marcadas «Demo» o «Simulación».

Ficha inferior del mapa (`#sheet`): lleva un asa arriba («▾ Ver mapa» / «▴ Ver detalle»). Tocarla o deslizarla pliega la ficha y deja ver el mapa; al arrastrar el mapa, la ficha se pliega sola.
