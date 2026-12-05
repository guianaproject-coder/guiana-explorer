# Cashback: sistema base

Lo mínimo para empezar las pruebas de desarrollador y, después, un piloto con 3-5 prestadores en Fabero. No hay pagos reales: **Guiana no toca el dinero**. El prestador cobra con su TPV, efectivo o Bizum, como siempre; la app solo registra el importe y aplica el descuento.

## Las cuatro piezas

| Pieza | Dónde | Qué hace |
|---|---|---|
| **QR del ciclista** | App → Cashback → *Enseñar mi QR* (`#miqr`) | Un QR que cambia cada minuto. Se genera en el móvil, **sin cobertura**. Debajo lleva el código en texto por si no se puede escanear. |
| **Modo prestador** | App → Cashback → *Modo prestador* (`#cobrar`) | El prestador entra con su email y contraseña, escanea el QR con la cámara (o teclea el código), teclea el importe del ticket y puede cambiar el descuento de esa venta. |
| **Confirmación del ciclista** | Le salta sola en su móvil (`#confirmar`) | Ve el importe, su descuento, lo que paga y los tokens. Confirma o dice que no es correcto (el importe no coincide / no ha hecho esa compra). Solo lo confirmado cuenta. |
| **Liquidación mensual** | Panel de gestores → *Liquidación cashback* | Por prestador y mes: compras, ventas, descuentos, aportación a senderos, a la plataforma, IVA y total. Emitir (con nº de factura), marcar cobrada, reabrir y CSV. El prestador ve lo suyo en *Tu mes*. |

## Reglas

- **Reparto** por prestador (ficha del comercio en el panel): descuento al ciclista (el prestador puede cambiarlo en cada venta, hasta el máximo), % a senderos y % a la plataforma. Por defecto 1 % y 1 %.
- **Factura mensual** al prestador = senderos + plataforma (+ IVA, a confirmar con la gestoría). El descuento del ciclista no pasa por Guiana: lo aplica el prestador en caja.
- **Tokens** = registro de lo aportado a los senderos: 1 token por céntimo. No son dinero, no se canjean ni se transfieren. Valen un año desde el último consumo; cada compra nueva en la red prorroga todo el saldo un año más. Los caducados quedan anotados aparte.
- **Plazos**: el código del QR vale 10 minutos; el ciclista tiene 15 minutos para confirmar; si no, la venta caduca y no cuenta.
- **Frenos**: cada QR sirve para una sola compra (si el ciclista la rechaza, se puede volver a usar para corregir); máximo 6 compras por ciclista y día y 3 en el mismo prestador; importe máximo 1.000 €; 30 QR erróneos en una hora bloquean al prestador un rato.
- Un mes se liquida a partir del día 1 del mes siguiente. Una liquidación emitida queda fija (es la de la factura).

Todos los números se cambian en la tabla `cb_config` sin tocar la app, por ejemplo:

```sql
update public.cb_config set confirmar_min = 20, max_ops_dia = 8;
update public.cb_config set fase = 'piloto';   -- al pasar de pruebas a piloto
```

## Modo prueba (sin servidor)

Sirve para probarlo todo en un solo móvil o navegador, con tres **prestadores ficticios**. Los datos se guardan solo en ese navegador.

- App: añade `?prueba` a la dirección (por ejemplo `…/guiana-explorer/?prueba#ahorro`), o pulsa *Usar modo prueba* al final de la pestaña Cashback.
- En *Mi QR* hay un botón **Probar como prestador en este móvil**, y en la venta registrada otro **Probar como ciclista en este móvil**.
- Panel: `editor/?demo` → *Liquidación cashback*. Las compras hechas en la app en modo prueba (mismo navegador) aparecen aquí. El botón *Generar compras de ejemplo del mes pasado* rellena un mes para probar emitir, cobrar y el CSV.

Si la app está configurada con Supabase pero el SQL del cashback aún no se ha ejecutado, la app pasa sola a modo prueba y lo dice.

## Activarlo en Supabase (pruebas con dos móviles)

**Crea tablas y funciones en la base de datos real. Hazlo tú, con tu cuenta.**

1. Supabase → SQL Editor → ejecuta `supabase/cashback.sql` entero (después de `schema.sql`). Se puede repetir sin problema. No toca los datos que ya hay: solo añade tablas `cb_…` y dos columnas a `comercios` (`pct_senderos`, `pct_plataforma`).
2. En el panel, ficha del comercio (puede ser uno ficticio para las pruebas): estado **Adherido**, descuento al ciclista y reparto.
3. La persona del prestador crea su cuenta en el panel («Crear cuenta») y confirma el email. En la ficha del comercio, tarjeta **Modo prestador**, escribe su email y pulsa *Dar acceso*.
4. Esa persona abre la app → Cashback → Modo prestador → entra con su email y contraseña.

La liquidación la ven el administrador (todos los prestadores) y los coordinadores (los de sus destinos).

## Guion de pruebas de desarrollador

1. Móvil A (ciclista): Cashback → *Enseñar mi QR*.
2. Móvil B (prestador): Modo prestador → *Abrir la cámara* → escanear → teclear 56 → *Registrar*.
3. En A salta la confirmación: 56,00 €, descuento, pagas, tokens → *Es correcto*. En B aparece «Confirmado. Cobra …».
4. Repetir con *No es correcto* → B ve el motivo → *Corregir el importe*.
5. Dejar una venta sin confirmar 15 minutos → caduca.
6. Volver a escanear el mismo QR enseguida → «ya se ha usado».
7. Modo avión en A: el QR sigue funcionando; la confirmación llega al recuperar cobertura (si pasa de 15 minutos, caduca).
8. B → *Tu mes*. Panel → *Liquidación cashback*: el mes en curso no se puede emitir; el anterior sí.
9. Al acabar: panel → Liquidación → *Borrar datos de prueba* (solo con `fase = 'pruebas'`).

## Qué queda fuera de este sistema base

- Adeudo SEPA (la factura se hace fuera; el panel da las cifras y el CSV).
- Pase de Apple/Google Wallet con el QR.
- Usar los tokens como descuento en otra visita (segunda versión, tras el piloto).
- Los premios canjeables por puntos y el pago de la comisión en especie de la demo anterior: chocan con que el token no se canjee y se han quitado de la app.

## Cómo está hecho

- `supabase/cashback.sql`: tablas cerradas (RLS sin políticas) y funciones `security definer` que comprueban permisos. El servidor calcula descuento, aportaciones y tokens; la app no puede falsearlos.
- El ciclista no tiene cuenta: su móvil guarda una llave secreta (`ge_cb_id`). El QR lleva solo su identificador público (8 caracteres) y un código de 6 cifras que cambia cada minuto, firmado con esa llave (HMAC-SHA256). El servidor comprueba la firma. La llave nunca sale en el QR. Si el ciclista borra los datos del navegador, empieza con un identificador nuevo.
- `src/cashback.js`: motor compartido por la app y el panel, con los dos modos (servidor y prueba) y los textos de error.
- `src/jsqr.min.js`: lector de QR (jsQR, Apache 2.0) para los móviles sin lector nativo (iPhone). Se descarga solo la primera vez que se abre la cámara.
