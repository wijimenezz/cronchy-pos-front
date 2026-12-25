# POS — la tablet del local (Fronted-cronchy)

La tablet POS vende en mostrador y mesa, cobra, maneja la caja, recibe los pedidos web y de mesa, despacha domicilios, lleva el inventario de la tienda (y de la planta, en su sede anfitriona) y sigue vendiendo **sin internet**. Las convenciones (auth, errores, idempotencia, SSE) están en el [README](README.md).

**Cada vista tiene:**
- **Para qué:** lo que resuelve.
- **Quién:** el rol que la usa.
- **Estados:** los que dibuja la pantalla.
- **Endpoints:** el contrato está en Swagger.
- **Errores:** los `code` que cambian lo que se muestra.
- **Tiempo real:** los eventos que la refrescan.
- **Offline:** qué hace sin internet.

**Qué botón mostrar en cada estado** está en [`state-machines.md`](../state-machines.md).

## 1. Vincular la tablet y entrar
**Para qué:** que la tablet sea un POS de la sede y que cada persona entre con su PIN.

**Preparar desde cero** (los seeds no traen credenciales):
1. Admin: `POST /auth/login`.
2. La persona: `GET /users`, o `POST /users` para crearla.
3. Su rol en la sede: `PUT /users/{id}/store-roles/{storeId}` (`cashier` o `manager`).
4. Su PIN: `POST /users/{id}/pin`.
5. La tablet: `POST /stores/{storeId}/devices` con `kind: pos` y su `numberPrefix` (`T1`). El código de vinculación se muestra una sola vez; si se pierde, `POST /devices/{id}/pairing-code`.

**En la tablet:**
- **Vincular:** `POST /auth/devices/pair` con `{ pairingCode }` → la credencial. Guárdala en el almacenamiento seguro.
- **Elegir a la persona:** `GET /stores/{storeId}/staff` (`Authorization: Device`).
- **Entrar:** `POST /auth/pin-login` → `accessToken` (15 min) y `refreshToken` (12 h). Entrar con otra persona cierra la sesión anterior de esa tablet.
- **Renovar:** `POST /auth/refresh` con `{ refreshToken }` y `Authorization: Device`. Una sola promesa en vuelo.
- **Quién soy:** `GET /auth/me`, con las sedes y el rol, y si tiene TOTP o NFC.

**Errores:**
- `AUTH_LOCKED` (429): 5 PIN malos de esa persona en la tablet, o 15 de cualquiera. Muestra el tiempo del `detail`.
- `DEVICE_REVOKED` (401): «esta tablet fue revocada»; hay que vincularla de nuevo.
- `DEVICE_NOT_POS` (403): es una tablet de cocina.
- `STORE_INACTIVE` (403).

**Tiempo real:** `device.revoked` cierra el stream: vuelve a vincular.

## 2. Caja
### 2.1 Abrir el turno
**Para qué:** sin turno abierto no se vende.

**Quién:** cajero.

**Endpoints:**
- `GET /stores/{storeId}/cash-shifts/current`: hay turno, está en arqueo o es de otra jornada (`isStale`).
- `POST /stores/{storeId}/cash-shifts`: con la base. Avisa de las cuentas abiertas de jornadas anteriores.

**Errores en la venta:**
- `CASH_SHIFT_NOT_OPEN`: muestra «Abrir turno».
- `CASH_SHIFT_STALE`: el turno vivo es de otra jornada; hay que cerrarlo.

**Tiempo real:** `cash_shift.opened`, `.closing`, `.closed`.

### 2.2 Movimientos y gastos
**Endpoints:**
- `POST /cash-shifts/{id}/movements` con `Idempotency-Key`. El gasto, el retiro y el ajuste de base piden el código del encargado; otro ingreso no.
- Un gasto con solo el total: primero la vista previa del reparto (`POST /stores/{storeId}/expense-allocations`), y luego se registra con lo que propuso.
- Los catálogos para el gasto: `GET /expense-categories`, `GET /supplies`, `GET /suppliers`, `GET /suppliers/{id}/items` (repetir la última compra) y `GET /supplies/{id}/presentations`.
- La lista del cajero, **sin totales**: `GET /cash-shifts/{id}/movements`.
- Anular: `POST /cash-movements/{id}/void`, con código.
- Un gasto pagado fuera de la caja: `POST /stores/{storeId}/external-expenses` (encargado, o cajero con código).

### 2.3 Arqueo y cierre (a ciegas)
**Para qué:** contar sin ver lo esperado y cerrar con la diferencia.

**Quién:** el encargado autoriza; cualquiera cuenta.

**Pasos:**
1. **Iniciar:** `POST /cash-shifts/{id}/start-count`, con el código.
   - Con cuentas abiertas o pagos por verificar → `409 CASH_SHIFT_HAS_OPEN_ORDERS` con la lista, y **el turno sigue abierto**. Se cierran, o se reenvía con `acknowledgeOpenOrders: true`.
   - Si todo va bien, devuelve el **`closingToken`** (30 min, solo ese turno) y `devicesWithPendingSync`: **tablets con ventas sin subir o sin contacto**. Muéstralas y pide que se conecten antes de contar.
2. **Con el header `Manager-Authorization: closing <token>`:**
   - contar: `POST …/counts`, por billetes o por total, más cada método de transferencia;
   - ver la diferencia (solo después de contar);
   - recontar;
   - corregir el método de un pago: `POST /payments/{id}/change-method`, buscándolo en `GET /cash-shifts/{id}/payments`;
   - cerrar: `POST …/close`, con `differenceReason` si hay diferencia.
3. **Si el token vence:** `POST …/closing-token`. **No canceles el arqueo** (`cancel-count`), porque vuelve a vender.

**Resumen (encargado):** `GET /cash-shifts/{id}/summary`, con lo esperado por método.
- `lateAdjustments`: **pagos offline que llegaron con el turno ya cerrado**. Van aparte: lo esperado y la diferencia quedan como al cerrar. Muéstralos como «Ajuste posterior».
- En `GET /cash-shifts/{id}/payments` esos pagos vienen con `recordedAfterShiftClose: true`.

**Historial:** `GET /stores/{storeId}/cash-shifts` y `GET /cash-shifts/{id}`.

**Offline:** abrir, contar y cerrar requieren conexión.

## 3. Venta (mostrador y mesa)
### 3.1 La carta
- `GET /stores/{storeId}/menu?channel=counter` (o `table`): todo en una llamada, con categorías, subcategorías, fichas con opciones, ocultos (`isVisible: false`) y acompañantes (`soldAlone: false`). Guárdala.
- **Tiempo real:** refréscala con `catalog.changed`, `catalog.product_state_changed` y `catalog.option_state_changed`.
- **Agotar** desde la tablet: `PUT /stores/{storeId}/products/{productId}/state` y `PUT /stores/{storeId}/modifier-options/{optionId}/state`. «Qué hay hoy»: `GET /stores/{storeId}/availability`.

### 3.2 La cuenta
- **Abrir:** `POST /stores/{storeId}/orders` con `id` propio, `channel` (`counter`, o `table` con `tableId`) y, si quieres, los primeros ítems. Lleva `Idempotency-Key`. Nace `open` con su número de la jornada (`#014`).
- **Editar los datos** (nombre, nota, mesa): `PATCH /orders/{id}`.
- **Detalle:** `GET /orders/{id}`, con ítems, descuentos, comandas, pagos, `paid` y `balance`.
- **Cuentas de la sede:** `GET /stores/{storeId}/orders` (filtros por estado, canal, jornada y mesa).
- **Tiempo real:** `order.totals_changed` y `order.closed`/`cancelled` invalidan `["order", id]`.

### 3.3 Ítems
- **Agregar:** `POST /orders/{id}/items`, con `Idempotency-Key` y los ids de los ítems. Se manda **qué** se pidió (producto, cantidad, opciones, notas, `isTakeaway`); el precio lo pone el servidor.
- **Toma rápida:** sin una elección obligatoria la línea entra con `missing`. Enviar y cobrar exigen completarla (`409 ORDER_ITEM_INCOMPLETE`).
- **Editar o quitar un borrador:** `PATCH` o `DELETE /order-items/{id}`, solo mientras está `pending` (`409 ORDER_ITEM_NOT_PENDING`).
- **Acompañantes** (Porción de Helado, Mini Churros, Loop): **línea aparte**, solo si la cuenta ya tiene otra compra (`409 PRODUCT_NOT_SOLD_ALONE`). Márcalos «solo con otra compra». El POS no arma acompañantes colgados (`409 ORDER_UPSELL_NOT_ALLOWED`).
- **Para llevar:** `isTakeaway` por línea; cambia el empaque y la comanda, no el precio.

### 3.4 Cupón y descuento
- **Cupón:** `PUT` y `DELETE /orders/{id}/coupon`. Un cupón de producto gratis agrega su línea de regalo.
- **Descuento manual:** `POST /orders/{id}/discounts` con motivo y código del encargado; retirarlo: `POST /order-discounts/{id}/remove`.
- **Offline:** no funcionan sin conexión.

### 3.5 Enviar a cocina e imprimir
- **Enviar:** `POST /orders/{id}/send` con `{ ticketId }` (genéralo tú: el mismo en línea y offline) y `Idempotency-Key`. Responde la **comanda en JSON** para imprimir (ESC/POS en la app).
- **Reimprimir:** `GET /kitchen-tickets/{id}/print`.
- **Errores:** `ORDER_NOTHING_TO_SEND`, `ORDER_ITEM_INCOMPLETE` y `ORDER_CHANNEL_NO_KITCHEN` (Rappi).

### 3.6 Anular y cancelar
- **Anular lo enviado:** `POST /order-items/{id}/void`, con cantidad, motivo, código del encargado y `notPrepared` (si la comanda no se empezó, vuelve al stock). Sale una comanda de anulación para imprimir.
- **Cancelar la cuenta:** `POST /orders/{id}/cancel`, con motivo. Pide el código del encargado si ya envió algo; la que nunca envió nada se cancela sin código. Lo enviado sale como comanda de anulación, y si había pagos, la cuenta queda en devoluciones pendientes (§9).
- **Errores:** `AUTHORIZATION_REQUIRED`, `AUTHORIZATION_INVALID`, `ORDER_ITEM_NOT_SENT` y `ORDER_HAS_PENDING_PAYMENTS`.

### 3.7 Cobrar, recibo y cerrar
- **Cobrar:** `POST /orders/{id}/payments`, con `id` propio y `Idempotency-Key`.
  - **Por monto:** `amount`.
  - **Por ítems** (dividir la cuenta): `items`.
  - **Efectivo:** `receivedAmount` opcional, y el servidor calcula el cambio.
  - **Transferencia:** la que el cajero ya vio en Bold.
  - **Propina:** solo en mesa.
- **Errores al cobrar:** `PAYMENT_EXCEEDS_BALANCE`, `PAYMENT_ITEM_ALREADY_PAID`, `PAYMENT_RECEIVED_INSUFFICIENT` y `PAYMENT_TIP_NOT_ALLOWED`.
- **Recibo:** `GET /orders/{id}/receipt`; antes de cobrar sale como precuenta (`isPreliminary`).
- **Cerrar:** `POST /orders/{id}/close`. Exige saldo 0, todo enviado y algo vivo (`ORDER_BALANCE_DUE`, `ORDER_HAS_UNSENT_ITEMS`, `ORDER_NO_LIVE_ITEMS`).
- **Pedido por WhatsApp con domicilio:** es una cuenta de mostrador normal, con la nota «DOMICILIO – nombre», ítems para llevar y el producto «Domicilio» con la tarifa dicha. Al domiciliario se le paga con un gasto de caja «Domicilios».

## 4. Cocina desde el POS
Sin tablet de cocina, el POS mueve las comandas con las mismas rutas que el KDS ([`kds.md`](kds.md)):
- «Listo»: `POST /kitchen-tickets/{id}/ready`; «Volver»: `/recall`.
- **Programados:**
  - la comanda espera (`fireAt`) y sale sola a su hora;
  - el POS la imprime al recibir `kitchen_ticket.fired` (si la sede imprime al disparar);
  - «A cocina» la adelanta: `POST /kitchen-tickets/{id}/fire-now`.

## 5. Pedidos remotos (web y QR)
**Para qué:** aceptar lo que entra desde la web y la mesa.

**Tiempo real:** `order.submitted` (el aviso: suena) y `payment.submitted` (llegó un comprobante).

**Pasos:**
1. **Entra en `pending_acceptance`**, con `GET /stores/{storeId}/orders?status=pending_acceptance` para la lista.
2. **Corregir antes de aceptar** (lo normal es llamar y corregir, no rechazar): ítems con las rutas de §3.3, acompañantes con `POST /order-items/{id}/upsells`, y el barrio de un domicilio con `PATCH /deliveries/{id}`. Queda auditado.
3. **Comprobante de transferencia:** `GET /payments/{id}/proof` para verlo; `POST /payments/{id}/verify` (turno abierto) o `/invalidate`. Sin verificar, aceptar responde `409 ORDER_PAYMENT_NOT_VERIFIED`.
4. **Aceptar:** `POST /orders/{id}/accept`. La respuesta trae la comanda a imprimir, o `null` si es un programado que se imprime al dispararse.
5. **Rechazar** (último recurso): `POST /orders/{id}/reject` con `{ reason, contactAttempt }`.
6. **Avisar al cliente por WhatsApp:** el detalle trae `notices` (hitos `available` y `sentAt`). «Avisar» → `POST /orders/{id}/notifications` con `{ milestone }`, que devuelve `waLink`: ábrelo con un toque. Sin teléfono o sin consentimiento → `409 NOTIFICATION_NOT_AVAILABLE`.
7. **Mover la hora prometida:** `POST /orders/{id}/promised-time` (`{ minutes }` o `{ promisedAt }`). Si devuelve `kitchenTicketAlreadyFired`, avisa a cocina.
8. **Entregar** (recoger): `POST /orders/{id}/hand-over`, con saldo 0.

**Pausar la web:** `POST /stores/{storeId}/online-orders/pause` y `/resume`. **Tiempo estimado:** `PUT /stores/{storeId}/estimated-time`.

## 6. Salón y solicitudes QR
- **El salón:** `GET /stores/{storeId}/floor` (`free`, `pending`, `occupied`), refrescado con `table.changed`.
- **Pedido QR que abre la mesa:** se acepta como cualquier remoto (§5).
- **Solicitudes sobre la cuenta abierta:** `GET /stores/{storeId}/order-item-requests`, con sus líneas `requested` (no suman).
  - Corregir: §3.3, más `POST /order-item-requests/{id}/items`.
  - Responder: `POST /order-item-requests/{id}/accept` (salen a cocina) o `/reject`.
  - Tiempo real: `order.item_request_*`.
- **Mesas y tags** (encargado): `GET`/`POST /stores/{storeId}/tables`, `PATCH /tables/{id}`, `PUT /stores/{storeId}/tables/order` y `GET`/`POST /tables/{id}/tags`.

## 7. Domicilios
1. **El pedido entra** (§5) con su bloque `delivery`: barrio, dirección, quien recibe y señales (`flags`). Si hay señales, conviene llamar.
2. **El tablero:** `GET /stores/{storeId}/deliveries` (`pending`, `requested`, `picked_up`), refrescado con `delivery.*`.
3. **Pedir domiciliario:** `POST /deliveries/{id}/request` → `waUrl`. Los contactos salen de `GET /delivery-contacts`.
4. **Despachar:** `POST /deliveries/{id}/dispatch` con `Idempotency-Key`. Un comprobante sin verificar lo frena (`ORDER_HAS_PENDING_PAYMENTS`).
5. **Entregado:** el domiciliario con su link, o el cajero con `POST /deliveries/{id}/deliver`. Con saldo 0, la cuenta se cierra sola.
6. **Entrega fallida:** `POST /deliveries/{id}/fail` con motivo. La cuenta va a la **cola de revisión** (`delivery_failed`). Un domicilio en camino no se cancela directo (`DELIVERY_IN_TRANSIT`).

## 8. Inventario (tienda y planta)
**Quién:** el personal de la ubicación. La planta: el rol `plant`, el cajero con acceso a planta o el encargado, en la sede anfitriona.

**Tiempo real:** `inventory.alert` (llegó al mínimo) e `inventory.count_submitted` (un conteo por aprobar).

- **Ubicaciones:** `GET /inventory-locations` (las que puedes ver).
- **Saldo:** `GET /inventory-locations/{id}/balances`. El cajero lo ve sin costos; el encargado, con costos, `lowStock` y `withoutMinimum`.
- **Conteo diario:** `GET …/daily-count` (¿ya se contó hoy?) y `GET …/count-sheet` (la planilla a ciegas).
- **Conteo:** `POST …/stock-counts` → `PUT /stock-counts/{id}/lines` → `POST /stock-counts/{id}/submit`.
  - El encargado lo revisa con `GET /stock-counts/{id}` y luego `/approve` o `/reject`.
  - `/discard` (el que está abierto) y `/void` (uno aprobado).
- **Mermas:** `POST /stores/{storeId}/waste-records`, con motivo y líneas de insumo, producto o preparación. La lista: `GET /stores/{storeId}/waste-records`. Anular, con código: `POST /waste-records/{id}/void`. Preparaciones: `GET /preparations`.
- **Traslados:**
  - enviar: `POST /transfers`;
  - recibir (todas las líneas): `POST /transfers/{id}/receive`;
  - anular antes de recibir: `/void`;
  - lista: `GET /inventory-locations/{id}/transfers`.
- **Planta:**
  - producción: `POST /inventory-locations/{id}/production-records`;
  - porcionado de masa en churros: `…/portioning-records`;
  - la fórmula: `GET /preparations/{id}/formula` (confidencial).
- **Mínimos y conteo diario por artículo** (encargado): `PATCH /inventory-locations/{id}/item-settings`.
- **Lista de compras:** `GET /inventory/shopping-list`, con un botón que abre `waUrl` y otro para copiar `text`. Las alertas de Telegram abren `<POS>/inventario`, así que **el POS necesita esa ruta**.
- **Offline:** el inventario requiere conexión. Las ventas offline descuentan al sincronizar.

## 9. Devoluciones pendientes
`GET /stores/{storeId}/refunds-due` lista tres tipos:
- `order`: cuenta cancelada o rechazada con plata pagada;
- `excess`: lo que llegó de más en una transferencia;
- `overpaid`: cuenta pagada de más por un cobro offline.

Devolver: `POST /payments/{id}/refunds` (por monto, por ítems o el excedente), con `Idempotency-Key` y código si es cajero. **Tiempo real:** `payment.refunded`.

## 10. Cola de revisión (encargado)
- **La cola:** `GET /stores/{storeId}/review-queue` lista lo que entró marcado, de lo más viejo a lo más nuevo. `?resolved=true` muestra lo revisado.
  - Por operaciones offline: precio de la tablet, autorización inválida, turno cerrado, mesa ocupada, producto archivado, rol retirado, conflicto de estado o reloj.
  - Por entregas fallidas.
- **Muestra por qué** (`reviewReasons`) y deja ir a la cuenta. Se corrige con las acciones normales (devolver, anular).
- **Resolver:** `POST /orders/{id}/resolve-review { note }` (la nota es obligatoria). Si después llega otra marca, la cuenta vuelve a la cola.

## 11. Sin conexión (offline)
El MVP sale en línea (ADR-019), pero el POS ya puede vender sin internet: los endpoints existen ([`sync-protocol.md`](../sync-protocol.md)).

**La pieza clave es la capa de mutaciones** (`src/lib/mutations/command.ts`): en línea llama a REST; sin conexión **encola la misma operación**.

**Qué funciona sin internet:** cuentas de mostrador y mesa: crear, ítems, enviar a cocina (impresión local), anular y cancelar con la tarjeta o el código del encargado, cobrar en efectivo o con transferencia vista en Bold, cerrar, y marcar comandas listas o entregadas.

**Qué no:** cupones, descuentos, caja (abrir, movimientos, arqueo), pedidos web y QR, comprobantes, domicilios, devoluciones, inventario y Rappi.

**Antes de perder la conexión:**
- `GET /sync/bootstrap` al vincular trae la sede (con `businessDayCutoff`), el menú de mostrador y mesa con precios, las mesas, los métodos de pago y el personal con los hashes NFC de quien autoriza.
- `GET /sync/pull?cursor=&pendingOps=` cada 60 s y al recibir `catalog.changed`. **Reemplaza entera** cada sección de `changed`.

**Mientras no hay conexión:**
- **Numera** `T1-014`: el prefijo de la tablet (`device.numberPrefix`) y una secuencia por jornada.
- **Guarda por ítem el precio que mostró y cobró** (`expectedUnitPrice`) y **genera** los ids de cuenta, ítems, comanda y pago.
- **Valida la tarjeta NFC** contra los hashes del bootstrap. Del TOTP guarda el código y la hora; el servidor lo verifica después.
- No se cambia de cajero sin conexión: la tablet no guarda PIN.

**Al reconectar:**
- `POST /sync/push` con hasta 100 operaciones en orden: `{ opId, type, occurredAt, userId, sessionId, payload }`. `sessionId` es el claim `sid` del token del PIN. Los payloads están en [`sync-protocol.md` §4.1](../sync-protocol.md).
- **Cada resultado:**
  - `accepted`: se borra de la cola;
  - `accepted_flagged`: se borra (entró marcado y va a la cola de revisión);
  - `rejected`: se le muestra al encargado con su `code` y **no se reintenta solo**. Las operaciones siguientes de esa cuenta salen `SYNC_DEPENDENCY_REJECTED`.
- **Un mismo id no se repite:** si alcanzaste a mandar algo en línea con un id, la operación offline con ese id sale `accepted` sin duplicarse. Por eso, **en línea manda siempre tus ids**: el `id` de la cuenta, los ítems y el pago, y el `ticketId` al enviar.

## 12. Lo que el POS no hace
- **No arma acompañantes colgados:** el mesero agrega productos sueltos. Las rutas de `upsells` son para corregir pedidos remotos y solicitudes QR.
- **No calcula** precios, impuestos, descuentos, cambio ni totales.
- **No manda WhatsApp solo:** arma el link `wa.me` y una persona lo abre.
- **No imprime desde el backend:** la API da la comanda y el recibo en JSON; la app los formatea (ESC/POS).
