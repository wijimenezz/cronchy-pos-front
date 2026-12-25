# Protocolo de sincronización offline

**Estado:** v1.6 (2026-12-24). Alcance por [ADR-002](adr/002-offline-solo-mostrador.md), ampliado por [ADR-014](adr/014-offline-mostrador-y-mesas.md). Cómo se aplica cada operación, por [ADR-021](adr/021-sync-offline-v1-1.md). Endpoints en [`api.md` → sync](api.md#sync).

- **v1.6** (3.9c): la cola de revisión implementada (una marca nueva reabre la cuenta), `delivery_failed` en `review_reasons` y el ajuste posterior del turno. **El 3.9 queda completo.**
- **v1.5** (3.9b-3): anular y cancelar offline; la autorización se revalida con la hora de la operación (también el código de recuperación), y el paso TOTP queda en `sync_operations` para no valer dos veces.
- **v1.4** (3.9b-2): enviar a cocina, cobrar, cerrar y las acciones de la comanda; pago de más con `refunds-due` `overpaid`; cierre y comanda idempotentes; la comanda con el mismo `ticketId` en línea y offline.
- **v1.3** (3.9b-1): el push de la cuenta y sus ítems, con la forma exacta de cada payload (§4.1), el catálogo relajado, el número repetido con sufijo, el margen de reloj de 5 min y el lote de hasta 1 MB.
- **v1.2** (3.9a): el pull va **por secciones** (ya no filas por tabla), con una ventana del último minuto y la regla para un cursor del futuro; define `devicesWithPendingSync`.
- **v1.1** agrega: el precio que cobró la tablet (`expectedUnitPrice`), el turno de `occurredAt`, sesión y rol, la autorización que marca sin lanzar, el inventario, `T1-014`, los conflictos de estado, el reloj de la tablet, la comanda con id de la tablet, el duplicado entre REST y sync y las marcas `role_revoked`, `state_conflict` y `clock_skew`.
- **v1.0** (2026-10-20): el diseño original.

> **Implementado completo** (3.9a a 3.9c, 2026-12-24). El MVP del POS sale en línea (ADR-019); el front decide cuándo activa la cola offline. El MVP del POS funciona en línea (ADR-019).

## 1. Alcance
El POS sigue vendiendo sin internet en las cuentas **`counter`** y **`table`** que el personal abre o atiende desde el POS, siempre con un **turno de caja abierto antes** de perder la conexión.

| Operación (`type`) | Endpoint REST equivalente | Offline |
|---|---|---|
| `order.created` | `POST /stores/:storeId/orders` | Sí (`counter` o `table`) |
| `order.updated` | `PATCH /orders/:id` | Sí (referencia, notas, cambiar de mesa) |
| `item.added` / `item.updated` / `item.removed` | `POST /orders/:id/items`, `PATCH|DELETE /order-items/:id` | Sí (ítems `pending`). Los acompañantes en línea aparte son `item.added`. `item.added` lleva `expectedUnitPrice` por ítem (§6) |
| `items.sent` | `POST /orders/:id/send` | Sí: lleva el `ticketId` generado por la tablet; se imprime local |
| `item.voided` | `POST /order-items/:id/void` | Sí, con autorización offline (§5); incluye `notPrepared` |
| `order.cancelled` | `POST /orders/:id/cancel` | Sí, con autorización offline o la excepción «nunca envió nada»; incluye `notPrepared` |
| `payment.recorded` | `POST /orders/:id/payments` | Sí: efectivo, o Bold/Nequi en el local |
| `order.closed` | `POST /orders/:id/close` | Sí |
| `kitchen_ticket.ready` / `.delivered` / `.acknowledged` | `POST /kitchen-tickets/:id/...` | Sí, desde el POS |

**Requieren conexión:**
- cupones y descuentos manuales;
- cuentas de **Rappi**;
- aceptar o rechazar pedidos web/QR y solicitudes de ítems;
- verificar comprobantes;
- devoluciones;
- movimientos de caja y gastos; abrir, cerrar o ajustar caja;
- domicilios;
- mesas, tags y catálogo;
- inventario (producción, traslados, conteos y mermas; BR-CORE-004).

Una operación de este tipo en un lote → `rejected` con `SYNC_OPERATION_NOT_ALLOWED_OFFLINE`.

## 2. Un solo camino
Online, el POS llama a los endpoints REST y recibe los errores al instante. Offline, encola **las mismas operaciones con los mismos cuerpos** y las envía al reconectar. Solo se agregan dos campos que en línea no hacen falta: `expectedUnitPrice` en los ítems y `ticketId` en el envío a cocina.

En el backend cada `type` llama a **la misma función del service** que su endpoint (ADR-021 §11):
- la función se separa en un **núcleo** que recibe la transacción y un contexto (`now` = `occurredAt`, turno, modo `rest` o `sync`, y cómo registrar una marca);
- el endpoint REST lo envuelve con su transacción e `Idempotency-Key`;
- sync lo envuelve con su transacción y la fila de `sync_operations`.

No hay una segunda implementación de las reglas.

## 3. Dispositivos, IDs, numeración y reloj
- Cada POS es un `device` de la sede con su **prefijo** (`T1`, `T2`).
- Pedidos, ítems, comandas y pagos llevan **UUIDv7 generados en la tablet**; el `opId` de cada operación también.
- Número visible offline: `<prefijo>-<secuencia del dispositivo por jornada>` (`T1-014`); online, el número corto de la sede (`#023`). Nunca colisionan.
  - La cuenta offline conserva su `T1-014` para siempre: es el número que el cliente tiene en la comanda impresa.
  - No pasa por `order_counters`.
- La tablet calcula la jornada con el `business_day_cutoff` de la sede (llega por pull), solo para numerar.
  - El servidor **recalcula** la jornada desde `occurredAt`.
  - Si `occurredAt` está más de **5 min en el futuro** respecto a la hora de llegada, se usa la hora de llegada y la cuenta se marca `clock_skew`.

## 4. Push — `POST /sync/push`
**Autenticación:** credencial del dispositivo POS (no el token del cajero, que vence en 15 min). Cada operación lleva `userId` y `sessionId`.
- **Sesión:** debe existir en `refresh_tokens` para **ese dispositivo y ese usuario**, creada antes de `occurredAt`. Vale aunque después se haya revocado (otro inicio de sesión con PIN) o vencido. Si no cumple → `rejected` `SYNC_SESSION_INVALID`.
- **Rol:** se verifica contra el rol **actual** en la sede, porque no hay historial de roles. Si se lo quitaron, la operación entra con la marca `role_revoked`.
- **No se cambia de cajero offline**: la tablet no guarda hashes de PIN.

```json
{
  "operations": [
    {
      "opId": "019a…",
      "type": "payment.recorded",
      "occurredAt": "2026-10-20T23:41:07.120Z",
      "userId": "019a…",
      "sessionId": "019a…",
      "payload": { "orderId": "019a…", "id": "019a…", "storePaymentMethodId": "019a…", "amount": 24000, "receivedAmount": 50000 }
    }
  ]
}
```

- Máximo **100** operaciones por lote (`400 SYNC_BATCH_TOO_LARGE`), en el orden en que ocurrieron. El cuerpo puede pesar hasta **1 MB** (el resto de la API, 100 KB).
- **Margen de reloj de 5 min:** el reloj de la tablet y el del servidor no coinciden. Una sesión que empezó hasta 5 min «después» de `occurredAt` vale, y un turno que abrió hasta 5 min después cuenta para la venta.
- **Idempotente por `opId`** (tabla `sync_operations`): reenviar un lote devuelve los mismos resultados sin duplicar nada (BR-CORE-002). No usa `Idempotency-Key`.
- **Duplicado con REST:** si la tablet alcanzó a mandar la operación en línea antes de perder la conexión, la entidad (cuenta, ítem, comanda o pago) ya existe con ese id.
  - En la misma sede, la operación sale `accepted` sin volver a aplicarse.
  - En otra sede, sale `SYNC_STORE_MISMATCH`.
- **Una transacción por operación:** una mala no tumba el lote.
- Respuesta: `{ results: [{ opId, status: accepted | accepted_flagged | rejected, code?, flags? }] }`.
  - `accepted`: entró sin observaciones.
  - `accepted_flagged`: entró **tal como ocurrió**, con motivos de revisión en `flags` (§6).
  - `rejected`: no se pudo guardar. Los motivos son:
    - **estructurales:** `SYNC_UNKNOWN_ENTITY` (producto, pedido o método inexistente), `SYNC_STORE_MISMATCH` (otra sede), `SYNC_SESSION_INVALID`, `SYNC_OPERATION_NOT_ALLOWED_OFFLINE`, `VALIDATION_ERROR`, `CASH_SHIFT_NOT_OPEN` (no había turno abierto en `occurredAt`);
    - **de negocio:** el código del service (`INVALID_STATE_TRANSITION`, `ORDER_ALREADY_PAID`…) cuando la cuenta cambió en el servidor mientras tanto, por ejemplo porque otra tablet la cerró o canceló (§6).
  - Si una operación se rechaza, las siguientes **del mismo pedido** salen `rejected` con `SYNC_DEPENDENCY_REJECTED`; las de otros pedidos siguen.
- La tablet borra de su cola lo `accepted`/`accepted_flagged` y muestra lo `rejected` al encargado; no lo reintenta sola.
- **Meta de rendimiento:** una venta típica (crear, ítems, enviar, pagar y cerrar; unas 5 operaciones en un lote) en menos de **1 s p95** con 3 tablets sincronizando a la vez. Se mide con `npm run smoke`.

### 4.1 Payloads (3.9b-1)
Cada uno es el cuerpo de su endpoint más lo que offline hace falta. El id que en REST va en la ruta, aquí va en el cuerpo (`orderId`, `itemId`), y los cambios van en `changes`.

| `type` | `payload` |
|---|---|
| `order.created` | El cuerpo de `POST /stores/:storeId/orders`, con `id` **obligatorio** (UUIDv7), `displayNumber` (`T1-014`, con el prefijo de la tablet) y cada ítem con `expectedUnitPrice`. Rappi → `SYNC_OPERATION_NOT_ALLOWED_OFFLINE` |
| `order.updated` | `{ orderId, changes }`, donde `changes` es el cuerpo de `PATCH /orders/:id` |
| `item.added` | `{ orderId, items }`, con `expectedUnitPrice` en cada ítem |
| `item.updated` | `{ orderId, itemId, changes, expectedUnitPrice? }`. El precio solo hace falta si cambian las opciones |
| `item.removed` | `{ orderId, itemId }`. Si el ítem ya no existe, sale `accepted`: quitar es idempotente |
| `items.sent` | `{ orderId, ticketId }`: el id de la comanda que imprimió la tablet. Es el mismo que acepta `POST /orders/:id/send` en `{ ticketId }`, así un envío hecho en línea no se repite por sync. El inventario descuenta con la jornada de la venta |
| `payment.recorded` | `{ orderId, payment, expectedAmount? }`, donde `payment` es el cuerpo de `POST /orders/:id/payments` con su `id` **obligatorio**. `expectedAmount` es lo que cobró la tablet en un pago por ítems |
| `order.closed` | `{ orderId }`. Si la cuenta ya está cerrada, sale `accepted` |
| `kitchen_ticket.ready` / `.delivered` / `.acknowledged` | `{ orderId, ticketId }`. Si la comanda ya está en ese estado, sale `accepted` |
| `item.voided` | `{ orderId, itemId, ...cuerpo de POST /order-items/:id/void }`, con `managerAuthorization` y `notPrepared` iguales que en línea |
| `order.cancelled` | `{ orderId, ...cuerpo de POST /orders/:id/cancel }`. Si la cuenta ya está cancelada, sale `accepted`; la cuenta que nunca envió nada se cancela sin código |

**El pago nunca se rechaza por el estado de la cuenta** (decidido 2026-12-24). Si la cuenta ya está cerrada o cancelada, el monto pasa el saldo o hay una línea incompleta, el pago entra completo, porque cuadra con la plata del cajón, y se marca `state_conflict`.
- Un pago **por ítems** cuyas unidades ya se pagaron entra **por monto** (`expectedAmount`).
- Un método de pago que se desactivó mientras tanto entra; uno que no existe → `SYNC_UNKNOWN_ENTITY`.
- Lo cobrado de más aparece en `refunds-due`: como `overpaid` si la cuenta está abierta o cerrada, o como `order` si se canceló. El encargado lo devuelve con la devolución normal.
- En un turno ya cerrado, el pago queda en ese turno con `recorded_after_shift_close` y la marca `after_shift_close`. Mostrarlo como ajuste posterior en el resumen del turno y en el reporte de control llega en el 3.9c.
- Se mantienen las reglas de lo que hizo la tablet: la propina solo en mesa, lo recibido debe alcanzar y `receivedAmount` solo en efectivo.
- **Cerrar** sigue exigiendo saldo 0 y todo enviado: si no, `rejected` con su código (`ORDER_BALANCE_DUE`…).

**Catálogo relajado** (decidido 2026-12-22): una venta que ya ocurrió se registra aunque el producto haya cambiado mientras tanto.
- Lo **agotado** y la **opción agotada** entran sin marca: la tablet vendió antes de enterarse.
- Lo **archivado**, la categoría apagada y el precio deshabilitado también entran; lo archivado marca `archived_product`.
- Solo si el producto ya no tiene **ninguna** fila de precio en esa sede y canal (se borró) sale `rejected` con `SYNC_UNKNOWN_ENTITY`, porque no hay con qué armar la línea.

**Número repetido** (decidido 2026-12-22): si la tablet se reinstaló y volvió a numerar, el número ya existe en la jornada. La cuenta entra con sufijo (`T1-001-2`, `-3`…) y se marca `state_conflict`.

## 5. Autorización de encargado offline (ADR-010, ADR-014, ADR-021)
En sync la verificación **no lanza error ni cuenta intentos** para el bloqueo de 5 fallos.
- **Tarjeta NFC:** la tablet valida la tarjeta contra los **hashes de UID** de encargados y admins de la sede (llegan por pull). Al reconectar, el servidor la compara con el hash **actual** de la tarjeta. No hay historial: una tarjeta cambiada entre medio sale marcada.
- **TOTP:** el secreto **nunca sale del servidor**. La tablet guarda el código y la hora, y el servidor lo verifica al reconectar contra la ventana de `occurredAt`.
  - No aplica la regla «paso ≤ último usado», porque un código offline llega después de otros más nuevos.
  - El mismo paso del mismo encargado no se acepta dos veces en sync: el paso queda en `sync_operations.totp_step`, con índice único.
- **Código de recuperación** (decidido 2026-12-24): se acepta offline y se gasta al sincronizar. Si ya se había usado, la operación entra marcada.
- **Encargado logueado en la tablet:** actúa sin código, igual que en línea.
- Si la autorización resulta inválida, la operación **se acepta igual** (ya ocurrió) con `invalid_authorization`, queda en `audit_logs` y en la cola de revisión.

## 6. Conflictos: se registra lo que pasó y se marca
| Motivo (`flags` / `review_reasons`) | Cuándo | Qué hace el servidor |
|---|---|---|
| `stale_price` | El `expectedUnitPrice` del ítem no coincide con el precio vigente | Guarda **el precio de la tablet** (lo cobrado) y marca el pedido |
| `invalid_authorization` | NFC o TOTP no válidos al revalidar | Acepta; marca y lo deja en `audit_logs` |
| `after_shift_close` | El pago o la venta pertenecen a un turno ya cerrado | Lo registra **en el turno abierto en `occurredAt`** (`payments.recorded_after_shift_close`), visible como ajuste posterior en el turno y en el reporte de control |
| `table_occupied` | La mesa ya tiene otra cuenta abierta en el servidor (p. ej. una solicitud QR) | La cuenta offline entra **sin mesa**, con referencia «Mesa N (offline)»; no se fusiona nada |
| `archived_product` | Se vendió un producto que el admin archivó mientras tanto | Acepta la venta con su snapshot |
| `role_revoked` | A quien vendió le quitaron el rol en la sede antes del sync | Acepta; el encargado decide |
| `state_conflict` | Un pago llega a una cuenta que en el servidor ya está cerrada o cancelada | Registra el pago igual; si sobra plata, la cuenta aparece en `refunds-due` |
| `clock_skew` | `occurredAt` está más de 5 min en el futuro | Usa la hora de llegada |
| `delivery_failed` | (no es de sync) Entrega a domicilio fallida | Marca el pedido para revisión |

**Otros errores de negocio:** fuera del pago, una operación que no aplica sobre el estado actual de la cuenta sale `rejected` con el código del service. Ejemplos: agregar ítems a una cuenta que otra tablet ya cerró, o anular un ítem ya anulado. El encargado la ve en la tablet.

**Inventario** (BR-INV-002/009):
- La venta offline descuenta al sincronizar `items.sent`, con la misma función que en línea, y nunca se rechaza por stock.
- El movimiento lleva la fecha y la jornada de la venta, y se valora al costo promedio **del momento del sync**.
- Las alertas de stock por Telegram salen al sincronizar.
- «No se preparó» devuelve la receta igual que en línea.

**Cola de revisión** (3.9c, decidido 2026-12-24):
- `GET /stores/:storeId/review-queue` (encargado+) lista lo pendiente con sus motivos, de lo más viejo a lo más nuevo, con cursor. `?resolved=true` muestra lo ya revisado.
- `POST /orders/:id/resolve-review { note }` (encargado+) lo da por revisado: la nota es obligatoria (1–500 caracteres) y queda auditado (`order.review_resolved`). Si ya estaba revisado, responde igual.
- **Una marca nueva reabre la cuenta:** otra operación offline que no cuadra, o una entrega fallida (`delivery_failed`), la devuelve a la cola. Nada se cierra en silencio.
- No cambia montos: si hay que corregir, se usan las acciones normales (devolución, anulación).

**Ajuste posterior del turno** (3.9c): un pago offline que llega con su turno ya arqueado (`recorded_after_shift_close`) **no entra en lo esperado**, que queda como al cerrar.
- El resumen del turno lo muestra aparte en `lateAdjustments` (total, por método y los pagos).
- La lista de pagos del turno lo marca con `recordedAfterShiftClose`.
- El reporte de control lo trae como `late_payment` (`payment.after_shift_close`), en la jornada del turno.

## 7. Pull — `GET /sync/bootstrap` y `GET /sync/pull`
**Por secciones** (decidido 2026-12-22, 3.9a). La tablet no copia tablas: recibe secciones ya armadas por el service de cada módulo y las reemplaza enteras.
- El menú trae los precios del servidor por canal, así que la tablet nunca recalcula un precio.
- Nunca sale una columna interna, como el hash del PIN.
- El catálogo es chico (decenas de productos), así que reenviar una sección entera es barato.

| Sección | Qué trae | Tablas de `change_log` que la disparan |
|---|---|---|
| `store` | id, nombre, zona horaria, `businessDayCutoff` (HH:MM), activa y `authorizationMethods` de la organización | stores, organizations |
| `menu` | `{ counter, table }`, cada uno igual a `GET /stores/:storeId/menu` (fichas con modificadores, combos, disponibilidad y precios del canal) | categories, product_subcategories, products, combo_components, store_products, product_prices, modifier_groups, modifier_options, product_modifier_groups, store_modifier_options |
| `tables` | las mesas activas | tables |
| `paymentMethods` | los métodos de pago de la sede | store_payment_methods |
| `staff` | `{ id, name, role, canPinLogin, nfcCardHash }` de quien tiene rol en la sede y de los admins; el hash solo de encargados y admins | users, user_store_roles |

El horario y los cierres de la sede no entran: el POS no vende por horario. Tampoco inventario, cupones ni domicilios.

- **`bootstrap`** (solo la credencial de la tablet, antes del PIN): `{ cursor, device: { id, numberPrefix }, sections }` con las cinco secciones. Pone `pending_sync_ops` en 0.
  - El cursor se toma **antes** de leer las secciones: lo que cambie en medio vuelve a salir en el siguiente pull.
- **`pull?cursor=&pendingOps=`**: `{ nextCursor, changed, sections }`.
  - `changed` son las secciones cuyas tablas tienen filas en `change_log` desde el cursor, de la organización entera (`store_id` nulo) o de la sede de la tablet.
  - **Ventana del último minuto:** también cuenta lo cambiado en el último minuto aunque su `seq` sea menor que el cursor. `seq` es una identity: un INSERT puede tomar el 100 y confirmarse después de que otro con el 101 ya se leyó. Repetir una sección no hace daño; perderla, sí.
  - Un cursor **mayor** que el último de la organización (base restaurada, dato corrupto) no es confiable: se reenvían todas las secciones y `nextCursor` vuelve al último real.
  - `pendingOps` (0–10.000) es cuántas operaciones tiene la tablet sin enviar. Se guarda con `last_sync_at`.
- Frecuencia: cada **60 s** y apenas llega un `catalog.changed` por SSE.
- **Aviso en el arqueo** (`devicesWithPendingSync` de `start-count`): cada POS de la sede, no revocado, que tenga `pending_sync_ops > 0`, o que se haya visto durante el turno (`last_seen_at ≥ opened_at`) pero lleve más de 3 min sin contacto. Solo avisa: lo que llegue después del cierre queda en ese turno como ajuste posterior (§6 `after_shift_close`).

## 8. Autoridad
- Catálogo, precios y configuración: autoridad del **servidor**.
- Pedidos, pagos y comandas creados offline: autoridad del **dispositivo** que los creó (append-only); el servidor no los reescribe. Por eso, offline se guarda el precio que cobró la tablet (§6 `stale_price`).

## 9. Contingencia DIAN
_Post-MVP._ Las ventas offline se emitirán como documentos de contingencia al reconectar.
