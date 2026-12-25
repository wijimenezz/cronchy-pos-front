# Staging, R2 y el día del corte

Cómo pasar de «todo funciona en local» a «cronchy-pedidos usa la API en producción» sin quedarse sin la app de domicilios (ADR-006, ADR-022).

> El hosting de la API y de la base todavía es una **decisión abierta** (`CLAUDE.md` § Decisiones abiertas). Este documento se completa al elegirlo. Requisitos:
> - Postgres 18 con `unaccent`;
> - conexión directa para `pg-boss` y `LISTEN/NOTIFY`;
> - backups;
> - misma región que la API;
> - `trust proxy` en Express.

## 1. Cloudflare R2 (se crea al montar staging)
En local, SeaweedFS cumple el mismo papel (ADR-005). Para staging, y después para producción con otros nombres:
1. **Dos buckets:**
   - **público** para las fotos del catálogo, los anuncios y el QR de cobro (`STORAGE_PUBLIC_BUCKET`);
   - **privado** para los comprobantes (`STORAGE_PRIVATE_BUCKET`), con una **regla de vencimiento a 60 días**.
2. **Un token S3** limitado a esos dos buckets (lectura y escritura): `STORAGE_ACCESS_KEY_ID` y `STORAGE_SECRET_ACCESS_KEY`. El endpoint de la cuenta va en `STORAGE_ENDPOINT` (`https://<cuenta>.r2.cloudflarestorage.com`), con `STORAGE_REGION=auto`.
3. **Un dominio para las fotos**, por ejemplo `fotos.cronchy.com`, en el bucket público: `STORAGE_PUBLIC_BASE_URL`, sin barra final.
4. **CORS en los buckets** para las subidas firmadas: `PUT` desde los orígenes del admin y de la web.

La API valida estas variables al arrancar (`src/config/env.ts`): si falta una, no arranca.

## 2. El ambiente de staging
- **La API desplegada**, con su `.env`:
  - la base de staging;
  - R2 de staging;
  - `CORS_ORIGINS` con la Preview de cronchy-pedidos y el front;
  - `TABLE_APP_BASE_URL`;
  - los secretos de JWT, TOTP y links, **distintos de producción**;
  - Telegram, apuntando a un grupo de pruebas.
- **Postgres 18 de staging:** `npm run db:migrate` (nunca `db:reset` fuera de local).
- **Fronted-cronchy y la Preview de cronchy-pedidos** apuntando a la API de staging.

## 3. El ensayo del corte
1. Exportar los datos de producción de Supabase.
2. Correr el **script de migración** contra staging. Se escribe al llegar el corte (ADR-006): catálogo, zonas y barrios, configuración, datos de cobro, cupones, anuncios, clientes, consentimientos e historial como importado de solo lectura. Los usuarios se recrean con su rol nuevo.
3. Revisar que los conteos y los totales cuadren antes y después.
4. Copiar las fotos de Supabase Storage a R2. Los comprobantes no se migran: vencen a los 60 días.
5. Probar con la Preview: la paridad de precios, Playwright y pedidos del equipo ([`storefront.md` §3](storefront.md#3-cómo-probar-sin-tocar-producción)).
6. Revisar los pendientes de datos de `CLAUDE.md` § Integración: el cruce barrio → zona, los alias y la categoría «Adicionales».

## 4. El día del corte
**En una ventana de poca demanda:**
1. **Congelar:** pausar los pedidos de la app vieja y no tocar el catálogo en Supabase.
2. **Migrar de verdad:** el mismo script del ensayo, contra producción.
3. **Merge de `api` a `main`** en cronchy-pedidos: Vercel despliega la versión conectada a la API.
4. **Verificar:** un pedido real de prueba, el POS lo acepta, el seguimiento y el aviso.
5. **Reanudar** los pedidos.

**Rollback:** volver al deploy anterior en Vercel, que sigue leyendo Supabase. **Supabase no se borra** hasta que pase un tiempo prudente. Los pedidos hechos en la API durante la ventana no existen en Supabase: se resuelven a mano (son pocos).
