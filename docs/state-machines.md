# Máquinas de estado

**Estado:** v0.1 — derivado de `business-rules.md` v0.2 (2026-10-13).

Cada transición se valida en el service, se ejecuta con la fila bloqueada (`SELECT … FOR UPDATE`) y queda registrada en su tabla `*_status_history` (quién, cuándo, desde, hacia, motivo). Una transición no listada aquí es inválida y responde `409 INVALID_STATE_TRANSITION` (código común a todas las máquinas; `detail` indica el estado actual, ver `api.md` §8). Cada flecha es un endpoint de acción `POST /<recurso>/:id/<acción>` (`api.md` §2).

## Por qué el pedido tiene varios ejes

Una cuenta de mesa recibe varias comandas en momentos distintos, se paga en partes y un domicilio tiene su propio recorrido. Un solo enum no puede contar todo eso sin estados imposibles. Por eso hay **ejes independientes**:

| Eje | Dónde vive | Qué responde |
|---|---|---|
| Pedido (cuenta) | `orders.status` | ¿La cuenta existe, está viva o terminó? |
| Cocina | `kitchen_tickets.status` (una por comanda) | ¿Qué se está preparando? |
| Entrega | `deliveries.status` (solo `delivery`) | ¿Dónde va el domicilio? |
| Pago | **derivado** de `payments` | ¿Cuánto falta por pagar? |
| Verificación | `payments.status` (por pago) | ¿Este pago cuenta? |
| Seguimiento | **derivado** | ¿Qué ve el cliente? |

---

## 1. Pedido (`orders.status`)

```mermaid
stateDiagram-v2
    [*] --> pending_acceptance: QR / web
    [*] --> open: mostrador / personal
    pending_acceptance --> open: aceptar (personal)
    pending_acceptance --> rejected: rechazar (personal, motivo + contacto)
    pending_acceptance --> cancelled: cancelar (cliente, por su token)
    open --> closed: pagado y servicio terminado
    open --> cancelled: cancelar (encargado, motivo)
    rejected --> [*]
    cancelled --> [*]
    closed --> [*]
```

| Transición | Quién | Condiciones | Efectos |
|---|---|---|---|
| → `pending_acceptance` | cliente (QR/web) | sede acepta pedidos (BR-SCHED-001); si paga por transferencia, comprobante adjunto | outbox `order.submitted` (POS por SSE; Telegram si es `delivery`/`pickup`) |
| → `open` (creación) | cajero (mostrador) | turno de caja abierto | — |
| `pending_acceptance → open` | cajero+ (turno abierto) | todo pago por transferencia está `verified` | crea la comanda con todos los ítems (`kitchen_tickets: sent`); en un **programado** la comanda queda **en espera** (`fire_at` = hora − `scheduled_prep_minutes`, `fired_at` null) hasta `fire-now`; en `delivery` la entrega ya existe en `pending` (nace con el pedido, 3.7d-1) y no cambia; devuelve el aviso de aceptación (`wa.me`) |
| `pending_acceptance → rejected` | cajero+ | **último recurso**: motivo (texto) + resultado del intento de contacto (`reached` / `unreachable`) | la transferencia por verificar pasa a `invalid` con el motivo; si hubo pago verificado, queda una devolución pendiente; `audit_logs` |
| `pending_acceptance → cancelled` | cliente | solo con su token de seguimiento | — |
| `open → cancelled` | encargado+ (autorización); **cajero sin autorización** si la cuenta nunca envió nada a cocina y no tiene pagos | motivo; sin pagos por verificar (`409 ORDER_HAS_PENDING_PAYMENTS`); con pagos verificados pide autorización | comanda de anulación de lo enviado y no entregado (los ítems quedan `sent`); lo pagado queda como **devolución pendiente** (`refunds-due`, desde 3.4d-2): la devolución se registra al entregar la plata; **no** restaura inventario, salvo los ítems que el encargado marca como no preparados con su comanda en `sent` (inventario v1, BR-INV-008); `audit_logs`. **`rappi` (3.4h-2):** código del encargado siempre, `leftStore` obligatorio y sin pagos netos (`409 ORDER_RAPPI_HAS_PAYMENTS`); sus borradores quedan `sent` sin comanda (consumidos) y, con `leftStore: true`, el servidor registra el pago «Rappi por cobrar» de compensación; no entra en `refunds-due` |
| `open → closed` (`counter`/`table`/`rappi`) | cajero (`POST /orders/:id/close`; en mostrador lo llama el POS al cobrar) | saldo = 0, ningún ítem `pending`, al menos un ítem vivo (si no, se cancela), ninguna solicitud QR `pending`. Cocina **no** bloquea el cierre. En `rappi` los borradores pasan primero a `sent` sin comanda (no va a cocina, ADR-017) | libera la mesa |
| `open → closed` (`pickup`) | cajero («Entregado», `POST /orders/:id/hand-over`, 3.3f-3a) | saldo = 0, ningún ítem `pending`, al menos un ítem vivo | sus comandas normales pasan a `delivered` |
| `open → closed` (`delivery`) | sistema (3.7) | saldo = 0 **y** entrega `delivered` | — |

**Corregir antes de aceptar:** en `pending_acceptance` el personal puede agregar, cambiar o quitar ítems (lo acordado con el cliente, p. ej. otra salsa) con los mismos endpoints de ítems (solo en pedidos remotos: `source` web/qr); cada cambio va a `audit_logs` (`order.corrected`) con el total antes y después. Si el total sube, la diferencia queda como saldo; si baja por debajo de lo pagado, primero se registra la devolución.

**Por qué cerrar es explícito:** pagado no es terminado. Una mesa paga una ronda y pide otra; en mostrador se puede pagar antes de enviar. Cerrar solo al llegar a saldo 0 partiría la cuenta o dejaría ítems sin enviar en una cuenta cerrada.

**Pedido QR sobre una cuenta abierta:** no crea otro pedido. Crea una **solicitud de ítems** (`order_item_requests`, `pending → accepted | rejected`) sobre la cuenta `open` de la mesa. Aceptarla agrega los ítems y los envía a cocina.

**Una mesa, una cuenta:** índice único parcial sobre `orders(table_id) WHERE status IN ('pending_acceptance','open')`.

### 1.1 Ítem (`order_items.status`)

```mermaid
stateDiagram-v2
    [*] --> pending: personal agrega (POS) / pedido remoto
    [*] --> requested: solicitud QR sobre cuenta abierta
    requested --> pending: solicitud aceptada (y se envía en el mismo acto)
    requested --> rejected: solicitud rechazada
    pending --> sent: enviar a cocina / aceptar el pedido
    pending --> [*]: quitar (borrador, DELETE)
    sent --> voided: anular (autorización + motivo)
```

- `pending` es un borrador: se edita o se quita libremente (no pasó por cocina ni inventario). Ningún cambio puede dejar el total por debajo de lo pagado.
- La marca **para llevar** (`is_takeaway`, BR-ORDER-015) se cambia como cualquier otro dato del borrador; al pasar a `sent` queda congelada con el resto del snapshot.
- Anular **parte** de la cantidad divide la línea: la fila original queda `sent` con el resto y una fila nueva (`split_from_item_id`) queda `voided` con lo anulado, con el mismo snapshot.
- Anular genera una comanda `void` con el motivo (`kitchen_tickets.reason`); la comanda original no cambia (§2).
- Anular **completa** una línea principal lleva consigo a sus acompañantes: los `sent` pasan a `voided` en la misma comanda y los `pending` se quitan. Anular una parte no los toca (BR-ORDER-004, 2026-11-09).

### 1.2 Solicitud de ítems QR (`order_item_requests.status`)

`pending → accepted` (cajero, turno abierto: sus ítems se agregan y se envían a cocina) · `pending → rejected` (cajero, motivo). Una cuenta no se cierra con solicitudes `pending`.

Guardas (3.6c):
- **Crear:** como máximo 2 `pending` por cuenta, contadas con la cuenta bloqueada (`429 TABLE_TOO_MANY_PENDING`).
- **Mientras está `pending`:** el cajero la corrige (editar, quitar o agregar líneas y acompañantes; auditado como `order_item_request.corrected`). Su última línea principal no se quita (`409 ORDER_ITEM_REQUEST_EMPTY`): para quitar todo se rechaza.
- **Aceptar:** una línea incompleta lo frena (`409 ORDER_ITEM_INCOMPLETE`). Se acepta aunque su comprobante siga por verificar.
- **Decidida (`accepted` o `rejected`):** es final; repetir → `409 INVALID_STATE_TRANSITION`. Rechazar no toca el pago.

---

## 2. Comanda (`kitchen_tickets.status`)

Cada envío a cocina crea una comanda con los ítems no enviados. Una **comanda de anulación** es una comanda de tipo `void` que lista lo anulado.

```mermaid
stateDiagram-v2
    [*] --> sent
    sent --> preparing: empezar
    preparing --> ready: listo
    sent --> ready: atajo (sin KDS)
    ready --> preparing: volver (listo por error)
    ready --> delivered: servido / entregado al domiciliario / recogido
    sent --> delivered: «Visto» (solo comandas void)
```

- Las acciones las ejecutan la **pantalla de cocina (KDS)**, con su credencial de dispositivo, o el **personal del POS**; sin KDS, el POS usa las mismas (BR-KDS-001).
- **Volver** (`ready → preparing`) solo antes de entregar; un aviso `wa.me` ya enviado no se retira.
- Una comanda **`void`** solo tiene `sent → delivered`, cuando cocina toca «Visto».
- **Programados** (BR-KDS-002): la comanda se crea al aceptar con `fire_at`; queda **en espera** (no aparece en cocina) hasta su hora de preparar: un job la dispara sola cada minuto (3.8c-2), y el personal o la cocina pueden adelantarla (`fire-now`). Se imprime según `stores.scheduled_ticket_print`, y siempre se puede reimprimir.
- Cada cambio queda en `kitchen_ticket_status_history`.

- Crear una comanda `normal` (`sent`) es el **evento único que descuenta inventario** de sus ítems (BR-INV-002, con inventario v1). En un **programado**, el descuento ocurre al **dispararse** (`fired_at`, a su hora o adelantado), no al crearse; si se cancela antes, no hubo descuento (decidido 2026-12-15).
- Sin KDS, la sede trabaja solo con `sent → ready → delivered` desde el POS.
- Anular un ítem enviado no cambia la comanda original: genera una comanda `void` y marca el ítem como `voided`.

---

## 3. Entrega (`deliveries.status`, canal `delivery`)

```mermaid
stateDiagram-v2
    [*] --> pending: pedido aceptado
    pending --> requested: solicitud wa.me enviada a la empresa
    requested --> requested: reenviar / cambiar contacto
    requested --> picked_up: despachar (domiciliario recoge)
    picked_up --> delivered: confirmación (token de entrega o personal)
    picked_up --> failed: entrega fallida (motivo)
    delivered --> [*]
    failed --> [*]
```

| Transición | Efectos de dinero (BR-DELIVERY-008) |
|---|---|
| `requested → picked_up` | si hay saldo: pago en efectivo del pedido **por el saldo**, con el domiciliario como pagador (entra a caja); siempre: `cash_movement` `delivery_fee_payout` por la tarifa (sale de caja). Neto = saldo − tarifa (todo transferido: −tarifa; todo en efectivo: subtotal) |
| `picked_up → failed` | pedido marcado para revisión (`needs_review`), sin mover dinero. Si se cancela, lo que adelantó el domiciliario se le devuelve como devolución de su pago (3.4d); la tarifa no se devuelve (decidido 2026-12-11). **Un domicilio en camino no se cancela** (`409 DELIVERY_IN_TRANSIT`): primero esta flecha (decidido 2026-12-13) |
| `requested → delivered` (link del domiciliario) | **no existe**: `409 DELIVERY_NOT_DISPATCHED` («El pedido aún no ha salido de la tienda», decidido 2026-12-13). El cajero despacha primero, que es lo que cuadra la plata |
| `pending → requested`, `requested → picked_up` | con un pago por verificar → `409 ORDER_HAS_PENDING_PAYMENTS` (la instrucción de cobro sale del saldo) |
| `picked_up → delivered` | con saldo 0, la cuenta pasa a `closed` en la misma transacción |

- Enviar la solicitud **no** cambia el estado del pedido ni el de cocina.
- El token de entrega solo puede ejecutar `picked_up → delivered`, una vez (BR-DELIVERY-009). Es un HMAC derivado del id (ADR-011), no se guarda.
- `requested → picked_up` (despachar) mueve dinero en la **misma transacción** que el cambio de estado y exige turno de caja abierto.
- La entrega **nace con el pedido** web a domicilio, en `pending` (decidido 2026-12-12, 3.7d-1): ahí viven barrio, dirección y tarifa desde el principio. Si el pedido se rechaza o se cancela, la entrega se queda en `pending` sin flujo (el tablero de domicilios mira solo cuentas abiertas).
- El barrio (y con él la tarifa) solo se corrige con el pedido en `pending_acceptance` (BR-DELIVERY-016), y solo a un barrio que cubra la misma sede.

---

## 4. Pago

### 4.1 Verificación de cada pago (`payments.status`)

```mermaid
stateDiagram-v2
    [*] --> verified: efectivo / transferencia verificada en Bold (local)
    [*] --> pending_verification: transferencia con comprobante (web / QR)
    pending_verification --> verified: personal verifica (referencia)
    pending_verification --> invalid: personal invalida (motivo)
    invalid --> [*]: el cliente sube un comprobante nuevo → pago nuevo
    verified --> refunded: devolución (encargado)
```

- Solo los pagos `verified` cuentan para el saldo.
- Un comprobante nuevo crea un **pago nuevo** en `pending_verification`; el inválido se conserva.
- `refunded` se registra con una fila de devolución ligada; el pago original no se edita.
- **Implementado en 3.4d-1:** `POST /payments/:id/refunds` (api.md §payments). Devolver el excedente de una transferencia (`refunds.kind = excess`) no cambia el estado ni lo pagado.
- Las devoluciones pueden ser **parciales**: el pago sigue `verified` y lo pagado neto es `amount − Σ refunds`. Pasa a `refunded` solo cuando se devolvió completo.
- **Implementado en 3.4c-2b:** `POST /payments/:id/verify` y `/invalidate` (api.md §payments). Lo que llega de más queda en `payments.excess_amount` como devolución pendiente (3.4d), o como propina en mesa.
- **Verificar** (web/QR): el cajero confirma que el dinero llegó (app de Nequi o Bold) y lo marca sin escribir referencia; el monto recibido se asume igual al del pago. Si llegó menos, se verifica por lo recibido y el resto queda como saldo; si llegó más, se verifica por el saldo y el excedente queda como devolución pendiente (o propina, solo en `table`).
- Transferencia en el local: nace `verified` con un toque al método (Bold / Nequi), sin referencia.
- **Pago por ítems** (BR-ORDER-006): mientras está `pending_verification` **reserva** sus ítems (nadie más los paga); `invalid` los libera; una devolución por ítems libera esas unidades.

### 4.2 Estado de pago del pedido (derivado, no se guarda)

| Derivado | Condición |
|---|---|
| `unpaid` | suma de pagos `verified` = 0 |
| `partial` | 0 < suma < total |
| `paid` | suma ≥ total |
| `awaiting_verification` | existe algún pago `pending_verification` (se muestra junto a lo anterior) |

---

## 5. Turno de caja (`cash_shifts.status`)

```mermaid
stateDiagram-v2
    [*] --> open: cajero abre con la base predeterminada
    open --> closing: encargado inicia el arqueo (conteo)
    closing --> open: cancelar arqueo
    closing --> closed: confirmar (motivo obligatorio si hay diferencia)
    closed --> [*]
```

- Como máximo un turno `open` o `closing` por caja (índice único parcial) y **un turno por jornada** (Bold y Nequi reportan por día).
- **Iniciar el arqueo** (encargado, o cajero con autorización) devuelve un `closingToken` limitado a ese turno: los pasos siguientes del cierre no piden otro código (api.md §7). Si hay cuentas abiertas o pagos por verificar, primero responde con la lista; se continúa solo confirmando que quedan para el siguiente turno (queda quién lo decidió).
- **Conteo a ciegas:** quien cuenta envía efectivo (total o por denominación), Bold y Nequi **sin ver lo esperado**; la respuesta muestra esperado, contado y diferencia por método y en total. Se puede recontar, corregir el método de un pago y volver a contar antes de `closed`.
- En `closing` no se registran ventas nuevas en esa caja.
- **Desde el 3.4g (decidido 2026-11-29):**
  - El `closingToken` vence a los 30 minutos. Si vence en medio del arqueo, se pide uno nuevo con el código del encargado (`closing-token`) **sin salir de `closing`**: la venta no se reabre.
  - Cancelar el arqueo (`closing → open`) **borra los conteos**; cada intento queda en la auditoría.
  - Al cerrar, lo esperado se recalcula por si un pago cambió de método después del conteo.
  - En `closing` tampoco se registran movimientos de caja (3.4e).
- Ajustar la base (encargado+) se permite en `open` y queda en `audit_logs`.
- Ventas offline: el turno debe estar `open` cuando el POS pierde conexión. El cierre requiere conexión. Al iniciar el arqueo se avisa de tablets con ventas sin sincronizar; las que lleguen después del cierre quedan en este turno como ajuste posterior (ADR-014). El turno de una operación offline es el que estaba abierto en su `occurredAt`, no el vivo al sincronizar (ADR-021).

---

## 6. Estado de seguimiento (derivado, lo ve el cliente)

| Hito para el cliente | Condición |
|---|---|
| **Recibido** (pendiente de confirmar) | pedido `pending_acceptance` |
| **Confirmado** (programado, 3.3g) | pedido `open` con una comanda normal en espera (`fire_at` sin `fired_at`); muestra a qué hora empieza la cocina |
| **En preparación** | pedido `open`, ninguna comanda en espera y alguna comanda normal no está `ready` |
| **En camino** (`delivery`) / **Listo para recoger** (`pickup`) | entrega `picked_up` / todas las comandas `ready` |
| **Entregado** | entrega `delivered`, o comandas `delivered` en `pickup` (el cajero toca «Entregado» cuando el cliente recoge; el pago nunca lo marca) |

Desde la aceptación, el seguimiento muestra la **hora prometida** (`orders.promised_at`, BR-DELIVERY-015); si el personal la mueve, se actualiza y se ofrece el aviso de cambio de hora, que es el único que puede repetirse.
| **Rechazado** / **Cancelado** | pedido `rejected` / `cancelled` |

Los avisos `wa.me` al cliente se ofrecen al llegar a cada hito, como máximo una vez por hito, y nunca al retroceder (BR-DELIVERY-005). «Recibido» y «Entregado» no llevan aviso.

### Mapeo desde `cronchy-pedidos` (para la migración del historial)

| `estado_pedido` (actual) | Pedido | Entrega |
|---|---|---|
| `nuevo` | `pending_acceptance` | — |
| `aceptado`, `preparando` | `open` | `pending` |
| `en_camino` | `open` | `picked_up` |
| `listo` (recoger) | `open` | — |
| `entregado` | `closed` | `delivered` |
| `cancelado` | `cancelled` | — |

Los pedidos históricos se importan como **solo lectura** con su estado final; no vuelven a pasar por las transiciones.

---

## 7. Documento fiscal

_Post-MVP._ Se diseña con el módulo `fiscal` (proveedor DIAN, contingencia).

---

## 8. Traslado de inventario (`transfers.status`, BR-INV-007)

_Inventario v1 (ADR-020)._

```mermaid
stateDiagram-v2
    [*] --> sent: el origen envía (sale del stock del origen)
    sent --> received: el destino confirma lo recibido por línea
    sent --> voided: anular con motivo (vuelve al origen)
    received --> [*]
    voided --> [*]
```

- **Enviar** crea un `transfer_out` por línea, al costo promedio del origen. Desde ahí lo enviado está **en tránsito**: ya no cuenta en el origen y todavía no está disponible en el destino.
- **Recibir:** se indica lo recibido en cada línea. Con eso se crea un `transfer_in` en el destino y, si llegó menos, un `transfer_loss` con su motivo (`short`, `damaged` o `rejected`). Un traslado recibido no se reabre: si hubo un error, se corrige con otro traslado o con un conteo.
- **Anular** solo se puede desde `sent`, y crea las compensaciones de los `transfer_out`.
- Pueden recibir quienes operan el destino: el rol de planta en la planta, o el cajero y el encargado en la tienda. Pueden anular quien lo envió, el encargado o el administrador. La misma persona puede enviar y recibir.
- **Detalle (2026-12-18, INV-6):** al recibir, en el destino entra todo lo enviado (`transfer_in`, con el valor del origen) y sale lo que faltó (`transfer_loss`, al valor que traía). Una ubicación sin arrancar no mueve stock: el origen no saca nada y el destino no mete nada (lo cuenta en su arranque); nunca es merma. Recibir exige todas las líneas a la vez (`400 TRANSFER_LINES_INCOMPLETE`).
- Solo en línea.

---

## 9. Conteo físico (`stock_counts.status`, BR-INV-018/020)

_Inventario v1 (ADR-020)._

```mermaid
stateDiagram-v2
    [*] --> open: alguien empieza a contar (ubicación; siempre parcial)
    open --> submitted: envía lo contado (se guarda el saldo esperado)
    open --> voided: descartar con motivo (quien lo abrió o encargado+; no mueve nada)
    submitted --> approved: encargado o admin aprueba (crea los ajustes)
    submitted --> rejected: encargado o admin rechaza con nota (no mueve nada)
    approved --> voided: anular con motivo (compensa los ajustes; solo regular)
    rejected --> [*]
    voided --> [*]
```

- **A ciegas:** mientras el conteo está en `open`, nadie ve el saldo. Al pasar a `submitted` se guarda `expected_quantity`; lo esperado, la diferencia y su valor los ve **solo el encargado+ o el admin**. El cajero y el rol planta ven solo lo que contaron, también después (decidido 2026-12-18).
- **Parcial:** lo que no se cuenta no se toca; para dejar un artículo en cero se cuenta `0`.
- **Exclusividad entre abiertos (INV-7):** un artículo no puede estar en dos conteos `open` de la misma ubicación.
- **Reemplazo al enviar (INV-7):** si el artículo está en un conteo anterior todavía `submitted`, esa línea queda reemplazada (`superseded_by_count_id`) y no ajusta al aprobarse: el conteo nuevo es la verdad más reciente, y aprobar los dos ajustaría dos veces.
- **Aprobar** (también el propio conteo) crea un `count_adjustment` por cada línea viva con diferencia, con la jornada de la aprobación: lo que falta sale al costo promedio; lo que sobra entra al último costo conocido (sin costo, a $0 y marcado).
- **Anular** solo un regular aprobado, y solo si ningún conteo enviado después (pendiente o aprobado) volvió a contar alguno de sus artículos (`STOCK_COUNT_SUPERSEDED`): el error se corrige con un conteo nuevo.
- **Conteo de arranque** (`kind = 'opening'`): cada línea lleva su costo unitario. Aprobarlo crea los `opening` y fija `inventory_locations.inventory_started_at` (BR-INV-020). Solo puede haber uno vivo por ubicación y **no se anula** (2026-12-18): un arranque mal hecho se corrige con un conteo regular.
- Mientras un conteo está en `open` o `submitted`, las ventas siguen. La diferencia se calcula contra el saldo del momento en que se **envió**, así que lo vendido entre enviar y aprobar no la distorsiona.
- Solo en línea.
