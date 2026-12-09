# Guía para el front (POS de mostrador)

Esta guía es para quien construye el front de Cronchy en su propio repositorio, contra esta API. No repite el contrato: la fuente de verdad es **OpenAPI** (`/api/docs` o `npm run openapi:export`) y `docs/api.md`. Aquí van las reglas de juego que el contrato no explica solo.

## 1. Levantar la API en desarrollo
1. **Base de datos y archivos:** `npm run db:up` levanta Postgres 18 y SeaweedFS en Docker. Después, `npm run db:reset` aplica las migraciones y los seeds (catálogo real, sedes, personal y un proveedor de prueba).
   - `db:reset` **borra los datos**. Mientras no haya despliegue, las migraciones todavía se editan, así que no guardes nada importante en la base de desarrollo.
2. **CORS:** en `.env`, `CORS_ORIGINS=http://localhost:5173` (o el puerto de tu front), sin barra final.
3. **La API:** `npm run dev` la deja en `http://localhost:3000`, con Swagger en `http://localhost:3000/api/docs`.
4. **Un admin:** `npm run admin:create -- --name "…" --email …` crea uno con contraseña temporal.
5. **El contrato:** `npm run openapi:export -- <ruta-en-tu-repo>/openapi.json`. Genera el cliente tipado desde ahí y vuélvelo a exportar cuando cambie la API. Un cambio que rompe el contrato se marca en el commit.

Trabaja contra la rama `dev` del backend, no contra una rama a medias.

### Preparar una tablet y un cajero desde cero
Los seeds traen sedes, catálogo y personal, pero **ninguna credencial** (ni PIN, ni contraseña, ni tablet vinculada). Para el primer login con PIN:
1. **Entra como admin:** `POST /auth/login` con el email y la contraseña temporal de `admin:create`.
2. **Busca o crea al cajero:** `GET /users` lista el personal de los seeds; `POST /users` crea uno nuevo.
3. **Dale rol en la sede:** `PUT /users/:id/store-roles/:storeId` con `cashier` o `manager`.
4. **Asígnale un PIN:** `POST /users/:id/pin`.
5. **Registra la tablet:** `POST /stores/:storeId/devices`. La respuesta trae el **código de vinculación**, que se muestra una sola vez (si se pierde, `POST /devices/:id/pairing-code` genera otro).
6. **Vincula la tablet:** `POST /auth/devices/pair` con `{ pairingCode }` devuelve la credencial del dispositivo. Desde ahí sigue la tabla de la sección 2.
7. **Abre el turno** (sección 5) antes de vender.

## 2. Autenticación
| Quién | Cómo | Qué manda en cada petición |
|---|---|---|
| **La tablet (POS)** | El admin la crea y genera un código de vinculación (`POST /devices/:id/pairing-code`). La tablet lo canjea una vez en `POST /auth/devices/pair` y recibe una **credencial secreta**, que se guarda en el almacenamiento seguro del dispositivo. | `Authorization: Device <credencial>` (para la lista del personal, el PIN y el refresh) |
| **El cajero o encargado** | La tablet pide `GET /stores/:storeId/staff` (con la credencial), el usuario elige su nombre y pone el PIN: `POST /auth/pin-login` → `accessToken` (15 min) y `refreshToken` (12 h). | `Authorization: Bearer <accessToken>` |
| **Renovar** | `POST /auth/refresh` con `{ refreshToken }` y `Authorization: Device …`. El refresh **rota** en cada uso: reusar uno viejo cierra la sesión. | — |
| **El admin web** | `POST /auth/login` (email y contraseña). El refresh va en una cookie `httpOnly`. | `Authorization: Bearer …` |

- **Fuerza bruta:** 5 PIN fallidos bloquean al usuario en esa tablet (`429 AUTH_LOCKED`, el tiempo crece en cada bloqueo).
- **Roles y sedes** se consultan en cada petición. El token solo dice quién es.

## 3. Reglas que aplican a todo
- **Dinero:** siempre **pesos COP enteros** (`number`, sin decimales). El front **nunca calcula** precios, impuestos, descuentos ni cambio: los manda el backend.
- **Fechas:** los instantes van en ISO 8601 UTC. `businessDate` es `YYYY-MM-DD` (la jornada de la sede, que puede cruzar medianoche).
- **Errores:** son `application/problem+json`, con un `code` estable (`ORDER_ALREADY_PAID`, `CASH_SHIFT_NOT_OPEN`…). **El front decide por el `code`**, no por el texto. Algunos traen campos extra (`lines`, `missing`, `openOrders`…), que están en OpenAPI.
- **`Idempotency-Key`:** es **obligatoria** en los `POST` que crean pedidos o mueven plata (crear cuenta, cobrar, devolver, gastos, movimientos de caja, abrir turno…).
  - Usa un UUID nuevo **por operación**, y **el mismo** al reintentar esa misma operación (por ejemplo, si se cayó la red). La API devuelve la respuesta guardada sin duplicar.
  - La misma clave con otro cuerpo → `422 IDEMPOTENCY_KEY_REUSED`.
- **Paginación:** es por cursor (`?cursor=&limit=`) y devuelve `{ data, nextCursor }`. Cuando `nextCursor` es `null`, no hay más páginas.

## 4. El código del encargado (`managerAuthorization`)
Las acciones de encargado no cierran la sesión del cajero. La tablet manda el código del encargado **en esa petición**.
- **En el cuerpo** de un `POST`:
  - `{ "method": "totp", "userId": "<encargado>", "code": "123456" }` (Authy, Google Authenticator);
  - o `{ "method": "nfc", "cardUid": "…" }` (su tarjeta).
- **En un `GET`** (ver totales): el header `Manager-Authorization: totp <userId> <code>`.
- **Un código TOTP se gasta al usarse.** Si se reintenta con la **misma** `Idempotency-Key`, la API no lo vuelve a pedir. Con una clave nueva, el mismo código ya no sirve. No reuses un código para refrescar una pantalla: el usuario tiene que poner uno nuevo.
- **Sin código** cuando hace falta → `403 AUTHORIZATION_REQUIRED`. **Código malo** → `403 AUTHORIZATION_INVALID`.
- **El encargado logueado** en la tablet no manda código: actúa directo.
- **Activar el código:** el encargado lo hace una vez con `POST /auth/me/totp`, que devuelve un QR para Authy, y `POST /auth/me/totp/confirm`.

## 5. La caja (flujo del mostrador)
1. **Abrir el turno:** `POST /stores/:storeId/cash-shifts`, con la base de la sede. Sin turno `open` no se vende (`409 CASH_SHIFT_NOT_OPEN`). Para saber si hay turno: `GET /stores/:storeId/cash-shifts/current`.
2. **Vender y cobrar:** crear la cuenta, agregar ítems, enviar a cocina y cobrar (efectivo o transferencia verificada en Bold).
3. **Movimientos** (`POST /cash-shifts/:id/movements`):
   - el **gasto**, el **retiro** y el **ajuste de base** piden el código;
   - el **otro ingreso** no;
   - para un gasto con solo el total, primero se pide la **vista previa** (`POST /stores/:storeId/expense-allocations`) y luego se registra con los montos que propuso.
4. **Cerrar** (arqueo a ciegas):
   1. `POST /cash-shifts/:id/start-count`, con el código. Si hay cuentas abiertas o pagos por verificar, responde **409 con la lista y el turno sigue abierto**. El cajero las cierra, o reenvía con `acknowledgeOpenOrders: true`. Si todo va bien, devuelve un **`closingToken`** (30 minutos, solo ese turno).
   2. Con el header `Manager-Authorization: closing <token>`, la tablet:
      - **cuenta**: `POST …/counts`, por billete (`{ "denominations": { "50000": 4, … }, "coins": 0 }`) o `{ "total": … }`, más lo que dice la app de cada método de transferencia;
      - **ve la diferencia** solo después de enviar el conteo;
      - puede **recontar**, corregir el método de un pago y **cerrar** (`POST …/close`, con `differenceReason` si hay diferencia).
   3. Si el token vence, se pide uno nuevo con el código: `POST …/closing-token`. **No canceles el arqueo**, porque cancelar reabre la venta.
   4. **Lo esperado no se muestra antes de contar.** La lista de movimientos del cajero no trae sumas. Los totales los ve el encargado en `GET …/summary`.

## 6. Una cuenta de mostrador, paso a paso
1. **La carta del POS:** `GET /stores/:storeId/menu?channel=counter` trae todo en una llamada: categorías, subcategorías, fichas con sus opciones, los ocultos marcados (`isVisible: false`) y los acompañantes marcados (`soldAlone: false`). Guárdala y refréscala cuando cambie el catálogo.
2. **Abrir la cuenta:** `POST /stores/:storeId/orders` con `{ channel: "counter" }` (o `table` con `tableId`). Puede traer los primeros ítems. Nace `open` con su número de la jornada (`#014`).
3. **Agregar ítems:** `POST /orders/:id/items`. El front manda **qué** se pidió (producto, cantidad, opciones elegidas, notas, para llevar); el precio lo calcula el servidor.
   - **Toma rápida:** si falta una elección obligatoria (la salsa, el tamaño), la línea entra igual y trae `missing`. Enviar a cocina o cobrar exige completarla.
   - **Editar o quitar un borrador:** `PATCH` o `DELETE /order-items/:id`, solo mientras está `pending`.
4. **Enviar a cocina:** `POST /orders/:id/send` manda todo lo pendiente y responde la **comanda en JSON** para imprimir. Reimprimir: `GET /kitchen-tickets/:id/print`.
5. **Después de enviar**, un ítem no se edita: se **anula** con `POST /order-items/:id/void`, con motivo y código del encargado. Sale una comanda de anulación.
6. **«Listo»:** `POST /kitchen-tickets/:id/ready` cuando la cocina termina; `/recall` si fue por error.
7. **Cobrar:** `POST /orders/:id/payments`, en efectivo o por transferencia verificada en Bold; por monto o por ítems (dividir la cuenta). El detalle de la cuenta trae `paid` y `balance`.
8. **Recibo:** `GET /orders/:id/receipt`. Antes de cobrar sale como precuenta (`isPreliminary`).
9. **Cerrar:** `POST /orders/:id/close` con saldo 0. **Cancelar** una cuenta: `POST /orders/:id/cancel` (con código del encargado si ya hubo cocina o pagos).
- **Cupón y descuento manual:** `PUT` y `DELETE /orders/:id/coupon`, y `POST /orders/:id/discounts` (con código).
- **Acompañantes** (Porción de Helado, Mini Churros, Loop): van como **línea aparte** si la cuenta ya tiene otra compra. Ver sección 9.
- **Qué botón mostrar en cada estado:** [state-machines.md](state-machines.md).

## 7. Pedidos web en el POS
Los pedidos para recoger llegan desde la web en `pending_acceptance`. Mientras no exista el tiempo real (3.8), el POS los **consulta cada cierto tiempo**: `GET /stores/:storeId/orders?status=pending_acceptance`.
1. **Revisar y corregir:** se puede agregar, cambiar o quitar líneas y acompañantes antes de aceptar (queda auditado). Lo normal es llamar al cliente y corregir, no rechazar.
2. **Transferencia:** si el pago trae comprobante, verifícalo (`POST /payments/:id/verify`) antes de aceptar. Sin eso, aceptar responde `409 ORDER_PAYMENT_NOT_VERIFIED`.
3. **Aceptar:** `POST /orders/:id/accept` (turno abierto). La respuesta trae:
   - `ticket`: la comanda a imprimir, o `null` si es un programado que se imprime al dispararlo;
   - `customerNotice`: `{ text, waLink }` con el aviso de «aceptado». Ábrelo con un toque (`wa.me`); es `null` si el cliente no aceptó avisos.
4. **Programados:** la comanda queda en espera (`fireAt`, `firedAt: null`). El POS resalta las que tienen `fireAt` ≤ ahora y el cajero toca **«Disparar»**: `POST /kitchen-tickets/:id/fire-now`.
5. **Rechazar** (último recurso): `POST /orders/:id/reject` con `{ reason, contactAttempt: "reached" | "unreachable" }`.
6. **«Listo»:** en un pedido para recoger, `/ready` trae el aviso «tu pedido está listo» en `customerNotice`. También está en `GET /orders/:id/customer-notices/ready` para reabrirlo.
7. **«Entregado»:** `POST /orders/:id/hand-over` cuando el cliente recoge. Exige saldo 0 y cierra el pedido.
- El detalle trae `promisedAt` (hora prometida) y `scheduledFor` (la franja elegida). Úsalos para marcar los pedidos que van tarde.
- El cliente sigue su pedido en `GET /public/orders/:id?token=` y lo puede cancelar mientras nadie lo acepte: un pedido pendiente puede pasar a `cancelled` mientras lo miras.

## 8. Lo que todavía no existe en la API
La regla práctica: **si no está en OpenAPI, no existe todavía**, aunque esté descrito en `api.md`.
- **Tiempo real (SSE, 3.8):** por ahora, consulta periódica.
- **Mesas con QR/NFC (3.6), domicilio (3.7) y pantalla de cocina (3.8c).**
- **Offline (3.9):** el MVP del POS funciona **en línea** (decisión 2026-12-07, ADR-019). Igual conviene que el front genere sus propios ids (UUIDv7, `id` opcional al crear cuentas, ítems y pagos) y reintente con la misma `Idempotency-Key`: es lo que el offline usará después.

## 9. Lo que el POS no hace
- **El POS no arma acompañantes:** el mesero agrega cada producto suelto. Las rutas de acompañantes (`upsells`) son para **corregir pedidos remotos antes de aceptarlos** (web y mesa QR, 3.3f-3b); en una cuenta abierta responden `409 ORDER_UPSELL_NOT_ALLOWED`. Los acompañantes (`soldAlone: false` en el menú del POS) se agregan como **línea aparte** cuando la cuenta ya tiene otra compra; marcarlos en la UI («solo con otra compra») evita el `409 PRODUCT_NOT_SOLD_ALONE`.
- **No hay WhatsApp automático:** el backend arma el link `wa.me` y una persona lo abre.
- **La impresión es del cliente:** el backend entrega la comanda y el recibo en **JSON**. El formato ESC/POS y la impresora Bluetooth los maneja la app.
