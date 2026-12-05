# Código fuente de Guiana Explorer (demo)

- `src/template.html`: la app (HTML, CSS y JavaScript). Los marcadores `__LEAFLETCSS__`, `__DATA__` y `__COTOS__` se rellenan al montar.
- `src/leaflet.css`: estilos de Leaflet que se incrustan.
- `src/qrcode.min.js`: generador de códigos QR (qrcode-generator de Kazuhiko Arase, licencia MIT). Se incrusta donde está el marcador `__QR__`.
- `src/build.py`: monta `index.html` uniendo la plantilla con los datos de `data/`.
- `data/`: senderos por zona (Gran Corta, Galaxy Park, La Colmena) y cruce con cotos de caza.
- `assets/`: logotipo.

Montar: desde `src/`, ejecutar `python3 build.py` y copiar el `index.html` resultante a la raíz del repositorio (que es lo que publica GitHub Pages).

## Cashback (pestaña Ahorro)

Sistema base: QR del ciclista, modo prestador, confirmación y liquidación mensual. Todo explicado en `docs/CASHBACK.md`.

- `src/cashback.js`: motor compartido por la app (se incrusta donde está `__CASHBACK__`) y el panel (`editor/index.html` lo carga). Modo servidor (Supabase, `supabase/cashback.sql`) y modo prueba (este navegador, prestadores ficticios; `?prueba` en la app, `?demo` en el panel).
- `src/jsqr.min.js`: lector de QR (jsQR, Apache 2.0) que la app descarga solo si el navegador no trae lector propio.
- Vistas de la app: `#ahorro`, `#miqr`, `#confirmar?op=…` (ciclista); `#cobrar`, `#cobrar-mes` (prestador). Bloque «Cashback: sistema base» en `src/template.html`.
- Panel: sección «Liquidación cashback» y tarjeta «Modo prestador» en la ficha del comercio (`editor/app.js`).
