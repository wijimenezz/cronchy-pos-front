# Web del cliente — cronchy-pedidos, rama `api`

La web que usa el cliente (tienda, checkout, seguimiento, mesa QR y el link del domiciliario) **sigue siendo cronchy-pedidos**, la app que hoy funciona en producción. Su migración a esta API se hace en una **rama `api`**, sin tocar `main` (ADR-022). Las convenciones están en el [README](README.md).

## 1. Qué cambia y qué no
**Hoy** cronchy-pedidos lee y escribe directo en Supabase:
- Drizzle en `src/db`;
- *server actions* en `admin/**/acciones.ts`;
- rutas en `src/app/api/*`;
- la lógica en `src/lib/` (precios, zonas, cupones, horarios).

**En la rama `api`:**
- **La capa de datos** pasa a llamadas HTTP a esta API (`/api/v1/public/...`). Las funciones que hoy consultan Supabase se reemplazan por un cliente tipado desde OpenAPI (`openapi-fetch`, como en Fronted-cronchy).
- **Las pantallas del cliente se quedan casi iguales:** la tienda, la ficha, el carrito, el checkout, el seguimiento (`/pedido/[token]`) y la entrega (`/entrega/[token]`).
- **Los cálculos se van al backend.** `src/lib/precios-calculo.ts`, las zonas y los cupones los hace ahora la API (cotizar). El front muestra lo que cotiza.
- **Se apagan** el `/admin` (lo reemplaza el `/admin` de Fronted-cronchy) y el panel de pedidos (lo reemplaza el POS). Sus rutas `app/api/admin`, `pedidos` y similares no se migran.
- **Se agrega la mesa QR** (`/mesa/[code]`), que antes no existía en esta app.

**Recomendación:**
- las **lecturas públicas** (carta, sede, horario) en el **servidor de Next** (server components con `fetch` y caché corta), por SEO y velocidad en el celular;
- las **acciones del cliente** (cotizar, pedir, subir el comprobante), desde el navegador, con `Idempotency-Key`. No hay secretos que esconder: todo es `/public`.

## 2. Las vistas
### 2.1 La tienda y la carta
- **Sedes y estado:** `GET /public/stores` y `GET /public/stores/{storeSlug}` (abierta, pausada o cerrada, y el horario).
- **La carta:** `GET /public/stores/{storeSlug}/menu?channel=delivery|pickup|table`, con categorías, tarjetas (precio, «desde», agotado) y el anuncio publicado. Usa el ETag (`If-None-Match`).
- **La ficha:** `GET /public/stores/{storeSlug}/products/{productSlug}`, con secciones, opciones con sus precios y acompañantes.
- **Estados:** cerrada (muestra el horario), pausada (`closedMessage`), agotado y sin cobertura.

### 2.2 Carrito y checkout
- **Cuándo se puede pedir:** `GET /public/stores/{storeSlug}/order-slots` (ya, o las franjas de hoy y mañana; lo mismo para domicilio y recoger).
- **Domicilio:**
  - el barrio: `GET /public/neighborhoods?q=` (autocompletar);
  - la cobertura y la sede que lo lleva: `POST /public/delivery-quotes` (`{ neighborhoodId }`);
  - barrio no listado o sin cobertura: `POST /public/stores/{storeSlug}/manual-delivery-quotes` → el `wa.me` para cotizar a mano.
- **Cotizar el carrito:** `POST /public/stores/{storeSlug}/order-quotes`, con `channel`, los ítems, el cupón, la franja y, en domicilio, `delivery: { neighborhoodId }`. Devuelve las líneas, el descuento, la tarifa y el **total**. **El front nunca suma.**
- **El comprobante de transferencia:** `POST /public/uploads/payment-proofs` (URL firmada) → `PUT` del archivo a esa URL → la `proofKey` va en el pedido.
- **Pedir:** `POST /public/stores/{storeSlug}/orders`, con `Idempotency-Key`. Lleva los ítems, el cliente (nombre y teléfono), la política aceptada, los avisos, el pago y, en domicilio, la dirección. Devuelve el pedido y su `trackingToken`.
- **Errores:**
  - `ORDER_TOTAL_CHANGED`: algo cambió desde la cotización; vuelve a cotizar y muestra el total nuevo;
  - `NEIGHBORHOOD_NOT_COVERED`;
  - los del cupón (`reason`);
  - `PRODUCT_NOT_AVAILABLE`;
  - `STORE_NOT_ACCEPTING_ORDERS` (sede cerrada o pausada) y `ORDER_SLOT_EXPIRED` (la franja ya pasó);
  - `RATE_LIMITED`: respeta `Retry-After`.

### 2.3 Seguimiento
- **El estado:** `GET /public/orders/{id}?token=` (hitos, hora prometida, recibo y bloque de domicilio).
- **En vivo:** `GET /public/orders/{id}/events?token=`, con `EventSource`. Con cada `order.updated`, vuelve a pedir el detalle. Si el stream se cierra porque el pedido terminó, no reconectes.
- **Cancelar antes de que lo acepten:** `POST /public/orders/{id}/cancel?token=`.

### 2.4 Mesa QR (`/mesa/[code]`)
- **Escanear:** `GET /public/table-tags/{code}` (sede, mesa, `hasOpenAccount` y `hasPendingOrder`). La carta sale con el `slug` de la sede y `channel=table`.
- **Pedir:** `POST /public/table-tags/{code}/orders`, con `Idempotency-Key`. Con la mesa libre abre un pedido (con `trackingToken`); con la cuenta abierta, es una **solicitud** que el POS acepta. Con `hasPendingOrder` → `409 TABLE_HAS_PENDING_ORDER`: «espera a que el personal confirme».
- **Ver la cuenta:** `GET /public/table-tags/{code}/account`. Las líneas `requested` son «por confirmar» y no suman. Sin cuenta abierta → `404 TABLE_NO_OPEN_ACCOUNT`.
- **Pagar todo o una parte:** subir el comprobante (§2.2) y `POST /public/table-tags/{code}/account/payment-proofs` con `Idempotency-Key`.
- **Límites:** `429 TABLE_TOO_MANY_PENDING` y `RATE_LIMITED`.

### 2.5 El link del domiciliario (`/entrega/[id]?token=`)
- **Lo que ve:** `GET /public/deliveries/{id}?token=` (número, nombre, dirección, barrio e indicaciones).
- **Confirmar:** `POST /public/deliveries/{id}/deliver?token=` (repetir no falla). Con `409 DELIVERY_NOT_DISPATCHED`: «El pedido aún no ha salido de la tienda».

## 3. Cómo probar sin tocar producción
De menos a más real (ADR-022 §5):
1. **Local.** La rama `api` corre con `pnpm dev` contra esta API en `npm run dev` + Docker, con el puerto de la web en `CORS_ORIGINS`. **En la rama se borra la `DATABASE_URL` de Supabase:** así una pantalla sin migrar falla en vez de escribir en producción.
2. **Preview de Vercel.** La rama publicada, con **sus propias variables**, apuntando a la API de staging. Sirve para celulares reales, HTTPS y el dominio.
3. **Staging** ([`staging-y-corte.md`](staging-y-corte.md)): la API, Postgres y R2 desplegados, con el ensayo del corte con una exportación real de Supabase.
4. **Paridad de precios:** un script arma los mismos carritos (producto, opciones, barrio, cupón) y compara el total de `src/lib/precios-calculo.ts` (lo viejo) contra `order-quotes` (lo nuevo). Cualquier diferencia es un bug antes del corte.
5. **Playwright contra la Preview:** carta, domicilio en cada zona, cupón, comprobante, seguimiento, y el POS de staging aceptando el pedido. Después, unos días de pedidos de prueba del equipo.

**`main` no se toca hasta el corte.** El corte es un merge de `api` a `main`, y el rollback es volver al deploy anterior en Vercel. Ver [`staging-y-corte.md`](staging-y-corte.md).
