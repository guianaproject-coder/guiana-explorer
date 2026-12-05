# Código fuente de Guiana Explorer (demo)

- `src/template.html`: la app (HTML, CSS y JavaScript). Los marcadores `__LEAFLETCSS__`, `__DATA__` y `__COTOS__` se rellenan al montar.
- `src/leaflet.css`: estilos de Leaflet que se incrustan.
- `src/qrcode.min.js`: generador de códigos QR (qrcode-generator de Kazuhiko Arase, licencia MIT). Se incrusta donde está el marcador `__QR__`.
- `src/build.py`: monta `index.html` uniendo la plantilla con los datos de `data/`.
- `data/`: senderos por zona (Gran Corta, Galaxy Park, La Colmena) y cruce con cotos de caza.
- `assets/`: logotipo.

Montar: desde `src/`, ejecutar `python3 build.py` y copiar el `index.html` resultante a la raíz del repositorio (que es lo que publica GitHub Pages).

## Pestaña Ahorro (calculadora de descuentos)

Está en `src/template.html`, bloque «Ahorro: calculadora de descuentos». Tiene dos modos:

- **Con servidor** (por defecto, si `editor/config.js` tiene la URL y la clave de Supabase y se ha ejecutado `supabase/ahorro.sql`): las operaciones, los puntos, los vales y el cierre del mes son reales. El servidor calcula el descuento y la comisión con el acuerdo guardado en la ficha del comercio; el móvil solo enseña y confirma.
- **Demo** (sin configuración, o abriendo la app con `?demo` en la dirección): datos de ejemplo guardados solo en el móvil (`ge_ahorro_v1`).

Pantallas: `#ahorro`, `#premios`, `#confirmar?o=<código>` (cliente) y `#comercio`, `#comercio-mes`, `#comercio-especie` (comercio; la última sigue siendo un ejemplo).

Cómo funciona con servidor:

- El comercio entra con email y contraseña (Supabase Auth). La sesión queda en `ge_ses_comercio`. Su comercio sale de la tabla `comercio_usuarios`.
- `op_crear` guarda la venta y devuelve un código de 8 caracteres. El QR es solo `…#confirmar?o=<código>`. Caduca a los 15 minutos y solo se confirma una vez.
- El cliente no tiene cuenta: su móvil guarda un identificador secreto (`ge_cliente`). Su código de invitación es público (`ref`). Los enlaces de invitación son `…#inv=<ref>` (se guarda en `ge_ref`).
- El móvil del comercio consulta `op_ver` cada 2,5 s y muestra «El cliente ha confirmado».
- Puntos: 10 por euro ahorrado. Invitar a un amigo da 100 puntos al que invita cuando el amigo confirma su primera compra (ticket mínimo 10 €, máximo 10 bonus cada 30 días). Todo en `ahorro_config`.
- Las tablas están cerradas (RLS sin políticas); todo pasa por funciones `security definer` que comprueban sus propios permisos.
- Para activarlo: `docs/AHORRO-ACTIVAR.md`.
