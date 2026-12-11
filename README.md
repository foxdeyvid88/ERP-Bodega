# Bodega · punto de venta y ERP para almacenes de barrio

PWA (React + Vite + Tailwind) pensada primero para el teléfono, con Supabase como base de datos. Precio del plan: $19.990 CLP por bodega al mes.

## Probar ahora (sin base de datos)

```bash
npm install
npm run dev
```

Abre la app y pulsa **Probar en modo demo**. Usuarios del demo: Doña Rosa (dueña) PIN `1234`, Matías (cajero) `1111`, Camila (cajera) `2222`. Los datos quedan solo en el dispositivo.

## Conectar Supabase

1. Crea un proyecto nuevo y dedicado llamado **Bodega** (región São Paulo).
2. Ejecuta `supabase/migrations/0001_init.sql` en el editor SQL.
3. En Authentication desactiva "Confirm email" mientras pruebas (o confirma el correo).
4. Copia `.env.example` a `.env.local` y completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
5. `npm run dev`, crea tu cuenta de dueño y configura tu negocio.

## Cómo funciona

- **Dueño:** correo y contraseña (Supabase Auth). **Cajeros:** PIN de 4 números guardado (con hash PBKDF2) en la tabla `staff`; no son usuarios de Supabase. El dueño inicia sesión una vez en cada equipo y los cajeros cambian de turno con su PIN.
- **Sin internet:** todo se guarda en IndexedDB y las operaciones quedan en una cola que se envía al volver la conexión. Los ids los genera el cliente (uuid) y los inserts son idempotentes. El stock y la deuda de fiado se actualizan con triggers en la base, así que varios equipos no se pisan.
- **Seguridad:** RLS en todas las tablas; cada empresa solo ve sus datos (`my_company_id()`).
- **Boleta:** por ahora comprobante interno sin validez tributaria. Falta conectar un proveedor de boleta electrónica SII antes de vender a negocios reales.
- **Datos livianos:** sin fotos de productos (íconos SVG); las ventas locales se limitan a 60 días.

## Scripts

`npm run dev` · `npm run build` · `npm test` · `npm run icons`
