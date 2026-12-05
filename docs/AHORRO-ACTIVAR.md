# Activar el ahorro (descuentos con servidor)

Hasta que se haga esto, la pestaña Ahorro de la app sigue siendo una demo (o muestra «El ahorro todavía no está activado en el servidor»). **No ejecutes nada de esto sin querer: crea tablas y funciones en la base de datos real.**

## 1. Base de datos (una vez)

1. En Supabase, abre **SQL Editor** y ejecuta `supabase/schema.sql` si no lo habías ejecutado ya con la última versión.
2. Ejecuta `supabase/ahorro.sql` entero. Se puede repetir sin problema.
3. Comprueba en **Database → Tables** que aparecen `clientes`, `operaciones`, `puntos_mov`, `premios`, `canjes`, `comercio_usuarios` y `ahorro_config`.

## 2. Dar de alta un comercio

1. En el panel, ficha del comercio: estado **Adherido**, **Publicado**, descuento (%) y comisión (%). Pon **Año gratis hasta** una fecha 12 meses adelante.
2. La persona del comercio necesita cuenta: que pulse «Crear cuenta» en el panel y confirme el email (o créala tú en Supabase → Authentication → Users).
3. En la ficha, tarjeta **Acceso a la calculadora**: escribe su email y pulsa «Dar acceso».
4. Esa persona abre la app → Ahorro → Modo comercio → entra con su email y contraseña.

## 3. Premios (opcional)

Los premios que los clientes canjean con puntos se dan de alta en el SQL Editor (no hay datos de ejemplo en producción):

```sql
insert into public.premios (comercio_id, nombre, puntos, valor)
values ('<id del comercio>', 'Menú del día', 150, 12);
```

El cliente canjea y recibe un vale de 6 caracteres; el comercio lo canjea en **Tu mes → Canjear un vale**.

## 4. Ajustes

Todo está en la fila única de `ahorro_config` (puntos por euro, bonus por invitación, caducidad del QR, límites por día…):

```sql
update public.ahorro_config set pts_por_euro = 10, bonus_invitacion = 100;
```

## 5. Cierre del mes

Cada comercio ve su resumen en **Tu mes**. Para facturar, en el SQL Editor (cambia las fechas por el mes que cierras):

```sql
select c.nombre, count(*) as ventas_n, sum(o.importe) as ventas,
       sum(o.comision_tarifa) as comision_tarifa, sum(o.comision) as comision_a_cobrar
  from public.operaciones o join public.comercios c on c.id = o.comercio_id
 where o.estado = 'confirmada'
   and o.confirmada >= date '2027-01-01' and o.confirmada < date '2027-02-01'
 group by c.nombre order by c.nombre;
```

`comision_a_cobrar` es 0 mientras dure el año gratis; `comision_tarifa` es lo que se cobraría con la tarifa normal (sirve para el informe de retorno al comercio).

## Probar antes de abrirlo

- Abre la app con `?demo` al final de la dirección para ver los datos de ejemplo sin tocar el servidor.
- Haz una venta de prueba con tu propio comercio y confirma desde otro móvil. Después puedes borrar esas filas de `operaciones` y `puntos_mov`.
