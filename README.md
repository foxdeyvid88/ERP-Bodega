# Bodega · punto de venta y ERP para almacenes de barrio

PWA (React + Vite + Tailwind) pensada primero para el teléfono, con Supabase como base de datos. Precio del plan: $19.990 CLP por bodega al mes.

## Probar ahora (sin base de datos)

```bash
npm install
npm run dev
```

Abre la app y pulsa **Probar en modo demo**. Usuarios del demo: PIN de venta: Doña Rosa (jefa) `1234`, Matías (vendedor) `1111`, Camila (vendedora) `2222`; contraseña de jefe: `jefe1234`. Los datos quedan solo en el dispositivo.

## Poner en marcha el MVP con Supabase
1. En el proyecto Supabase abre **SQL Editor**, pega **todo** el archivo `supabase/setup_all.sql` (migraciones 0001 a 0008 juntas) y pulsa **Run**. Debe ser un proyecto nuevo y vacío. Si ya habías instalado la versión anterior (nombres en inglés), corre **antes** `supabase/reiniciar_base.sql`: borra los datos del negocio y deja la base lista para el esquema en español.
2. **Authentication → Providers → Email**: desactiva **Confirm email** (para probar sin revisar el correo).
3. **Project Settings → API**: copia la URL y la clave `anon`/`publishable`.
4. Las variables de este proyecto ya vienen en `.env.production` (valores públicos), así que al publicar no hace falta configurar nada más. Para probar en tu computador: copia `.env.example` a `.env.local` y ejecuta `npm install && npm run dev`.
   Publicado (Vercel o Netlify): importa el repositorio, comando `npm run build`, carpeta `dist`.
5. Las cuentas las crea SYNTECH: **Authentication → Users → Add user** (Auto Confirm) y desactiva "Allow new users to sign up". Abre la app → entra con ese correo → configura tu negocio (nombre, bodega, tu PIN de venta de 4 números y tu contraseña de jefe) → crea vendedores en **Equipo y roles**.

## Cómo funciona

- **Dueño:** correo y contraseña (Supabase Auth). **Cajeros:** PIN de 4 a 6 números que verifica el servidor (bcrypt, bloqueo de 5 minutos tras 5 intentos fallidos); no son usuarios de Supabase. El dueño inicia sesión una vez en cada equipo y cada persona abre su turno con su PIN, lo que entrega un token de 16 horas.
- **Sin internet:** todo se guarda en IndexedDB y las operaciones quedan en una cola que se envía al volver la conexión. Los ids los genera el cliente (uuid) y los inserts son idempotentes. El stock y la deuda de fiado se actualizan con triggers en la base, así que varios equipos no se pisan.
- **Seguridad:** RLS en todas las tablas; cada empresa solo ve sus datos (`mi_empresa_id()`).
- **Boleta:** por ahora comprobante interno sin validez tributaria. Falta conectar un proveedor de boleta electrónica SII antes de vender a negocios reales.
- **Datos livianos:** sin fotos de productos (íconos SVG); las ventas locales se limitan a 60 días.

## SYNTECH Bodega: módulos y roles
- **Roles:** solo *Jefe* y *Vendedor*. Nadie inicia sesión para vender: cada persona usa su PIN de venta (único por empresa: el PIN solo identifica a quien lo escribe). Todos, jefe incluido, venden con su PIN; el jefe usa su contraseña solo para entrar al modo administrador. El equipo se comparte. Cada venta, merma o movimiento queda a nombre de quien lo hizo.
- **Operación:** Punto de venta (F2 buscar, F8 cobrar, monto libre, ventas en espera, descuentos, pago mixto), Caja y turnos, Ventas (lo vendido del día, por persona y movimientos con detalle y comprobante).
- **Inventario:** Productos y stock (SKU, lotes y vencimiento, etiquetas), Traspasos (kardex, mermas y ajustes con motivo, traspasos entre bodegas con guía interna), Compras y proveedores (órdenes, recepción parcial o total, reposición sugerida, cuentas por pagar).
- **Comercial:** Clientes y fiados (cupo, antigüedad de deuda), Análisis y reportes (rentabilidad, estancados, CSV/PDF).
- **Administración:** Mis bodegas y Equipo y roles.
- Las guías de despacho y boletas son documentos internos, sin validez tributaria (SII pendiente).
- Pruebas SQL de las migraciones: `supabase/tests/pos_smoke.sql`, `inventario_smoke.sql`, `pin_smoke.sql` y `jefe_pin_smoke.sql`.

## Scripts

`npm run dev` · `npm run build` · `npm test` · `npm run icons`

## Seguridad del backend (migración 0002)

- El cliente **no escribe en ninguna tabla**: INSERT/UPDATE/DELETE están revocados. Todo pasa por funciones RPC (`crear_venta`, `anular_venta`, `abrir_turno`, `cerrar_turno`, `registrar_abono`, `guardar_producto`, `guardar_integrante`, etc.). Tablas: `empresas`, `bodegas`, `equipo`, `productos`, `clientes`, `ventas`, `ventas_detalle`, `ventas_pagos`, `turnos_caja`, `movimientos_caja`, `movimientos_fiado`, `movimientos_stock`, `lotes_producto`, `proveedores`, `traspasos`, `ordenes_compra`, `cuentas_por_pagar`, `solicitudes_cuenta`.
- Cada RPC recibe el token de turno y deduce del servidor quién es, su rol y a qué bodegas accede. Precios, costo, total, stock, deuda y efectivo esperado de caja se calculan en la base; el cliente solo dice qué producto y cuántos.
- Los hashes de PIN y las sesiones viven en el esquema `private`, sin acceso desde la API. La lectura sigue protegida por RLS por empresa.
- Las operaciones son idempotentes (ids generados en el cliente) para poder vender sin internet y reenviar sin duplicar.
- Prueba de humo: `supabase/tests/security_smoke.sql` (se probó contra Postgres 16 local con `local_stub.sql`).
- Límite conocido: el dispositivo usa la sesión del dueño, así que alguien con acceso técnico al equipo podría leer (no escribir) datos de la empresa. Más adelante conviene dar a cada cajero su propia identidad con permisos de lectura limitados.
