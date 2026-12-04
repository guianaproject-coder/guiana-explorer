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
