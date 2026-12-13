# Cuentas de ciclista

La app se usa **sin cuenta**. La cuenta se pide cuando el ciclista tiene algo que guardar: al ganar tokens con el cashback, en la pestaña Cashback y en «Ayuda y emergencia» (contacto de seguridad). Sirve sobre todo para **no perder los tokens y el ahorro** al cambiar de móvil o borrar la app.

## Cómo es para el ciclista

1. **Email** → le llega un **código de 6 cifras** (sin contraseñas).
2. **Ficha**: nombre (obligatorio); teléfono, Instagram y Strava (opcionales).
3. **Casillas**, separadas y sin marcar:
   - *Tengo 14 años o más y he leído qué hacéis con mis datos* (obligatoria para crear la cuenta).
   - *Quiero recibir novedades de Guiana* (opcional).
   - *Los locales donde compro pueden ver mi nombre y mi email* (opcional).
4. Desde **Tu cuenta** (`#cuenta`, también en el menú) puede cambiar sus datos y sus casillas, **descargar sus datos** (JSON), cerrar sesión y **borrar la cuenta** (hay que pulsar dos veces).

Dónde se invita a registrarse: tarjeta arriba en `#ahorro`, tarjeta tras confirmar una compra en `#confirmar` y tarjeta en `#ayuda`. Si ya tiene cuenta, en `#ahorro` se ve «Cuenta: nombre · Ver».

## Tokens y cambio de móvil

El cashback identifica al ciclista con una llave guardada en el móvil (`ge_cb_id`). Al entrar en la cuenta:

- **Primera vez**: la llave de ese móvil queda unida a la cuenta.
- **Otro móvil**: las compras y tokens de ese móvil se suman a la cuenta y el móvil pasa a usar la llave de la cuenta. El QR sigue funcionando sin cobertura.
- **Cerrar sesión**: los tokens se quedan en la cuenta y el móvil estrena una llave vacía.
- **Borrar la cuenta**: se borran la ficha y los consentimientos. Las compras se quedan sin nombre (las necesita la factura del prestador).

## Piezas

| Pieza | Archivo |
|---|---|
| Base de datos y funciones | `supabase/ciclistas.sql` (tablas `cl_perfiles`, `cl_consentimientos`; columna `user_id` en `cb_ciclistas`) |
| Motor (servidor y modo prueba) | `src/cuenta.js` (se incrusta en `__CUENTA__`) |
| Pantalla y avisos | `src/cuenta.html` (vistas en `__CUENTA_VIEWS__`, script en `__CUENTA_JS__`) |

Los ciclistas se crean en Supabase Auth con `user_metadata.tipo = 'ciclista'`, así **no** aparecen en `perfiles` (gestores, editores, instituciones). Cada cambio de casilla queda en `cl_consentimientos` con fecha y versión del texto (`POLITICA` en `src/cuenta.js`): si cambia el texto de privacidad, hay que cambiar esa versión.

Para el equipo (rol `admin`): `select public.cl_contactos();` da el total de cuentas y la lista de quienes aceptaron recibir novedades.

## Modo prueba

Si la app está en modo prueba (`?prueba`) o el servidor aún no tiene `ciclistas.sql`, todo se guarda en el navegador y **el código es siempre 123456** (la app lo dice en pantalla).

## Activarlo en Supabase

1. SQL Editor: ejecutar `supabase/schema.sql`, `supabase/cashback.sql` y `supabase/ciclistas.sql`, en ese orden.
2. Authentication → Sign In / Providers → **Email** activado.
3. Authentication → Emails → plantillas **Magic Link** y **Confirm signup**: que muestren el código con `{{ .Token }}` (por ejemplo «Tu código de Guiana Explorer: {{ .Token }}») en lugar del enlace.
4. Authentication → Emails → **SMTP propio** (Brevo, Resend, Amazon SES…). El servidor de correo que trae Supabase es solo para pruebas y envía muy pocos emails por hora.
5. Poner el nombre legal del responsable en el texto de privacidad (`#cl-resp` en `src/cuenta.html`).

## Antes de abrirlo al público (RGPD)

- Revisar el texto «Qué hacemos con tus datos» con la asesoría y completar el responsable (nombre, NIF, dirección, email de contacto).
- Añadir el tratamiento al registro de actividades de tratamiento.
- Aceptar el acuerdo de tratamiento de datos (DPA) de Supabase y del proveedor de correo.
- Los emails de novedades deben llevar un enlace para darse de baja.
