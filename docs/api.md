# API — Convenciones y catálogo

**Estado:** v0.2 (2026-12-07; sync precisado el 2026-12-22, ADR-021). Convenciones decididas el 2026-10-16; catálogo completo de la fase 3. Los payloads exactos están en Zod y se publican en Swagger.

> **Implementado vs. diseñado:** la fuente de verdad de lo que **existe hoy** es OpenAPI (`/api/docs` o `npm run openapi:export`). Este documento también describe lo **diseñado y aún no implementado**: las secciones **tables** (3.6), **delivery** (3.7), **kds** (3.8; salvo `ready`, `recall` y `fire-now`) y **sync** (3.9) llevan su aviso al inicio. Guía práctica para el front: [`frontend-guide.md`](frontend-guide.md).

**Relacionados:** [ADR-010](adr/010-autorizacion-sensible.md) (autorización sensible: TOTP y NFC) · [ADR-011](adr/011-autenticacion-por-actor.md) (autenticación) · [`state-machines.md`](state-machines.md) · [`business-rules.md`](business-rules.md).

Documentación interactiva: Swagger UI en `/api/docs` y OpenAPI 3.1 en `/api/docs/openapi.json`, generados desde los schemas Zod. Encendida por defecto salvo en producción (`API_DOCS_ENABLED`).

---

## 1. Superficies

| Prefijo | Para quién | Política |
|---|---|---|
| `/api/v1/public/...` | Storefront web, mesa QR/NFC, seguimiento del pedido, domiciliario | Sin login. CORS abierto a los orígenes de los frontends públicos. Rate limit estricto por IP (y por mesa en solicitudes QR). |
| `/api/v1/...` (todo lo demás) | Personal (POS, KDS, admin) y dispositivos | **Autenticación obligatoria** aplicada al router completo (*secure by default*): una ruta nueva nace protegida. |

Excepciones sin auth fuera de `public`: `GET /api/v1/health` y los endpoints de login, refresh y vinculación de dispositivos (`/api/v1/auth/...`), que tienen su propio rate limit por IP (`429 RATE_LIMITED` con `Retry-After`): login 10/min, refresh 30/min, pin-login 30/min, vinculación 10/min. Se suma al bloqueo por cuenta (§6); no hay tope por email solo, para que nadie pueda bloquear al admin legítimo (2026-11-13).

## 2. Recursos y sede

- **Personal:** las **colecciones** cuelgan de la sede (`GET|POST /api/v1/stores/:storeId/orders`); los **ítems** existentes se direccionan por id (`GET /api/v1/orders/:id`, `POST /api/v1/orders/:id/accept`). El middleware `store-scope` verifica que el actor tenga rol en esa sede (o que el dispositivo sea de esa sede); para ítems por id, la sede se lee de la fila. Toda query filtra por `store_id`.
- **Público:** la sede se indica por **slug**: `/api/v1/public/stores/:storeSlug/...`. Para domicilios, `POST /api/v1/public/delivery-quotes` (ubicación) sugiere la sede por zona (BR-DELIVERY-010).
- **Transiciones de estado = acciones:** un endpoint por flecha de [`state-machines.md`](state-machines.md): `POST /api/v1/<recurso>/:id/<acción>` (`accept`, `reject`, `cancel`, `dispatch`, `verify`, `close`…). Cada acción tiene su schema, su permiso, su auditoría y su test. **No existe `PATCH .../status`.** Los estados que pone el sistema (p. ej. `orders.closed`) no tienen endpoint.
- Nombres de rutas en inglés, plural, `kebab-case` (`kitchen-tickets`, `delivery-quotes`).

## 3. Formatos en JSON

| Dato | Formato | Ejemplo |
|---|---|---|
| Campos | `camelCase` (la conversión a `snake_case` ocurre en el repository) | `businessDate` |
| Dinero | Entero en pesos COP, nunca decimales ni strings | `"total": 12500` |
| Instantes | ISO 8601 en UTC con `Z`; el frontend convierte a `America/Bogota` | `"createdAt": "2026-10-16T21:39:05.123Z"` |
| Jornada | `YYYY-MM-DD`, sin hora | `"businessDate": "2026-10-16"` |
| Ids | UUIDv7 como string. Se valida la **forma** (8-4-4-4-12 hex), no la versión: se aceptan los ids heredados de `cronchy-pedidos` (`11111111-1111-…`, `22222222-0000-…`). En código: `Id` de `src/openapi/ids.ts`, nunca `z.uuid()` | `"id": "019a…"` |
| Estados / enums | Igual que en la DB, inglés `snake_case`; el frontend traduce | `"status": "pending_acceptance"` |
| Sin valor | Campo presente con `null`, nunca omitido | `"tableId": null` |
| Porcentajes | Puntos básicos (`int`) | `"taxRateBp": 800` |

## 4. Listados

- Petición: `?cursor=<opaco>&limit=50`. `limit` por defecto **50**, máximo **200**. Filtros como query params (`?status=open&businessDate=2026-10-16`).
- Respuesta: `{ "data": [...], "nextCursor": "…" | null }`.
- El cursor es el último id visto (UUIDv7, ordenado por tiempo): estable aunque entren filas nuevas mientras se pagina. Orden **fijo por endpoint** (normalmente el más reciente primero); no hay `?sort=` libre.
- **Excepción acotada:** los listados del catálogo (`/categories`, `/products`) devuelven `{ data }` completo, sin cursor, en el orden del menú. El catálogo es pequeño (decenas de filas) y un cursor por id rompería ese orden (decidido 2026-10-30).

## 5. Idempotencia

- Header `Idempotency-Key` (UUID generado por el cliente).
- **Obligatoria** (sin ella → `400 IDEMPOTENCY_KEY_REQUIRED`) en todo POST que **crea un pedido o mueve dinero**: crear pedido (POS, web, mesa), registrar pago, movimientos y cierre de caja, devoluciones. También al **agregar ítems** a una cuenta (`POST /orders/:id/items`, `POST /order-items/:id/upsells`; decidido 2026-11-06): un reintento que duplique un ítem termina en un cobro de más. Opcional en los demás POST.
- Alcance de la clave: **actor** (dispositivo, usuario o, en público, la clave sola) **+ método + ruta**. Repetir la petición devuelve la misma respuesta guardada.
- Misma clave con **otro cuerpo** → `422 IDEMPOTENCY_KEY_REUSED`. Misma clave mientras la primera sigue en curso → `409 IDEMPOTENCY_IN_PROGRESS`.
- Retención **24 h** (tabla `idempotency_keys`, purga con `pg-boss`).
- `POST /sync/push` **no** la usa: su idempotencia es por `opId` (`sync_operations`) y por el id de cada entidad (ADR-021).
- **Implementado en 3.3a** (decidido 2026-11-03):
  - **En la misma transacción del negocio:** `middleware/idempotency` solo valida el header (UUID; si no, `400 VALIDATION_ERROR`) y arma el contexto. El service llama `runIdempotent(trx, …)` dentro de su `withTransaction`: la reserva de la clave, el efecto (pedido, pago) y la respuesta guardada se confirman juntos. Una caída nunca duplica ni deja una clave trabada.
  - **Scope:** `user:<id>` (sesión), `device:<id>` (tablet, sync) o `public`, + método + ruta sin query.
  - **Hash** del cuerpo canónico (claves ordenadas): el orden de los campos no cambia el resultado.
  - **En curso:** un candado (`pg_try_advisory_xact_lock`) por clave; la segunda petición recibe 409 al instante, sin esperar.
  - **Solo se guardan los éxitos:** un error (409 de negocio, 500) deshace la reserva y se puede reintentar con la misma clave.
  - La respuesta repetida lleva el header **`Idempotent-Replayed: true`** y el mismo status y cuerpo de la primera.
  - Una clave vencida se trata como nueva; el borrado periódico llega con el primer worker de `pg-boss` (3.4).

## 6. Autenticación por actor (ADR-011)

| Actor | Cómo se autentica | Transporte | Vida |
|---|---|---|---|
| Dispositivo (POS/KDS) | El admin lo crea → **código de vinculación** de un uso (10 min) → `POST /api/v1/auth/devices/pair` → **credencial** secreta (la DB guarda solo el hash; la tablet la guarda en Android Keystore). El KDS opera solo con su credencial, limitado a cocina de su sede. | `Authorization: Device <credencial>` | Hasta revocar (`devices.revoked_at`) |
| Cajero / encargado | `POST /api/v1/auth/pin-login`: credencial del dispositivo + usuario + **PIN**. El PIN nunca basta solo. | Access: `Authorization: Bearer <jwt>`; refresh en el cuerpo | Access 15 min; refresh **12 h** |
| Admin | `POST /api/v1/auth/login` (email + contraseña), desde cualquier lugar | Access en memoria + Bearer; **refresh en cookie `httpOnly`, `Secure`, `SameSite=Strict`**, con `Path=/api/v1/auth` (refresh y logout) | Access 15 min; refresh **7 días** |
| Cliente web / mesa | Invitado (nombre + teléfono), sin OTP. La mesa se identifica por el código impreso del tag (`table_tags`); el tag **no da permisos**: el POS acepta (BR-TABLE-001). | — | — |
| Seguimiento | Link firmado: `token = HMAC(secreto, "track:" + orderId)` | `?token=` | Mientras exista el pedido |
| Domiciliario | Link firmado: `token = HMAC(secreto, "deliver:" + deliveryId)`; solo `picked_up → delivered`, una vez (lo garantiza la máquina de estados) | `?token=` | Hasta `delivered` |

- **Access token (JWT):** solo identidad (`sub`, `deviceId`, `sessionId`). **Roles y sedes se consultan en la DB en cada petición**: quitar un rol tiene efecto inmediato.
- **Refresh token:** opaco, guardado con hash, **rotativo**. Reusar uno ya rotado revoca toda la sesión (*reuse detection*).
- **Fuerza bruta:** 5 PIN fallidos por usuario + dispositivo → `429 AUTH_LOCKED` por 5 min, el tiempo se duplica en cada bloqueo. Además, 15 PIN fallidos en una tablet, sean de quien sean, bloquean **la tablet** 15 min (*password spraying*); entrar bien no reinicia ese conteo, que se olvida tras 15 min sin fallos (ADR-010). Login admin: 5 fallos por email + IP → 15 min. Los códigos de autorización se bloquean por usuario en la sede y cada fallo se audita.

## 7. Autorización sensible (BR-AUTH-005, ADR-010)

- Las acciones restringidas (anular ítem enviado, cancelar venta, descuento manual, devolución, cerrar caja con diferencia…) llevan en el **cuerpo** un `managerAuthorization` con uno de estos formatos:

| `method` | Cuerpo | Qué es |
|---|---|---|
| `totp` | `{ "method": "totp", "userId": "…", "code": "123456" }` | Código de 6 dígitos de la app autenticadora (Authy, Google Authenticator…) del encargado o admin |
| `recovery` | `{ "method": "recovery", "userId": "…", "code": "…" }` | Uno de sus 10 códigos de recuperación de un solo uso |
| `nfc` | `{ "method": "nfc", "cardUid": "…" }` | Su tarjeta NFC personal, **sin PIN ni código** (rapidez en horas pico; riesgo de clonación aceptado, ver ADR-010) |

- No abre sesión: vale solo para esa petición. Un código TOTP **se consume** al usarse (no se acepta dos veces); la tarjeta NFC no tiene esa limitación.
- **Quién cumple "encargado+":** el backend acepta dos formas. (a) El actor del token ya es encargado o admin en la sede: actúa directo, sin `managerAuthorization`. (b) La sesión es de un cajero (la tablet sigue logueada con él) y la petición trae `managerAuthorization` de un encargado o admin. En ambos casos se audita quién ejecutó y quién autorizó. Así nadie cierra sesión para hacer una acción de encargado. Si el actor ya es encargado+ y **igual** manda `managerAuthorization`, se valida y se registra (si se autoriza a sí mismo, `self_authorized`).
- **En `GET`** (ver totales del turno, un cierre pasado), la autorización va en un header: `Manager-Authorization: nfc <cardUid>` · `totp <userId> <code>` · `recovery <userId> <code>` · `closing <token>`. Mismo validador y misma auditoría que en el cuerpo.
- **Excepción acotada — cierre de caja:** `POST /cash-shifts/:id/start-count` recibe la autorización y devuelve un `closingToken` (firmado con HMAC: turno + autorizador + vencimiento a 30 min). Solo sirve para las acciones de cierre **de ese turno** (conteos, resumen, pagos del turno, corrección de método, cerrar, cancelar el arqueo) y deja de valer cuando el turno sale de `closing`. Las acciones se auditan a nombre de quien autorizó. Va en el header `Manager-Authorization: closing <token>` (llega con el arqueo en 3.4g; hasta entonces responde 400).
- La organización elige los métodos habilitados (`organizations.authorization_methods`, por defecto `totp` y `nfc`). Un método deshabilitado → `403 AUTHORIZATION_METHOD_DISABLED`.
- La tarjeta se vincula desde una tablet con NFC: `POST /api/v1/users/:id/nfc-card` (`{ "cardUid" }`, solo admin) y se revoca con `DELETE` en la misma ruta. Se guarda el hash del UID.
- `audit_logs` guarda quién ejecutó (el actor del token), quién autorizó y con qué método. Un admin **puede autorizarse a sí mismo**; queda marcado `self_authorized` (BR-AUTH-006).
- **Orden de validación** (`requireManagerApproval`, módulo `authorization`): método habilitado → bloqueo → autorizador (activo, encargado en la sede de la acción o admin) → código. El código se **gasta** antes de la acción, con su propio commit: si la acción falla después, ese código ya no sirve. Cada fallo deja `authorization.failed` en `audit_logs` (entidad: la persona declarada, o la tablet si es una tarjeta; nunca el código ni el UID).
- **Errores:** sin autorización cuando hace falta → `403 AUTHORIZATION_REQUIRED`; código, tarjeta o persona que no sirve (incluye un encargado de **otra** sede) → `403 AUTHORIZATION_INVALID`, con mensaje genérico. El autorizador debe ser encargado en la sede de la ruta o admin.
- **Bloqueos** (ADR-010, actualización 2026-10-29): códigos por `persona + sede` (5 → 15 min); tarjetas desconocidas por tablet (5 → 15 min). Se duplican en cada bloqueo → `429 AUTH_LOCKED`.
- La tarjeta se guarda como `sha256` del UID (hex en mayúsculas, sin separadores) para que la tablet pueda compararla offline. Autorizar sin conexión y revalidar al reconectar es de ADR-014; en 3.1f solo se valida en línea.
- **Implementado en 3.1f** (módulo `authorization`, sin rutas propias):
  - `requireManagerApproval(db, config, { actor, storeId, credential?, now? })`: lo llaman los services de las acciones restringidas **antes** de su transacción, con la sede que ya resolvieron (la del pedido o la del turno). Devuelve `null` (el actor actuó directo) o `{ authorizedBy, method }`, que se pasa a `recordAudit({ …, authorization })` y llena `authorized_by`, `authorization_method` y `self_authorized`.
  - `parseManagerAuthorizationHeader(req.get('Manager-Authorization'))` convierte el header al mismo objeto del body; `closing <token>` responde `400` hasta 3.4g.
  - El schema Zod `ManagerAuthorization` (componente OpenAPI) aparece en `/api/docs` desde 3.3d, con `POST /order-items/:id/void`.
- **Reintentos con autorización** (decidido 2026-11-09): como el código se gasta antes de la transacción, el reintento con la misma `Idempotency-Key` y el mismo cuerpo se responde **primero** desde lo guardado (`findReplay`, en `platform/idempotency.service`) y no vuelve a validar el código. Con otra clave, el mismo código ya no sirve (`AUTHORIZATION_INVALID`).

## 8. Errores

RFC 7807 `application/problem+json`: `type`, `title` (español, para humanos), `status`, `detail`, `code`, `instance`, `requestId` (y `issues` en validación).

- `code` en `UPPER_SNAKE_CASE`, con el **dominio como prefijo** en errores de negocio (`ORDER_…`, `CASH_…`, `PAYMENT_…`). Un código publicado **nunca cambia de significado**; los frontends hacen `switch` sobre él.

| Código | Status | Cuándo |
|---|---|---|
| `VALIDATION_ERROR` | 400 | El cuerpo o los parámetros no cumplen el schema (`issues` detalla) |
| `INVALID_JSON` | 400 | JSON mal formado |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | Falta `Idempotency-Key` donde es obligatoria |
| `UNAUTHENTICATED` | 401 | Sin credencial, token vencido o inválido |
| `FORBIDDEN` | 403 | El actor no tiene el permiso |
| `STORE_FORBIDDEN` | 403 | El actor no tiene rol en esa sede / el dispositivo es de otra sede |
| `AUTHORIZATION_REQUIRED` | 403 | La acción exige `managerAuthorization` |
| `AUTHORIZATION_INVALID` | 403 | El código o la tarjeta no son válidos, o la persona no es encargado/admin en la sede |
| `AUTHORIZATION_METHOD_DISABLED` | 403 | La organización no tiene habilitado ese método de autorización |
| `ROUTE_NOT_FOUND` | 404 | Ruta inexistente |
| `<RECURSO>_NOT_FOUND` | 404 | `ORDER_NOT_FOUND`, `STORE_NOT_FOUND`… |
| `INVALID_STATE_TRANSITION` | 409 | La flecha no existe en la máquina de estados; `detail` dice el estado actual |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | Misma clave aún en curso |
| `PAYLOAD_TOO_LARGE` | 413 | Cuerpo > 100 kb |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | Charset o encoding no soportado |
| `IDEMPOTENCY_KEY_REUSED` | 422 | Misma clave con otro cuerpo |
| `AUTH_LOCKED` | 429 | Bloqueo por intentos fallidos (`detail` con el tiempo restante) |
| `RATE_LIMITED` | 429 | Demasiadas peticiones |
| `INTERNAL_ERROR` | 500 | Error inesperado (el detalle solo va al log) |
| `DATABASE_UNAVAILABLE` | 503 | La base no responde |

Los códigos de negocio de cada módulo (`ORDER_PAYMENT_NOT_VERIFIED`, `CASH_SHIFT_NOT_OPEN`…) se agregan con el catálogo.

## 9. Tiempo real (SSE)

> **Implementado (3.8b, 2026-12-14):** el stream de la sede (3.8b-1) y el del seguimiento público (3.8b-2). Lo alimenta el publisher del outbox (3.7e-3), que numera cada evento con `publish_seq` (el `id:` de abajo) y avisa por `NOTIFY outbox_published`; cada instancia de la API escucha con **una** conexión a Postgres y reparte en memoria, así que más pantallas no significan más consultas.

| Endpoint | Para quién | Auth |
|---|---|---|
| `GET /api/v1/stores/:storeId/events` | **Personal** (Bearer con rol en la sede): todos los eventos de la sede y los de su organización (`catalog.changed`). **Tablet de cocina** (`Device`, `kind = kds`; un POS sin PIN → `403 DEVICE_NOT_KDS`): solo `kitchen_ticket.*` y `catalog.*` | Bearer o credencial de la tablet de cocina, con un cliente SSE basado en `fetch` (`EventSource` no permite headers) |
| `GET /api/v1/public/orders/:id/events?token=…` | Página de seguimiento: un solo tipo, `order.updated` `{ milestone }`, al conectar (estado actual) y con cada cambio del pedido; la página vuelve a pedir `GET /public/orders/:id`. Se cierra cuando el pedido termina (`delivered`, `rejected`, `cancelled`) y a las 3 h. Sin `Last-Event-ID` ni ids del outbox. Tope de 5 por pedido y 500 por instancia | Token firmado `track:` (malo → el mismo 404) |

- Cada evento: `id:` = número del evento en el outbox · `event:` = tipo (`order.submitted`, `order.accepted`, `delivery.dispatched`, `kitchen_ticket.created`, `kitchen_ticket.fired`, `kitchen_ticket.status_changed`…) · `data:` = JSON **mínimo** (`{ "orderId", "storeId", "status" }`). El detalle se pide por REST.
- Al reconectar, el cliente envía `Last-Event-ID` (o `?lastEventId=`) y recibe lo que se perdió, en orden. Si lo perdido ya se purgó (7 días) o son más de 1.000 eventos, llega `event: reset` y el cliente recarga todo por REST.
- El servidor **cierra el stream al vencer el token** del personal; el cliente reconecta con uno fresco. Revocar una tablet cierra sus streams (`device.revoked`).
- **Latido** `: ping` cada 25 s (que proxies y móviles no corten la conexión) y `retry: 3000` al abrir.
- **Tope de 50 streams abiertos por sede** (`429 STREAM_LIMIT_REACHED`): frena un error del front que abra streams sin cerrar los anteriores. Uso normal: unas 5 por sede.
- **`order.totals_changed` `{ orderId, total }`** (3.8a): cada vez que cambia el total de una cuenta sin otro evento que lo diga (cupón, descuento manual, ítems agregados o quitados, barrio corregido). No se emite al crear la cuenta.

---

## Catálogo de endpoints

Se completa por grupos en el orden de construcción de la Fase 3: **auth / users / stores / devices** ✅ → **products** ✅ → **orders** ✅ → **payments + cash** ✅ → **reports** ✅ → **tables** ✅ → **delivery** ✅ → **kds** ✅ → **sync** ✅. Catálogo completo (2026-10-20).

Rutas relativas a `/api/v1`. **Actor / permiso** = el mínimo que puede llamar el endpoint (cajero < encargado < admin; "dispositivo" = credencial de la tablet). **Evento** = lo que se escribe en el outbox en la misma transacción. La idempotencia obligatoria (§5) se marca en los grupos que crean pedidos o mueven dinero.

| Método | Ruta | Módulo | Actor | Descripción |
|---|---|---|---|---|
| GET | `/health` | health | público | Estado de la API y la DB |

### auth

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/auth/login` | público (rate limit) | Admin: email + contraseña → access token; refresh en cookie `httpOnly` | BR-AUTH-007, ADR-011 | — |
| POST | `/auth/pin-login` | dispositivo POS | Credencial del dispositivo + `userId` + PIN → access + refresh (12 h) | BR-AUTH-007, §6 bloqueos | — |
| POST | `/auth/refresh` | portador del refresh | Rota el refresh (cookie para admin, cuerpo para POS); reusar uno rotado revoca la sesión | ADR-011 | — |
| POST | `/auth/logout` | autenticado | Revoca la sesión actual | — | — |
| POST | `/auth/devices/pair` | público (rate limit) | Canjea el código de vinculación (un uso, 10 min) por la credencial del dispositivo | ADR-011 | — |
| GET | `/auth/me` | autenticado | Identidad, sedes y rol en cada una, métodos de autorización vinculados | — | — |
| POST | `/auth/me/password` | admin | Cambia su contraseña (pide la actual); obligatorio si tiene contraseña temporal | — | — |
| POST | `/auth/me/totp` | encargado o admin (su propia sesión: PIN o panel) | Inicia la vinculación TOTP: devuelve el secreto y el `otpauth://` (el front dibuja el QR) | ADR-010 | — |
| POST | `/auth/me/totp/confirm` | encargado o admin | Activa el TOTP con el primer código y entrega los **10 códigos de recuperación** (una sola vez) | ADR-010 | — |

- Una cuenta con contraseña temporal solo puede llamar `/auth/me/password` hasta cambiarla (`403 AUTH_PASSWORD_CHANGE_REQUIRED`).
- El **primer admin** se crea con el script `npm run admin:create`, nunca por un endpoint. No hay envío de correos: una contraseña olvidada la resetea otro admin.
- El encargado o admin vincula su propio TOTP **desde su sesión** (POS con PIN o panel web): el secreto solo lo ve su dueño, nunca el admin (que solo puede resetearlo).
- **Implementado en 3.1f-1** (`auth.startTotp`, `auth.confirmTotp`, `users.resetTotp`):
  - `POST /auth/me/totp` → `{ secret, otpauthUri }` (base32, SHA1, 6 dígitos, 30 s; el front dibuja el QR). El secreto queda **cifrado** (AES-256-GCM con `TOTP_ENCRYPTION_KEY`) y **pendiente** hasta confirmar; llamarlo otra vez antes de confirmar lo reemplaza. Ya activo → `409 TOTP_ALREADY_ENABLED`. Solo encargados (en alguna sede) y admins → si no, `403 FORBIDDEN`.
  - `POST /auth/me/totp/confirm { code }` → `{ recoveryCodes }`: 10 códigos `XXXXX-XXXXX` que se muestran **una sola vez** (en la base, su sha256). Código malo → `400 TOTP_CODE_INVALID`; 5 fallos → `429 AUTH_LOCKED` (15 min, se duplica). Sin iniciar → `409 TOTP_ENROLLMENT_NOT_STARTED`. Se audita `user.totp.enable`.
  - `DELETE /users/:id/totp` (admin): borra secreto y códigos; idempotente; auditado `user.totp.reset`.
  - Las respuestas con secreto o códigos llevan `Cache-Control: no-store`. Los códigos se usan para autorizar acciones de encargado (§7).
- **Implementado en 3.1e-2** (`auth.pinLogin`, `stores.listStaff`, refresh del POS):
  - `pin-login`: `Authorization: Device <credencial>` + `{ userId, pin }` → `{ accessToken, tokenType, expiresIn, refreshToken, refreshExpiresAt, user: { id, name } }`, todo en el body y con `Cache-Control: no-store`. Sesión de **12 h absolutas**.
  - **Una persona por tablet:** entrar cierra la sesión anterior de esa tablet (cambio de cajero). Para aprobar algo sin cambiar de cajero está la autorización del encargado (§7, 3.1f).
  - Pueden entrar quienes tienen rol en la sede de la tablet y los **admins** de la organización, si tienen PIN. Cualquier falla → `401 AUTH_INVALID_CREDENTIALS` genérico; 5 fallos por persona + tablet → `429 AUTH_LOCKED` por 5 min (se duplica en cada bloqueo). Cada login queda en `audit_logs` (`auth.pin_login`).
  - Una tablet de una **sede inactiva** → `403 STORE_INACTIVE`, igual que `/staff`, sin abrir sesión (2026-11-13).
  - **Tope por tablet (3.1f):** 15 fallos en la tablet, de cualquier persona → la tablet entera responde `429 AUTH_LOCKED` por 15 min (contra *password spraying*). Entrar bien no reinicia ese conteo; se olvida tras 15 min sin fallos (`auth_lockouts.last_failed_at`). El bloqueo se audita como `device.pin_locked` (sin actor); los fallos sueltos solo van al log.
  - Una tablet KDS no abre sesión: `403 DEVICE_NOT_POS`.
  - **Refresh del POS:** sin cookie, `{ refreshToken }` en el body **y** `Authorization: Device` de la **misma tablet** que abrió la sesión. Desde otra tablet (o sin tablet) se trata como robo: `401 AUTH_SESSION_REVOKED` y la sesión se cierra.
- **Implementado en 3.1b** (login admin, refresh, logout, me, me/password). Detalle del contrato en Swagger (`operationId` `auth.*`):
  - `login` y `refresh` responden `{ accessToken, tokenType: "Bearer", expiresIn: 900 }` (+ `user: { id, name, mustChangePassword }` en login) con `Cache-Control: no-store`.
  - El refresh del admin viaja en la cookie **`cronchy_refresh`** (`HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth`, `Secure` en producción). El front nunca la lee: hace `fetch(..., { credentials: 'include' })`.
  - **Vencimiento absoluto:** rotar el refresh no extiende la sesión (7 días desde el login para el admin).
  - **Un solo refresh en vuelo:** si dos pestañas refrescan a la vez con el mismo token, la segunda parece reuso y **cierra la sesión**. El cliente debe compartir una única promesa de refresh entre peticiones (y, entre pestañas, coordinar con `BroadcastChannel` o similar).
  - `me/password` exige la actual y una nueva de ≥ 10 caracteres distinta de la actual; **cierra las otras sesiones** del usuario y conserva la actual.
  - Bloqueos: login por `email + IP`; cambio de contraseña por usuario (5 fallos → 15 min, duplicando).

### users

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/users` | admin | Lista del personal (filtros: `storeId`, `role`, `isActive`) | BR-AUTH-004 | — |
| POST | `/users` | admin | Crea una persona (nombre; email + contraseña temporal solo si es admin) | BR-AUTH-001 | — |
| GET | `/users/:id` | admin | Detalle con roles por sede y métodos de autorización vinculados (sin secretos) | — | — |
| PATCH | `/users/:id` | admin | Nombre, email, `isActive` (desactivar corta sus sesiones) | BR-AUTH-004 | — |
| PUT | `/users/:id/store-roles/:storeId` | admin | Asigna o cambia el rol en la sede (`cashier` / `manager` / `plant`) y `plantAccess?` (solo cajero: «acceso a planta», INV-1b; en otro rol → `400 USER_PLANT_ACCESS_INVALID`). El rol `plant` opera solo la planta que aloja la sede, sin caja ni ventas. `GET /auth/me` y `GET /stores` devuelven `plantAccess` por sede | BR-AUTH-001..003, BR-INV-021 | — |
| DELETE | `/users/:id/store-roles/:storeId` | admin | Quita el rol en la sede (efecto inmediato, ADR-011) | — | — |
| POST | `/users/:id/pin` | admin | Asigna o resetea el PIN | BR-AUTH-007 | — |
| POST | `/users/:id/password-reset` | admin | Genera una contraseña temporal para otro admin (se muestra una vez) | — | — |
| DELETE | `/users/:id/totp` | admin | Resetea el TOTP y los códigos de recuperación (celular perdido) | ADR-010 | — |
| POST | `/users/:id/nfc-card` | admin (tablet con NFC) | Vincula la tarjeta (`cardUid`; se guarda el hash) | ADR-010 | — |
| DELETE | `/users/:id/nfc-card` | admin | Revoca la tarjeta (tarjeta perdida) | ADR-010 | — |

Todos los cambios de roles, PIN, contraseña, TOTP y tarjeta escriben `audit_logs`.

- **Implementado en 3.1f-2** (`users.assignNfcCard`, `users.revokeNfcCard`):
  - `POST /users/:id/nfc-card { cardUid }` → 204. UID hexadecimal de 4, 7 o 10 bytes (se aceptan `:`, `-` y espacios); se guarda `sha256` del UID normalizado (mayúsculas, sin separadores), nunca el UID. Solo a encargados (en alguna sede) o admins → si no, `400 USER_NFC_NOT_ALLOWED`. Si ya tenía tarjeta, la **reemplaza**. La tarjeta de otra persona → `409 NFC_CARD_ALREADY_ASSIGNED`.
  - `DELETE /users/:id/nfc-card` → 204, idempotente.
  - Se audita `user.nfc.assign` / `user.nfc.revoke` con `{ hasNfc }` antes y después: **ni el UID ni su hash** van a la auditoría. `GET /users/:id` y `/auth/me` muestran `authorizationMethods.nfc`.
  - Autorizar con la tarjeta (`managerAuthorization`) ya se valida (§7); la primera prueba manual llega con la primera acción real (3.3d).
- **Implementado en 3.1c-1** (`GET/POST /users`, `GET/PATCH /users/:id`; `operationId` `users.*`). Solo administradores (`403 FORBIDDEN`).
  - Crear: `{ name, isAdmin?, email? }`. Un admin **exige** email y recibe `temporaryPassword` (una sola vez, `Cache-Control: no-store`); el resto del personal **no lleva** email ni contraseña (entra con PIN). Respuesta `201 { user, temporaryPassword }`.
  - Listado alfabético, paginado por cursor sobre `(name, id)`; filtros `storeId`, `role` (`admin` · `manager` · `cashier`), `isActive`.
  - `isActive: false` **cierra todas sus sesiones**; reactivar no las revive. Nadie se desactiva a sí mismo (`USER_SELF_DEACTIVATION`) y la organización nunca queda sin admin activo (`USER_LAST_ADMIN`, cubre dos admins desactivándose mutuamente a la vez).
  - Auditoría `user.create` / `user.update` con **solo los campos que cambiaron** (nunca hashes).
- **Implementado en 3.1c-2** (`users.setStoreRole`, `users.removeStoreRole`, `users.setPin`, `users.resetPassword`):
  - **Solo los administradores tienen email y contraseña** (lo exige la base: `chk_users__email_admin_only`); el resto entra con PIN.
  - Roles: `PUT` responde el `UserDetail`; `DELETE` es **idempotente** (204 aunque no tuviera rol). Un admin no lleva rol por sede (`USER_IS_ADMIN`): ve todas. Quitar un rol tiene efecto en su siguiente petición (los roles se leen de la base).
  - PIN: 4–6 dígitos, sin dígitos repetidos ni secuencias (`1234`, `4321`). Asignarlo **cierra sus sesiones de tablet**; las del panel web siguen.
  - Reset de contraseña: solo a **otro** admin; devuelve `{ temporaryPassword }` una vez (`no-store`), lo obliga a cambiarla y cierra todas sus sesiones.
  - `/auth/me` arma sus `stores` desde el módulo users; cambiar la propia contraseña se audita (`auth.password.change`).

### stores

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores` | autenticado | Sedes donde el actor tiene rol (admin: todas) | — | — |
| POST | `/stores` | admin | Crea una sede | BR-AUTH-004 | — |
| GET | `/stores/:storeId` | rol en la sede | Configuración de la sede | — | — |
| PATCH | `/stores/:storeId` | admin | Datos de la sede (nombre, dirección, **ciudad**, ubicación `{ lat, lng }`, contacto, base de caja, chat de Telegram, cuándo imprimir la comanda de un programado `scheduledTicketPrint: on_accept\|on_fire\|both`, con cuántos minutos de anticipación se dispara `scheduledPrepMinutes` (5–120, 20 por defecto; 3.3f-3a)…) | BR-AUTH-004, BR-KDS-002 | — |
| GET / PATCH | `/organization` | admin | `{ id, name, stockTelegramChatId, purchasesPhone }`. `PATCH` cambia el chat de Telegram de stock y el número de WhatsApp que recibe la lista de compras (como lo escriban; se guarda en E.164); `null` los borra. Auditado (INV-8b) | BR-INV-019 | — |
| GET | `/stores/:storeId/staff` | dispositivo de la sede | **Solo id y nombre** de quienes tienen rol en la sede, para elegir nombre antes del PIN | BR-AUTH-007 | — |
| PUT | `/stores/:storeId/hours` | admin | Reemplaza el horario semanal | BR-SCHED-001 | — |
| GET | `/stores/:storeId/closures` | rol en la sede | Cierres excepcionales por fecha | BR-SCHED-001 | — |
| POST | `/stores/:storeId/closures` | admin | Agrega un cierre por fecha | BR-SCHED-001 | — |
| DELETE | `/store-closures/:id` | admin | Quita un cierre futuro (configuración, no operativo) | — | — |
| POST | `/stores/:storeId/online-orders/pause` | cajero | Pausa pedidos web y QR (con motivo); gana sobre el horario | BR-SCHED-001 | `store.online_orders_paused` |
| POST | `/stores/:storeId/online-orders/resume` | cajero | Reanuda pedidos web y QR | BR-SCHED-001 | `store.online_orders_resumed` |
| PUT | `/stores/:storeId/estimated-time` | cajero | `{ minMinutes, maxMinutes }`: tiempo estimado de la sede **durante el servicio** (p. ej. de 30–45 a 60–75 en hora pico). Aplica a los pedidos que se acepten desde ahora y a las franjas de la web; no toca los ya aceptados. Auditado | BR-DELIVERY-015 | `store.estimated_time_changed` |
| GET | `/stores/:storeId/payment-methods` | rol en la sede | Métodos y datos de cobro | BR-PAY-002/003 | — |
| POST | `/stores/:storeId/payment-methods` | admin | Agrega un método (Nequi, Bre-B, Bold…) con sus datos | BR-PAY-003 | — |
| PATCH | `/store-payment-methods/:id` | admin | Cambia datos de cobro (auditado) o lo desactiva | BR-PAY-003 | — |
| GET | `/public/stores` | público | Sedes visibles: nombre, slug, dirección, abierta ahora | BR-SCHED-001 | — |
| GET | `/public/stores/:storeSlug` | público | Horario, estado (abierta / pausada / cerrada), métodos de pago y datos de transferencia | BR-SCHED-001, BR-PAY-003 | — |
| GET | `/public/stores/:storeSlug/order-slots` | público | **3.3f-1.** Cuándo se puede pedir: `{ asap, closedMessage, days: [{ day: today\|tomorrow, date, slots: [instante ISO] }] }`. `asap` = la sede está abierta ya (BR-SCHED-001: pausa → cierre del día → horario). Franjas de 30 min, hoy y mañana, dentro del horario del día (el cierre excepcional reemplaza al semanal); la primera de hoy = ahora + `estimated_minutes_max`, redondeada a la siguiente media hora; mañana empieza en su apertura; a la hora exacta de cierre no hay franja. En pausa: sin `asap` ni franjas. El pedido manda una de estas como `scheduledFor`; otra → `409 ORDER_SLOT_EXPIRED`; sin `scheduledFor` y cerrada → `409 STORE_NOT_ACCEPTING_ORDERS` | BR-SCHED-001, BR-DELIVERY-012 | — |

Pausar y reanudar escriben `audit_logs` (quién y por qué). Los contactos de domicilio se catalogan en **delivery**.

- **Implementado en 3.1d-1** (`stores.*`, `publicStores.*`):
  - **Permiso por sede (`store-scope`):** jerarquía `admin > manager > cashier`, leída de la base en cada petición. Sede de otra organización → `404 STORE_NOT_FOUND` (no se revela que existe); sin el rol necesario → `403 STORE_FORBIDDEN`.
  - `GET /stores` devuelve `{ data: [{ id, name, slug, role }] }` (lo mismo que `stores` en `/auth/me`).
  - `POST /stores` genera el `slug` desde el nombre si no viene; el slug **no se cambia** después (es la URL pública). `location` es `{ lat, lng }` o `null`.
  - Horas en `HH:MM` (Bogotá). `PUT …/hours` reemplaza la semana completa; turno partido permitido, solapes no.
  - Cierres: `isClosed: true` cierra el día; `isClosed: false` + `opensAt`/`closesAt` es un horario especial que **reemplaza** al semanal ese día. Solo se crean o borran cierres de hoy en adelante.
  - **¿Abierta ahora?** (BR-SCHED-001, Heredada): pausa > cierre del día > horario semanal; `status.reason` ∈ `paused` · `closure` · `outside_hours` · `no_hours`.
  - `/public/*`: **120 peticiones por minuto e IP** → `429 RATE_LIMITED` con `Retry-After` (segundos).
  - `GET /stores/:storeId/staff` (3.1e-2): la llama una tablet **POS de esa sede** con su credencial; solo `{ id, name }` de los activos con PIN que tienen rol en la sede, más los admins. Tablet de otra sede → `403 STORE_FORBIDDEN`; sede inactiva → `403 STORE_INACTIVE`. Pausa, tiempo estimado y métodos de pago: 3.1d-2.
- **Implementado en 3.1d-2:**
  - **Sede inactiva** (`isActive: false`): el personal con rol recibe `403 STORE_INACTIVE` en todo (sin rol sigue siendo `STORE_FORBIDDEN`: no se revela el estado). El admin la **lee y configura** (detalle, PATCH, horario, cierres) y la reactiva con `PATCH { isActive: true }`; lo **operativo** (pausar, tiempo estimado, pedidos, caja) responde `STORE_INACTIVE` también para él. En código: `storeScope(db, rol, { inactive: 'admin' })`; sin la opción, bloquea (secure by default).
  - `GET /stores?includeInactive=true`: solo el admin ve también las inactivas; cada ítem trae `isActive` (también en `/auth/me`, que lista solo activas).
  - **Pausa** (`online-orders/pause` · `resume`, cajero+): pausar exige `{ reason }` (1–200, va a la auditoría; el cliente ve `closedMessage`). Responden `{ acceptsOnlineOrders, estimatedMinutes: { min, max } }`. **Idempotentes:** pausar una sede ya pausada (o reanudar una abierta) responde 200 sin auditar ni emitir evento; dos cajeros a la vez se ordenan con `SELECT … FOR UPDATE`.
  - **Tiempo estimado** (`PUT …/estimated-time`, cajero+): `{ minMinutes, maxMinutes }` enteros de 1 a 1440 con `max ≥ min`. Mismo criterio idempotente.
  - **Métodos de pago** (BR-PAY-002/003): un método es **una fila** (Nequi, Daviplata, Bold…): agregar uno es `POST …/payment-methods`, sin código. Lo que cambia por **tipo** (`kind`: `cash` · `transfer` · `aggregator` desde 3.4h, Rappi por cobrar: sin datos de cobro, solo canal `rappi`, nunca en la carta pública; ADR-017) vive en `PAYMENT_KIND_RULES` y como `CHECK` en la base. Reglas → `400 STORE_PAYMENT_METHOD_INVALID`: el efectivo no lleva datos de cobro ni comprobante; con comprobante hay que dar llave o número de cuenta y algún canal `table`/`delivery`/`pickup`.
    - `code` opcional (se genera del `label`: «Nequi / Bre-B» → `nequi_bre_b`); `code` y `kind` **no cambian** (los copian los pagos y el arqueo): el `PATCH` los rechaza con 400. Sin `DELETE`: se desactiva con `isEnabled: false`. Crear y cambiar se auditan con antes/después.
    - Una sede nueva **nace con Efectivo** en los 4 canales.
    - `/public/stores/:storeSlug` suma `paymentMethods`: los habilitados con algún canal en línea que el cliente usa solo, es decir efectivo o con comprobante; Bold sin comprobante es del POS aunque esté en `table` (`code, label, kind, channels, requiresProof, paymentKey, accountHolder, accountNumber, qrImageUrl`). La imagen QR (`qrImageUrl`) la sube el admin desde 3.4c-1: `POST /uploads/payment-method-qr` `{ storePaymentMethodId, contentType, size }` → URL firmada al bucket público (prefijo `payment-methods/<id>/`, JPG/PNG/WebP hasta 4 MB), y `PUT /store-payment-methods/:id/qr-image` `{ key | null }`, que verifica que se subió, su tamaño y sus magic bytes (`400 UPLOAD_INVALID`), borra el QR anterior y queda **auditado** como cambio de datos de cobro (BR-PAY-003). El efectivo no lleva QR (`400 STORE_PAYMENT_METHOD_INVALID`). `qrImageUrl` sale también en el listado y el PATCH de métodos del admin.
  - **Primer outbox:** `recordEvent(trx, …)` en la misma transacción del cambio. Los eventos quedan en `outbox_events` (payload mínimo, p. ej. `{ storeId, acceptsOnlineOrders }`); el publisher y el SSE llegan en 3.8.

### devices

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/devices` | admin | Tablets POS y KDS de la sede (estado, último contacto) | BR-AUTH-007 | — |
| POST | `/stores/:storeId/devices` | admin | Registra una tablet (`kind`, nombre, prefijo de numeración si es POS) → **código de vinculación** (se muestra una vez) | BR-AUTH-007, ADR-011 | — |
| PATCH | `/devices/:id` | admin | Nombre | — | — |
| POST | `/devices/:id/pairing-code` | admin | Genera un código de vinculación nuevo (tablet reemplazada o reinstalada) | ADR-011 | — |
| POST | `/devices/:id/revoke` | admin | Revoca la tablet: corta su credencial, sus sesiones y sus streams SSE | ADR-011 | `device.revoked` |

Notas (3.1e-1, 2026-10-29):
- **Estado** derivado: `pending_pairing` (nunca vinculada) · `paired` · `revoked`. `pairingCodeExpiresAt` ≠ `null` = hay un código sin canjear.
- **Código de vinculación:** 8 caracteres base32 sin ambiguos (`K7QM-3XPA`; se acepta en minúsculas y sin guion), 10 min, un uso. Se guarda su sha256. Las respuestas que lo traen llevan `Cache-Control: no-store`.
- **`numberPrefix`** solo en POS (`T1`…`Z99`) y **no cambia**: está en los `display_number` de sus pedidos. El `PATCH` solo acepta `name` (otro campo → 400).
- **Código nuevo** (`pairing-code`): la credencial actual sigue sirviendo hasta que se canjee; al canjearlo se reemplaza y se cierran las sesiones de la tablet anterior.
- **Revocar es definitivo e idempotente:** corta credencial, código pendiente y sesiones; después `pairing-code` → `409 DEVICE_REVOKED` y se registra un dispositivo nuevo. El prefijo de una revocada **queda tomado**.
- Crear, renombrar, generar código y revocar se auditan (`device.create|rename|pairing_code|revoke`). Un dispositivo de otra organización → `404 DEVICE_NOT_FOUND`.

### Códigos de error del grupo

| Código | Status | Cuándo |
|---|---|---|
| `AUTH_INVALID_CREDENTIALS` | 401 | Email/contraseña o PIN incorrectos (mensaje genérico: no revela cuál falló) |
| `AUTH_PASSWORD_CHANGE_REQUIRED` | 403 | La cuenta tiene contraseña temporal |
| `AUTH_CURRENT_PASSWORD_INVALID` | 400 | `me/password`: la contraseña actual no coincide (400 y no 401, para que el front no lo confunda con un token vencido) |
| `AUTH_PASSWORD_UNCHANGED` | 400 | `me/password`: la nueva es igual a la actual |
| `AUTH_SESSION_REVOKED` | 401 | Refresh reusado, usuario desactivado o sesión cerrada |
| `DEVICE_NOT_FOUND` | 404 | El dispositivo no existe en la organización del actor |
| `DEVICE_PAIRING_CODE_INVALID` | 400 | Código de vinculación inexistente, usado o vencido |
| `DEVICE_PREFIX_TAKEN` | 409 | La sede ya tiene una tablet (incluso revocada) con ese `numberPrefix` |
| `DEVICE_NOT_POS` | 403 | La tablet es KDS: no abre sesión del personal ni ve la lista de personal |
| `DEVICE_UNAUTHORIZED` | 401 | Falta `Authorization: Device` o la credencial no existe |
| `DEVICE_REVOKED` | 401 / 409 | La credencial del dispositivo fue revocada (401); `pairing-code` sobre una revocada (409) |
| `USER_EMAIL_TAKEN` | 409 | Ya existe una persona con ese email |
| `TOTP_ALREADY_ENABLED` | 409 | Ya tiene TOTP activo (el admin debe resetearlo primero) |
| `TOTP_CODE_INVALID` | 400 | El código de confirmación no coincide |
| `TOTP_ENROLLMENT_NOT_STARTED` | 409 | `confirm` sin haber llamado antes a `POST /auth/me/totp` |
| `USER_NFC_NOT_ALLOWED` | 400 | La tarjeta NFC solo se asigna a encargados (en alguna sede) o admins: es para autorizar |
| `NFC_CARD_ALREADY_ASSIGNED` | 409 | La tarjeta ya está vinculada a otra persona |
| `STORE_SLUG_TAKEN` | 409 | Ya existe una sede con ese slug |
| `USER_NOT_FOUND` | 404 | No existe en la organización del actor |
| `USER_EMAIL_REQUIRED` | 400 | Se crea un administrador sin email |
| `USER_EMAIL_ADMIN_ONLY` | 400 | Email para alguien que no es administrador (el personal entra con PIN) |
| `USER_SELF_DEACTIVATION` | 409 | Un administrador intenta desactivarse a sí mismo |
| `USER_LAST_ADMIN` | 409 | La organización quedaría sin administradores activos |
| `USER_IS_ADMIN` | 409 | Se asigna rol por sede a un administrador (ya ve todas las sedes) |
| `STORE_NOT_FOUND` | 404 | La sede no existe en la organización del actor |
| `STORE_PAYMENT_METHOD_NOT_FOUND` | 404 | El método no existe en la organización del actor |
| `STORE_PAYMENT_METHOD_CODE_TAKEN` | 409 | La sede ya tiene un método con ese `code` |
| `STORE_PAYMENT_METHOD_INVALID` | 400 | El método no cumple las reglas de su tipo (el `detail` dice cuál) |
| `STORE_INACTIVE` | 403 | La sede está desactivada: el personal no opera; el admin solo la lee y configura (y la reactiva) |
| `USER_PIN_INVALID` | 400 | El PIN no tiene entre 4 y 6 dígitos |
| `USER_PIN_TOO_WEAK` | 400 | PIN trivial: dígitos repetidos o secuencia (`1234`, `4321`) |
| `USER_PASSWORD_RESET_SELF` | 409 | Un admin intenta resetear su propia contraseña (para eso: `/auth/me/password`) |
| `USER_NOT_ADMIN` | 400 | Reset de contraseña a alguien que no es admin (entra con PIN) |
| `STORE_HOURS_INVALID` | 400 | Un rango cierra antes de abrir, o un horario especial sin horas |
| `STORE_HOURS_OVERLAP` | 400 | Dos rangos del mismo día se pisan |
| `STORE_CLOSURE_EXISTS` | 409 | Ya hay un cierre para esa fecha en la sede |
| `STORE_CLOSURE_PAST` | 409 | Crear o borrar un cierre de un día que ya pasó |
| `STORE_CLOSURE_NOT_FOUND` | 404 | El cierre no existe en la organización del actor |

### products

**Quién hace qué en el catálogo** (BR-CATALOG-004/005): **cajero+** cambia en su sede si un producto u opción está agotado u oculto; **encargado+** administra categorías y subcategorías y mueve productos entre ellas (desde el POS o el panel); **admin** crea productos, precios, modificadores, combos, fotos y el anuncio de la carta. Todo cambio va a `audit_logs`.

**Menú (lectura)**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/public/stores/:storeSlug/menu?channel=delivery\|pickup\|table` | público | Menú completo del canal (`table`: la página de la mesa QR, sin login): categorías (`subtitle`, `bannerImage`) → productos visibles (precio del canal, `priceFrom` "desde $X" si tiene tamaños, `isRecommended`, agotado) → grupos de modificadores → opciones (cada opción **upsell** trae `price` = precio del producto ofrecido en esa sede y canal, o `priceFrom` si tiene tamaños; se omite si ese producto está agotado, oculto o sin precio en el canal: el cliente siempre ve cuánto vale antes de agregarlo); más el anuncio activo. **Sin subcategorías.** `ETag` / `If-None-Match` | BR-CATALOG-002, BR-PRICE-003, BR-MOD-*, BR-BANNER-001 | — |
| GET | `/public/stores/:storeSlug/products/:productSlug?channel=delivery\|pickup\|table` | público | **Ficha** de un producto (la carta solo trae la tarjeta; la ficha se pide al tocarlo, como en `cronchy-pedidos`): descripción, fotos, componentes si es combo, secciones y opciones con su precio y disponibilidad en la sede | BR-MOD-*, BR-CATALOG-002 | — |
| GET | `/stores/:storeId/menu?channel=counter\|table` | personal de la sede (cajero+) | Carta **+ todas las fichas** en una llamada (el POS la guarda para vender sin internet) **+ subcategorías** (por categoría y por producto) e incluye los ocultos marcados (para reactivarlos) y los **acompañantes** marcados con `soldAlone: false` (el POS los vende en línea aparte si la cuenta ya tiene otra compra, BR-MOD-009, 2026-12-04) | BR-CATALOG-005, ADR-014 | — |

- **Implementado en 3.2g** (`operationId` `menu.*`, tag `catalog`):
  - **Qué sale:** producto vigente, con precio habilitado en esa sede y canal, y vendible suelto (`soldAlone`; los acompañantes solo dentro de las fichas que los ofrecen). Al público, solo lo **visible** en la sede; el POS ve también los ocultos con `isVisible: false`. Categorías activas y solo si tienen algún producto.
  - **Tarjeta:** `id`, `slug`, `name`, `image` (URL de la portada; `null` sin fotos), `price` (del canal), `priceFrom` + `hasRange` («desde»: suma el tamaño más barato **disponible**, Heredada), `isRecommended`, `isAvailable`, `isCombo`. `isAvailable: false` = agotado en la sede **o** un grupo obligatorio sin ninguna opción disponible.
  - **Ficha:** la tarjeta + `description`, `images` (`[{ url, focus }]`, hasta 3), `components` (combos) y `sections` en el orden de la ficha: `{ kind: included|variant|extra|upsell, groupId, title (etiqueta o nombre del grupo), helpText, minSelect, maxSelect, allowsQuantity, maxPerOption, options }`. Opción normal: `{ id, name, price, isAvailable, isRecommended }` con `price` por unidad según BR-MOD-008. Opción upsell: `{ id, name, productId, priceFrom, hasRange, … }` con el precio del producto ofrecido en ese canal; **se omite** si ese producto no se puede pedir ahí, y la sección se omite si se queda vacía.
  - Ficha de un producto que no sale en la carta de ese canal (oculto, sin precio, acompañante) → `404 PRODUCT_NOT_FOUND`; agotado sí responde. Sede inexistente o inactiva → `404 STORE_NOT_FOUND`. Canal fuera de la lista → `400`.
  - **`banner`** (3.2i, solo en la rejilla pública, en los tres canales; no en la ficha ni en el POS): `{ id, imageUrl, width, height }` del anuncio publicado de la organización, o `null`. El navegador recuerda el `id` visto (Heredada): publicar otro vuelve a mostrarse. Es distinto del aviso de texto de un cupón (`couponNotice`, abajo). **`ETag`** (lo pone Express): con `If-None-Match` igual → `304` sin cuerpo; cualquier cambio (precio, estado, ficha) cambia el `ETag`.
  - **`couponNotice`** (3.3e-1, solo en la rejilla pública): `{ code, text }` del cupón anunciado, o `null`. Sale **solo si el cupón se puede usar en esa sede hoy**: activo, no vencido (día de Bogotá; vale todo su último día) y con la sede en su alcance. Así el aviso muere con el cupón (Heredada). `code` sirve para precargarlo en el carrito.
  - El catálogo de la sede se lee completo en cuatro consultas por lote y se arma en memoria (sin N+1).

El precio que viene en el menú es informativo: el backend recalcula todo al crear el pedido (BR-PRICE-002).

**Categorías y subcategorías de productos** (encargado+)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/categories` | personal | Categorías con sus subcategorías (incluye inactivas si `?includeInactive=true`) | BR-CATALOG-005 | — |
| POST | `/categories` | encargado | Crea una categoría al final del orden. El slug se genera del nombre; si ya existe, `-2`, `-3`… (Heredada) | BR-CATALOG-005 | — |
| PATCH | `/categories/:id` | encargado | Nombre, `isActive` (desactivar la saca del menú; nunca se borra). Renombrar **no** cambia el slug. Subtítulo de la web: **admin**; el banner llega en 3.2h | BR-CATALOG-005 | — |
| PUT | `/categories/order` | encargado | Orden de las categorías: `{ ids }` con **todas** (activas e inactivas), cada una una vez (`400 CATEGORY_ORDER_INVALID`) | — | — |
| POST | `/categories/:id/subcategories` | encargado | Crea una subcategoría | BR-CATALOG-005 | — |
| PATCH | `/product-subcategories/:id` | encargado | Nombre, `isActive`. Desactivar una con productos se permite: siguen en su categoría | BR-CATALOG-005 | — |
| PUT | `/categories/:id/subcategories/order` | encargado | Orden de las subcategorías | — | — |
| PUT | `/products/:id/classification` | encargado | Mueve el producto: `{ categoryId, subcategoryId }`. Las ventas ya hechas conservan su categoría (snapshot). **Llega en 3.2b**, con los productos | BR-CATALOG-005, BR-REPORT-003 | `catalog.changed` |

- **Implementado en 3.2a** (`operationId` `categories.*`, tag `catalog`):
  - Son de **toda la organización**: las rutas no llevan `:storeId`. Leer: todo el personal. Escribir: **encargado en alguna sede** o admin (middleware `requireManager`; si no, `403 FORBIDDEN`). El subtítulo (frase de la web) solo el admin (`403`).
  - Respuesta de categoría: `{ id, name, slug, subtitle, bannerImageKey, sort, isActive, subcategories: [{ id, categoryId, name, sort, isActive }] }`. `GET` devuelve `{ data }` en su orden; `includeInactive=true` incluye las inactivas (categorías y subcategorías).
  - Crear agrega al final del orden. Ordenar recibe todos los ids; solo se escriben las filas que cambian.
  - Cada cambio queda en `audit_logs` (`category.create|update|reorder`, `product_subcategory.create|update|reorder`); sin cambios reales, ni UPDATE ni auditoría. Las tablets se enteran por `change_log` (sync pull).
  - Otra organización → `404 CATEGORY_NOT_FOUND` / `SUBCATEGORY_NOT_FOUND` (no revela qué existe afuera).

**Productos** (admin)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/products` | personal | Lista (filtros: `categoryId`, `subcategoryId`, `archived`) | — | — |
| POST | `/products` | admin | Crea un producto (categoría, nombre, impuesto, `soldAlone`; slug generado) | BR-CATALOG-004, BR-MOD-009 | `catalog.changed` |
| GET | `/products/:id` | personal | Detalle con precios, modificadores y componentes de combo | — | — |
| PATCH | `/products/:id` | admin | Nombre, descripción, recomendado, acompañante (`soldAlone`), impuesto, fotos (hasta 3, con foco). El `slug` no se cambia: es la URL que los clientes comparten (Heredada) | BR-CATALOG-004 | `catalog.changed` |
| PUT | `/categories/:id/products/order` | admin | Orden de los productos dentro de la categoría | — | `catalog.changed` |
| PUT | `/products/:id/prices` | admin | Matriz completa `{ prices: [{ storeId, channel, price, isEnabled? }] }`: precio por sede × canal y en qué canales se ofrece (ej. solo mostrador y mesa). Lo que existía y no viene se **deshabilita** con su último precio. Auditado | BR-PRICE-003, BR-AUTH-006 | `catalog.changed` |
| PUT | `/products/:id/combo-components` | admin | Componentes y cantidades de un combo fijo | BR-PROMO-004 | `catalog.changed` |
| PUT | `/products/:id/modifiers` | admin | Configuración en lenguaje de negocio, como **lista ordenada de secciones** (el orden es el de la ficha): `{ sections: [{ kind: 'included', groupId, quantity, label? } \| { kind: 'variant', groupId, label? } \| { kind: 'extra', groupId, upTo, price: int \| null, label? } \| { kind: 'upsell', groupId, upTo, label? }] }`. El servidor la traduce a enganches (`product_modifier_groups`, ADR-015); un guardado sin cambios no escribe nada | BR-MOD-001..004, BR-MOD-006/007 | `catalog.changed` |
| POST | `/products/:id/archive` | admin | Archiva (deja de ofrecerse; el histórico se conserva) | BR-CATALOG-004 | `catalog.changed` |
| POST | `/products/:id/unarchive` | admin | Lo restaura | — | `catalog.changed` |
| DELETE | `/products/:id` | admin | Solo si **nunca se vendió y no se ofrece como upsell**; si no, `409 PRODUCT_IN_USE` (archivarlo) | BR-CATALOG-004 | `catalog.changed` |
| POST | `/uploads/product-images` · `/uploads/category-images` | admin | `{ productId \| categoryId, contentType, size }` → URL firmada (5 min) para subir la foto **directo al bucket**, con tipo y tamaño dentro de la firma | ADR-005 | — |
| PUT | `/products/:id/images` | admin | `{ images: [{ key, focus }] }`: todas las fotos en orden (máx. 3, la primera es la portada). Verifica las nuevas en el bucket y borra las que salen | BR-CATALOG-004, ADR-005 | `catalog.changed` |
| PUT | `/categories/:id/banner` | admin | `{ key \| null }`: pone o quita el banner de la categoría | ADR-005 | — |

- **Implementado en 3.2h** (`operationId` `images.*`, tag `catalog`; ADR-005, actualización 2026-11-02):
  - **Tres pasos:** (1) `POST /uploads/…` con el tipo (`image/jpeg`, `image/png`, `image/webp`) y el tamaño exacto (1 B – 4.000.000 B; si no, `400 UPLOAD_TYPE_NOT_ALLOWED` / `UPLOAD_TOO_LARGE`) → `{ key, uploadUrl, method: PUT, headers, expiresAt }`; (2) el panel hace `PUT` de los bytes a `uploadUrl` **con esos headers** (el tipo y el tamaño van firmados: otro archivo → 403 del bucket); (3) guarda la `key`. El panel comprime antes (WebP, lado mayor 1280 px); la API no procesa imágenes.
  - Clave: `products/<productId>/<uuid>.<ext>` o `categories/<categoryId>/<uuid>.<ext>`. Al guardar, cada clave **nueva** se verifica: que sea de ese producto o categoría, que el objeto exista, su tamaño y sus **magic bytes** (Heredada); si no, `400 UPLOAD_INVALID`. Las claves que salen se borran del bucket después de confirmar (si falla, queda un huérfano; nunca falla el guardado).
  - `focus`: uno de los 9 valores `"0% 0%"` … `"100% 100%"` (`object-position`), por defecto `"50% 50%"` (Heredada).
  - La base guarda **claves**; las respuestas traen la URL pública (`STORAGE_PUBLIC_BASE_URL/<clave>`): el producto del admin trae `images: [{ key, url, focus }]` (reemplaza `images` + `imageFocus`), la categoría `bannerImageKey` + `bannerImageUrl`, y la carta `image`, `images` y `bannerImage` como URLs.
  - Auditoría `product.images.set` / `category.banner.set`; un guardado sin cambios no escribe nada.
  - **Fotos heredadas** de `cronchy-pedidos`: el seed (y el corte, hasta copiarlas a R2) guarda la **URL completa de Supabase** en vez de una clave. Se sirven tal cual y se conservan al guardar la lista; pero quitar una es definitivo (volver a agregarla da `UPLOAD_INVALID`: ya no es de este producto). Nunca se intenta borrarlas del bucket.

- **Implementado en 3.2b** (`operationId` `products.*`, tag `catalog`): listar, crear, detalle, editar (`name`, `description`, `isRecommended`, `taxCategory`), clasificación, archivar/desarchivar, borrar y ordenar. Precios (3.2c), modificadores (3.2d), combos (3.2e), agotado/oculto (3.2f) y fotos (3.2h) llegan en sus pasos.
  - **Un producto se crea una vez para todas las sedes.** Por sede solo cambian el precio por canal (3.2c) y los interruptores de agotado/oculto (3.2f). Al crearlo **no** se crean filas en `store_products`: sin fila = visible y disponible en esa sede (ver ERD). Se vende en una sede cuando tiene precio ahí.
  - `GET /products` sin paginar (§4), en el orden del menú; filtros `categoryId`, `subcategoryId`, `archived=true|false` (por defecto los vigentes).
  - Crear: va al final de su categoría; slug libre (`-2`…) que no cambia al renombrar (Heredada); categoría ajena → `404 CATEGORY_NOT_FOUND`; subcategoría de otra categoría → `400 SUBCATEGORY_CATEGORY_MISMATCH`; `taxCategory` inexistente → `400`.
  - Clasificación (encargado+): si cambia de categoría queda al final de la nueva. Desarchivar también lo deja al final.
  - Borrar: la base decide (FKs `RESTRICT`). `409 PRODUCT_IN_USE` con un `detail` que dice qué hacer: vendido → archivarlo; acompañante, combo o cupón → quitarlo de ahí (Heredada).
  - Ordenar (`PUT /categories/:id/products/order`): todos los **vigentes** de la categoría, cada uno una vez (`400 CATEGORY_ORDER_INVALID`).
  - Cada cambio real: `audit_logs` (`product.create|update|reclassify|archive|unarchive|delete|reorder`) y `catalog.changed` en el outbox (`storeId: null`); sin cambios, nada.
- **Implementado en 3.2c** (`products.setPrices`):
  - `PUT /products/:id/prices` con `{ prices: [{ storeId, channel, price, isEnabled? = true }] }` (máx. 50 celdas). **Matriz completa:** lo que existía y no viene queda `isEnabled: false` con su último precio; nunca se borran filas. `[]` apaga todo.
  - Así se «enciende» un producto por sede: sin precio habilitado en una sede, ahí no se vende (ej. un especial solo en Centro).
  - Canales del MVP: `counter`, `table`, `delivery`, `pickup` (`rappi`/`didi` llegan con su integración → hoy `400`). Precio entero 0–10.000.000 COP. Celda repetida → `400`. Sede de otra organización → `404 STORE_NOT_FOUND` (una inactiva sí se configura).
  - Respuesta: `{ data }` con toda la matriz (también lo deshabilitado). `GET /products/:id` la trae como `prices`; `GET /products` no.
  - Auditoría `product.prices.set` solo con las celdas que cambian (`<storeId>:<channel>` → `{ price, isEnabled }` antes y después) y `catalog.changed`; un PUT sin cambios no escribe nada.
- **Implementado en 3.2d-2** (`products.setModifiers`):
  - `PUT /products/:id/modifiers` con `{ sections }` (máx. 20), en el orden de la ficha. `label` opcional (`null` = el del grupo); `quantity` y `upTo` 1–99; `price` del extra entero 0–10.000.000 o `null` (= el `price_delta` de cada opción) y **obligatorio** en `extra`. **Ficha completa:** lo que no viene se quita; `[]` deja el producto sin modificadores.
  - Traducción a enganches: `included` → `min = max = quantity`; `variant` → `1/1`; `extra` → `additional`, `max = upTo`, `unit_price = price`; `upsell` → `additional`, `max = upTo`, sin precio. Se emparejan por (grupo, modo): reordenar o cambiar una etiqueta conserva el id del enganche.
  - `400 MODIFIER_CONFIG_INVALID`: el mismo grupo dos veces en el mismo rol (`included` + `extra` del mismo grupo sí vale), grupo `upsell` fuera de una sección `upsell` o grupo de selección dentro de una. Grupo de otra organización → `404 MODIFIER_GROUP_NOT_FOUND`.
  - **Grupo archivado:** se conserva donde ya estaba (se puede cambiar su etiqueta, cantidades u orden); engancharlo nuevo (otro producto u otro rol) → `409 MODIFIER_GROUP_ARCHIVED`.
  - Respuesta `{ sections }`: las mismas secciones más `groupName` y `groupArchived` (solo lectura). `GET /products/:id` la trae como `modifiers`; `GET /products` no.
  - Auditoría `product.modifiers.set` solo con lo que cambia (`<groupId>:<mode>` → `{ label, minSelect, maxSelect, unitPrice, sort }`, o `null` si no existía o se quita) y `catalog.changed`; un PUT sin cambios no escribe nada.
- **Implementado en 3.2e** (`products.setComboComponents`, BR-PROMO-004):
  - `PUT /products/:id/combo-components` con `{ components: [{ productId, quantity }] }` (máx. 20; `quantity` 1–99; repetido → `400`). **Lista completa:** lo que no viene se quita. Con al menos un componente el producto **es combo** (`isCombo: true`); `[]` lo vuelve producto normal. `isCombo` no se manda al crear ni al editar: se deduce.
  - Las elecciones del combo (salsas, sabores…) se configuran en la **ficha del propio combo** (`PUT /products/:id/modifiers`), no en la de cada componente. El precio es el del combo (3.2c); los componentes no aportan precio.
  - `400 COMBO_CONFIG_INVALID`: el combo como su propio componente, un componente que es combo, o un producto que ya es componente de otro combo y quiere volverse combo (sin anidados). Componente de otra organización → `404 PRODUCT_NOT_FOUND`. Un acompañante (`soldAlone: false`) sí puede ser componente. **Archivado:** se conserva donde ya estaba; agregarlo nuevo → `400 COMBO_CONFIG_INVALID`.
  - Respuesta `{ components: [{ productId, name, quantity }] }`, **por nombre** (no hay orden propio). `GET /products/:id` la trae como `combo` (vacío si no es combo).
  - Auditoría `product.combo.set` solo con lo que cambia (`productId` → cantidad, o `null`) y `catalog.changed`; un PUT sin cambios no escribe nada. Borrar un producto que es componente → `409 PRODUCT_IN_USE` (quitarlo del combo).

**Grupos de modificadores y opciones** (admin)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/modifier-groups` | personal | Grupos (salsas, toppings, tamaños, upsells) con sus opciones (filtro `archived`) | BR-MOD-001 | — |
| GET | `/modifier-groups/:id` | personal | Un grupo con sus opciones | — | — |
| POST | `/modifier-groups` | admin | Crea un grupo (`selection` o `upsell`; el tipo no cambia después) | BR-MOD-001 | `catalog.changed` |
| PATCH | `/modifier-groups/:id` | admin | Nombre, ayuda, cantidades por opción | BR-MOD-002 | `catalog.changed` |
| POST | `/modifier-groups/:id/archive` | admin | Archiva el grupo (nunca se borra; los productos que lo usan lo siguen ofreciendo) | BR-CATALOG-003 | `catalog.changed` |
| POST | `/modifier-groups/:id/unarchive` | admin | Lo restaura | — | `catalog.changed` |
| POST | `/modifier-groups/:id/options` | admin | Agrega una opción al final (precio de tamaño o extra, recargo premium, foto, recomendado). En upsell: el producto ofrecido, sin precios (se cobra el del producto) | BR-MOD-003/004/006/008 | `catalog.changed` |
| PATCH | `/modifier-options/:id` | admin | Edita la opción | BR-MOD-003/004 | `catalog.changed` |
| PUT | `/modifier-groups/:id/options/order` | admin | Orden de las opciones | — | `catalog.changed` |
| POST | `/modifier-options/:id/archive` | admin | Archiva la opción (deja de ofrecerse) | BR-CATALOG-003 | `catalog.changed` |
| POST | `/modifier-options/:id/unarchive` | admin | La restaura al final del grupo | — | `catalog.changed` |
| DELETE | `/modifier-options/:id` | admin | Solo si **nunca se vendió**; si no, `409 MODIFIER_OPTION_IN_USE` (archivarla) | BR-CATALOG-003 | `catalog.changed` |

- **Implementado en 3.2d-1** (`operationId` `modifiers.*`, tag `catalog`):
  - `GET /modifier-groups` sin paginar, por nombre; por defecto los vigentes (`archived=true` los archivados). Cada grupo trae **todas** sus opciones en su orden, también las archivadas (`archivedAt`), para poder restaurarlas; el menú (3.2g) solo muestra las vigentes.
  - Las escrituras de opciones responden **el grupo completo** (la opción nueva queda al final de `options`).
  - Grupo: nombre único en la organización (`409 MODIFIER_GROUP_NAME_TAKEN`); `type` no se edita (`400`); `maxPerOption` 1–99 o `null`.
  - **Lista repetible o de marcar** (se decide por lista, al crearla o con PATCH):
    - **Repetible** (`allowsQuantity: true`): la misma opción se pide varias veces, como 3 × Arequipe o «+10 churros» ×3. `maxPerOption` topa las unidades de **una** opción (`null` = sin tope propio).
    - **De marcar** (`allowsQuantity: false`, el default): cada opción se marca o no, sin cantidad. Ejemplo: «Azúcar y canela».
    - El tope **total** de unidades del grupo en un producto es el del enganche (`quantity` en `included`, `upTo` en `extra`; `PUT /products/:id/modifiers`).
    - Ejemplo: grupo «¿Deseas agregar más churros?» (`allowsQuantity: true`, `maxPerOption: 3`) con «+5 churros» y «+10 churros», enganchado como `extra` con `upTo: 6`. Pasar un tope → `400 MODIFIER_SELECTION_INVALID`. Cambiar la lista no toca los pedidos ya hechos (snapshot). Probado en `orders.repeatable-options.test.ts`.
  - Opción de grupo `selection`: `name` obligatorio; `priceDelta` e `includedSurcharge` enteros 0–10.000.000; sin `productRefId` (`400`).
  - Opción de grupo `upsell`: `productRefId` obligatorio, producto vigente de la organización (ajeno → `404 PRODUCT_NOT_FOUND`; archivado → `400`); **sin precios** (`400`: se cobra el del producto); `name` por defecto el del producto. El producto **no cambia** después: para ofrecer otro, crear una opción y archivar esta.
  - Nombre de opción único en su grupo (`409 MODIFIER_OPTION_NAME_TAKEN`). Desarchivar la deja al final. Ordenar: todas las vigentes, cada una una vez (`400 MODIFIER_OPTION_ORDER_INVALID`).
  - Cada cambio real: `audit_logs` (`modifier_group.create|update|archive|unarchive`, `modifier_option.create|update|archive|unarchive|reorder|delete`; los precios con antes y después) y `catalog.changed` (`aggregateType: modifier_group`, payload `{ groupId, optionId? }`); sin cambios, nada.

**Durante el servicio** (cajero+, por sede)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/availability` | cajero | Pantalla "Qué hay hoy": productos y opciones con su estado en la sede | BR-CATALOG-002/003 | — |
| PUT | `/stores/:storeId/products/:productId/state` | cajero | `{ isVisible, isAvailable }`: agotado u oculto en la sede (todos los canales) | BR-CATALOG-002/004 | `catalog.product_state_changed` |
| PUT | `/stores/:storeId/modifier-options/:optionId/state` | cajero | `{ isAvailable }`: salsa o topping agotado en la sede | BR-CATALOG-003 | `catalog.option_state_changed` |

Los eventos de estado llegan por SSE al POS y al KDS de la sede; la web lo refleja en su siguiente lectura del menú (el `ETag` cambia).

- **Implementado en 3.2f** (`operationId` `availability.*`, tag `catalog`; cajero+ en la sede o admin, `storeScope`):
  - `GET /stores/:storeId/availability` → `{ products: [{ id, name, categoryId, categoryName, isVisible, isAvailable }], optionGroups: [{ id, name, options: [{ id, name, isAvailable }] }] }`. **Solo lo que se vende en la sede**: productos vigentes con al menos un precio habilitado ahí (en cualquier canal), en el orden del menú; los acompañantes entran por la misma regla. Opciones: las vigentes de los grupos de selección vigentes, por nombre de grupo. Las opciones de upsell no aparecen: se agotan agotando el producto.
  - `PUT .../products/:productId/state` exige **los dos** campos (estado completo). `PUT .../modifier-options/:optionId/state` sobre una opción de upsell → `400`. Archivados → `409 PRODUCT_ARCHIVED` / `409 MODIFIER_OPTION_ARCHIVED`; de otra organización → `404`. Un producto sin precio en la sede acepta el cambio igual.
  - Perezoso: sin fila = visible y disponible; la fila (`store_products` / `store_modifier_options`) se crea con el primer cambio. Cada cambio real: `audit_logs` (`product.state.set` / `modifier_option.state.set`, con `store_id`) y el evento con `storeId` (payload `{ productId \| optionId, isVisible?, isAvailable }`); repetir el mismo estado no escribe nada.

**Anuncio de la carta** (admin)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/uploads/banner-images` | admin | `{ contentType, size }` → URL firmada (clave `banners/<uuid>.<ext>`: el anuncio aún no existe) | ADR-005 | — |
| GET | `/banners` | admin | La biblioteca, del más nuevo al más viejo | BR-BANNER-001 | — |
| POST | `/banners` | admin | `{ name, key, width, height }`: crea un anuncio **despublicado** | BR-BANNER-001 | — |
| PATCH | `/banners/:id` | admin | `{ name }`: **solo el nombre**. Otra imagen = otro anuncio (así se vuelve a mostrar) | BR-BANNER-001 | — |
| POST | `/banners/:id/publish` | admin | Lo publica y **retira el que estaba**, en una transacción | BR-BANNER-001 | `catalog.changed` |
| POST | `/banners/:id/unpublish` | admin | Lo retira; sigue en la biblioteca | — | `catalog.changed` |
| DELETE | `/banners/:id` | admin | Lo borra con su imagen (configuración, no catálogo) | BR-BANNER-001 | `catalog.changed` si estaba publicado |

- **Implementado en 3.2i** (módulo `promotions`, `operationId` `banners.*`, tag `promotions`):
  - Anuncios de **toda la organización**: las sedes muestran el mismo. Respuesta: `{ id, name, imageKey, imageUrl, width, height, isActive, createdAt }`.
  - Subida en tres pasos como las fotos (3.2h): al crear, la clave se verifica en el bucket (prefijo `banners/`, que exista, tamaño y magic bytes) → si no, `400 UPLOAD_INVALID`. `width`/`height` (enteros 1–10.000) los manda el panel, que los conoce al comprimir; la API no procesa imágenes.
  - **Publicar reemplaza** (Heredada): apaga el publicado y enciende este, en ese orden (al revés choca con el índice único parcial). Publicar el ya publicado o despublicar uno que no lo está no escribe nada (ni auditoría ni evento). Dos publicaciones simultáneas: la base impide que queden dos y la que pierde recibe `409 BANNER_ALREADY_ACTIVE`.
  - Borrar: la imagen se borra del bucket **después** de confirmar (si falla, queda un huérfano; nunca una carta apuntando a una imagen inexistente).
  - Auditoría `banner.create` / `banner.rename` / `banner.publish` (con `replacedBannerId`) / `banner.unpublish` / `banner.delete`. Evento `catalog.changed` con `aggregateType: banner` y payload `{ bannerId }`.
  - La carta pública lo trae como `banner` (ver menú).

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `PRODUCT_IN_USE` | 409 | Se intenta borrar un producto vendido o usado como upsell |
| `PRODUCT_ARCHIVED` | 409 | Se marca agotado u oculto en una sede un producto archivado (restaurarlo primero) |
| `PRODUCT_NOT_AVAILABLE` | 409 | Se pide un producto agotado, oculto o no ofrecido en ese canal |
| `PRODUCT_NOT_SOLD_ALONE` | 409 | Se pide suelto un acompañante (`soldAlone: false`). En la web y la mesa QR solo va colgado de un producto que lo ofrece; en el POS va en línea aparte, pero solo si la cuenta ya tiene (o trae en la misma petición) otra compra viva (BR-MOD-009) |
| `PRODUCT_SLUG_TAKEN` | 409 | Slug de producto repetido (las categorías generan uno libre con `-2`) |
| `TAX_RATE_MISSING` | 500 | Se pide un producto cuya categoría tributaria no tiene tarifa vigente en la jornada del pedido (`detail` lo nombra). Falla solo ese producto; nunca se cobra 0% en silencio. Lo corrige un admin |
| `CATEGORY_NOT_FOUND` / `SUBCATEGORY_NOT_FOUND` / `PRODUCT_NOT_FOUND` | 404 | No existe o es de otra organización |
| `CATEGORY_ORDER_INVALID` | 400 | El orden no trae todas las categorías (o subcategorías) exactamente una vez |
| `SUBCATEGORY_NAME_TAKEN` | 409 | Ya existe esa subcategoría en la categoría |
| `SUBCATEGORY_CATEGORY_MISMATCH` | 400 | La subcategoría no pertenece a la categoría indicada |
| `COMBO_CONFIG_INVALID` | 400 | `PUT /products/:id/combo-components`: el combo dentro de sí mismo, un combo dentro de otro (en cualquier sentido) o un producto archivado agregado nuevo |
| `MODIFIER_CONFIG_INVALID` | 400 | Mínimos, máximos o cantidades incoherentes en `PUT /products/:id/modifiers`, grupo repetido en el mismo rol o tipo de grupo que no corresponde a la sección |
| `MODIFIER_GROUP_NOT_FOUND` / `MODIFIER_OPTION_NOT_FOUND` | 404 | No existe o es de otra organización |
| `MODIFIER_GROUP_ARCHIVED` | 409 | Se engancha a un producto (o en otro rol) un grupo archivado; donde ya estaba se conserva |
| `MODIFIER_GROUP_NAME_TAKEN` / `MODIFIER_OPTION_NAME_TAKEN` | 409 | Ya existe un grupo con ese nombre (o una opción con ese nombre en el grupo) |
| `MODIFIER_OPTION_IN_USE` | 409 | Se intenta borrar una opción que ya se vendió (archivarla) |
| `MODIFIER_OPTION_ARCHIVED` | 409 | Se marca agotada en una sede una opción archivada (restaurarla primero) |
| `MODIFIER_OPTION_ORDER_INVALID` | 400 | El orden no trae todas las opciones vigentes del grupo exactamente una vez |
| `UPLOAD_TYPE_NOT_ALLOWED` / `UPLOAD_TOO_LARGE` | 400 | Imagen de tipo o tamaño no permitido |
| `UPLOAD_INVALID` | 400 | Al guardar una foto o crear un anuncio: la clave no es de ese producto, categoría o anuncio, no se subió, está vacía o sus bytes no son una imagen |
| `BANNER_NOT_FOUND` | 404 | No existe o es de otra organización |
| `BANNER_ALREADY_ACTIVE` | 409 | Otro anuncio se publicó al mismo tiempo (publicar normalmente reemplaza al anterior): recargar y reintentar |

### orders

**Modelo:** la cuenta vive en el servidor. Los ítems nacen `pending` (borrador editable) y pasan a `sent` al enviarlos a cocina; cada envío crea una comanda solo con lo pendiente (BR-ORDER-003/004). El pago es un eje aparte y se deriva de `payments` (grupo payments). El POS puede mandar su propio UUIDv7 en `id` (pedido e ítems), igual que offline en `sync/push`; la web y la mesa nunca mandan ids.

**Turno de caja** (exigido desde 3.4a-1): crear un pedido en el POS, agregar ítems, agregar acompañantes y aceptar un pedido remoto (3.3f) exigen un turno `open` de la jornada actual en la caja de la sede. Sin turno, o con la caja en arqueo (`closing`) → `409 CASH_SHIFT_NOT_OPEN`; con un turno vivo de una jornada anterior → `409 CASH_SHIFT_STALE` (cerrarlo primero). **No lo exigen** editar o quitar borradores, enviar a cocina, anular, cancelar, cupones, descuentos ni cerrar: son correcciones de cuentas que ya existen y deben poder hacerse durante el arqueo. El cliente web o de mesa puede pedir sin turno: su pedido espera en `pending_acceptance`.

**Canal y mesa:** en `counter` la cuenta puede llevar una mesa o ubicación de la sede («Mesa 1», «Barra»), una referencia libre («Chico Gorra»), ambas o ninguna (BR-ORDER-001). En `table` la mesa es obligatoria (`400 ORDER_TABLE_REQUIRED`). Una mesa de otra sede, inactiva o inexistente → `404 TABLE_NOT_FOUND`. En QR/NFC la mesa la identifica el tag: el cliente nunca la elige.

**Cuentas** (personal). Implementado hoy (3.3c): `POST` (exige turno de caja desde 3.4a-1); el listado; `PATCH /orders/:id`, donde `null` limpia un campo; y `GET /orders/:id` con la cuenta, sus totales, `items[]` (con `modifiers[]`, `parentItemId`, `missing`, `sentAt` y `kitchenTicketSequence`), `kitchenTickets[]` (`id`, `sequence`, `type`, `status`, `createdAt`) y `statusHistory`. El resto del detalle llega con su paso: descuentos en 3.3e, resumen de pago (`payments[]`, `paid`, `balance`) desde 3.4b-1, solicitudes QR en 3.6c. Un `id` de una sede donde el actor no tiene rol responde `404 ORDER_NOT_FOUND`, no 403.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/orders` | cajero | Listado (filtros: `status`, `channel`, `businessDate`, `tableId`); más reciente primero. Una cuenta `open` de una jornada anterior trae `staleFromBusinessDate` | BR-ORDER-005 | — |
| POST | `/stores/:storeId/orders` | cajero (turno abierto) | **`Idempotency-Key` obligatoria.** Abre una cuenta `counter` o `table`: `id?`, `channel`, `tableId?`, `referenceLabel?`, `customerName?`, `customerPhone?`, `notes?`, `items[]?` (mismo formato que agregar ítems, en la misma transacción; **sin `upsells`**: el POS no arma acompañantes, `409 ORDER_UPSELL_NOT_ALLOWED`, 3.3f-3b). Nace `open`. Responde el detalle. **Desde 3.4h, `channel: 'rappi'`** (ADR-017): sin mesa ni cliente (`400 VALIDATION_ERROR`), `externalRef?` (código del pedido en la app de Rappi, 1–40, no único; en otro canal → 400) y precios de `counter`. El detalle y el recibo traen `externalRef` | BR-ORDER-001/005/011/016 | — |
| GET | `/orders/:id` | personal de la sede | Detalle: ítems con `status`, `sentAt` y `kitchenTicketSequence` (el POS agrupa «Comanda 1 · Comanda 2 · Sin enviar»), modificadores, descuentos vigentes, comandas, solicitudes QR, historial, resumen de pago **derivado** (`paid`, `balance`, `paymentStatus`), y por línea `paidQuantity`, `paidAmount` y `pendingAmount` (pago por ítems, BR-ORDER-006), `promisedAt` (hora prometida) y, en domicilio y recoger, `notices: [{ milestone, available, sentAt }]` (los avisos al cliente: cuáles se pueden enviar ya y cuándo se envió cada uno; 3.7e-1) | BR-ORDER-006, BR-DELIVERY-005/015, state-machines §4.2 | — |
| PATCH | `/orders/:id` | cajero, solo `open` | `referenceLabel`, `externalRef` (solo `rappi`, 3.4h), `notes`, `customerName`, `customerPhone`, `tableId` (cambiar de mesa; si la destino ya tiene cuenta → `409 TABLE_HAS_OPEN_ORDER`). Una cuenta `rappi` no acepta mesa ni cliente, y `externalRef` en otro canal → `400 VALIDATION_ERROR` | BR-ORDER-001/005/016 | — |

**Ítems**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/orders/:id/items` | cajero (turno abierto) | **`Idempotency-Key` obligatoria.** Agrega ítems `pending`: `{ items: [{ id?, productId, quantity, selections: [{ groupId, kind: included\|variant\|extra, options: [{ optionId, quantity }] }], upsells: [{ id?, groupId, optionId, quantity, selections }], notes?, isTakeaway? }] }` (hasta 50). Cada `upsell` es una línea propia colgada de la principal (el servidor fija `parentItemId` y hereda `isTakeaway`). `isTakeaway` = para llevar, por defecto `false`, BR-ORDER-015; en `delivery`/`pickup` el servidor lo fija en `true`. El servidor valida el máximo, calcula precio, impuesto y snapshot; lo obligatorio que falte queda en `missing` (toma rápida, BR-MOD-002). Responde el detalle. En `open`, o en un pedido remoto (`source` web/qr) en `pending_acceptance`: corregirlo antes de aceptarlo (3.3f-3a). `upsells` solo en esa corrección; en una cuenta `open` → `409 ORDER_UPSELL_NOT_ALLOWED` (3.3f-3b). En una cuenta del POS un acompañante (`soldAlone: false`) entra como **línea aparte** si la cuenta ya tiene, o trae en la misma petición, una línea viva de un producto que sí se vende solo (sin contar regalos de cupón); si no, `409 PRODUCT_NOT_SOLD_ALONE` (BR-MOD-009, 2026-12-04); cada corrección — aquí, en `PATCH`/`DELETE /order-items/:id` y en los acompañantes — escribe `audit_logs` `order.corrected` con el total antes y después | BR-PRICE-002, BR-MOD-*, BR-ORDER-013 | — |
| POST | `/order-items/:id/upsells` | cajero (turno abierto) | **`Idempotency-Key` obligatoria.** `{ upsells: [{ id?, groupId, optionId, quantity, selections }] }`: agrega acompañantes a una línea de un pedido **web o QR en `pending_acceptance`**: el personal corrige lo que acordó con el cliente antes de aceptarlo, auditado (`order.corrected`). En una cuenta `open` (el POS no arma acompañantes) → `409 ORDER_UPSELL_NOT_ALLOWED`; en otro estado → `409 ORDER_NOT_OPEN` (3.3f-3b). El tope del grupo cuenta los acompañantes en borrador. Heredan `isTakeaway`. Responde el detalle | BR-MOD-006/009 | — |
| PATCH | `/order-items/:id` | cajero | Cambia `quantity`, `selections`, `notes` o `isTakeaway`. **Solo ítems `pending`** (`409 ORDER_ITEM_NOT_PENDING`). Sin `selections` conserva el precio guardado, aunque el producto se haya agotado, y no consulta la carta: la cantidad de un acompañante puede superar el tope de su grupo (decidido 2026-11-06). Con `selections` recalcula con la carta actual y reemplaza los modificadores y `missing`. La marca `isTakeaway` no se propaga a sus acompañantes. Responde el detalle | BR-ORDER-004/015, BR-PRICE-001 | — |
| DELETE | `/order-items/:id` | cajero | Quita un ítem **`pending`** (borrador: nunca pasó por cocina ni inventario) y sus acompañantes; si alguno ya se envió, `409 ORDER_ITEM_NOT_PENDING` sin quitar nada. Responde el detalle | BR-ORDER-004 | — |
| POST | `/order-items/:id/void` | cajero + `managerAuthorization` (el encargado o admin actúa directo) | **`Idempotency-Key` obligatoria.** Anula un ítem **enviado**: `{ quantity, reason, managerAuthorization? }`. Si `quantity` es menor que la de la línea, la parte: la original sigue `sent` con el resto y una fila nueva `voided` (`split_from_item_id`) lleva lo anulado con el mismo snapshot y modificadores. **Anular completa una línea principal** anula también sus acompañantes `sent` (en la misma comanda) y quita los que siguen en borrador; anular una parte no los toca, y un acompañante se anula solo (decidido 2026-11-09; en el POS no hay acompañantes: vienen de web y QR). Responde `201` con la comanda `void` para imprimir («ANULAR 1× Clásico», con `reason`). El reintento con la misma clave y el mismo cuerpo devuelve la misma comanda **sin volver a validar el código** (ya se gastó) | BR-ORDER-004, BR-AUTH-005/006 | `order.item_voided`, `kitchen_ticket.created` |

- **Freno por lo pagado:** ningún cambio de ítems o descuentos puede dejar el total por debajo de lo ya pagado (`verified`) → `409 ORDER_TOTAL_BELOW_PAID`. Primero se registra la devolución (encargado, grupo payments).
- Corregir un pedido `pending_acceptance` (Q17 del diseño: el cliente acordó otra salsa por WhatsApp) escribe `audit_logs` con antes y después; el seguimiento del cliente muestra el pedido corregido.
- Agregar o editar ítems `pending` no emite eventos: es un borrador de la tablet que lo edita.

**Cocina e impresión**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/orders/:id/send` | cajero | **`Idempotency-Key` obligatoria:** el reintento devuelve la misma comanda. Cuerpo opcional `{ ticketId }` (UUIDv7 de la tablet, 3.9b-2): el mismo id en línea y offline; repetido → `409 KITCHEN_TICKET_ID_TAKEN`. Envía **todos** los ítems `pending` en una comanda nueva (`sequence` correlativo) y la devuelve en JSON para imprimir (`201`). Sin pendientes → `409 ORDER_NOTHING_TO_SEND`. Si alguna línea tiene `missing` no se envía ninguna → `409 ORDER_ITEM_INCOMPLETE`. Cuenta que no está `open` → `409 ORDER_NOT_OPEN`. Una cuenta `rappi` no va a cocina (se carga ya preparada, ADR-017) → `409 ORDER_CHANNEL_NO_KITCHEN` | BR-ORDER-003, BR-MOD-002, BR-ORDER-016, state-machines §2 | `kitchen_ticket.created` |
| GET | `/kitchen-tickets/:id/print` | personal de la sede (el dispositivo KDS, en 3.8c) | Comanda en JSON para reimprimir; no muta nada. Misma forma que la respuesta de `send` | BR-ORDER-003/015 | — |
| GET | `/orders/:id/receipt` | personal de la sede | Recibo en JSON, en cualquier estado. Con `isPreliminary: true` (`pending_acceptance`, `open`) el POS imprime PRECUENTA | BR-ORDER-009 | — |

**Forma de la comanda** (decidido 2026-11-06; `reason` desde 2026-11-09): `ticketId`, `type` (`normal` o `void`), `sequence`, `status`, `reason` (motivo de una `void`: la anulación o la cancelación; `null` en las normales), `orderId`, `displayNumber`, `channel`, `tableName`, `referenceLabel`, `customerName`, `notes`, `sentAt`, `totalUnits` y `sections: [{ label, items }]`.

- **Bloques:** en `counter`/`table`, `label` es `EN MESA` arriba y `PARA LLEVAR` abajo; un bloque vacío no aparece. En los demás canales hay una sola sección con `label: null` (BR-ORDER-015).
- **Cada ítem:** `itemId`, `quantity`, `productName`, `modifiers` (`groupName`, `optionName`, `mode`, `quantity`; incluido o extra se distingue por `mode`, ADR-015), `comboComponents`, `notes`, `upsellOf`.
- **`upsellOf`:** el producto del que salió un acompañante, aunque haya salido en otra comanda; `null` en una línea principal.
- **`quantity`** es lo enviado en esa comanda: anular parte de la línea después no cambia la reimpresión.
- **Sin** precios, teléfono ni dirección.

**Forma del recibo** (decidido 2026-11-06): `orderId`, `displayNumber`, `status`, `isPreliminary`, `channel`, `businessDate`, `createdAt`, `store` (`name`, `address`, `phone`), `tableName`, `referenceLabel`, `customerName`, `deliveryAddress`, `items`, `subtotal`, `discounts`, `discountTotal`, `deliveryFee`, `taxTotal`, `total`, `payments` y `footer` (pie legal, un renglón por elemento).

- **Líneas:** `itemId`, `productName`, `quantity`, `unitPrice`, `lineTotal`, `modifiers` (con `unitPrice` por unidad), `notes`, `upsellOf`, `missing`. Lleva lo `pending` y lo `sent`, así cuadra con el total de la cuenta; nunca lo anulado.
- **Campos que aún van vacíos:** `payments` (3.4b) y `deliveryAddress` (3.7); `discounts` se llena desde 3.3e-2. Ya están en el contrato para no cambiarle la forma al front.

**Impresión:** comanda y recibo son documentos separados. **A qué impresora va cada uno lo configura el POS**, no el backend: hoy ambos van a la misma impresora Bluetooth; con una impresora de cocina y otra de mostrador, el POS manda comandas a una y recibos a otra. Así funciona igual offline (ADR-002). Si una impresora de cocina depende de otro aparato (tablet de cocina o KDS), ese aparato escucha `kitchen_ticket.created` por SSE e imprime; no requiere API nueva.

**Transiciones del pedido** (state-machines §1)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/orders/:id/accept` | cajero (turno abierto) | **3.3f-3a.** `Idempotency-Key` obligatoria. `pending_acceptance → open`. Exige turno abierto y que toda transferencia adjunta esté `verified` (`409 ORDER_PAYMENT_NOT_VERIFIED`). De «ya», envía todos los ítems a cocina en el mismo acto (comanda normal). **Programado:** la comanda nace **en espera** con `fireAt` = `scheduledFor − scheduledPrepMinutes` y `firedAt: null` (la cocina no la ve hasta el disparo, `fire-now`); `ticket` trae la comanda a imprimir según `scheduledTicketPrint` (`on_fire`, el defecto: `null`). Responde el detalle + `ticket`. El aviso de «aceptado» ya no viene aquí (3.7e-1): queda disponible en `notices` del detalle y se pide con `POST /orders/:id/notifications`. En `delivery` la entrega nace con el pedido (3.7d-1) | BR-ORDER-013, BR-PAY-004, BR-KDS-002 | `order.accepted`, `kitchen_ticket.created` |
| POST | `/orders/:id/reject` | cajero | **3.3f-3a.** `pending_acceptance → rejected`, **último recurso** (lo normal es acordar con el cliente y corregir): `{ reason, contactAttempt: reached\|unreachable }`, ambos obligatorios. Una transferencia por verificar se **invalida** con el motivo del rechazo; si había un pago verificado, queda una devolución pendiente (`refunds-due`). Auditado (`order.reject`) | BR-ORDER-013, BR-DELIVERY-004 | `order.rejected` |
| POST | `/orders/:id/hand-over` | cajero | **3.3f-3a.** «Entregado» de un pedido para recoger (`pickup`, `open`): exige ítems enviados (`409 ORDER_HAS_UNSENT_ITEMS`) y saldo 0 (`409 ORDER_BALANCE_DUE`); marca sus comandas `delivered` y cierra el pedido (`open → closed`). Otro canal → `409 ORDER_CHANNEL_NOT_CLOSABLE`. `Idempotency-Key` obligatoria | BR-ORDER-013 | `order.closed` |
| ~~GET~~ | ~~`/orders/:id/customer-notices/ready`~~ | — | **Retirada en el 3.7e-1:** el aviso «listo para recoger» se pide con `POST /orders/:id/notifications` (`ready_for_pickup`) | BR-PRIVACY-002 | — |
| POST | `/orders/:id/cancel` | cajero; encargado vía `managerAuthorization` | **`Idempotency-Key` obligatoria.** `open → cancelled`: `{ reason, managerAuthorization? }`. **Sin código** solo si la cuenta nunca tuvo una comanda `normal` (aunque luego se anulara todo) y no tiene pagos vivos; si no, `403 AUTHORIZATION_REQUIRED`. **Desde 3.4d-2:** con pagos verificados se cancela y la cuenta queda como **devolución pendiente** (`GET /stores/:storeId/refunds-due`; la devolución se registra al entregar la plata con `POST /payments/:id/refunds`); `audit_logs` y `order.cancelled` llevan `refundDue`. Con un pago `pending_verification` → `409 ORDER_HAS_PENDING_PAYMENTS` (verifícalo o invalídalo antes). La cuenta que ya no está `open` y el pago por verificar se rechazan **antes** de gastar el código del encargado. Lo enviado y no entregado sale en una comanda `void` con el motivo; los ítems **quedan `sent`** y los borradores no se tocan. Responde `200` con el detalle y `voidTicket` (la comanda a imprimir, o `null`). Otro estado (incluido `pending_acceptance`: se rechaza o lo cancela el cliente) → `409 INVALID_STATE_TRANSITION`. **Cuenta `rappi` (3.4h-2, ADR-017 act. 2026-12-01):** `leftStore: boolean` obligatorio (falta, o viene en otro canal → `400 VALIDATION_ERROR`); pide **siempre** el código del encargado; con pagado neto > 0 → `409 ORDER_RAPPI_HAS_PAYMENTS` (devuelve primero el pago Rappi por cobrar); una línea incompleta → `409 ORDER_ITEM_INCOMPLETE`. Sus borradores quedan **consumidos** (`sent`, sin comanda), salga o no de la tienda. Con `leftStore: true` el servidor registra un pago «Rappi por cobrar» de compensación = `round(total × organizations.rappi_cancellation_bps / 10000)` (ninguno si da 0) con el método `aggregator` habilitado de la sede (si no hay → `409 PAYMENT_METHOD_NOT_ALLOWED`) y el turno abierto (`CASH_SHIFT_NOT_OPEN`); `audit_logs` y `order.cancelled` llevan `leftStore` y `compensation: { paymentId, amount } \| null`. No aparece en `refunds-due`. Un `leftStore: true` equivocado se corrige devolviendo la compensación (`method: aggregator`) | BR-ORDER-008, BR-ORDER-016, BR-AUTH-005 | `order.cancelled`, `kitchen_ticket.created` |
| POST | `/orders/:id/close` | cajero | **`Idempotency-Key` obligatoria.** `open → closed`, **solo `counter`, `table` y `rappi`** (`409 ORDER_CHANNEL_NOT_CLOSABLE`). En `rappi` (3.4h-2) primero sus borradores quedan consumidos (`sent`, sin comanda; una línea incompleta → `409 ORDER_ITEM_INCOMPLETE`) y luego se validan las demás reglas. Exige, en este orden: ningún ítem `pending` (`ORDER_HAS_UNSENT_ITEMS`), al menos un ítem vivo (`ORDER_NO_LIVE_ITEMS`: una cuenta vacía o toda anulada se cancela; una en $0 con algo vivo sí se cierra), ninguna solicitud QR pendiente (`ORDER_HAS_PENDING_REQUESTS`) y saldo 0 (`ORDER_BALANCE_DUE`, con lo que falta en `detail`; el saldo es el total menos los pagos verificados y sus devoluciones). Cocina no bloquea el cierre. Sin autorización ni auditoría. En mostrador el POS lo llama solo al cobrar; en mesa es «Cerrar mesa». Libera la mesa. Otro estado → `409 INVALID_STATE_TRANSITION`. Responde `200` con el detalle | BR-ORDER-002/005 | `order.closed` |

`delivery` y `pickup` los cierra el sistema (pagado + entregado / recogido), sin endpoint. Toda transición queda en `order_status_history`; cancelar y anular escriben `audit_logs`.

**Solicitudes de ítems QR sobre una cuenta abierta** (BR-TABLE-003)

> **Implementado (3.6c-2).** La solicitud nace del mismo `POST /public/table-tags/:code/orders` cuando la mesa tiene cuenta `open`: `order_item_requests` `pending` (sede, nombre y política sellada; sin teléfono) y sus líneas en `requested`, que no cuentan en el total ni en el saldo hasta aceptarlas. Su total es la **suma bruta de sus líneas**; con `couponCode` → `409 TABLE_REQUEST_COUPON_NOT_ALLOWED` (el cupón va al abrir la cuenta o lo pone el cajero; si la cuenta ya tiene uno de %, al aceptar se reparte también sobre lo nuevo y el excedente del comprobante se resuelve al verificar). Como máximo **2 sin resolver por cuenta** → `429 TABLE_TOO_MANY_PENDING`. Con comprobante: un pago `pending_verification` por el total de la solicitud, sobre la cuenta y sin ligarlo a la solicitud. Responde `201 { kind: item_request, requestId, orderId, total }`. En el detalle de la cuenta cada ítem trae `requestId`.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/order-item-requests` | cajero | **3.6c-2 (agregado al diseño, hasta el SSE del 3.8).** `?status=pending\|accepted\|rejected` (por defecto `pending`), por cursor. Cada una: `{ id, orderId, displayNumber, tableName, customerName, status, total, createdAt, decidedAt, rejectionReason, items[] }` | BR-TABLE-003 | — |
| POST | `/order-item-requests/:id/accept` | cajero (turno abierto) | **`Idempotency-Key` obligatoria.** `pending → accepted`: sus líneas pasan de `requested` a `pending` y salen en una comanda nueva **solo con ellas** (los borradores del mesero se quedan). Se acepta aunque su comprobante siga por verificar. Responde el detalle de la cuenta + `ticket`. Ya decidida o cuenta no abierta → `409 INVALID_STATE_TRANSITION`; otra sede → `404 ORDER_ITEM_REQUEST_NOT_FOUND` | BR-TABLE-003 | `order.item_request_accepted`, `kitchen_ticket.created` |
| POST | `/order-item-requests/:id/items` | cajero (turno abierto) | **3.6c-3.** Corrige la solicitud antes de aceptarla agregándole líneas (`{ items }`, como `/orders/:id/items`; `Idempotency-Key` obligatoria). Entran `requested`; el personal ve los ocultos y puede dejar una línea incompleta, pero entonces **aceptar responde `409 ORDER_ITEM_INCOMPLETE`** hasta completarla. Editar, quitar o agregar acompañantes a sus líneas va por `PATCH`/`DELETE /order-items/:id` y `POST /order-items/:id/upsells`, que admiten una línea `requested` mientras su solicitud siga `pending` (si no, `409 ORDER_ITEM_NOT_PENDING`). La última línea principal no se quita (`409 ORDER_ITEM_REQUEST_EMPTY`: se rechaza la solicitud). Todo se audita en la solicitud: `order_item_request.corrected` con su total antes y después | BR-TABLE-003 | — |
| POST | `/order-item-requests/:id/reject` | cajero | `{ reason }`: `pending → rejected`; sus líneas pasan a `rejected`. Su comprobante **no se toca** (se verifica y abona al saldo, o se invalida). Auditado (`order_item_request.reject`, con el monto) | BR-TABLE-003 | `order.item_request_rejected` |

**Cupones y descuentos sobre el pedido** (BR-PROMO-003/005/006)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| PUT | `/orders/:id/coupon` | cajero | `{ code }`: aplica o reemplaza el cupón (uno por pedido). Inválido → `422 COUPON_INVALID` con `reason` | BR-PROMO-003/005 | — |
| DELETE | `/orders/:id/coupon` | cajero | Retira el cupón (la fila queda con `removed_at`) | BR-PROMO-005 | — |

- **Implementado en 3.3e-2** (`operationId` `orders.applyCoupon` / `orders.removeCoupon`):
  - **Dónde:** solo cuentas `open` de `counter` o `table`. Domicilio o recoger → `409 COUPON_CHANNEL_NOT_ALLOWED` (el cupón llega con el pedido web, 3.3f); otra cuenta → `409 ORDER_NOT_OPEN`.
  - **Al aplicar** se revisan los frenos: existe, activo, no vencido (día **calendario** de Bogotá en ese momento, igual que `couponNotice`), vale en la sede, alcanza el mínimo y cubre algo. Se **congela** su valor (% o monto) en `order_discounts` con el código.
  - **Después**, cada cambio de ítems (agregar, editar, borrar, anular) lo **recalcula sin frenos**: el valor congelado sobre las líneas vivas, con el alcance **actual** del cupón. Si la cuenta baja del mínimo, el cupón sigue; si ya no cubre nada, descuenta $0 (a la vista en `discounts`).
  - **Reparto:** solo entre las líneas que cubre, en proporción a su valor, por el método del mayor resto (`order_items.discount_amount`; la suma es `discountTotal`).
  - **Idempotencia:** PUT y DELETE lo son por naturaleza (el mismo código no cambia nada; retirar sin cupón responde 200), así que `Idempotency-Key` es **opcional**, salvo que el cuerpo traiga `managerAuthorization`: el código se gasta antes de la transacción y el reintento se responde desde lo guardado (`400 IDEMPOTENCY_KEY_REQUIRED` si falta).
  - **Freno por lo pagado:** aplicar un cupón que deje el total por debajo de lo pagado → `409 ORDER_TOTAL_BELOW_PAID` y no cambia nada.
  - **Producto gratis (3.3e-3):** aplicar agrega la **línea regalada** al final de la cuenta, en borrador, con el precio del canal, la cantidad del cupón y `discountAmount = lineTotal`; el cupón vale lo que valen sus regalos vivos. Puede ser un acompañante (excepción a BR-MOD-009). Si el producto no se puede pedir ahí (sin precio en el canal, agotado, archivado) → `422 COUPON_INVALID` `free_product_unavailable` y nada cambia.
    - **El regalo en borrador:** solo se completan sus opciones (si trae obligatorias entra con `missing`, como la toma rápida) y sus notas; **todo** queda gratis, recargos incluidos. Cambiar su cantidad, borrarlo, darle extras o acompañantes → `409 ORDER_ITEM_IS_GIFT` (se quita retirando el cupón).
    - **Retirar o reemplazar** el cupón: el regalo en borrador se quita; el **enviado se anula** (comanda `void` con motivo «Se retiró el cupón CODE», `order_item.void` en la auditoría, `order.item_voided` en el outbox) y pide `managerAuthorization` al cajero (`403 AUTHORIZATION_REQUIRED`; el encargado actúa directo). La respuesta trae `voidTicket` para imprimir (`null` si no hubo).
    - **Anular el regalo** con `/order-items/:id/void`: una parte deja las dos filas regaladas al 100%; entero, el cupón sigue aplicado en $0.
  - Sin auditoría ni evento: BR-AUTH-006 audita los descuentos manuales, no los cupones.
  - **Detalle:** `discounts: [{ id, type, couponCode, valueType, percentBps, fixedAmount, amount, reason }]` con los vivos. **Recibo:** `discounts: [{ type, label, amount }]` con «Cupón CHURRO10» o el motivo.
| POST | `/orders/:id/discounts` | cajero + `managerAuthorization` | Descuento manual: `{ percentBps \| fixedAmount, reason, managerAuthorization }`, sobre el total ya descontado por el cupón | BR-PROMO-005/006, BR-AUTH-006 | — |
| POST | `/order-discounts/:id/remove` | cajero + `managerAuthorization` | Retira un descuento manual (queda con `removed_at`, auditado) | BR-PROMO-006 | — |

Todo cambio de descuentos recalcula el prorrateo por línea (`order_items.discount_amount`, erd §4) y escribe `audit_logs` si es manual.

- **Implementado en 3.3e-4** (`operationId` `orders.applyManualDiscount` / `orders.removeManualDiscount`):
  - **Quién:** el cajero con `managerAuthorization` (TOTP o NFC) o el encargado/admin directo (sin código, el cajero recibe `403 AUTHORIZATION_REQUIRED`). Aplicar y retirar piden lo mismo. `Idempotency-Key` obligatoria en los dos: el código se gasta antes de la transacción y un reintento se responde desde lo guardado.
  - **Dónde:** cualquier cuenta `open` (mostrador, mesa, domicilio, recoger). Otra → `409 ORDER_NOT_OPEN`.
  - **Valor:** `percentBps` 1–10000 (hasta 100%, cortesía) **o** `fixedAmount` (uno de los dos, si no `400 VALIDATION_ERROR`) y `reason` obligatorio.
  - **Sobre qué:** el neto que dejó el cupón en cada línea, nunca la línea regalada; se reparte por mayor resto y se suma a la parte del cupón en `discountAmount`.
  - **Se recalcula** con cada cambio de ítems, como el cupón: el % queda congelado; el monto fijo se topa si la cuenta baja.
  - **Rechazos:** ya hay uno vivo → `409 DISCOUNT_ALREADY_APPLIED` (también si dos cajas aplican a la vez, por el índice parcial); un fijo mayor que lo que queda, o nada que descontar → `400 DISCOUNT_EXCEEDS_TOTAL`; total por debajo de lo pagado → `409 ORDER_TOTAL_BELOW_PAID`. Ninguno cambia nada.
  - **Retirar:** queda con `removed_at`, `removed_by` y `remove_authorized_by`. Un id de cupón o de otra sede → `404 ORDER_DISCOUNT_NOT_FOUND` (el cupón se retira con `DELETE /orders/:id/coupon`); ya retirado → `409 DISCOUNT_ALREADY_REMOVED`.
  - **Auditoría:** `order_discount.apply_manual` y `order_discount.remove` con el monto, el motivo y quién autorizó (los lee el reporte de control). Sin evento de outbox. El recibo lo muestra con su motivo como rótulo.

**Público: web y mesa**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/public/stores/:storeSlug/order-quotes` | público (rate limit) | **3.3f-2 (solo `pickup`; `delivery` → `400 ORDER_CHANNEL_NOT_AVAILABLE` hasta el 3.7).** `{ channel, items, couponCode?, scheduledFor? }` → `{ lines: [{ productId, productName, quantity, unitPrice, lineTotal, discountAmount, isUpsell, isGift, modifiers }], subtotal, discountTotal, total, problems: [{ index, code, detail }] }`. **Corre la misma creación del pedido dentro de una transacción que se deshace:** el total es exactamente el que tendrá el pedido y no se guarda nada. Antes valida cada línea por separado y devuelve **todos** los problemas por línea (`index`); los generales (cupón, sede cerrada, franja) van con `index: null`. Con algún problema, `subtotal`/`discountTotal`/`total` son `null`. La web no vende ocultos y cada línea llega completa | BR-PRICE-001/002 | — |
| POST | `/public/uploads/payment-proofs` | público (rate limit) | URL firmada de corta vida para subir el comprobante **directo a R2** (tipo y tamaño validados) → `proofKey` **(implementado en 3.4c-1:** `{ storeSlug, contentType, size }` → `{ proofKey, uploadToken, uploadUrl, method, headers, expiresAt }`; JPG/PNG/WebP/PDF hasta 5 MB; 10 por minuto por IP; deja la fila de `payment_proofs` sin ligar con el **hash** del `uploadToken`, que se muestra una sola vez y se presenta al ligar el comprobante a un pago, 3.4c-2/3.3f) | ADR-005, BR-PAY-004 | — |
| POST | `/public/stores/:storeSlug/orders` | público (rate limit) | **`Idempotency-Key` obligatoria. 3.3f-2: solo `pickup`.** `{ channel, items, couponCode?, scheduledFor?, customer: { name, phone }, notes?, policyAccepted: true, notificationsOptIn, payment: { method: cash, cashTendered? } \| { method: transfer, methodId, proofKey, uploadToken }, expectedTotal }`. Sin turno (el cliente pide; acepta el POS). Valida en orden: la sede recibe pedidos ya (`409 STORE_NOT_ACCEPTING_ORDERS`) o `scheduledFor` es una franja de `order-slots` (`409 ORDER_SLOT_EXPIRED`); el método es efectivo o transferencia **con comprobante** habilitada en el canal (`409 PAYMENT_METHOD_NOT_ALLOWED`); el comprobante es válido y de la sede (`400 PAYMENT_PROOF_REQUIRED`). En una transacción: el cliente (buscar o crear por teléfono E.164; inválido → `400 VALIDATION_ERROR`), el pedido `pending_acceptance` con `source = web`, la **jornada de la franja** (o la de ahora) y el número de esa jornada (contador compartido con el POS), la política sellada por el servidor (`policy_version` del env y la hora), los ítems, el cupón y los totales. Si el total no es `expectedTotal` → `409 ORDER_TOTAL_CHANGED` con `total` nuevo y nada se guarda. `cashTendered` (≥ total, si no `400`) queda en `orders.cash_tendered`. Con transferencia, pago `pending_verification` por el total. Responde `201 { id, displayNumber, status, total, scheduledFor, trackingToken }`: la web arma el link de seguimiento (`?token=`, 3.3g) | BR-ORDER-013, BR-PRICE-001, BR-PRIVACY-001/002, BR-SCHED-001, BR-DELIVERY-012 | `order.submitted` |
| POST | `/public/table-tags/:code/orders` | público (rate limit por mesa, ADR-003) | **`Idempotency-Key` obligatoria.** Mismo cuerpo sin domicilio; cada línea del carrito acepta `isTakeaway?` (BR-ORDER-015). Si la mesa no tiene cuenta → pedido `table` en `pending_acceptance`; si la tiene → **solicitud de ítems** sobre esa cuenta. Responde `{ kind: order \| item_request, … }` + link de seguimiento. **3.6c-1 (implementado: mesa sin cuenta):** `{ items, couponCode?, customer { name, phone? }, policyAccepted: true, notes?, payment?: { method: transfer, methodId, proofKey, uploadToken }, expectedTotal }`; sin franjas (la sede debe recibir pedidos ahora, `409 STORE_NOT_ACCEPTING_ORDERS`); el comprobante es opcional y va por el total; sin teléfono no se registra cliente; sin avisos `wa.me` (`notificationsOptIn` false). Responde `201 { kind: order, id, displayNumber, status, total, trackingToken }` (seguimiento del 3.3g). Con un pedido de la mesa por aceptar → `409 TABLE_HAS_PENDING_ORDER` (también si dos escaneos chocan). Con cuenta abierta (3.6c-2): una solicitud de ítems, ver abajo. Tag inválido → `404 TABLE_TAG_INVALID`. 30 por hora por IP → `429 RATE_LIMITED` con `Retry-After`. Al aceptarlo (`/orders/:id/accept`) no hay hora prometida ni aviso: `promisedAt` y `customerNotice` en `null` | BR-TABLE-001/003 | `order.submitted` / `order.item_request_submitted` |
| GET | `/public/orders/:id?token=` | token `track:` | **3.3g-2.** Seguimiento: `{ displayNumber, channel, milestone: received|confirmed|preparing|ready|delivered|rejected|cancelled, cancellable, scheduledFor, promisedAt, prepStartsAt (solo en confirmed), store { name, address, phone }, customer { name, phone }, notes, items [{ productName, quantity, unitPrice, lineTotal, discountAmount, isTakeaway, upsellOf, modifiers }], subtotal, discountTotal, deliveryFee, total, payment { method: cash|transfer, status: pending|verifying|paid|invalid, paid, balanceDue, cashTendered }, createdAt }`. Sin ids internos ni datos del personal. Token inválido, de otro pedido o de otro propósito, o pedido inexistente → el mismo `404 ORDER_NOT_FOUND`; sin token → 400. `Cache-Control: no-store`: hasta el 3.8b la página consulta cada cierto tiempo | state-machines §6, BR-DELIVERY-005 | — |
| POST | `/public/orders/:id/cancel?token=` | token `track:` | **3.3g-2.** `{ reason? }` (≤ 300). El cliente cancela, solo en `pending_acceptance` (`cancelled_by_customer`). La transferencia por verificar se invalida («Cancelado por el cliente»); una verificada queda en `refunds-due`. Auditado (`order.cancel`, actor null). Ya cancelado → 200 con la misma vista; aceptado → `409 INVALID_STATE_TRANSITION` («escríbenos») | BR-ORDER-014 | `order.cancelled` |

**Por qué `expectedTotal`:** el cliente transfiere el monto que vio antes de confirmar. Si entre la cotización y la confirmación cambió un precio, se agotó algo o venció el cupón, el servidor no cobra otra cifra en silencio: responde 409 y la web pide revisar (*precondición optimista*).

**Cupones** (admin)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/coupons` | admin | Lista, del más nuevo al más viejo (filtro: `isActive`) | BR-PROMO-003 | — |
| POST | `/coupons` | admin | Crea: `code` (se guarda en mayúsculas, sin espacios), `discountType` (`percent` \| `fixed` \| `free_product`) con su valor (`percentBps` 100–5000 \| `fixedAmount` \| `freeProductId` + `freeQuantity`), `minSubtotal?`, `expiresOn?`, `announcement?` (texto de `couponNotice`; distinto del `banner`), `productScope` (`all` \| `selected` con `categoryIds`/`productIds`; solo `percent` acota), `storeScope` (`all` \| `selected` con `storeIds`) e `isActive?` | BR-PROMO-003 | `catalog.changed` si tiene anuncio |
| GET | `/coupons/:id` | admin | Detalle con su alcance | — | — |
| PATCH | `/coupons/:id` | admin | Parcial: los mismos campos **menos `code`** (no se edita: para otro código, otro cupón) más `isActive`. Las listas que vengan reemplazan las anteriores; al cambiar de tipo, el valor del tipo anterior se borra solo. No hay DELETE: los pedidos lo referencian, se desactiva | BR-PROMO-003, BR-CORE-003 | `catalog.changed` si tiene o tenía anuncio |

- **Implementado en 3.3e-1** (`operationId` `coupons.*`, tag `promotions`):
  - **Anuncio:** solo uno a la vez por organización. Poner anuncio a un cupón **se lo quita al que lo tenía**, en la misma transacción (como publicar un banner). Una carrera con otra escritura → `409 COUPON_ANNOUNCEMENT_TAKEN`.
  - **Referencias:** productos, categorías y sedes deben ser de la organización. Un producto archivado se conserva donde ya estaba, pero no se agrega nuevo.
  - **Auditoría:** `coupon.create` y `coupon.update` (solo lo que cambió); sin cambios no escribe nada.

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `ORDER_NOT_FOUND` / `ORDER_ITEM_NOT_FOUND` | 404 | No existe o es de otra sede |
| `ORDER_ID_TAKEN` | 409 | El `id` que mandó el POS ya existe (para reintentar la misma operación se usa la misma `Idempotency-Key`) |
| `ORDER_TABLE_REQUIRED` | 400 | Una cuenta `table` sin mesa |
| `ORDER_NOT_OPEN` | 409 | Se editan los datos o los ítems de una cuenta que no está `open` |
| `ORDER_ITEM_ID_TAKEN` | 409 | El `id` de ítem que mandó el POS ya existe |
| `ORDER_ITEM_IS_UPSELL` | 409 | Se agregan acompañantes a una línea que ya es un acompañante |
| `ORDER_ITEM_NOT_ACTIVE` | 409 | Se agregan acompañantes a una línea que no está `pending` ni `sent` |
| `ORDER_UPSELL_NOT_ALLOWED` | 409 | Acompañantes en una cuenta del POS: solo se agregan al corregir un pedido web o QR antes de aceptarlo (3.3f-3b) |
| `ORDER_EMPTY` | 400 | Pedido público sin ítems |
| `ORDER_TOTAL_CHANGED` | 409 | `expectedTotal` no coincide con el total recalculado (trae la cotización nueva) |
| `ORDER_TOTAL_BELOW_PAID` | 409 | El cambio dejaría el total por debajo de lo pagado |
| `ORDER_NOTHING_TO_SEND` | 409 | No hay ítems `pending` |
| `ORDER_ITEM_INCOMPLETE` | 409 | Se envía a cocina con una línea a la que le falta algo obligatorio (`missing`); no sale ninguna |
| `ORDER_ITEM_NOT_PENDING` | 409 | Se intenta editar o quitar un ítem ya enviado (usar `void`) |
| `ORDER_ITEM_IS_GIFT` | 409 | Cambiar la cantidad, borrar, dar extras o acompañantes a la línea regalada de un cupón (se quita retirando el cupón) |
| `ORDER_VOID_QUANTITY_INVALID` | 400 | `quantity` mayor que la de la línea (menor que 1 es `VALIDATION_ERROR`) |
| `ORDER_ITEM_NOT_SENT` | 409 | Se anula un ítem que no está `sent`: un borrador (usar `DELETE`) o uno ya anulado |
| `ORDER_ITEM_PAID` | 409 | Se intenta anular unidades ya pagadas por ítems (primero la devolución) |
| `ORDER_PAYMENT_NOT_VERIFIED` | 409 | Aceptar con una transferencia sin verificar |
| `ORDER_HAS_PENDING_PAYMENTS` | 409 | Cancelar una cuenta con un pago por verificar: primero verificarlo o invalidarlo (3.4d-2) |
| ~~`ORDER_HAS_PAYMENTS`~~ | — | Retirado en 3.4d-2: con pagos verificados la cuenta se cancela y queda como devolución pendiente. El código no se reutiliza |
| `ORDER_BALANCE_DUE` | 409 | Cerrar con saldo pendiente |
| `ORDER_HAS_UNSENT_ITEMS` | 409 | Cerrar con ítems sin enviar |
| `ORDER_HAS_PENDING_REQUESTS` | 409 | Cerrar con solicitudes QR sin resolver |
| `ORDER_CHANNEL_NOT_CLOSABLE` | 409 | `close` sobre `delivery` / `pickup` |
| `ORDER_CHANNEL_NO_KITCHEN` | 409 | `send` sobre una cuenta `rappi`: se carga ya preparada y se cierra sin comanda (3.4h-2) |
| `ORDER_RAPPI_HAS_PAYMENTS` | 409 | Cancelar una cuenta `rappi` con su cobro registrado: primero se devuelve (3.4h-2; no reutiliza el retirado `ORDER_HAS_PAYMENTS`) |
| `ORDER_NO_LIVE_ITEMS` | 409 | Cerrar una cuenta sin ningún ítem vivo (vacía o toda anulada): se cancela |
| `TABLE_HAS_OPEN_ORDER` | 409 | La mesa ya tiene una cuenta abierta |
| `TABLE_TAG_INVALID` | 404 | Tag inexistente o inactivo |
| `STORE_NOT_ACCEPTING_ORDERS` | 409 | Sede cerrada o pedidos en línea pausados |
| `CASH_SHIFT_NOT_OPEN` | 409 | No hay turno abierto en la caja de la sede |
| `MODIFIER_SELECTION_INVALID` | 400 | Mínimos o máximos de un grupo incumplidos, u opción que no pertenece al producto |
| `PAYMENT_PROOF_REQUIRED` | 400 | Transferencia sin `proofKey` válido: no existe, es de otra sede, ya está ligado o purgado, pasaron más de 24 h desde la subida, el `uploadToken` no coincide, o el archivo no se subió o sus magic bytes no son de su tipo (un solo mensaje para todos: no se revela cuál) |
| `PAYMENT_PROOF_NOT_FOUND` | 404 | El pago no tiene comprobante (no es una transferencia web o de mesa) |
| `COUPON_INVALID` | 422 | `reason`: `not_found`, `expired`, `inactive`, `store_not_allowed`, `no_eligible_items`, `below_minimum`, `free_product_unavailable`. El campo `reason` va en el problem+json (extensión RFC 7807) |
| `COUPON_CHANNEL_NOT_ALLOWED` | 409 | Cupón en una cuenta de domicilio o recoger desde el POS (va con el pedido web) |
| `COUPON_CODE_TAKEN` | 409 | Código de cupón repetido |
| `COUPON_DEFINITION_INVALID` | 400 | Cupón mal armado: valor o alcance que no corresponde al tipo, alcance `selected` vacío, o producto, categoría o sede que no es de la organización (o producto archivado nuevo) |
| `COUPON_ANNOUNCEMENT_TAKEN` | 409 | Otro cupón se anunció al mismo tiempo |
| `COUPON_NOT_FOUND` | 404 | Cupón inexistente o de otra organización |
| `DISCOUNT_EXCEEDS_TOTAL` | 400 | El descuento manual supera lo que queda por descontar |
| `DISCOUNT_ALREADY_APPLIED` | 409 | La cuenta ya tiene un descuento manual vivo (retirarlo primero) |
| `DISCOUNT_ALREADY_REMOVED` | 409 | El descuento manual ya se retiró |
| `ORDER_DISCOUNT_NOT_FOUND` | 404 | Descuento manual inexistente, de otra sede, o es un cupón |

### payments + cash

**Modelo:** un pedido tiene varios pagos (BR-PAY-001). Solo los `verified` cuentan; **pagado neto = Σ verificados − Σ devoluciones** y saldo = total − pagado neto (derivados, nunca guardados). Hay una caja por sede y **un turno por jornada**; todo pago o movimiento en efectivo cae en el turno abierto. La tablet queda logueada con el cajero: lo que exige encargado se autoriza con código o tarjeta en la misma petición (§7).

**Pagos**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/orders/:id/payments` | cajero (turno abierto) | **`Idempotency-Key` obligatoria.** `{ id?, storePaymentMethodId, amount | items, receivedAmount?, tipAmount? }`. **Por monto:** `amount` (lo aplicado) ≤ saldo (`409 PAYMENT_EXCEEDS_BALANCE`); para pagar por partes se registran varios. **Por ítems** (dividir la cuenta): `items: [{ orderItemId, quantity }]` y el servidor calcula el monto; cada línea debe tener esas unidades pendientes (`409 PAYMENT_ITEM_ALREADY_PAID`; anulada, rechazada o de 0 → `409 PAYMENT_ITEM_NOT_PAYABLE`) y el total debe caber en el saldo. `amount` e `items` juntos → `400`. **Efectivo:** `receivedAmount` opcional; si viene, el servidor calcula el cambio. **Bold / Nequi en el local:** un toque, nace `verified`, sin referencia. Propina solo en `table` | BR-ORDER-006/007, BR-PAY-002/007, BR-CASH-001 | — |
| GET | `/payments/:id/proof` | personal de la sede | URL firmada de corta vida para ver el comprobante (bucket privado) **(implementado en 3.4c-2a:** cajero+ de la sede del pago; otra sede o inexistente → `404 PAYMENT_NOT_FOUND`; sin comprobante → `404 PAYMENT_PROOF_NOT_FOUND`. `{ contentType, sizeBytes, uploadedAt, deletedAt, url, urlExpiresAt, duplicates[] }`: `url` dura 5 minutos y es `null` si el archivo se purgó (el registro queda); `duplicates` son los otros pagos **de la organización** con el mismo archivo (`content_sha256`, también purgados): `{ paymentId, orderId, storeId, status, linkedAt }`. Es un **aviso**, no un bloqueo) | BR-PAY-004/005, ADR-005 | — |
| POST | `/payments/:id/verify` | cajero (turno abierto) | `pending_verification → verified` tras confirmar que el dinero llegó a la app. `{ receivedAmount?, reference?, excessAsTip? }`: sin cuerpo, se asume recibido = monto. Menos → se verifica por lo recibido, el resto es saldo. Más → se verifica por el saldo y el excedente queda como devolución pendiente; `excessAsTip: true` solo en `table`. Toma el turno abierto **(implementado en 3.4c-2b:** `Idempotency-Key` obligatoria; con la cuenta y luego el pago bloqueados: pago de la sede (`404 PAYMENT_NOT_FOUND`) y `pending_verification` (`409 INVALID_STATE_TRANSITION`) → cuenta `pending_acceptance` u `open` (`409 ORDER_NOT_OPEN`) → turno abierto de hoy, que el pago toma → cuenta ya saldada → `409 PAYMENT_EXCEEDS_BALANCE` (se resuelve con una devolución, 3.4d) → por ítems, por menos → `409 PAYMENT_RECEIVED_INSUFFICIENT` → `excessAsTip` fuera de mesa → `409 PAYMENT_TIP_NOT_ALLOWED`. Lo que sobra queda en `excessAmount` (devolución pendiente). `reference` es opcional (máx. 80) y nunca se exige. Verificar por un monto distinto al del comprobante (menos, más o propina) escribe `audit_logs` `payment.verify_adjusted` con el antes y el después; por lo justo, solo el historial. Responde `{ payment, order: { id, total, paid, balance, paymentStatus } }`) | BR-PAY-004/007, state-machines §4.1 | `payment.verified` |
| POST | `/payments/:id/invalidate` | cajero | `pending_verification → invalid`: `{ reason }`. El cliente puede subir otro comprobante **(implementado en 3.4c-2b:** `reason` 1–200; no exige turno (es una corrección); un pago que no está `pending_verification` → `409 INVALID_STATE_TRANSITION`; las unidades que reservaba un pago por ítems se liberan; queda en el historial, sin `audit_logs`; misma respuesta que `verify`) | BR-PAY-004 | `payment.invalidated` |
| POST | `/payments/:id/change-method` | cajero (decidido 2026-11-17: sin código del encargado) | `{ storePaymentMethodId, reason }` (**3.4h:** un pago `aggregator` no se reclasifica, y ninguno pasa a `aggregator`: `409 PAYMENT_METHOD_NOT_ALLOWED`): corrige un pago mal clasificado (nivel 3 del cuadre). Solo con su turno en `open` o `closing` (`409 CASH_SHIFT_NOT_EDITABLE`); el monto no cambia. Auditado con antes y después **(implementado en 3.4d-2:** pago `verified` (`409 INVALID_STATE_TRANSITION`); método de la sede, activo, efectivo o transferencia, aunque pida comprobante (`409 PAYMENT_METHOD_NOT_ALLOWED`); distinto del actual (`409 PAYMENT_METHOD_UNCHANGED`). Si deja de ser efectivo, `receivedAmount` y `changeAmount` quedan `null`; la propina y las devoluciones no cambian. `audit_logs` `payment.change_method` y `payment.method_changed`. Responde `{ payment, order }`) | BR-CASH-002, BR-AUTH-006 | — |
| POST | `/payments/:id/refunds` | encargado+ (§7) | **`Idempotency-Key` obligatoria.** `{ amount | items, method: cash|transfer|aggregator, reference?, reason }` (**3.4h:** un pago `aggregator` se devuelve solo con `aggregator` y viceversa, `400 VALIDATION_ERROR`; no sale de la caja y baja Rappi por cobrar en el resumen del turno)\| items, method: cash\|transfer, reference?, reason }`. Parcial o total (`409 REFUND_EXCEEDS_PAID`); un pago por ítems se devuelve con `items: [{ orderItemId, quantity }]` (el monto lo calcula el servidor y esas unidades vuelven a quedar pendientes) o completo; en efectivo sale del turno abierto; por transferencia se hace en Nequi y se registra aquí. El pago pasa a `refunded` al devolverse completo **(implementado en 3.4d-1:** uno de `amount`, `items` o `excess: true` (`400`). El cajero manda `managerAuthorization`; el encargado actúa directo (`403 AUTHORIZATION_REQUIRED`). La sede se valida antes de gastar el código. Con la cuenta y luego el pago bloqueados: pago `verified` (`409 INVALID_STATE_TRANSITION`), cuenta en cualquier estado salvo `pending_acceptance` (`409 ORDER_NOT_OPEN`; en una **cerrada** es un ajuste), turno abierto de hoy (también por transferencia: el arqueo lo resta de su método). `amount` solo en un pago por monto e `items` solo en uno por ítems (`400`); por ítems, `floor(monto / unidades)` por unidad con el residuo en las últimas, y esas unidades vuelven a quedar pendientes. `excess: true` devuelve lo que queda del excedente (`refunds.kind = excess`) y **no** baja lo pagado. Auditado (`payment.refund`, con quién autorizó). Responde 201 `{ refund, payment, order }`) | BR-ORDER-008, BR-CASH-007, BR-AUTH-003 | `payment.refunded` |
| GET | `/stores/:storeId/refunds-due` | cajero | Devoluciones pendientes **derivadas**: pedidos rechazados o cancelados con pagado neto > 0, y excedentes de transferencias; desde el 3.9b-2, también las cuentas abiertas o cerradas pagadas de más por un cobro offline (`overpaid`, pagado − total) **(implementado en 3.4d-1:** `{ data: [{ type: order|excess|overpaid, orderId, paymentId, displayNumber, orderStatus, amountDue, since }] }`, de la más vieja a la más nueva, sin paginar en el MVP) | BR-ORDER-008/013 | — |
| POST | `/public/orders/:id/payment-proofs?token=` | token `track:` | `{ proofKey }` (subido con `POST /public/uploads/payment-proofs`): **solo si el último pago fue `invalid`** (`409 PAYMENT_PROOF_REPLACE_NOT_ALLOWED`) → pago nuevo `pending_verification`; el inválido se conserva | BR-PAY-004 | `payment.submitted` |

- **Implementado en 3.4b-1 (por monto)** (`operationId` `orders.recordPayment`; la ruta vive en orders, que bloquea la cuenta y orquesta; payments escribe sus tablas y nunca importa orders):
  - **Cuerpo:** `{ id?, storePaymentMethodId, amount, receivedAmount?, tipAmount? }`. `items` (por ítems) llega en 3.4b-2: hoy es `400`.
  - **Orden de las reglas**, con la cuenta bloqueada (`FOR UPDATE`): cuenta `open` (`409 ORDER_NOT_OPEN`) → turno abierto de hoy (`CASH_SHIFT_NOT_OPEN` / `CASH_SHIFT_STALE`; el pago queda en ese turno) → método de la sede, activo, ofrecido en el canal y **sin comprobante** (`409 PAYMENT_METHOD_NOT_ALLOWED`: los de comprobante son del flujo web, 3.4c) → ninguna línea viva con `missing` (`409 ORDER_ITEM_INCOMPLETE`, BR-MOD-002) → `amount` ≤ saldo (`409 PAYMENT_EXCEEDS_BALANCE`) → propina solo en `table` (`409 PAYMENT_TIP_NOT_ALLOWED`) → efectivo: `receivedAmount` **opcional** (2026-11-16); si viene, ≥ `amount + tipAmount` (`400 PAYMENT_RECEIVED_INSUFFICIENT`) y el cambio se guarda; sin él, el pago queda sin recibido ni cambio; transferencia: sin `receivedAmount` (`400`).
  - **Nace `verified`** (`verifiedAt`/`verifiedBy` = ahora y quien cobra), con snapshot del método (`methodCode`, `methodKind`) y su historial `null → verified`. Un `id` ya usado con otra clave → `409 PAYMENT_ID_TAKEN`.
  - **Respuesta `201`** `{ payment, order: { id, total, paid, balance, paymentStatus } }` (`unpaid` / `partial` / `paid`; una cuenta en $0 cuenta como `paid`). **Cobrar no cierra la cuenta** (decidido 2026-11-14): con `balance` 0 el POS llama a `POST /orders/:id/close`.
  - **El detalle** (`GET /orders/:id` y toda respuesta que lo devuelve) suma `payments[]`, `paid` y `balance`; **el recibo** llena `payments[]` con los verificados (`methodCode`, `methodKind`, `amount`, `tipAmount`, `receivedAmount`, `changeAmount`; el rótulo lo pone el POS). Cerrar con más pagado que el total responde `ORDER_BALANCE_DUE` pidiendo la devolución.
  - Sin evento de outbox ni auditoría por ahora (la fila no los define; el aviso a otras cajas llega con SSE, 3.8).
- **Implementado en 3.4b-2 (por ítems, dividir la cuenta):** `items: [{ orderItemId, quantity }]` en lugar de `amount` (uno de los dos; una línea repetida o una lista vacía → `400`). El servidor calcula el monto con el neto de cada línea (`line_total − discount_amount`), `floor(neto / cantidad)` por unidad y el residuo en las últimas (`orders.split.ts`). Cada línea debe ser de la cuenta, viva y con valor (`409 PAYMENT_ITEM_NOT_PAYABLE`: anulada, de otra cuenta o el regalo de un cupón) y tener esas unidades pendientes (`409 PAYMENT_ITEM_ALREADY_PAID`); la suma debe caber en el saldo (`PAYMENT_EXCEEDS_BALANCE`). Se mezcla con los pagos por monto. Cada pago trae `items[]` (`orderItemId`, `quantity`, `amount`; vacío si fue por monto) y cada ítem del detalle `paidQuantity`, `pendingQuantity` y `pendingAmount`. Lo pagado por ítems queda congelado (`409 ORDER_ITEM_PAID` al editar, quitar o anular esas unidades; al partir una línea, lo pagado se queda en la fila original) y con pagos por ítems no se aplica un descuento nuevo (`409 ORDER_HAS_ITEM_PAYMENTS`). BR-ORDER-006 (decisiones del 2026-11-16).
- **Desde 3.4h (Rappi, ADR-017):** una cuenta `rappi` solo se cobra con un método `aggregator`, y uno `aggregator` solo en cuentas `rappi` (`409 PAYMENT_METHOD_NOT_ALLOWED`). Sin `receivedAmount` ni propina. El pago nace `verified`, lleva el turno y no suma al efectivo esperado del arqueo.

Al quedar pagado un pedido `delivery`/`pickup` con su servicio terminado, el sistema lo cierra (grupo orders).

**Turno y arqueo** (state-machines §5)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/cash-shifts/current` | personal de la sede | El turno vivo (`open` / `closing`, con `isStale` si es de otra jornada); si no hay, el de hoy ya `closed`; si no, `null`. Quién y cuándo lo abrió. **Sin totales** | BR-CASH-001 | — |

- **Implementado en 3.4a-1** (`operationId` `cash.currentShift` / `cash.openShift`, tag `cash`; módulo `src/modules/cash`):
  - **La caja nace con la sede:** `POST /stores` crea «Caja 1» en la misma transacción (una por sede en el MVP; sin endpoints de cajas).
  - **Abrir:** el cajero (o encargado) de la sede, con `Idempotency-Key`. `businessDate` = la jornada actual de la sede; `openingFloat` = `stores.defaultCashFloat`, no editable al abrir. Responde **201** `{ shift, staleOpenOrders }`: las cuentas `open` de jornadas anteriores (`id`, `displayNumber`, `businessDate`, `total`) como aviso. Emite `cash_shift.opened` `{ shiftId, storeId, businessDate }`. Sin auditoría (ajustar la base sí se audita, 3.4e).
  - **Rechazos al abrir:** ya hay turno vivo hoy, o ya hubo uno en la jornada (aunque esté cerrado) → `409 CASH_SHIFT_ALREADY_OPEN` (también si dos cajas abren a la vez, por los índices únicos); hay uno vivo de una jornada anterior → `409 CASH_SHIFT_STALE` («cierra el turno del AAAA-MM-DD»); la sede sin caja → `409 CASH_REGISTER_MISSING`. Un cajero de otra sede → `403 STORE_FORBIDDEN` (`storeScope`).
  - **Actual:** `{ shift: { id, status, businessDate, openedBy: { id, name }, openedAt, isStale } | null }`: el vivo (aunque sea de otra jornada, con `isStale: true`); si no hay, el de hoy ya cerrado; si no, `null`. Sin totales.
| POST | `/stores/:storeId/cash-shifts` | cajero | **`Idempotency-Key` obligatoria.** Abre el turno con la base de la sede (no editable al abrir). Uno por jornada (`409 CASH_SHIFT_ALREADY_OPEN`). La respuesta trae `staleOpenOrders`: cuentas abiertas de jornadas anteriores, como aviso para cerrarlas primero | BR-CASH-001/006, BR-ORDER-005 | `cash_shift.opened` |
| GET | `/stores/:storeId/cash-shifts` | encargado+ (§7, header) | Historial de turnos con su resultado (filtro por rango de jornadas) | BR-CASH-003 | — |
| GET | `/cash-shifts/:id` | personal de la sede | Detalle del turno; esperado y diferencias solo con encargado+, header o `closingToken` | BR-AUTH-002 | — |
| POST | `/cash-shifts/:id/start-count` | encargado+ (§7) | `open → closing`: la caja deja de vender. Si hay cuentas `open` o pagos `pending_verification` → `409 CASH_SHIFT_HAS_OPEN_ORDERS` con la lista; reenviar con `acknowledgeOpenOrders: true` las deja para el siguiente turno (queda quién lo decidió). El aviso incluye `devicesWithPendingSync`: tablets POS con ventas sin sincronizar o sin conexión (ADR-014). Devuelve el **`closingToken`** | BR-CASH-002/006 | `cash_shift.closing` |
| POST | `/cash-shifts/:id/counts` | `closingToken` | Conteo **a ciegas**: `{ cash: { total } \| { denominations: { "50000": 3, … }, coins }, methods: [{ storePaymentMethodId, reported }] }` (Bold y Nequi: total del día en su app). Recién la respuesta trae esperado, contado y diferencia por método y en total. Se puede repetir (recontar) | BR-CASH-002 | — |
| GET | `/cash-shifts/:id/summary` | encargado+ (header) o `closingToken` | Esperado por método y total, movimientos y pagos agregados. Desde el 3.9c, `lateAdjustments { total, methods, payments }`: los pagos offline que llegaron con el turno ya cerrado, **fuera** de lo esperado. `GET /cash-shifts/:id/payments` marca cada pago con `recordedAfterShiftClose`; el reporte de control los trae como `late_payment` | BR-CASH-002 | — |
| GET | `/cash-shifts/:id/payments` | encargado+ (header) o `closingToken` | Pagos del turno (filtros `method`, `amount`), para encontrar uno mal clasificado | BR-CASH-002 | — |
| POST | `/cash-shifts/:id/close` | `closingToken` | `closing → closed`: `{ differenceReason? }`, obligatorio si el total tiene diferencia. Exige al menos un conteo (`409 CASH_COUNT_REQUIRED`) | BR-CASH-003 | `cash_shift.closed` |
| POST | `/cash-shifts/:id/cancel-count` | `closingToken` | `closing → open`: vuelve a vender y **borra los conteos** (los intentos quedan en `audit_logs`) | state-machines §5 | `cash_shift.opened` |
| — | — | — | **Implementado en 3.4g-2** (`cash-shift-queries.*`):<ul><li>**Quién ve los totales.** `summary` y `payments` exigen ser encargado o admin con su sesión, el código del encargado en `Manager-Authorization`, o el `closing <token>` de ese turno en arqueo. Si no → `403`.</li><li>**`GET /cash-shifts/:id`.** Lo ve el personal de la sede. `closing` (el cuadre guardado) sale en `null` sin ese permiso.</li><li>**`summary`.** Trae la base; el efectivo (cobros, propinas, devoluciones y movimientos por tipo); cada transferencia con su excedente; lo esperado por método y `expectedTotal`; `rappi` informativo; `lastCount`, y `closing`.</li><li>**`payments`.** Filtra por `storePaymentMethodId` y por `amount` exacto, con un máximo de 500.</li><li>**El historial** (`/stores/:storeId/cash-shifts`). Es del encargado o admin, con `from`/`to` de jornada y paginación por cursor.</li></ul> | BR-CASH-002/006 | — |
| POST | `/cash-shifts/:id/closing-token` | encargado+ (§7) | Un `closingToken` nuevo si venció el anterior, **solo en `closing`** (no reabre la venta) | api.md §7 | — |

- **Implementado en 3.4g-1** (módulo `cash`, `cash-closing.*`; grilling 2026-11-29):
  - **`start-count`:**
    - responde `{ closingToken, expiresAt, devicesWithPendingSync }`. Desde el 3.9a, `devicesWithPendingSync` lista `{ deviceId, name, numberPrefix, pendingOps, lastSeenAt }` de cada POS de la sede (no revocado) que cumpla una de dos condiciones: tiene operaciones sin subir (`pendingOps > 0`, lo que informó en su último pull), o se vio durante este turno pero lleva más de 3 min sin contacto. Solo avisa, no frena el arqueo;
    - con cuentas `open` de la sede o pagos `pending_verification` → `409 CASH_SHIFT_HAS_OPEN_ORDERS`, con `openOrders` y `pendingPayments`, y **el turno sigue `open`**: se cierran en este turno o se reenvía con `acknowledgeOpenOrders: true` (queda `open_orders_acknowledged_by`);
    - un turno que no está `open` → `409 CASH_SHIFT_NOT_OPEN`.
  - **El `closingToken`:**
    - es un JWT HS256 con audiencia `cash-closing` (un token de acceso no sirve), de 30 minutos y de **ese** turno;
    - va en `Manager-Authorization: closing <token>`;
    - vencido, de otro turno o con el turno fuera de `closing` → `403 CLOSING_TOKEN_INVALID`;
    - renovar con el turno abierto → `409 CASH_SHIFT_NOT_CLOSING`.
  - **`counts`:**
    - `{ cash: { denominations: { "50000": 4, … }, coins } | { total }, methods: [{ storePaymentMethodId, reported }] }`;
    - los billetes se validan contra `organizations.cash_denominations` (`400 CASH_DENOMINATION_INVALID`) y **el backend suma**;
    - hay que reportar todos los métodos de transferencia activos más los que tengan movimiento en el turno (`400 CASH_COUNT_METHODS_MISSING`, con `missing` y `unknown`); Rappi no se cuenta;
    - la respuesta es `{ cash, methods[], total }`, cada uno con `expected`, `reported` y `difference`;
    - recontar reemplaza el conteo y cada intento se audita (`cash_shift.count`).
  - **`close`:**
    - exige el conteo (`409 CASH_COUNT_REQUIRED`) y **recalcula** lo esperado (por un `change-method` posterior);
    - con diferencia total, `differenceReason` es obligatorio (`400 CASH_DIFFERENCE_REASON_REQUIRED`);
    - `closed_by` = el encargado que autorizó.
  - **Lo esperado:**
    - **efectivo** = base + (monto + propina) de los pagos en efectivo − devoluciones en efectivo + otros ingresos − gastos − retiros − pagos al domiciliario ± ajustes;
    - **cada transferencia** = monto + propina + excedente − sus devoluciones por transferencia;
    - cuentan los pagos `verified` y `refunded` del turno; no cuentan `aggregator` ni `pending_verification`;
    - el esperado de efectivo puede ser negativo.

**Fórmula del esperado:** efectivo = base + pagos en efectivo + otros ingresos − gastos de caja − retiros − devoluciones en efectivo − pagos al domiciliario ± ajustes de base (sin movimientos anulados). Cada método digital = Σ pagos verificados con ese método en el turno − sus devoluciones por transferencia.

**Movimientos de caja y gastos**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/cash-shifts/:id/movements` | personal de la sede | Movimientos del turno uno a uno con su monto, los anulados marcados; **sin sumas ni esperado** (conteo a ciegas) | BR-CASH-005 | — |
| POST | `/cash-shifts/:id/movements` | cajero sin código (`other_income`); encargado, o cajero con código (§7), para el resto | **`Idempotency-Key` obligatoria.** Unión por `type`, todos con `reason` y `amount`: `expense` con `lines` (el formato de `expense-lines`, todas con monto = el total; `supplierId?`, `documentType?`, `documentNumber?`); `withdrawal`; `float_adjustment` con `direction` (`in`/`out`); `other_income` | BR-CASH-004/005/006 | — |
| POST | `/cash-movements/:id/void` | encargado, o cajero con código (§7) | `{ reason }`: anula un movimiento mal registrado, solo con el turno abierto; después se registra el correcto | BR-CASH-007 | — |

- **Implementado en 3.4e** (módulo `cash`, `cash-movements.*`; grilling del 2026-11-29):
  - Solo con el turno **`open`** (`409 CASH_SHIFT_NOT_OPEN` en arqueo o cerrado). La sede se lee del turno o del movimiento: uno de otra sede → `404`.
  - **Sin freno por el efectivo del cajón:** gasto y retiro ya exigen el código del encargado. La respuesta nunca trae el esperado; la diferencia aparece en el arqueo (3.4g).
  - El **otro ingreso** (venta de cartón o aceite, sobrante del domiciliario…) lo registra el cajero sin código. Si llega un código, igual se valida y queda quién autorizó. El **ajuste de base** es solo un movimiento: `opening_float` no cambia.
  - El **gasto de caja** usa la misma vista previa (`expense-allocations`) y las mismas líneas que el externo. Con proveedor, liga sus alias y cuenta como «último costo», con la jornada del turno como fecha. Sin CUFE.
  - Auditado `cash_movement.create` / `cash_movement.void`, con monto y quién autorizó. Al anular, los alias de sus líneas vuelven a la compra anterior.
| POST | `/stores/:storeId/expense-allocations` | personal de la sede | **Vista previa** (no guarda): `{ total, supplierId?, lines }` → propone el monto de las líneas sin monto | ADR-018, BR-CASH-008 | — |
| GET | `/stores/:storeId/external-expenses` | encargado o admin | Gastos externos por fecha de pago (`from`, `to`, `includeVoided`, cursor), con sus líneas | BR-CASH-004 | — |
| POST | `/stores/:storeId/external-expenses` | encargado; cajero con código (§7) | **`Idempotency-Key` obligatoria.** `{ amount, paidOn, paidWith, description?, supplierId?, documentType, documentNumber?, cufe?, lines, managerAuthorization? }`, todas las líneas con `amount`. No afecta la caja | BR-CASH-004/008 | — |
| POST | `/external-expenses/:id/void` | encargado; cajero con código (§7) | `{ reason }`. Siempre, aunque sea de un mes pasado | BR-CASH-007 | — |

- **Implementado en 3.4f-2b** (módulo `cash`, `external-expenses.*` y `expense-lines.ts`, que reusa el 3.4e):
  - **Una línea** es un insumo (`supplyId`, con `presentationId` + `quantity` en esa presentación), un insumo nuevo (`newSupply { name, expenseCategoryId, expenseSubcategoryId?, unit, isInventoried? }`, se crea con el gasto y se audita) o una línea libre (`expenseCategoryId`, `expenseSubcategoryId?`). Más `amount?`, `costSource?` (`entered` · `allocated`), `entersInventory?` (por defecto el del insumo; una línea libre no entra) y `description?`. La línea guarda la foto de nombres y la cantidad en unidad base.
  - **Vista previa (ADR-018, decidido 2026-11-27):** lo que falta del total se reparte entre las líneas sin monto por `cantidad base × último costo`; una sin costo pesa el promedio (ninguna con costo → partes iguales); el residuo a la línea mayor; quedan `allocated`. El **último costo** = monto ÷ cantidad de la última línea no anulada del insumo, primero del mismo proveedor. Una línea de inventario sin monto ni costo previo → `400 EXPENSE_LINE_AMOUNT_REQUIRED` con `lines: [n…]`.
  - **Registrar:** lo barato antes de gastar el código (fecha ≤ hoy, proveedor activo, suma = `amount`, catálogo); un reintento con la misma clave devuelve lo guardado sin pedir el código. Con proveedor, cada línea con insumo se liga a su **alias** (se crea si no existe; uno desactivado no se reactiva) y el último precio del alias se **recalcula** desde su última línea viva por `paid_on`: una compra vieja registrada tarde no lo pisa. Auditado `external_expense.create`.
  - **Anular:** con candado; el gasto sale de `report_expense_lines` y los alias vuelven a la compra anterior (o a `null`). Auditado `external_expense.void` con monto, motivo y quién autorizó.
  - El CUFE se guarda en minúsculas y solo con `documentType: electronic_invoice`; repetido → `409 EXTERNAL_EXPENSE_CUFE_TAKEN`.

`delivery_fee_payout` y `courier_refund` los registra el sistema al despachar o al fallar una entrega (grupo delivery); no tienen endpoint manual. Toda escritura de este bloque va a `audit_logs`.

**Catálogo de gastos** (encargado+, desde el POS con código, §7)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/expense-categories` | personal | Categorías con sus subcategorías (`?includeInactive=true`) | BR-CASH-004 | — |
| POST | `/expense-categories` | encargado+ | Crea una categoría | BR-CASH-004 | — |
| PATCH | `/expense-categories/:id` | encargado+ | Nombre, `isActive` | BR-CASH-004 | — |
| POST | `/expense-categories/:id/subcategories` | encargado+ | Crea una subcategoría | BR-REPORT-002 | — |
| PATCH | `/expense-subcategories/:id` | encargado+ | Nombre, `isActive` | BR-REPORT-002 | — |
| GET | `/supplies` | personal | Insumos (filtros: `expenseCategoryId`, `expenseSubcategoryId`, `isActive`) | BR-CASH-004 | — |
| POST | `/supplies` | encargado+ | Crea un insumo (nombre, categoría, subcategoría, unidad base, `isInventoried`) | BR-CASH-004, BR-INV-013 | — |
| PATCH | `/supplies/:id` | encargado+ | Nombre, unidad base (no si ya tiene presentaciones), `isInventoried`, mover de categoría o subcategoría, `isActive`. Los gastos ya registrados conservan su snapshot | BR-REPORT-003, BR-INV-013 | — |

Nada de este catálogo se borra: se desactiva. Foto de la factura de compra: post-MVP.

**Catálogo de compras** (3.4f-2a, ADR-018; mismo permiso que el catálogo de gastos)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/supplies/:id/presentations` | personal | Presentaciones de compra del insumo (`?includeInactive=true`) | BR-INV-013 | — |
| POST | `/supplies/:id/presentations` | encargado+ | `{ name, baseQuantity }`: «Bolsa 1 L» = 1000 ml | BR-INV-013 | — |
| PATCH | `/supply-presentations/:id` | encargado+ | Nombre, `baseQuantity`, `isActive`. Las compras ya registradas guardan su cantidad base | BR-INV-013 | — |
| GET | `/suppliers` | personal | Proveedores de la organización (`?includeInactive=true`) | BR-CASH-008 | — |
| POST | `/suppliers` | encargado+ | `{ name, taxId?, phone? }` | BR-CASH-008 | — |
| PATCH | `/suppliers/:id` | encargado+ | Nombre, `taxId`, `phone` (`null` los borra), `isActive` | BR-CASH-008 | — |
| GET | `/suppliers/:id/items` | personal | **Plantilla «repetir la última compra»**: alias con insumo, presentación y último precio | BR-CASH-008 | — |
| POST | `/suppliers/:id/items` | encargado+ | Alias a mano `{ supplyId, presentationId?, supplierCode?, supplierDescription? }` | BR-CASH-008 | — |
| PATCH | `/supplier-items/:id` | encargado+ | Presentación (del mismo insumo), código, descripción, `isActive`. El insumo no cambia | BR-CASH-008 | — |

- **Implementado en 3.4f-2a** (módulo `cash`, `purchase-catalog.*`). Permisos, auditoría y «buscar antes de gastar el código» como el catálogo de gastos (`supply_presentation.*`, `supplier.*`, `supplier_item.*`).
- **Unidad base** del insumo: `g` · `ml` · `unit`. Kilo, litro o libra son presentaciones. Con presentaciones, la unidad no cambia → `409 SUPPLY_UNIT_IN_USE`.
- **`baseQuantity`**: > 0, hasta 3 decimales; sale como número.
- **NIT** opcional: se guarda sin puntos ni espacios, con el DV opcional (`900.123.456-7` → `900123456-7`; el DV no se calcula); único por organización.
- **Teléfono** opcional: se guarda en 10 dígitos colombianos, celular `3…` o fijo `60…` (`+57 300 123 4567` → `3001234567`). Otra forma → `400`.
- **La plantilla:**
  - ordena lo comprado más reciente primero y lo nunca comprado al final;
  - por defecto trae solo los alias que se pueden comprar hoy (alias, insumo y presentación activos);
  - `includeInactive=true` trae todo, con `supplyIsActive` y `presentationIsActive`;
  - un proveedor inactivo responde igual (historial).
- **Los `last*`** (`lastAmount` en COP, `lastQuantity` en la presentación o en unidad base, `lastPurchasedAt`) los escribe el gasto externo (3.4f-2b). Editar el alias no los toca.
- **Alias con un insumo o una presentación inactivos** → `409 SUPPLY_INACTIVE` / `SUPPLY_PRESENTATION_INACTIVE`. Una presentación de otro insumo → `400 SUPPLY_PRESENTATION_MISMATCH`.

- **Implementado en 3.4f-1** (módulo `cash`, `expense-catalog.*`): es de toda la organización. **Escribir:** el encargado (de alguna sede) o el admin con su sesión, o el **cajero desde la tablet** con `managerAuthorization` en el cuerpo, que debe ser de un encargado de la sede de la tablet (sin tablet → `400`); sin permiso → `403 AUTHORIZATION_REQUIRED`. Lo que se edita se busca **antes** de gastar el código (`404` sin gastarlo). Listas por nombre; `includeInactive=true` trae también lo desactivado. Nombres únicos por organización (categoría, insumo) y por categoría (subcategoría) → `409 EXPENSE_CATEGORY_NAME_TAKEN` / `EXPENSE_SUBCATEGORY_NAME_TAKEN` / `SUPPLY_NAME_TAKEN`. Un insumo con una subcategoría de otra categoría → `400 EXPENSE_SUBCATEGORY_MISMATCH`; moverlo de categoría sin decir la subcategoría la deja en `null`. `unit` (unidad base, 3.4f-2a): `g` · `ml` · `unit`. Cada escritura va a `audit_logs` (`expense_category.*`, `expense_subcategory.*`, `supply.*`, con quién autorizó). Respuestas: la categoría con sus `subcategories[]`; el insumo con `expenseCategoryName` y `expenseSubcategoryName`.

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `PAYMENT_NOT_FOUND` | 404 | No existe o es de otra sede |
| `PAYMENT_EXCEEDS_BALANCE` | 409 | El monto aplicado supera el saldo |
| `ORDER_HAS_ITEM_PAYMENTS` | 409 | Aplicar un cupón o descuento manual a una cuenta que ya se paga por ítems (descontar antes de dividirla) |
| `PAYMENT_ID_TAKEN` | 409 | El `id` del pago (de la tablet) ya existe; para reintentar, la misma `Idempotency-Key` |
| `PAYMENT_ITEM_ALREADY_PAID` | 409 | Pago por ítems: la línea no tiene esas unidades pendientes |
| `PAYMENT_ITEM_NOT_PAYABLE` | 409 | Pago por ítems: línea anulada, rechazada o de valor 0 |
| `PAYMENT_RECEIVED_INSUFFICIENT` | 400 | En efectivo, lo recibido no cubre monto + propina |
| `PAYMENT_METHOD_NOT_ALLOWED` | 409 | Método inactivo en la sede o no permitido en el canal |
| `PAYMENT_PROOF_REPLACE_NOT_ALLOWED` | 409 | Comprobante nuevo sin que el último sea `invalid` |
| `PAYMENT_TIP_NOT_ALLOWED` | 409 | Propina o excedente como propina fuera de `table` |
| `REFUND_EXCEEDS_PAID` | 409 | La devolución supera lo que queda del pago |
| `CASH_SHIFT_ALREADY_OPEN` | 409 | Ya hay turno abierto, o ya hubo turno en la jornada |
| `CASH_SHIFT_STALE` | 409 | Hay un turno vivo de una jornada anterior: cerrarlo antes de vender o abrir otro |
| `CASH_REGISTER_MISSING` | 409 | La sede no tiene caja (toda sede nace con la suya) |
| `CASH_SHIFT_HAS_OPEN_ORDERS` | 409 | Iniciar el cierre con cuentas abiertas o pagos por verificar sin confirmar (trae la lista) |
| `CASH_SHIFT_NOT_EDITABLE` | 409 | El turno ya está cerrado |
| `PAYMENT_METHOD_UNCHANGED` | 409 | Corregir el método por el mismo que ya tiene el pago |
| `CASH_COUNT_REQUIRED` | 409 | Cerrar sin haber enviado un conteo |
| `CASH_DIFFERENCE_REASON_REQUIRED` | 400 | Cerrar con diferencia sin motivo |
| `CASH_DENOMINATION_INVALID` | 400 | Denominación que no está en la grilla de la organización |
| `CLOSING_TOKEN_INVALID` | 403 | `closingToken` vencido, de otro turno o con el turno fuera de `closing` |
| `SUPPLY_NAME_TAKEN` | 409 | Ya existe un insumo con ese nombre |
| `EXPENSE_CATEGORY_NAME_TAKEN` | 409 | Ya existe esa categoría o subcategoría |
| `SUPPLY_UNIT_IN_USE` | 409 | Cambiar la unidad base de un insumo que ya tiene presentaciones |
| `SUPPLY_INACTIVE` | 409 | Agregar una presentación o un alias a un insumo desactivado (o reactivar su alias) |
| `SUPPLY_PRESENTATION_NAME_TAKEN` | 409 | El insumo ya tiene una presentación con ese nombre |
| `SUPPLY_PRESENTATION_NOT_FOUND` | 404 | La presentación no existe o es de otra organización |
| `SUPPLY_PRESENTATION_MISMATCH` | 400 | La presentación no es del insumo del alias |
| `SUPPLY_PRESENTATION_INACTIVE` | 409 | Usar en un alias una presentación desactivada |
| `SUPPLIER_NOT_FOUND` | 404 | El proveedor no existe o es de otra organización |
| `SUPPLIER_NAME_TAKEN` / `SUPPLIER_TAX_ID_TAKEN` | 409 | Ya existe un proveedor con ese nombre / ese NIT |
| `SUPPLIER_ITEM_NOT_FOUND` | 404 | El alias no existe o es de otra organización |
| `SUPPLIER_ITEM_TAKEN` | 409 | El proveedor ya tiene un alias para ese insumo y presentación |
| `SUPPLIER_ITEM_CODE_TAKEN` | 409 | El proveedor ya usa ese código en otro alias |
| `SUPPLIER_INACTIVE` | 409 | Registrar un gasto con un proveedor desactivado |
| `EXPENSE_LINES_INVALID` | 400 | Una línea inválida contra el catálogo (de inventario sin cantidad, libre que entra a inventario…); el `detail` dice cuál |
| `EXPENSE_CATALOG_INACTIVE` | 409 | El insumo, la categoría o la subcategoría de una línea están desactivados |
| `EXPENSE_LINE_AMOUNT_REQUIRED` | 400 | Vista previa: una línea de inventario sin monto ni costo anterior (`lines: [n…]`) |
| `EXPENSE_ALLOCATION_IMPOSSIBLE` | 400 | Lo que falta del total no alcanza para las líneas sin monto (mínimo 1 COP cada una) |
| `EXPENSE_TOTAL_MISMATCH` | 400 | La suma de las líneas no es el total |
| `EXTERNAL_EXPENSE_NOT_FOUND` | 404 | No existe o es de otra sede |
| `EXTERNAL_EXPENSE_ALREADY_VOIDED` | 409 | Anular un gasto ya anulado |
| `EXTERNAL_EXPENSE_CUFE_TAKEN` | 409 | Esa factura electrónica (CUFE) ya está registrada |
| `CASH_SHIFT_NOT_FOUND` | 404 | El turno no existe o es de otra sede |
| `CASH_MOVEMENT_NOT_FOUND` | 404 | El movimiento no existe o es de otra sede |
| `CASH_MOVEMENT_ALREADY_VOIDED` | 409 | Anular un movimiento ya anulado |
| `CASH_SHIFT_NOT_CLOSING` | 409 | Pedir un `closingToken` nuevo sin el arqueo iniciado |
| `CASH_COUNT_METHODS_MISSING` | 400 | El conteo no trae todos los métodos de transferencia (o trae uno ajeno) |

### reports

**Reglas comunes** (BR-REPORT-001..005, ADR-012):
- `from` y `to` son jornadas `YYYY-MM-DD`, inclusive, **obligatorias**; máximo 366 días (`400 REPORT_RANGE_TOO_LARGE`; `from` > `to` → `400 REPORT_RANGE_INVALID`).
- **Alcance (actualizado 2026-12-02, grilling del 3.5):** sin `storeId`, el admin recibe todas sus sedes consolidadas (activas o no). El encargado entra con **su propia sesión** (PIN en el POS o email) y **siempre** manda el `storeId` de una sede suya (sin él → `400 VALIDATION_ERROR`; otra sede → `403 STORE_FORBIDDEN`); una sede desactivada solo la consulta el admin. El cajero no tiene acceso (`403 STORE_FORBIDDEN`). Ya no se usa `Manager-Authorization` desde la sesión del cajero.
- **Qué cuenta como venta:** ítems no anulados de pedidos `closed`, en la jornada del pedido (`orders.business_date`). Los descuentos ya vienen prorrateados por línea. Los pedidos legacy se incluyen salvo `includeLegacy=false`.
- Se calcula en vivo sobre las vistas `report_*` (erd §7); sin paginación salvo el reporte de control.
- **Export:** `?format=csv` (admin y encargado; el de control, solo admin) → `text/csv`, UTF-8 con BOM, CRLF, montos en pesos enteros, misma agrupación y filtros. Un texto que empieza con `= + - @` se antepone con `'` (inyección CSV).
- `groupBy` no válido para ese reporte → `400 REPORT_GROUP_BY_INVALID`.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/reports/sales` | admin; encargado+ de la sede | `groupBy=category\|subcategory\|product\|businessDate\|channel\|store` + filtros `storeId?`, `channel?`, `categoryId?`, `subcategoryId?`, `includeLegacy?` → `{ rows: [{ id, name, quantity, gross, discount, net }], totals }`. El drill-down se arma con filtros (categoría → sus subcategorías → sus productos). Agrupa por id y muestra el nombre del snapshot más reciente del período; sin subcategoría → `id` y `name` null; un producto legacy sin id se agrupa por nombre. `businessDate` trae **todos** los días del rango (los sin ventas, en 0); `store` trae el nombre de la sede. Sin ranking, ordena por neto desc (jornada: cronológico). **Ranking (3.5b):** solo con `groupBy=product` (si no, `400 REPORT_GROUP_BY_INVALID`): `sort=quantity\|net` (por defecto `net`), `order=desc\|asc` (por defecto `desc`), `limit` (1–500; `totals` sigue sumando todo) e `includeUnsold=true` (agrega en 0 los productos que se venden en la sede —sin archivar y con precio habilitado ahí— y no se vendieron, `report_products`). Con `groupBy=product` cada fila trae `cancelledQuantity`: unidades de pedidos cancelados, que **no** suman (columna «cancelada» de `cronchy-pedidos`). `rappi` es un canal más; su compensación por cancelación no es venta. CSV: `Id, Nombre, Cantidad, [Cancelada], Bruto, Descuento, Neto` | BR-REPORT-001/003 | — |
| GET | `/reports/orders` | admin; encargado+ de la sede | **3.5b.** Pedidos `closed` y `cancelled` del rango (`report_orders`), por cursor (`limit` 50 por defecto), de la jornada más vieja a la más nueva, con `channel?` y `status?`: `{ data: [{ id, storeId, businessDate, displayNumber, channel, status, externalRef, isLegacy, createdAt, customerName, customerPhone, customerOrderCount, notes, scheduledFor, cashTendered, paymentMethods, subtotal, couponCode, couponDiscount, manualDiscount, deliveryFee, total, products, recipientName, recipientPhone, neighborhoodName, address, directions, location, zoneName, deliveryContactName, courierName, courierPhone, deliveredAt, deliveryMinutes, policyAcceptedAt, policyVersion, notificationsOptIn, closedAt, cancelledAt }], nextCursor }`. **3.7d-4 (paridad con la hoja «Pedidos» de `cronchy-pedidos`):** `customerOrderCount` = pedidos cerrados del cliente hasta este (1 = nuevo; `null` sin cliente); `products` = «2x Churro clásico · 1x Chocolate» (líneas vivas, acompañantes incluidos); `deliveryMinutes` = desde que entró hasta que llegó (domicilio: `delivered_at`; recoger: el «Entregado»), `null` en lo demás y en cancelados; los campos de domicilio salen del snapshot de la entrega (anonimizado quedan barrio y zona); `deliveryContactName` = la empresa de domicilios, `courierName` = el domiciliario anotado al despachar. `paymentMethods` = códigos de los pagos verificados (aunque luego se devolvieran). Un cancelado aparece pero no suma. **CSV** (todo el rango, sin cursor): hoja «Pedidos». Con `detail=lines` (solo CSV; en JSON → `400 VALIDATION_ERROR`) una fila por línea no anulada, también de los cancelados (`report_order_lines`): jornada, número, canal, estado del pedido, producto, cantidad, modificadores («Salsa: Arequipe · Topping: Oreo x2»), bruto, descuento, neto y notas (hoja «Detalle»). **Dato personal:** el CSV lleva nombre, teléfono y dirección del cliente; solo lo descargan el admin y el encargado de la sede, como en `cronchy-pedidos`. Las columnas que no aplican quedan **vacías, nunca en 0** (no tuercen un promedio en Excel) | BR-REPORT-001 | — |
| GET | `/reports/waste` | admin; encargado+ de la sede | **3.5d-2.** Mermas no anuladas (`report_waste_lines`), en su jornada. `groupBy=item\|itemType\|reason\|businessDate\|store\|recordedBy` + `storeId?`, `itemType?` (`supply\|product\|preparation`), `itemId?`, `reason?`, `unit?` → `{ rows, totals: { records, lines, quantities: [{ unit, quantity }] } }`. **Nunca suma unidades distintas:** con `groupBy=item` cada fila es `{ id, name, itemType, records, lines, quantity, unit }` (un ítem que cambió de unidad sale en dos filas); con los demás, `{ id, name, records, lines, quantities: [{ unit, quantity }] }`. `records` = mermas distintas (una merma con gramos y unidades cuenta una vez). `businessDate` trae todos los días; `store` y `recordedBy`, el nombre. Por defecto, `lines` desc. **Ranking** (solo `item`): `sort=lines\|quantity` (`quantity` exige `unit`; si no, `400 REPORT_GROUP_BY_INVALID`), `order`, `limit`. **CSV** agrupado (`Id, Nombre, [Tipo], Registros, Líneas, Cantidad, Unidad`, una fila por grupo y unidad) o, con `detail=lines` (solo CSV), una fila por línea: jornada, motivo, nota, tipo, ítem, cantidad, unidad, registrado por y hora | BR-INV-014 | — |
| GET | `/reports/expenses` | admin; encargado+ de la sede | **3.5c.** `groupBy=category\|subcategory\|supply\|supplier\|businessDate\|store` + `kind=cash\|external\|all` (por defecto `all`), `storeId?`, `categoryId?`, `subcategoryId?`, `supplyId?`, `supplierId?` → `{ rows: [{ id, name, amount, quantity?, unit?, averageUnitCost? }], totals: { amount, cash, external } }`. Excluye anulados (de caja y externos). Sin subcategoría, sin insumo o sin proveedor → un grupo con `id` y `name` null. `businessDate` trae todos los días; `store`, el nombre. Por defecto, monto desc. **Insumos** (`groupBy=supply`): `quantity` en la unidad base (`unit`: `g`, `ml`, `unit`), `averageUnitCost` = monto de las líneas con cantidad ÷ cantidad, en pesos por unidad base con 2 decimales (tarifa derivada, no un monto; null sin cantidad), y ranking `sort=amount\|quantity`, `order`, `limit` (fuera de `supply` → `400 REPORT_GROUP_BY_INVALID`). `totals` separa caja y externos aunque `kind=all`. **CSV** agrupado (`Id, Nombre, [Cantidad, Unidad, Costo promedio], Monto`) o, con `detail=lines` (solo CSV; no exige `groupBy`), una fila por línea: jornada, tipo (Caja/Externo), categoría, subcategoría, insumo, descripción, cantidad, unidad, monto, proveedor, tipo y número de documento | BR-REPORT-002/003 | — |
| GET | `/reports/summary` | admin; encargado+ de la sede | **3.5e.** `storeId?`, `groupBy=store?` (otro valor → `400 REPORT_GROUP_BY_INVALID`). Sin `groupBy` → `Summary`; con `groupBy=store` → `{ total: Summary, stores: [{ storeId, name, ...Summary }] }`. `Summary = { sales: { orders, cancelledOrders, gross, couponDiscount, manualDiscount, net, averageTicket, byChannel: [{ channel, orders, net }], own: { orders, net, averageTicket }, rappi: { orders, net, compensation, total } }, collections: { byMethod: [{ methodCode, kind, payments, tips, excess, refunds, net }], net, cashMovements: { expenses, withdrawals, otherIncome, floatIn, floatOut, deliveryPayouts }, shiftDifferences }, expenses: { cash, external }, result, deliveryFees, deliveryTimes: { delivery, pickup }, tips, waste: { records, lines, quantities } }`. **`deliveryTimes`** (3.7d-4): minutos promedio desde que entra el pedido hasta que llega (domicilio) o se entrega (recoger), **sin programados**; `null` sin pedidos medidos (en el CSV la fila no sale). **Ventas:** pedidos cerrados en su jornada; `own` = todo menos Rappi; `rappi.compensation` = pagos «Rappi por cobrar» de cuentas Rappi canceladas, netos de sus devoluciones (no es venta). Ticket promedio = neto ÷ pedidos, al peso. **Recaudo** (como el arqueo): por método, pagos + propinas + excedente − devoluciones = `net`; el efectivo es un solo balde y resta las devoluciones en efectivo; cada transferencia, las suyas. **Cada devolución cuenta en la jornada en que salió la plata** (la de su turno; sin turno, la de la sede en ese instante), no contra el pago original: así el recaudo del período cuadra con los cierres. «Rappi por cobrar» no es recaudo. `shiftDifferences` = Σ diferencias de cierre en la jornada del turno. **`result = sales.net + rappi.compensation − expenses.cash − expenses.external`.** Domicilios, propinas y mermas van aparte y no entran al resultado. **CSV:** `Concepto, Valor` (con `groupBy=store`: `Concepto, Total, <sede>…`; un concepto que una sede no tiene queda vacío) | BR-REPORT-004 | — |
| GET | `/reports/control` | admin (`403 FORBIDDEN` para el resto) | **3.5e-2.** `from`/`to` (jornada de la sede; la diferencia de cierre, la de su turno), `storeId?`, `type?` (`item_void`\|`order_cancel`\|`manual_discount`\|`manual_discount_remove`\|`refund`\|`payment_method_change`\|`payment_verify_adjusted`\|`movement_void`\|`external_expense_void`\|`waste_void`\|`float_adjustment`\|`cash_difference`; otro → `400 VALIDATION_ERROR`), `authorizedBy?`, `executedBy?`, `selfAuthorized=true?`, cursor (`limit` 50) → `{ byAuthorizer: [{ userId, name, count, amount }], cashDifferences: { count, amount }, data: [{ at, businessDate, type, storeId, entityType, entityId, amount, executedBy: { id, name } \| null, authorizedBy: { id, name } \| null, method, selfAuthorized, reason, consumed }], nextCursor }`. `data` de lo más nuevo a lo más viejo. `byAuthorizer` y `cashDifferences` cubren **todo el rango filtrado**, no solo la página. `byAuthorizer` no incluye las diferencias de cierre (no se autorizan; su monto puede ser negativo): van en `cashDifferences`. Sin autorizador → `userId: null`, «Directo» (`method: direct`: el actor ya era encargado+). `consumed` solo en cancelaciones: hubo comanda o es Rappi (merma). **CSV** (todo el rango): fecha y hora, jornada, tipo, sede, entidad, id, monto, ejecutó, autorizó, método, autoautorizado, motivo, consumido | BR-REPORT-005, BR-AUTH-006 | — |

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `REPORT_RANGE_TOO_LARGE` | 400 | El rango supera 366 días |
| `REPORT_RANGE_INVALID` | 400 | `from` es posterior a `to`, o falta alguno |
| `REPORT_GROUP_BY_INVALID` | 400 | `groupBy` no admitido por ese reporte |

### waste

Registro de mermas (3.5d, BR-INV-014): solo cantidades, sin pesos; no toca la caja ni el resultado. Solo en línea. Las preparaciones son un catálogo de la organización que edita el admin.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/preparations` | personal de la organización | Preparaciones activas en su orden (`?includeInactive=true` trae todas): `[{ id, name, unit, isActive, sort, createdAt }]` | BR-INV-014 | — |
| POST | `/preparations` | admin | `{ name, unit: g\|ml\|unit, sort? }`. Nombre único en la organización (`409 PREPARATION_NAME_TAKEN`) | BR-INV-014 | — |
| PATCH | `/preparations/:id` | admin | `{ name?, unit?, isActive?, sort? }`. Nunca se borra: se desactiva. La unidad no cambia si ya tiene mermas (`409 PREPARATION_UNIT_IN_USE`) | BR-INV-014 | — |
| POST | `/stores/:storeId/waste-records` | personal de la sede | **`Idempotency-Key` obligatoria.** `{ businessDate?, reason: production_failed\|expired\|damaged\|sample\|other, note?, lines: [{ supplyId \| productId \| preparationId, quantity }] }` (1–50 líneas; exactamente un ítem por línea; cantidad > 0 con hasta 3 decimales). `businessDate`: por defecto la jornada de hoy; hasta 7 días antes, nunca futura (`400 WASTE_DATE_OUT_OF_RANGE`). Con `other`, `note` obligatoria. El servidor pone `itemName` y `unit` (insumo: su unidad base; producto: `unit`; preparación: la suya). El ítem debe ser de la organización y estar activo; el producto, venderse en la sede (`404 WASTE_ITEM_NOT_FOUND`, `409 WASTE_ITEM_INACTIVE`). Auditado (`waste_record.create`) → 201 con el registro y sus líneas | BR-INV-014 | — |
| GET | `/stores/:storeId/waste-records` | personal de la sede | Por cursor, de la jornada más nueva a la más vieja, sin anuladas salvo `includeVoided=true`. El cajero ve solo la jornada de hoy (ignora `from`/`to`); el encargado o el admin eligen `from`/`to` (por defecto, hoy) | BR-INV-014 | — |
| GET | `/waste-records/:id` | personal de la sede del registro | El registro con sus líneas: `{ id, storeId, businessDate, reason, note, recordedBy, recordedByName, createdAt, voidedAt, voidedBy, voidAuthorizedBy, voidReason, lines: [{ id, itemType, supplyId, productId, preparationId, itemName, unit, quantity }] }` | BR-INV-014 | — |
| POST | `/waste-records/:id/void` | encargado; cajero con `managerAuthorization` | `{ reason, managerAuthorization? }`. No se edita: se anula y se registra de nuevo. Ya anulada → `409 WASTE_RECORD_ALREADY_VOIDED`. Auditado (`waste_record.void`, con quién autorizó); sale en el reporte de control | BR-INV-014, BR-AUTH-006 | — |

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `PREPARATION_NOT_FOUND` | 404 | No existe o es de otra organización |
| `PREPARATION_NAME_TAKEN` | 409 | Ya hay una preparación con ese nombre en la organización |
| `PREPARATION_UNIT_IN_USE` | 409 | Cambiar la unidad de una preparación que ya tiene mermas |
| `WASTE_DATE_OUT_OF_RANGE` | 400 | La jornada es futura o de hace más de 7 días |
| `WASTE_ITEM_NOT_FOUND` | 404 | El insumo, producto o preparación no existe en la organización |
| `WASTE_ITEM_INACTIVE` | 409 | El ítem está desactivado, o el producto no se vende en la sede (archivado o sin precio habilitado) |
| `WASTE_RECORD_NOT_FOUND` | 404 | No existe o es de otra organización |
| `WASTE_RECORD_ALREADY_VOIDED` | 409 | Anular una merma ya anulada |

### inventory

**Implementado en INV-1a (2026-12-15):** `GET`/`POST /inventory-locations`, `PATCH /inventory-locations/:locationId`, `GET …/balances` y `GET …/movements` (kárdex del más nuevo al más viejo, cursor por `id`). Errores: `INVENTORY_LOCATION_NOT_FOUND` (404, también sin permiso: no revela ubicaciones), `INVENTORY_LOCATION_EXISTS`. `unitCost` es informativo: COP por unidad base con 4 decimales, del promedio o, con saldo ≤ 0, del último promedio conocido. **Implementado en INV-1b (2026-12-16):** el conteo de arranque (`POST …/stock-counts` con `kind: opening`, `GET /stock-counts/:id`, `PUT …/lines`, `submit`, `approve`, `reject`; encargado+ de la ubicación). Cada línea del arranque lleva `unitCostValue` y `unitCostQuantity` (`400 STOCK_COUNT_COST_REQUIRED`); artículos activos y sin repetir (`INVENTORY_ITEM_INVALID`, `STOCK_COUNT_DUPLICATE_ITEM`); enviar sin líneas → `400 STOCK_COUNT_EMPTY`; un solo arranque → `409 STOCK_COUNT_OPENING_EXISTS`; `expectedQuantity` es `null` mientras está abierto. Aprobar crea los `opening` y fija `inventoryStartedAt`. La planta la leen el rol `plant`, el cajero con `plantAccess` y el encargado. **Implementado en INV-2 (2026-12-16):** `GET`/`PUT`/`DELETE /products/:id/recipe` y `/modifier-options/:id/recipe` (`GET` encargado+ o admin, con `?locationId=` trae el costo por línea y el total para llevar y en el local; `PUT`/`DELETE` admin; vacía = «no consume»; upsell → `409 RECIPE_NOT_ALLOWED`; repetido → `400 RECIPE_DUPLICATE_LINE`), `GET /inventory/recipes/missing` (encargado+ o admin) y `GET`/`PUT`/`DELETE /preparations/:id/formula` (`GET` admin o quien opera una planta, si no `403`; autorreferencia → `400 FORMULA_SELF_REFERENCE`; sin fórmula → `404 FORMULA_NOT_FOUND`). **Implementado en INV-7 (2026-12-18/19):** el conteo regular a ciegas y parcial (`kind: regular`), la lista de conteos, descartar (`open → voided`), anular un regular aprobado, la marca de conteo diario, la planilla y el estado del día; ver las filas de conteos abajo. **El resto es diseño, no implementado.** Inventario v1 (ADR-020, BR-INV-001..022, ERD §7b). Cada subpaso (INV-1..9) fija el contrato exacto al implementarlo. Las cantidades van en unidad base (`g`, `ml` o `unit`) y como número decimal (`numeric(14,3)`); el dinero en COP enteros. Un **artículo** se indica como `{ supplyId }` o `{ preparationId }`.
- **Ubicaciones:** van por id (`:locationId`). El middleware resuelve su sede, que en la planta es la sede anfitriona, y aplica el alcance de esa sede.
- **Roles:** el rol `plant` solo abre estas rutas en su planta. Los costos los ven el encargado y el admin; el cajero ve cantidades (BR-INV-021).
- **Solo en línea:** producción, porcionado, traslados y conteos.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Paso |
|---|---|---|---|---|---|
| GET | `/inventory-locations` | personal de la organización (cada uno ve las de sus sedes; admin todas) | Ubicaciones con `kind`, sede y `inventoryStartedAt` | BR-INV-001 | INV-1 |
| POST | `/inventory-locations` | admin | Crea la planta (con `storeId` de la sede anfitriona) o la ubicación de una tienda (una por sede, `409 INVENTORY_LOCATION_EXISTS`) | BR-INV-001 | INV-1 |
| GET | `/inventory-locations/:locationId/balances` | personal de la ubicación | Saldo por artículo: `quantity`, `unit`, `alertState`, `minQuantity`, `countDaily` (INV-7b); `totalValue` y `unitCost` solo encargado+. Filtros `itemType?`, `lowStock=true` («por reponer»: bajo el mínimo o negativo, los negativos primero) y `withoutMinimum=true`; estos dos solo traen artículos activos (INV-8a) | BR-INV-009/019/021 | INV-1, INV-8 |
| GET | `/inventory-locations/:locationId/movements` | encargado+ | **Kárdex** por cursor: `supplyId`/`preparationId`, `from`/`to`, `kind?`. Cada movimiento con `quantityAfter`/`valueAfter`, origen y responsable | BR-INV-006/022 | INV-1 |
| PUT | `/products/:id/recipe` · `/modifier-options/:id/recipe` | admin | Reemplaza la receta: `{ lines: [{ supplyId \| preparationId, quantity, condition: always\|to_go\|dine_in }] }`. Vacía = sin receta. Auditado | BR-INV-003/004 | INV-2 |
| GET | `/products/:id/recipe` · `/modifier-options/:id/recipe` | admin; encargado+ (con costo) | La receta con el costo actual de cada línea por ubicación | BR-INV-003/022 | INV-2 |
| PUT / GET | `/preparations/:id/formula` | admin (PUT); admin y `plant` (GET) | `{ yieldQuantity, note?, lines: [{ supplyId \| preparationId, quantity }] }`. Nunca visible para el POS ni el KDS | BR-INV-010/015 | INV-2 |
| POST | `/inventory-locations/:locationId/production-records` | `plant`; encargado+ de la sede anfitriona; admin | **`Idempotency-Key`.** `{ businessDate?, preparationId, quantity, note?, inputs: [{ supplyId \| preparationId, quantity }] }` (1–50; `businessDate` hasta 7 días atrás). Salen los insumos reales al costo promedio y entra lo producido con la suma (marcado si algo no tenía costo). El teórico de cada insumo (`formulaQuantity`) lo calcula el servidor desde la fórmula vigente (2026-12-18). Solo en una planta arrancada (`409 INVENTORY_LOCATION_NOT_PLANT · INVENTORY_LOCATION_NOT_STARTED`); repetido o lo producido como insumo → `400 INVENTORY_LINES_INVALID` | BR-INV-005/015/016 | INV-5 |
| POST | `/inventory-locations/:locationId/portioning-records` | igual | **`Idempotency-Key`.** `{ businessDate?, sourcePreparationId, note?, lines: [{ preparationId, quantity, sourceQuantity }] }` (1–20). Sale la masa (Σ gramos) y cada tipo de churro entra con el valor de sus gramos (el último, el remanente) | BR-INV-005/016 | INV-5 |
| GET | `/inventory-locations/:locationId/production-records` · `/portioning-records` | igual | `?from&to&includeVoided&cursor&limit` (por defecto, hoy). Solo cantidades, nombres y quién: sin plata | BR-INV-021 | INV-5 |
| GET | `/production-records/:id` · `/portioning-records/:id` | igual | El registro con sus líneas | BR-INV-021 | INV-5 |
| POST | `/production-records/:id/void` · `/portioning-records/:id/void` | encargado+; admin | `{ reason }`. Compensa todos sus movimientos, aunque lo producido ya se haya usado (queda negativo). Ya anulado → `409 INVENTORY_RECORD_ALREADY_VOIDED` | BR-INV-006 | INV-5 |
| POST | `/transfers` | quien opera el origen | **`Idempotency-Key`.** `{ fromLocationId, toLocationId, note?, lines: [{ supplyId \| preparationId, quantity }] }` → `sent` | BR-INV-007 | INV-6 |
| GET | `/inventory-locations/:locationId/transfers` | personal de la ubicación | Enviados y por recibir, con `status?` y `direction?` (`in` · `out`); sin plata | BR-INV-007 | INV-6 |
| GET | `/transfers/:id` | quien opera el origen o el destino | El traslado con sus líneas, sin plata | BR-INV-007 | INV-6 |
| POST | `/transfers/:id/receive` | quien opera el destino | `{ lines: [{ lineId, quantityReceived, lossReason?: short\|damaged\|rejected, lossNote? }] }` → `received` | BR-INV-007 | INV-6 |
| POST | `/transfers/:id/void` | quien lo envió; encargado+; admin | `{ reason }`, solo desde `sent` | BR-INV-007 | INV-6 |
| POST | `/inventory-locations/:locationId/stock-counts` | personal de la ubicación (`opening`: encargado+ o admin) | `{ kind: opening\|regular }` → `open`. El regular, solo en una ubicación arrancada (`409 INVENTORY_LOCATION_NOT_STARTED`) | BR-INV-018/020 | INV-1, INV-7 |
| GET | `/inventory-locations/:locationId/stock-counts` | personal de la ubicación | `?status&kind&cursor&limit`, del más nuevo al más viejo; sin líneas ni cantidades (`lineCount`). `status=submitted` es la cola por aprobar | BR-INV-018 | INV-7 |
| GET | `/stock-counts/:id` | personal de la ubicación (`opening`: encargado+) | El conteo con sus líneas. `expectedQuantity`, `difference` y `differenceValue` solo para encargado+ o admin y nunca en `open`; el cajero y el rol planta ven solo lo contado. `differenceValue`: estimado al promedio si está por aprobar, real si se aprobó. `supersededByCountId` marca la línea reemplazada | BR-INV-018 | INV-1, INV-7 |
| PUT | `/stock-counts/:id/lines` | personal de la ubicación, en `open` | `{ lines: [{ supplyId \| preparationId, countedQuantity, unitCostValue?, unitCostQuantity? }] }` (el costo, obligatorio en `opening` y prohibido en `regular`: `400 STOCK_COUNT_COST_NOT_ALLOWED`). Parcial: lo que no viene no se toca; el cero se manda explícito. Un artículo en otro conteo abierto de la ubicación → `409 STOCK_COUNT_ITEM_IN_PROGRESS` | BR-INV-018 | INV-1, INV-7 |
| POST | `/stock-counts/:id/submit` | personal de la ubicación | Guarda lo esperado (saldo del momento). En el regular, la línea del mismo artículo en un conteo anterior aún `submitted` queda reemplazada y no ajusta | BR-INV-018 | INV-1, INV-7 |
| POST | `/stock-counts/:id/approve` · `/reject` | encargado+ o admin (también su propio conteo) | `approve { note? }`: el arranque crea los `opening` y enciende la ubicación; el regular, un `count_adjustment` por diferencia con la jornada de hoy (falta → sale al promedio; sobra → entra al último costo, sin costo a $0 marcado). `reject { note }` no mueve nada | BR-INV-018/020 | INV-1, INV-7 |
| POST | `/stock-counts/:id/discard` | quien lo abrió; encargado+; admin | `{ reason }`, solo desde `open` → `voided`; no mueve nada. Otro cajero → `403 STOCK_COUNT_NOT_OWNER` | BR-INV-018 | INV-7 |
| POST | `/stock-counts/:id/void` | encargado+; admin | `{ reason }`, solo un regular `approved` → `voided`: compensa exactamente sus ajustes. Arranque → `409 STOCK_COUNT_OPENING_NOT_VOIDABLE`; si un conteo enviado después (pendiente o aprobado) volvió a contar algún artículo → `409 STOCK_COUNT_SUPERSEDED` | BR-INV-006/018 | INV-7 |
| PATCH | `/inventory-locations/:locationId/item-settings` | encargado+; admin | `{ supplyId \| preparationId, countDaily?, minQuantity? }`, al menos uno de los dos: marca el artículo de conteo diario y fija su mínimo en la ubicación (`null` lo quita; crea su fila de saldo en 0 si falta). Responde también `alertState`. Fijar el mínimo recalcula el estado sin avisar. Inactivo o ajeno → `400 INVENTORY_ITEM_INVALID` | BR-INV-018/019 | INV-7, INV-8 |
| GET | `/inventory-locations/:locationId/count-sheet` | personal de la ubicación | `?itemType&daily=true`. Planilla para contar a ciegas: artículos activos con saldo en la ubicación o marcados, con `countDaily` e `inOpenCount`; **sin cantidades** | BR-INV-018 | INV-7 |
| GET | `/inventory-locations/:locationId/daily-count` | personal de la ubicación | `?businessDate` (por defecto, la jornada actual) → `{ businessDate, covered, pending[] }`. Cubierta = cada artículo marcado y activo aparece en un conteo regular `submitted` o `approved` de esa jornada (una línea reemplazada cuenta). Informativo: nunca bloquea caja ni ventas | BR-INV-018 | INV-7 |
| GET | `/inventory/shopping-list` | personal de la sede | `?storeId`. Lista de compras: `toBuy` (insumos) y `toProduce` (preparaciones) por reponer en las ubicaciones activas que el actor puede ver, los negativos primero; cada línea con su ubicación, saldo, mínimo y `alertState`, sin costos. `text` (completo) y `waUrl` (al número de compras; si no cabe en la URL se recorta con «… y N más»), ambos `null` si no falta nada. Sede sin acceso → `404 STORE_NOT_FOUND` | BR-INV-019 | INV-8 |
| GET | `/reports/inventory/stock` | encargado+ de la sede; admin | `?asOf&storeId&itemType&format`. Saldo valorizado por ubicación y artículo (cantidad, valor y costo unitario; sin los que están en 0) y el valor total. `asOf` = al cierre de esa jornada; sin él, el actual | BR-INV-022 | INV-9 |
| GET | `/reports/inventory/movements` | igual | Kárdex del rango en CSV (`from`, `to`, `storeId?`, `locationId?`), del más viejo al más nuevo. Más de 100.000 filas → `400 REPORT_RANGE_TOO_LARGE`. En pantalla, `/inventory-locations/:id/movements` | BR-INV-006/022 | INV-9 |
| GET | `/reports/inventory/count-differences` | igual | `from`, `to`, `groupBy=item\|count`. Faltantes, sobrantes y neto en pesos, con quién contó y quién aprobó (`count`), y `missed`: jornadas con turno cerrado en que un artículo de conteo diario no se contó | BR-INV-018/022 | INV-9 |
| GET | `/reports/inventory/losses` | igual | `from`, `to`, `groupBy=item\|cause\|reason\|businessDate\|location`, `cause?` (`waste` · `transfer` · `cancellation`). Mermas en pesos; la cantidad solo con `item` (nunca se suman unidades distintas) | BR-INV-014/022 | INV-9 |
| GET | `/reports/inventory/product-costs` | admin | `storeId` (obligatorio), `format`. **Margen teórico, hoy:** por producto activo con precio en la sede (cada tamaño aparte), su costo al promedio de la tienda (la receta base, con los componentes del combo y el tamaño) y, por canal con precio, precio, impuesto, margen y %. Mostrador = en el local; domicilio, recoger y Rappi = para llevar. `hasChoices` avisa que las opciones a elegir no van incluidas; `cost: null` con `costMissing` (`location_not_started` · `recipe_missing` · `cost_unknown`) | BR-INV-022 | INV-9 |
| GET | `/reports/inventory/margins` | admin | `from`, `to`, `storeId?`, `groupBy=product\|category\|subcategory\|channel\|store`, `format`. **Margen real del período:** lo cobrado (neto de descuento e impuesto) y el costo con que salió cada ítem de las cuentas cerradas. `margin` y `marginPct` solo con lo que tiene costo confiable; lo demás va en `unreliableLines` y `unreliableRevenue` (vendido antes del arranque, con algo sin costo, o sin receta hoy). No descuenta la comisión de Rappi | BR-INV-022 | INV-9 |

**Cambios en rutas existentes:**
- `POST /stores/:storeId/waste-records` acepta `locationId?` y el registro devuelve `locationId` (INV-4b, 2026-12-18): por defecto la tienda de la sede; la planta solo desde su sede anfitriona y con rol mínimo `plant` (rol planta, cajero con acceso a planta o encargado); una ubicación que no es de la sede → 404 `INVENTORY_LOCATION_NOT_FOUND`. Cada línea sale del stock al costo promedio y anular la merma la compensa.
- Las líneas de gasto (caja y externo, `ExpenseLineInput`) aceptan `destination?: plant|store`; por defecto, el `defaultDestination` del insumo (INV-4, BR-INV-017).
- `POST`/`PATCH /supplies` aceptan `defaultDestination: plant|store` (por defecto `store`).
- `GET /suppliers/:id/items?storeId=` agrega por ítem `destination`, `balanceQuantity` y `minQuantity` en ese destino (`null` si el destino no existe o no arrancó su inventario, o si no viene `storeId`). `storeId` de una sede donde el actor no opera → 404 `STORE_NOT_FOUND`. Solo cantidades, sin costos. Hecho en INV-4a (2026-12-18).
- «No se preparó» (INV-3b, BR-INV-008, 2026-12-17): `POST /orders/:id/cancel` acepta `notPrepared: [orderItemId]` (máx. 200; sus acompañantes enviados los siguen); `POST /order-items/:id/void`, `PUT` y `DELETE /orders/:id/coupon` aceptan `notPrepared: true` (lo anulado, sus acompañantes en cascada o el regalo del cupón). Solo ítems enviados cuya comanda `normal` sigue `sent`; su receta vuelve al stock al valor con que salió (`sale_return`). Exige siempre el código del encargado. Un programado sin disparar o una ubicación sin arrancar no devuelven nada (nunca descontaron). Sin «deshacer»: un error se corrige con conteo y ajuste (INV-7).
- Eventos SSE nuevos: `inventory.transfer_sent` para el destino (INV-6); `inventory.alert` `{ locationId, items: [{ supplyId, preparationId, alertState }] }`, uno por operación con lo que empeoró; e `inventory.count_submitted` `{ stockCountId, locationId, kind }`, un conteo por aprobar (INV-8a).

**Códigos de error previstos:**

| Código | Status | Cuándo |
|---|---|---|
| `INVENTORY_LOCATION_NOT_STARTED` | 409 | Operación de planta, traslado o conteo regular en una ubicación sin conteo de arranque |
| `INVENTORY_LOCATION_NOT_PLANT` | 409 | Producción o porcionado fuera de la planta |
| `INVENTORY_LINES_INVALID` | 400 | Un artículo repetido, lo producido como insumo o un churro que sale de sí mismo |
| `INVENTORY_DATE_OUT_OF_RANGE` | 400 | Producción o porcionado fechado fuera de hoy o los 7 días anteriores |
| `INVENTORY_RECORD_ALREADY_VOIDED` | 409 | Anular una producción o un porcionado ya anulado |
| `PRODUCTION_RECORD_NOT_FOUND` · `PORTIONING_RECORD_NOT_FOUND` | 404 | No existe o no opera esa planta |
| `INVENTORY_LOCATION_EXISTS` | 409 | Segunda ubicación de una tienda o segunda planta |
| `INVENTORY_ITEM_INVALID` | 400 | Un artículo inactivo, de otra organización o con dos referencias en la misma línea |
| `INVENTORY_NOT_PREPARED_NOT_ALLOWED` | 409 | «No se preparó» con un ítem que no es de la cuenta, no está enviado o cuya comanda ya empezó; o en una cuenta `rappi`. No se cancela ni se anula nada |
| `TRANSFER_SAME_LOCATION` | 400 | Origen y destino iguales |
| `TRANSFER_LINES_INCOMPLETE` | 400 | Al recibir no vienen todas las líneas del traslado, o viene una ajena |
| `TRANSFER_NOT_FOUND` | 404 | No existe o no opera ni el origen ni el destino |
| `TRANSFER_RECEIVED_EXCEEDS_SENT` | 400 | Recibido mayor que enviado |
| `TRANSFER_LOSS_REASON_REQUIRED` | 400 | Recibido menor que enviado sin motivo |
| `STOCK_COUNT_OPENING_EXISTS` | 409 | Ya hay un conteo de arranque vivo en la ubicación |
| `STOCK_COUNT_COST_NOT_ALLOWED` | 400 | Una línea de un conteo regular con costo |
| `STOCK_COUNT_ITEM_IN_PROGRESS` | 409 | El artículo ya está en otro conteo abierto de la ubicación |
| `STOCK_COUNT_NOT_OWNER` | 403 | Descartar un conteo abierto por otro cajero |
| `STOCK_COUNT_OPENING_NOT_VOIDABLE` | 409 | Anular un conteo de arranque (se corrige con un regular) |
| `STOCK_COUNT_SUPERSEDED` | 409 | Anular un conteo cuyo artículo ya contó un conteo enviado después |
| `INVALID_STATE_TRANSITION` | 409 | Transición no permitida en un traslado o un conteo |

### tables

> **Implementado: mesas y salón (3.6a), tags y escaneo (3.6b), el pedido desde la mesa (3.6c-1) y las solicitudes sobre la cuenta abierta con su corrección antes de aceptarlas (3.6c-2 y 3.6c-3), en orders; la cuenta pública de la mesa y el comprobante desde la mesa (3.6d, `orders.table-account.ts`).** Fase 3.6 completa.
>
> **3.6a:** crear, editar y ordenar los hace el encargado+ (actúa directo) o el cajero con `managerAuthorization` en el cuerpo; sin él → `403 AUTHORIZATION_REQUIRED`. Cada cambio queda en `audit_logs` (`table.create`, `table.update`, `table.reorder`, con quién autorizó).

La mesa como objeto: mesas, tags QR/NFC, vista del salón y lo que el cliente ve al escanear. **Pedir desde la mesa** (`POST /public/table-tags/:code/orders`) y aceptar esos pedidos o solicitudes están en **orders**. Mesas y tags los administra el **encargado+**, desde el POS con su código (§7).

**Mesas y tags** (encargado+)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/tables` | personal o dispositivo de la sede | Mesas con área y orden (`?includeInactive=true`) | BR-ORDER-001 | — |
| POST | `/stores/:storeId/tables` | encargado+ | `{ name, area?, sort? }`; nombre único en la sede (`409 TABLE_NAME_TAKEN`) | BR-TABLE-006 | `table.changed` |
| PATCH | `/tables/:id` | encargado+ | Nombre, área, `isActive`. No se desactiva con una cuenta abierta (`409 TABLE_HAS_OPEN_ORDER`). Nunca se borra | BR-TABLE-006 | `table.changed` |
| PUT | `/stores/:storeId/tables/order` | encargado+ | Orden de las mesas: `{ tableIds }` con **todas** las activas (`400 TABLE_ORDER_MISMATCH` si sobra o falta una). Responde las activas en el orden nuevo | — | `table.changed` |
| GET | `/tables/:id/tags` | encargado+ (el cajero con el header `Manager-Authorization`) | Tags de la mesa, activos e inactivos: `{ id, kind, isActive, code, url, createdAt }`. Llevan el código, que es la llave de la mesa | BR-TABLE-006 | — |
| POST | `/tables/:id/tags` | encargado+ | `{ kind: qr\|nfc }` → `{ id, code, url }`. El código es aleatorio (≥ 16 caracteres) y la URL es `TABLE_APP_BASE_URL/mesa/<code>`: se imprime en el QR o se graba en el NFC desde la tablet. La imagen del QR la dibuja el cliente. **3.6b:** 18 bytes aleatorios en base64url (24 caracteres); mesa inactiva → `409 TABLE_INACTIVE`; auditado (`table_tag.create`, sin el código) | ADR-003, BR-TABLE-006 | — |
| POST | `/table-tags/:id/deactivate` | encargado+ | El código deja de funcionar al instante (QR dañado o filtrado); luego se genera otro. Repetirlo responde igual. Auditado (`table_tag.deactivate`) | BR-TABLE-006 | — |

**Salón** (POS)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/floor` | cajero | Mesas activas por área con su estado: `free`; `pending` (pedido QR por aceptar); `occupied` con `orderId`, número, minutos abierta, total, saldo, solicitudes QR pendientes y `staleFromBusinessDate` si es de una jornada anterior. Hasta el 3.8 (SSE), el POS lo consulta cada cierto tiempo | BR-ORDER-005, BR-TABLE-003 | — |

**Público: la app de mesa**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/public/table-tags/:code` | público | Lo primero al escanear: `{ store: { slug, name, status: open\|paused\|closed, message }, table: { name }, hasOpenAccount, hasPendingOrder }` (**3.6b**; `hasPendingOrder`: ya hay un pedido de la mesa por aceptar y otro respondería 409). Tag inexistente o desactivado, mesa inactiva o sede inactiva → el mismo `404 TABLE_TAG_INVALID`. Con la sede pausada o cerrada se puede ver el menú, pero pedir responde `409 STORE_NOT_ACCEPTING_ORDERS` | BR-TABLE-001, BR-SCHED-001 | — |
| GET | `/public/table-tags/:code/account` | público | Cuenta abierta de la mesa (`TableAccount`): `{ table: { name }, displayNumber, items[{ productName, quantity, lineTotal, discountAmount, status: confirmed\|requested, upsellOf, modifiers }], subtotal, discountTotal, total, paid, balance, pendingVerification }`. Las líneas de solicitudes por aceptar salen `requested` y **no suman** (decidido 2026-12-10); las anuladas y rechazadas no salen. `pendingVerification` = suma de comprobantes aún por verificar, para que nadie transfiera de más (aviso, no bloquea). **Sin ids internos, nombres, teléfonos ni notas** (mapper explícito). Sin cuenta, o con un pedido QR aún por aceptar (se sigue con su `trackingToken`) → `404 TABLE_NO_OPEN_ACCOUNT`. `Cache-Control: no-store` | BR-TABLE-002 | — |
| POST | `/public/table-tags/:code/account/payment-proofs` | público (5 por hora por **mesa**, cuente el tag que sea) | **`Idempotency-Key` obligatoria.** `{ methodId, proofKey, uploadToken, amount }` (comprobante subido antes con `POST /public/uploads/payment-proofs`; método de transferencia habilitado para `table`). `amount` ≤ saldo con la cuenta bloqueada (`409 PAYMENT_EXCEEDS_BALANCE` con `balance`), para que cada uno pague su parte; varios comprobantes pendientes pueden sumar más que el saldo (el excedente se resuelve al verificar). → `201` con la cuenta actualizada; el pago queda `pending_verification` y el cajero lo verifica | BR-TABLE-002, BR-PAY-004 | `payment.submitted` |

**Límites contra abuso** (ADR-003), en todas las rutas públicas de mesa, incluida la de orders: como máximo **2 solicitudes pendientes a la vez por mesa** (pedidos + solicitudes de ítems; `429 TABLE_TOO_MANY_PENDING` hasta que el POS resuelva), **30 solicitudes por hora por IP** y **5 comprobantes por hora por mesa** (`429 RATE_LIMITED`).

"Llamar al mesero" y "pedir la cuenta" desde la mesa: post-MVP (BR-TABLE-005).

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `TABLE_NOT_FOUND` | 404 | No existe o es de otra sede |
| `TABLE_NAME_TAKEN` | 409 | Ya existe una mesa con ese nombre en la sede |
| `TABLE_INACTIVE` | 409 | Se crea un tag para una mesa inactiva |
| `TABLE_TAG_NOT_FOUND` | 404 | El tag no existe o es de otra sede (rutas del personal; el público usa `TABLE_TAG_INVALID`) |
| `TABLE_ORDER_MISMATCH` | 400 | El reorden no trae exactamente las mesas activas de la sede, cada una una vez (otra caja cambió la lista: recargar y reintentar) |
| `TABLE_NO_OPEN_ACCOUNT` | 404 | La mesa no tiene cuenta abierta (o su pedido QR aún no se acepta): cuenta pública y comprobante desde la mesa |
| `TABLE_TOO_MANY_PENDING` | 429 | La mesa ya tiene 2 solicitudes sin resolver |

`TABLE_HAS_OPEN_ORDER` y `TABLE_TAG_INVALID` están en orders.

### delivery

> **Implementado hasta el 3.7d** (barrios, zonas, contactos, búsqueda y cotización públicas, pedido web a domicilio, corrección del barrio, pedir domiciliario, despachar, tablero, entregar con el link o desde el POS, cierre automático, entrega fallida y el hito «En camino» del seguimiento). El reporte de pedidos con domicilio está hecho desde el 3.7d-4 los avisos al cliente (`notices`, `POST /orders/:id/notifications`) desde el 3.7e-1 mover la hora prometida desde el 3.7e-2 y la alerta por Telegram desde el 3.7e-3 (`TELEGRAM_BOT_TOKEN` y `POS_BASE_URL` en el env; el chat va en `PATCH /stores/:id`). **Cancelar** un domicilio en camino → `409 DELIVERY_IN_TRANSIT`: primero la entrega fallida (decidido 2026-12-13). El detalle de la cuenta trae `needsReview`. El link del domiciliario usa `STOREFRONT_BASE_URL` (env, sin barra final).

**Modelo (ADR-013):** el **barrio fija el precio**. El cliente elige su barrio en una lista con autocompletar; la dirección escrita y, si quiere, su **pin** ("Compartir mi ubicación") son para el domiciliario. Las **zonas son grupos de barrios** por sede, cada una con su tarifa (> 0: el domicilio siempre se cobra). Un barrio está en una sola zona por sede. Sin PostGIS: los puntos se guardan como `latitude`/`longitude`.

**Barrios y zonas** (admin)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/neighborhoods` | admin | Barrios con su zona en cada sede (`zones: [{ storeId, zoneId, zoneName, fee, isActive }]`). Filtros: `city`, `q` (contiene, sin tildes, nombre o alias), `isActive`, y `storeId` + `unassigned=true` (sin zona en esa sede). Sin paginación (cientos por ciudad) | BR-DELIVERY-010 | — |
| POST | `/neighborhoods` | admin | `{ city, name, aliases?, location?: { lat, lng } }`. Único en la ciudad **sin importar tildes ni mayúsculas, contando los alias** (`409 NEIGHBORHOOD_NAME_TAKEN`). Alias sin repetidos | BR-DELIVERY-010 | — |
| PATCH | `/neighborhoods/:id` | admin | Nombre, ciudad, alias, `location` (`null` lo quita), `isActive`. Los pedidos guardan el nombre como snapshot. Desactivar lo deja en sus zonas | BR-DELIVERY-010 | — |
| GET | `/stores/:storeId/delivery-zones` | admin | Zonas de la sede (activas e inactivas) con tarifa, color y barrios | BR-DELIVERY-010 | — |
| POST | `/stores/:storeId/delivery-zones` | admin | `{ name, fee, color? }` (`fee` entero > 0; `color` `#RRGGBB`). Nombre único en la sede (`409 DELIVERY_ZONE_NAME_TAKEN`) | BR-DELIVERY-010 | — |
| PATCH | `/delivery-zones/:id` | admin | Nombre, tarifa, color, `isActive`. Sin DELETE: los pedidos guardan la zona como snapshot. Desactivarla conserva sus barrios | BR-DELIVERY-010, BR-AUTH-006 | — |
| PUT | `/delivery-zones/:id/neighborhoods` | admin | `{ neighborhoodIds }`: reemplaza la lista de barrios de la zona (la arma el panel desde una lista o con un lazo en el mapa). Un barrio que ya está en otra zona de la sede, activa o no → `409 NEIGHBORHOOD_ALREADY_IN_ZONE` con `conflicts: [{ neighborhoodId, name, zoneId, zoneName }]` y no mueve nada (moverlo cambia su tarifa: el panel lo quita primero de la otra). Un barrio nuevo inactivo o ajeno → `404 NEIGHBORHOOD_NOT_FOUND`. Se permite sobre una zona inactiva | BR-DELIVERY-010 | — |

Decidido 2026-12-11 (3.7a): toda escritura de barrios y zonas se **audita** (`neighborhood.*`, `delivery_zone.*`, con la tarifa en el diff y los barrios agregados y quitados), y **no emite `catalog.changed`**: ningún cliente guarda barrios ni zonas (la web los consulta en vivo y el POS no los usa); si el sync del 3.9 los necesita, se agrega ahí.

Los barrios que faltan se crean o corrigen a mano con `POST`/`PATCH /neighborhoods` (decidido 2026-12-11: sin script de OpenStreetMap mientras no haya una ciudad nueva).

**Contactos de domicilio** (de la organización, con uno predeterminado por sede; BR-DELIVERY-006, decidido 2026-12-11)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/delivery-contacts?isActive=` | personal de cualquier sede | Contactos de la organización `{ id, name, phone, isActive, defaultForStoreIds }`: el POS preselecciona el de su sede | BR-DELIVERY-006 | — |
| POST | `/delivery-contacts` | admin | `{ name, phone }`: el teléfono colombiano se acepta escrito como sea y se guarda en E.164 | BR-DELIVERY-006 | — |
| PATCH | `/delivery-contacts/:id` | admin | Nombre, teléfono, `isActive`. Desactivar el predeterminado de alguna sede → `409 DELIVERY_CONTACT_IS_DEFAULT` con `storeIds` (primero se elige otro) | BR-DELIVERY-006 | — |
| PUT | `/stores/:storeId/default-delivery-contact` | admin | `{ deliveryContactId \| null }`: el predeterminado de la sede (activo y de la organización, si no `404 DELIVERY_CONTACT_NOT_FOUND`); `null` lo quita. Responde todos los contactos | BR-DELIVERY-006 | — |

Decidido 2026-12-11 (3.7b): todo auditado (`delivery_contact.*` y `store.default_delivery_contact`), sin evento de outbox y sin unicidad de nombre ni teléfono.

**Público: cotizar y programar**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/public/neighborhoods?q=` | público (rate limit) | Autocompletar: `q` de **3 letras o más**, sin tildes ni mayúsculas, contra nombre y alias (contiene). Máximo 10 barrios **cubiertos** (zona activa de una sede activa), primero los que empiezan por `q`: `{ data: [{ id, name, city, stores: [{ storeSlug, storeName, zoneName, fee }] }] }` con `stores` por tarifa. Sin resultados → la web ofrece «Mi barrio no aparece» | BR-DELIVERY-010/011 | — |
| POST | `/public/delivery-quotes` | público (rate limit) | `{ neighborhoodId, storeSlug? }` → `{ covered, neighborhood: { id, name, city }, suggestedStoreSlug, options: [{ storeSlug, storeName, zoneName, fee }] }`. Sugerida: la elegida (`storeSlug`) si cubre el barrio; si no, la de menor tarifa. Sin cobertura → `covered: false`, `options: []`. Barrio inexistente o inactivo → `404 NEIGHBORHOOD_NOT_FOUND`. Solo informa: al crear el pedido se recalcula | BR-DELIVERY-010/011 | — |
| POST | `/public/stores/:storeSlug/manual-delivery-quotes` | público (rate limit) | Cotizar a mano: `{ reason: not_listed \| not_covered, items: [{ productId, quantity }], neighborhoodName?, address }` → `{ text, waUrl }`, el `wa.me` al WhatsApp de la sede (`stores.phone`) con el carrito (nombres y cantidades, sin precios), barrio y dirección. No crea pedido: la tienda responde y lo carga en el POS (BR-DELIVERY-017). Productos ajenos o archivados se omiten (ninguno válido → 400). Sede sin celular válido → `409 STORE_WHATSAPP_UNAVAILABLE` | BR-DELIVERY-011 | — |

Decidido 2026-12-12 (3.7c): el barrio sugiere la sede y el cliente puede cambiar a otra que lo cubra; la búsqueda solo muestra barrios cubiertos y es de toda la organización (sin `storeSlug`); el texto de cotizar a mano lo arma el backend (`manualDeliveryQuote` en `wa-link`), sin subtotal.

**Franjas:** el domicilio usa las mismas de recoger, `GET /public/stores/:storeSlug/order-slots` (3.3f-1, BR-DELIVERY-012); no hay `delivery-slots` (decidido 2026-12-11).

**El pedido web a domicilio** (3.7d-1) se cotiza y se crea en **orders**, con `channel: 'delivery'`:
- **Cotizar** (`POST /public/stores/:storeSlug/order-quotes`): `delivery: { neighborhoodId }` obligatorio; la respuesta trae `deliveryFee` y el `total` ya la incluye. Barrio que esa sede no cubre → problema general `NEIGHBORHOOD_NOT_COVERED`.
- **Crear** (`POST /public/stores/:storeSlug/orders`): `delivery: { neighborhoodId, address, directions?, location?: { lat, lng }, recipient?: { name, phone } }`. La tarifa se recalcula en el servidor y va en el `expectedTotal` (si cambió, `409 ORDER_TOTAL_CHANGED`); barrio no cubierto → `409 NEIGHBORHOOD_NOT_COVERED`. El pin es opcional y **nunca** fija el precio (solo el link de Maps y la señal). `recipient`: «lo recibe otra persona» (paridad con `cronchy-pedidos`); los avisos siguen yendo al cliente. Se revalida la franja como en recoger.
- **La entrega nace con el pedido**, en `pending` (decidido 2026-12-12; antes decía «al aceptar»): barrio, zona y tarifa quedan como snapshot en `deliveries` y en `orders.delivery_fee`. Aceptar no la cambia; la solicita el 3.7d-2. Un pedido rechazado o cancelado la deja en `pending` sin flujo.
- **El detalle** de la cuenta (`GET /orders/:id`) trae `delivery: { id, status, neighborhoodId, neighborhoodName, zoneName, fee, address, directions, location, recipientName, recipientPhone, flags }` (`null` en los demás canales). La **comanda** trae `neighborhoodName` y el **recibo** `deliveryAddress` («dirección, barrio»).
- El cupón no descuenta el domicilio y su mínimo se compara sin él (BR-PROMO-003).

**Entrega** (state-machines §3)

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| PATCH | `/deliveries/:id` | cajero de la sede | `{ neighborhoodId, address?, directions? }`: corrige el barrio acordado con el cliente. **Solo con el pedido en `pending_acceptance`** (`409 DELIVERY_NOT_EDITABLE`); recalcula tarifa y total con las zonas de **la misma sede** (otra sede → `409 NEIGHBORHOOD_NOT_COVERED`: no se mueven pedidos entre sedes, decidido 2026-12-12). Un comprobante ya subido no se toca: se verifica por lo que llegó. Responde la cuenta. Auditado (`delivery.corrected`) | BR-DELIVERY-016 | — |
| GET | `/stores/:storeId/deliveries?status=` | cajero de la sede | **Tablero** (3.7d-2): las entregas de las cuentas `open` por hora prometida, `{ data: [{ deliveryId, orderId, displayNumber, status, neighborhoodName, address, promisedAt, scheduledFor, total, balance, deliveryContactName, requestedAt, pickedUpAt, courierName }] }`. Sin paginación; `status` opcional (`pending`, `requested`, `picked_up`) | BR-DELIVERY-014 | — |
| POST | `/deliveries/:id/request` | cajero | `{ deliveryContactId? }`: `pending → requested` (o reenviar / cambiar de contacto en `requested`). Exige la cuenta aceptada (`open`). Responde `{ text, waUrl, delivery }`: el `wa.me` al contacto elegido o al predeterminado (activo y de la organización: si no, `404 DELIVERY_CONTACT_NOT_FOUND`) con el mensaje armado (plantilla heredada `pedidoParaDomiciliario`: pedido, cliente, «Recibe» si es otra persona, dirección, barrio, detalles, link de Maps, instrucción de cobro según el **saldo**, link de entrega `STOREFRONT_BASE_URL/entrega/<id>?token=`). Auditado (`delivery.requested`); `Idempotency-Key` opcional. Sin contacto elegido ni predeterminado → `409 DELIVERY_CONTACT_REQUIRED`. Con un pago por verificar → `409 ORDER_HAS_PENDING_PAYMENTS` (la instrucción de cobro sale del saldo) | BR-DELIVERY-007 | `delivery.requested` |
| POST | `/deliveries/:id/dispatch` | cajero (turno abierto) | **`Idempotency-Key` obligatoria.** `{ courierName?, courierPhone? }`: `requested → picked_up`. En la misma transacción, **una sola regla para todos los casos**: si hay saldo, pago en efectivo del pedido **por el saldo** con el domiciliario como pagador (lo adelanta y se lo cobra al cliente); y `cash_movement` `delivery_fee_payout` por la tarifa. Neto en caja: saldo − tarifa. Con un pago por verificar → `409 ORDER_HAS_PENDING_PAYMENTS` | BR-DELIVERY-008 | `delivery.dispatched` |
| POST | `/deliveries/:id/deliver` | cajero | `picked_up → delivered` (si el domiciliario no usó su link). Con saldo 0 cierra la cuenta en la misma transacción (comandas a `delivered`); si queda saldo, la entrega queda `delivered` y la cuenta abierta (se cierra luego con `POST /orders/:id/close`, que acepta un domicilio **solo ya entregado**). Ya entregada → igual. Sin despachar → `409 DELIVERY_NOT_DISPATCHED` | BR-DELIVERY-009 | `delivery.delivered` |
| POST | `/deliveries/:id/fail` | cajero | `{ reason }`: `picked_up → failed` y el pedido queda `needs_review`. No mueve dinero (decidido 2026-12-11): se cancela la cuenta (`POST /orders/:id/cancel`), pasa a devoluciones pendientes y lo que adelantó el domiciliario se le devuelve con `POST /payments/:id/refunds` sobre su pago. La tarifa ya pagada no se devuelve | BR-DELIVERY-008 | `delivery.failed` |
| GET | `/public/deliveries/:id?token=` | token `deliver:` | Lo que ve el domiciliario: `{ displayNumber, storeName, customerFirstName, address, neighborhoodName, directions, status, deliveredAt }` (de quien recibe; sin teléfono ni montos). Token inválido → `403 DELIVERY_TOKEN_INVALID` | BR-DELIVERY-009 | — |
| POST | `/public/deliveries/:id/deliver?token=` | token `deliver:` | `picked_up → delivered` una vez; repetir responde la misma vista sin cambiar nada (doble toque). Se registra sin usuario y, con saldo 0, cierra la cuenta. Sin despachar → `409 DELIVERY_NOT_DISPATCHED` («El pedido aún no ha salido de la tienda», decidido 2026-12-13). Token inválido → `403 DELIVERY_TOKEN_INVALID` | BR-DELIVERY-009 | `delivery.delivered` |

**Señales para el cajero** (BR-DELIVERY-016): en el detalle de la cuenta (no en la lista, decidido 2026-12-12), la entrega trae `flags`: `pinFarFromNeighborhood` (`{ meters }`, si el pin compartido queda a más de `organizations.pin_distance_warning_m` del punto del barrio; distancia de haversine calculada en la API, sin PostGIS) y `neighborhoodDiffersFromHistory` (`{ previousNeighborhood }`, si ese teléfono pidió antes desde otro barrio). Sin señales, el cajero acepta sin revisar la dirección.

Con la entrega `delivered` y el pedido pagado, el pedido se cierra solo. En **recoger** no hay entrega: el cajero toca "Entregado" sobre la comanda (grupo kds) y, si está pagado, se cierra.

**Link de Maps:** con pin, `https://www.google.com/maps?q=<lat>,<lng>`; sin pin, `https://www.google.com/maps/search/?api=1&query=<dirección, barrio, ciudad>`. El mensaje indica "📍 ubicación compartida" o "📍 dirección escrita (sin pin)".

**Tiempos y avisos al cliente**

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| POST | `/orders/:id/promised-time` | cajero | `{ minutes } \| { promisedAt }`: mueve la **hora prometida** (retrasar o adelantar, según cómo vaya la cocina). `minutes` entero de −120 a +240 y distinto de 0, sumado a la hora actual del pedido. Se fija al aceptar (`accepted_at + estimated_minutes_max`, o la franja elegida). Solo domicilio o recoger aceptados (`open`), sin cerrar ni cancelar y con la entrega sin `delivered` (`409 PROMISED_TIME_NOT_EDITABLE`); la hora nueva no puede quedar en el pasado (`422 PROMISED_TIME_IN_PAST`) ni ser igual a la actual (`422 PROMISED_TIME_UNCHANGED`). Auditado con antes y después; habilita el aviso `time_changed`. En un programado cuya comanda **aún no salió** a cocina, recalcula `fire_at` (nueva hora − `scheduled_prep_minutes`); si **ya salió**, no la toca y la respuesta trae `kitchenTicketAlreadyFired: true` para que el personal avise a cocina | BR-DELIVERY-015, BR-KDS-002 | `order.promised_time_changed` |
| POST | `/orders/:id/notifications` | cajero | `{ milestone: accepted \| on_the_way \| ready_for_pickup \| time_changed \| rejected \| cancelled }` → `{ milestone, text, waLink, sentAt, alreadySentAt }` con la plantilla heredada; registra el primer envío (quién lo preparó y cuándo). Si ya se envió, devuelve el mismo link con `alreadySentAt` (reenviar, sin registrar otro). `time_changed` se puede repetir: es nuevo si la hora prometida cambió desde el último aviso (`order_notifications.promised_at`) y reenvío si no. **Disponibilidad** (la misma que `notices` del detalle): solo domicilio y recoger, con teléfono y `notificationsOptIn`; `accepted` tras aceptar; `on_the_way` con la entrega `picked_up`; `ready_for_pickup` en recoger con las comandas normales listas; `time_changed` si la hora se movió; `rejected` si se rechazó; `cancelled` si se canceló después de aceptar. Con el pedido rechazado o cancelado solo queda ese aviso. Si no → `409 NOTIFICATION_NOT_AVAILABLE`. El aviso nunca cambia el estado del pedido | BR-DELIVERY-005, BR-PRIVACY-002 | — |

**Telegram** (sin endpoint; 3.7e-3): el publisher del outbox enruta `order.submitted` de `delivery`/`pickup` a la cola `telegram.order-submitted` de `pg-boss` (`singletonKey` = id del evento, para que un evento repetido no mande dos alertas), y el worker envía la alerta al `telegram_chat_id` de la sede (programado, tipo, número, total, estado del pago, ítems, barrio y zona, dirección, cliente, "cliente nuevo"), en HTML escapado y hasta 4.096 caracteres. `TELEGRAM_BOT_TOKEN` es opcional en el env: sin token, o con la sede sin chat, no se envía y queda un warn en el log. El botón «Abrir en el POS» solo sale con `POS_BASE_URL` en https (opcional). Tres reintentos con espera creciente; si falla, queda en el log y nunca afecta el pedido (BR-DELIVERY-013).

**Telegram de stock** (sin endpoint; INV-8c, BR-INV-019): va a `stockTelegramChatId` de `PATCH /organization`. `inventory.alert` → cola `telegram.stock-alert` (id del job = id del evento) y `cash_shift.opened` → cola `telegram.stock-daily` (id del job = id del **turno**: cancelar un arqueo repite el evento, no el resumen). Mismos reintentos que la alerta de pedidos. El botón abre `<POS>/inventario`.

**Plantillas:** los textos `wa.me` (solicitud a la empresa, aceptado, en camino, listo para recoger, cambio de hora, rechazado, cancelado, cotización a mano) se portan de `cronchy-pedidos` con sus tests a `integrations/wa-link`; viven en código. `rejected` es propio (cronchy-pedidos usa el de cancelado): «no pudimos aceptar tu pedido… te contactamos para explicarte», **sin el motivo** (es interno, BR-DELIVERY-004). `rejected` y `cancelled` agregan que se devuelve el dinero cuando hubo pagos verificados.

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `NEIGHBORHOOD_NOT_FOUND` | 404 | Barrio inexistente o inactivo |
| `NEIGHBORHOOD_NOT_COVERED` | 409 | La sede elegida no cubre ese barrio |
| `NEIGHBORHOOD_NAME_TAKEN` | 409 | Ya existe ese barrio en la ciudad |
| `NEIGHBORHOOD_ALREADY_IN_ZONE` | 409 | El barrio ya está en otra zona de la sede (trae `conflicts`) |
| `DELIVERY_ZONE_NOT_FOUND` | 404 | Zona inexistente o de otra organización |
| `DELIVERY_ZONE_NAME_TAKEN` | 409 | Ya existe una zona con ese nombre en la sede |
| `DELIVERY_NOT_FOUND` | 404 | No existe o es de otra sede |
| `DELIVERY_NOT_EDITABLE` | 409 | Cambiar el barrio con el pedido ya aceptado |
| `STORE_WHATSAPP_UNAVAILABLE` | 409 | Cotizar a mano con una sede sin celular válido en `stores.phone` |
| `DELIVERY_CONTACT_NOT_FOUND` | 404 | Contacto inexistente, de otra organización o inactivo (al fijarlo como predeterminado) |
| `DELIVERY_CONTACT_IS_DEFAULT` | 409 | Desactivar el contacto predeterminado de alguna sede (trae `storeIds`) |
| `DELIVERY_CONTACT_REQUIRED` | 409 | Solicitar sin contacto elegido ni predeterminado |
| `DELIVERY_TOKEN_INVALID` | 403 | Token de entrega inválido |
| `DELIVERY_NOT_DISPATCHED` | 409 | Confirmar la entrega sin que el local haya despachado («El pedido aún no ha salido de la tienda») |
| `DELIVERY_IN_TRANSIT` | 409 | Cancelar un domicilio en camino: primero la entrega fallida |
| `ORDER_SLOT_EXPIRED` | 409 | La franja elegida ya no se ofrece |
| `NOTIFICATION_NOT_AVAILABLE` | 409 | El hito no ha ocurrido, el pedido no es de domicilio o recoger, o el cliente no acepta avisos |
| `PROMISED_TIME_NOT_EDITABLE` | 409 | Mover la hora de un pedido que no está aceptado y en curso (por aceptar, cerrado, cancelado, entregado o de otro canal) |
| `PROMISED_TIME_IN_PAST` | 422 | La hora prometida nueva queda en el pasado |
| `PROMISED_TIME_UNCHANGED` | 422 | La hora prometida nueva es la misma de ahora |

### kds

> **Implementado (3.8c-1, 2026-12-14).** Todas las rutas del grupo aceptan el **cajero** (Bearer, rol en la sede) **o la tablet de cocina** (`Device`, `kind = kds`, sin PIN; un POS sin PIN → `403 DEVICE_NOT_KDS`). Una comanda de otra sede responde el mismo `404 KITCHEN_TICKET_NOT_FOUND`. La tablet queda en el historial con su `device_id` y sin usuario. Las comandas guardan `startedAt`, `readyAt` y `deliveredAt`. El disparo automático de programados llega en el 3.8c-2.

**Modelo** (BR-KDS-001/002): las comandas las avanza la **pantalla de cocina** (KDS: tablet táctil en la cocina, dispositivo `kds` de la sede, sin PIN, solo con su credencial y solo estos endpoints, ADR-011) **o el personal desde el POS**. El MVP arranca con comanda impresa y «Listo / Entregado» en el POS; sumar una tablet de cocina no requiere ningún cambio de API ni de configuración. Se marca por **comanda completa**.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/stores/:storeId/kitchen-tickets` | KDS o personal de la sede | `?status=active` (no entregadas y ya en cocina; por defecto) · `scheduled` (programados de hoy aún en espera, con su `fireAt`) · `ready`. De la más vieja a la más nueva. Cada comanda como la impresa: número, canal (mesa con su nombre, referencia o barrio), nombre del cliente, tipo (`normal` / `void` con su motivo), estado, ítems (cantidad, modificadores, componentes del combo, acompañantes, notas; **sin precios ni totales**; en `counter`/`table`, agrupados en EN MESA y PARA LLEVAR, BR-ORDER-015), notas de la cuenta, `payment` («Efectivo» o «Nequi/Bre-B», **solo en pedidos web de domicilio o recoger**), `sentAt`, `startedAt`, `readyAt`, `fireAt`, `firedAt`, `scheduledFor`, `promisedAt`. `active` también trae las anulaciones sin «Visto», aunque la cuenta se haya cancelado. Los colores por demora los calcula la pantalla | BR-KDS-001/002 | — |
| POST | `/kitchen-tickets/:id/start` | KDS o personal | `sent → preparing` | state-machines §2 | `kitchen_ticket.status_changed` |
| POST | `/kitchen-tickets/:id/ready` | KDS o personal (**cajero desde el POS, implementado en 3.3g-1**) | `preparing → ready`, o atajo `sent → ready`. Una comanda programada en espera → `409 KITCHEN_TICKET_NOT_FIRED`; una `void`, o ya `ready`/`delivered` → `409 INVALID_STATE_TRANSITION`. Responde `{ ticket }`. En recoger, cuando todas las comandas normales quedan listas, el aviso `ready_for_pickup` queda disponible en `notices` del pedido (3.7e-1; antes venía aquí como `customerNotice`) | state-machines §2 | `kitchen_ticket.status_changed` |
| POST | `/kitchen-tickets/:id/recall` | KDS o personal (**cajero, 3.3g-1**) | `ready → preparing` («listo» por error); no si ya se entregó (`409 INVALID_STATE_TRANSITION`). Responde `{ ticket }`; un aviso ya enviado no se retira | BR-KDS-001 | `kitchen_ticket.status_changed` |
| POST | `/kitchen-tickets/:id/deliver` | KDS o personal | `ready → delivered`: servido en mesa, entregado al domiciliario o **recogido** por el cliente. En recoger, si era la última comanda y el saldo es 0, cierra la cuenta (`orderClosed: true`); si falta plata, la cuenta sigue abierta para que el POS cobre (decidido 2026-12-14) | BR-DELIVERY-014 | `kitchen_ticket.status_changed` |
| POST | `/kitchen-tickets/:id/acknowledge` | KDS o personal | Comanda `void`: `sent → delivered` («Visto»); sobre una normal → `409 KITCHEN_TICKET_NOT_VOID` | BR-KDS-001 | `kitchen_ticket.status_changed` |
| POST | `/kitchen-tickets/:id/fire-now` | cajero o KDS (adelantar desde cocina, 3.8c-1) | **3.3f-3a.** Dispara la comanda en espera de un programado: sale a cocina ya (`firedAt`); responde `{ ticket }` a imprimir (con `on_fire` o `both`). Si ya salió → `409 KITCHEN_TICKET_ALREADY_FIRED` | BR-KDS-002 | `kitchen_ticket.fired` |

- **Programados (3.3f-3a):** al aceptar, la comanda nace con `fire_at` = hora elegida − `stores.scheduled_prep_minutes` y queda en espera. **Disparo automático (3.8c-2):** un job de `pg-boss` (`kitchen.fire-scheduled`, cada minuto) dispara solas las comandas en espera cuya hora llegó, de cuentas abiertas (`fired_at`, evento `kitchen_ticket.fired`, sin usuario). El cajero o la cocina pueden **adelantar** una con `fire-now`.
- **Cuándo imprimir:** el POS imprime con `kitchen_ticket.created` (comandas normales, y programados si `scheduledTicketPrint` es `on_accept` o `both`) y con `kitchen_ticket.fired` (programados con `on_fire`, el defecto, o `both`). **Reimprimir siempre**, en cualquier momento: `GET /kitchen-tickets/:id/print` (grupo orders).
- Cada acción queda en `kitchen_ticket_status_history` (quién y desde qué aparato). Una flecha que no existe → `409 INVALID_STATE_TRANSITION`.

**Códigos de error del grupo**

| Código | Status | Cuándo |
|---|---|---|
| `KITCHEN_TICKET_NOT_FOUND` | 404 | No existe o es de otra sede |
| `KITCHEN_TICKET_NOT_VOID` | 409 | «Visto» sobre una comanda normal |
| `KITCHEN_TICKET_ALREADY_FIRED` | 409 | Adelantar un programado que ya está en cocina |

### sync

> **Implementado completo** (3.9a a 3.9c, 2026-12-24): `bootstrap`, `pull`, `push` (payloads en `sync-protocol.md` §4.1, autorización offline en §5), la cola de revisión y `resolve-review`. El MVP del POS funciona en línea (ADR-019).

Offline del POS para cuentas `counter` y `table` del personal (ADR-002, ampliado por ADR-014; cómo se aplica cada operación, ADR-021). Detalle completo en [`sync-protocol.md`](sync-protocol.md): operaciones permitidas, formato del lote, autorización offline y conflictos.

| Método | Ruta | Actor / permiso | Qué hace | Reglas | Evento |
|---|---|---|---|---|---|
| GET | `/sync/bootstrap` | dispositivo POS (solo la credencial, antes del PIN) | `{ cursor, device: { id, numberPrefix }, sections }`, con cinco secciones: `store` (con `businessDayCutoff` y `authorizationMethods`), `menu` (`{ counter, table }`, cada uno igual a `GET /stores/:storeId/menu`), `tables`, `paymentMethods` y `staff` (`{ id, name, role, canPinLogin, nfcCardHash }`; el hash solo de encargados y admins, nunca el PIN). Pone `pending_sync_ops` en 0 | ADR-014, ADR-021 | — |
| GET | `/sync/pull?cursor=&pendingOps=` | dispositivo POS | `{ nextCursor, changed, sections }`: las **secciones** que cambiaron desde el cursor según `change_log`, completas (la tablet reemplaza cada una). También repite lo del último minuto, para no perder un commit tardío. Un cursor mayor que el último de la organización reenvía todo. `pendingOps` (0–10.000) va a `devices.pending_sync_ops`, junto con `last_sync_at`. Cada 60 s y al recibir `catalog.changed` | BR-CORE-004 | — |
| POST | `/sync/push` | dispositivo POS (credencial; cada operación trae `userId` + `sessionId`) | `{ operations: [{ opId, type, occurredAt, userId, sessionId, payload }] }`, máx. 100, en orden. Cada `type` ejecuta la misma función que su endpoint REST, con `occurredAt` como hora y el turno abierto en ese momento; solo se agregan `expectedUnitPrice` por ítem en `item.added` y `ticketId` en `items.sent`. Idempotente por `opId` y por id de entidad (no requiere `Idempotency-Key`). Responde por operación `accepted` / `accepted_flagged` (con `flags`) / `rejected` (con `code`). Una transacción por operación | BR-CORE-002/004, ADR-014 | los de cada operación (`kitchen_ticket.created`, `order.closed`…) |
| GET | `/stores/:storeId/review-queue` | encargado+ (§7) | **Implementado en 3.9c.** `?resolved=true|false&cursor=&limit=` → `{ data: [{ id, displayNumber, status, channel, total, businessDate, reviewReasons, createdAt, reviewedAt, reviewedBy, reviewNote }], nextCursor }`, de lo más viejo a lo más nuevo. Pedidos con `needs_review` y sus motivos (`stale_price`, `invalid_authorization`, `after_shift_close`, `table_occupied`, `archived_product`, `role_revoked`, `state_conflict`, `clock_skew`, `delivery_failed`) | ADR-014 | — |
| POST | `/orders/:id/resolve-review` | encargado+ (§7) | **Implementado en 3.9c.** `{ note }` (1–500, obligatoria): marca el pedido como revisado (quién, cuándo, nota); no cambia montos. Auditado (`order.review_resolved`). Ya revisado → responde igual. Sin marcas → `409 ORDER_NOT_FLAGGED`. Una marca nueva lo reabre | ADR-014, ADR-021 | — |

**Códigos del grupo** (en el lote, por operación, salvo el primero)

| Código | Status | Cuándo |
|---|---|---|
| `SYNC_BATCH_TOO_LARGE` | 400 | Más de 100 operaciones en el lote (rechaza el lote completo) |
| `SYNC_SESSION_INVALID` | — | La sesión no existía en ese dispositivo para ese usuario, o se creó después de `occurredAt` (una sesión revocada o vencida sí vale; quitarle el rol no rechaza: marca `role_revoked`) |
| `SYNC_UNKNOWN_ENTITY` | — | Producto, pedido, ítem o método de pago inexistente |
| `SYNC_STORE_MISMATCH` | — | La entidad es de otra sede |
| `SYNC_OPERATION_NOT_ALLOWED_OFFLINE` | — | Tipo de operación que requiere conexión |
| `SYNC_DEPENDENCY_REJECTED` | — | Una operación anterior del mismo pedido fue rechazada |

Además, una operación puede salir `rejected` con `VALIDATION_ERROR`, `CASH_SHIFT_NOT_OPEN` (no había turno abierto en `occurredAt`) o el código de negocio del service si la cuenta cambió en el servidor mientras tanto (ej. `INVALID_STATE_TRANSITION`). `payment.recorded` nunca se rechaza por el estado de la cuenta: entra con `state_conflict` (`sync-protocol.md` §6).

### `GET /api/v1/health`
Público, sin autenticación. Para monitoreo y el healthcheck del hosting. No expone versiones (van solo al log de arranque).

| Status | Cuerpo |
|---|---|
| 200 | `{ "status": "ok", "db": "up" }` |
| 503 | problem+json, `code: DATABASE_UNAVAILABLE` (la DB no respondió; timeout de conexión 5 s) |
