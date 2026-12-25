# Guía del front — Cronchy

Esta guía es para quien construye las pantallas de Cronchy contra esta API: tú, y Claude cuando trabaja en los repos del front. Explica **cómo van las vistas**: qué hace cada una, qué llama, qué estados muestra y qué errores atiende.

**El contrato no se repite aquí.** Los cuerpos y las respuestas exactas están en OpenAPI (Swagger en `http://localhost:3000/api/docs`) y en [`api.md`](../api.md). Si algo no está en OpenAPI, todavía no existe.

## Orden de lectura
1. Este archivo: arquitectura, conexión y **cómo se desarrolla una vista**, con un ejemplo completo.
2. La guía de tu app:
   - [`pos.md`](pos.md): la tablet POS (venta, caja, mesas, domicilios, inventario, offline);
   - [`kds.md`](kds.md): la pantalla de cocina (`/cocina`);
   - [`admin.md`](admin.md): el admin web (`/admin`);
   - [`storefront.md`](storefront.md): la web del cliente (cronchy-pedidos, rama `api`) y la mesa QR.
3. [`staging-y-corte.md`](staging-y-corte.md): R2, el ambiente de staging y el día del corte.
4. Referencias:
   - [`state-machines.md`](../state-machines.md): **qué botón mostrar en cada estado**;
   - [`business-rules.md`](../business-rules.md): el porqué de cada regla;
   - [`sync-protocol.md`](../sync-protocol.md): el offline.

## 1. Arquitectura (ADR-022)
```
                      Backend-cronchy (este repo): API única · PostgreSQL · jobs · SSE · R2
                                   ▲  HTTP + JSON (OpenAPI)          ▲
        ┌──────────────────────────┴───────────┐        ┌───────────┴──────────────────────────┐
        │ Fronted-cronchy (PERSONAL, Next.js)  │        │ cronchy-pedidos (CLIENTES, Next.js)  │
        │  POS      tablet `pos` + PIN         │        │  tienda, checkout, seguimiento       │
        │  /cocina  tablet `kds`, sin PIN      │        │  mesa QR, link del domiciliario      │
        │  /admin   email + contraseña, en PC  │        │  migra en una rama `api` (ADR-022)   │
        └──────────────────────────────────────┘        └──────────────────────────────────────┘
```
- **Tres repos, ni uno más:** este backend, Fronted-cronchy y cronchy-pedidos.
- **Fronted-cronchy tiene tres modos**, según cómo se entra. Comparten el cliente generado desde OpenAPI, el diseño (shadcn), el manejo de errores por `code` y la capa de mutaciones.
- **cronchy-pedidos** es pública, móvil y con SEO. Su `/admin` y su panel de pedidos no se migran: los reemplazan el `/admin` de Fronted-cronchy y el POS.
- **Regla de oro:** el front **nunca calcula** precios, impuestos, descuentos, cambio ni totales, y nunca decide permisos. Muestra lo que dice la API y manda **qué** se pidió, nunca **cuánto** vale.

## 2. Conectar un front
### Levantar la API
1. `npm run db:up`: Postgres 18 y SeaweedFS (archivos, como R2) en Docker.
2. `npm run db:reset`: migraciones y seeds, con el catálogo real, sedes y personal. **Borra los datos.**
3. En `.env`: `CORS_ORIGINS=http://localhost:3001` (el puerto de tu front, sin barra final) y `TABLE_APP_BASE_URL`.
4. `npm run dev` → `http://localhost:3000`, con Swagger en `/api/docs`.
5. Un admin: `npm run admin:create -- --name "…" --email …` (contraseña temporal).
6. Una tablet y un cajero: ver [`pos.md` §1](pos.md#1-vincular-la-tablet-y-entrar).

### El contrato y los docs
```bash
# desde Backend-cronchy
npm run openapi:export -- C:/dev/Fronted-cronchy/src/lib/api/openapi.json
npm run docs:export -- C:/dev/Fronted-cronchy/docs
# desde el front
pnpm api:types        # openapi-typescript → src/lib/api/schema.d.ts
```
`openapi-fetch` (`src/lib/api/client.ts`) usa esos tipos: una ruta o un campo que no existe es un **error de compilación**, no un bug en producción. Vuelve a exportar cada vez que cambie la API; un cambio que rompe el contrato se marca en el commit del backend.

### Autenticación por app
| App | Cómo entra | Qué manda |
|---|---|---|
| POS | La tablet canjea un código de vinculación (`POST /auth/devices/pair`) y guarda su **credencial**. La persona elige su nombre (`GET /stores/{storeId}/staff`) y pone su PIN (`POST /auth/pin-login`) | `Authorization: Device <credencial>` para staff, PIN y refresh; `Authorization: Bearer <access>` para lo demás |
| Cocina | Tablet `kds` vinculada, **sin PIN** | `Authorization: Device <credencial>` |
| Admin | `POST /auth/login` (email y contraseña). El refresh va en una cookie `httpOnly` | `Authorization: Bearer <access>` |
| Web y mesa | Sin login: rutas `/public/...`. El seguimiento lleva `?token=` | — |

- **El access dura 15 min.** El refresh rota en cada uso, y usar uno viejo cierra la sesión. Por eso hay **una sola promesa de refresh en vuelo** (`refreshSession` en `client.ts`).
- **Roles y sedes se consultan en cada petición:** quitar un rol tiene efecto inmediato. El front esconde botones por comodidad, pero quien decide es la API (`403`).

### Reglas que aplican a todo
- **Dinero:** pesos COP enteros (`number`). Se formatea solo al mostrar (`src/lib/money.ts`).
- **Fechas:** los instantes van en ISO 8601 UTC y se muestran en `America/Bogota`. `businessDate` (`YYYY-MM-DD`) es la **jornada** de la sede, que puede cruzar la medianoche: el filtro del día es por jornada, no por fecha.
- **`null` explícito:** un campo sin valor viene en `null`, nunca omitido.
- **Errores** (`application/problem+json`): **decide por `code`**, nunca por el texto. Algunos traen campos extra (`openOrders`, `missing`, `balance`…).
- **Ids propios:** el front genera los ids (UUIDv7, `newId()`) de cuentas, ítems, pagos y comandas, **una sola vez por operación**. Si reintentas, usa los mismos.
- **`Idempotency-Key`:** es obligatoria en todo POST que crea pedidos o mueve dinero. Debe ser **una por operación y la misma al reintentarla**. Lo resuelve la capa de mutaciones (`src/lib/mutations/command.ts`): `IdempotencyKeeper` y `runCommand`.
- **Listados:** paginan por cursor: `?cursor=&limit=` → `{ data, nextCursor }`. Con `nextCursor: null` no hay más páginas.
- **Autorización del encargado:** va en el cuerpo (`managerAuthorization`: TOTP, código de recuperación o tarjeta NFC) o en el header `Manager-Authorization` en un GET. El encargado logueado actúa directo. Ver [`api.md` §7](../api.md#7-autorización-sensible-br-auth-005-adr-010).

### Tiempo real (SSE)
- **El stream del personal y de la cocina:** `GET /stores/{storeId}/events`.
  - Usa un cliente SSE basado en `fetch`, porque `EventSource` no deja mandar `Authorization`.
  - Guarda el último `id:` y reconecta con `Last-Event-ID`.
  - Con `event: reset`, recarga todo.
- **Cada evento es mínimo** (`{ orderId, storeId, … }`): con él **invalidas la query** que corresponda, y el detalle se vuelve a pedir por REST.
- **Eventos útiles:**
  - pedidos: `order.submitted`, `order.accepted`, `order.cancelled`, `order.closed`, `order.totals_changed`;
  - cocina: `kitchen_ticket.created`, `.fired`, `.status_changed`;
  - mesas y solicitudes QR: `table.changed`, `order.item_request_*`;
  - domicilios: `delivery.*`; pagos: `payment.*`; caja: `cash_shift.*`;
  - catálogo: `catalog.changed`, `catalog.product_state_changed`;
  - inventario: `inventory.alert`, `inventory.count_submitted`;
  - sede: `store.online_orders_paused` y `device.revoked`.
- **El seguimiento público** usa `GET /public/orders/{id}/events?token=`. Aquí sí sirve `EventSource`, porque no lleva cabeceras.

### Trabajar sin backend (MSW)
`NEXT_PUBLIC_API_MOCKING=enabled` arranca MSW (`src/mocks/`): los handlers responden como la API, con los mismos `code` de error. Cada vista nueva suma su handler. Así se diseña una pantalla antes de tener datos reales, y los tests no dependen de la API.

## 3. Cómo se desarrolla una vista (7 pasos)
1. **El flujo.** Busca la entidad en [`state-machines.md`](../state-machines.md): sus estados y sus flechas son los botones de la pantalla. Una flecha es un `POST /<recurso>/{id}/<acción>`, nunca un `PATCH` de estado. Las reglas están en [`business-rules.md`](../business-rules.md).
2. **Los estados de la pantalla.** Antes de dibujar, lista los que va a tener: cargando, vacío, con datos, error por `code`, sin permiso (`403`), sin conexión, y los del dominio (cuenta abierta, cerrada, cancelada…).
3. **Los endpoints.** En Swagger, filtra por el tag de la vista. Anota qué lee (queries) y qué cambia (mutaciones), y qué errores pueden volver.
4. **El estado:**
   - **del servidor:** TanStack Query, con claves por recurso (`keys` en `src/features/pos/api.ts`: `["order", id]`, `["shift", "current"]`…). Un evento SSE invalida la clave;
   - **local** (la cuenta activa, lo que se está escribiendo, un diálogo abierto): zustand (`ui-store`).
   - **Nunca** copies datos del servidor a zustand: se desincronizan.
5. **Los componentes:** shadcn (`src/components/ui`) y los de la app (`src/components/pos`). La lógica pura (agrupar, ordenar, formatear) va en un `service.ts` con su test, fuera del componente.
6. **El mock:** el handler de MSW para cada endpoint nuevo, con el caso feliz y los errores que la pantalla atiende.
7. **Los tests:**
   - Vitest y Testing Library para la lógica y el componente (contra MSW);
   - Playwright para el flujo completo cuando la vista cierra un recorrido (vender y cobrar, arquear).

### Ejemplo completo: «agregar un producto a la cuenta»
**1–2. Flujo y estados.** Una cuenta `open` acepta ítems `pending` (borrador). Si no hay cuenta activa, la primera línea la crea. Estados que importan:
- la línea entra **incompleta** (toma rápida: le falta la salsa) y trae `missing`;
- la sede **no tiene turno** → `409 CASH_SHIFT_NOT_OPEN`, y la pantalla ofrece abrirlo;
- es un **acompañante** sin otra compra en la cuenta → `409 PRODUCT_NOT_SOLD_ALONE`.

**3. Endpoints:**
- `POST /stores/{storeId}/orders` (crea con los primeros ítems);
- `POST /orders/{id}/items`;
- los dos con `Idempotency-Key` obligatoria.

**4. La mutación** pasa por la capa de comandos, así un reintento por red usa la misma clave y los mismos ids:
```ts
// src/features/pos/api.ts (resumido de lo que ya existe)
export function useAddItems() {
  const updated = useOrderUpdated();
  return useCommand(
    async (vars: { orderId: string | null; newOrderId?: string; items: NewOrderItem[] }, ctx) =>
      vars.orderId
        ? unwrap(api.POST("/api/v1/orders/{id}/items", {
            params: { path: { id: vars.orderId }, header: idem(ctx) },
            body: { items: vars.items.map(toItemBody) },
          }))
        : unwrap(api.POST("/api/v1/stores/{storeId}/orders", {
            params: { path: { storeId: storeId() }, header: idem(ctx) },
            body: { id: vars.newOrderId, channel: "counter", items: vars.items.map(toItemBody) },
          })),
    { onSuccess: (order) => updated(order) }, // deja la cuenta nueva en ["order", id]
  );
}

// Los ids se generan UNA vez, al armar las variables: el reintento manda los mismos.
const vars = addItemsVars(activeOrderId, [{ productId, quantity: 1, selections }]);
addItems.mutate(vars);
```

**El error por `code`, en la vista:**
```tsx
const addItems = useAddItems();
const error = addItems.error instanceof ApiError ? addItems.error.code : null;

{error === "CASH_SHIFT_NOT_OPEN" && <OpenShiftPanel />}
{error === "PRODUCT_NOT_SOLD_ALONE" && <Notice>Se vende junto con otra compra de la cuenta.</Notice>}
{order.items.some((i) => i.missing.length > 0) && <Notice>Completa las opciones antes de enviar.</Notice>}
```

**6. El mock** (`src/mocks/handlers.ts`):
```ts
http.post(`${API}/api/v1/orders/:id/items`, async ({ request, params }) => {
  if (!shiftOpen) return problem(409, "CASH_SHIFT_NOT_OPEN");
  const { items } = await request.json();
  return HttpResponse.json(addToOrder(params.id as string, items), { status: 201 });
});
```

**7. El test** (Vitest + Testing Library contra MSW):
```ts
it("sin turno, agregar ofrece abrirlo", async () => {
  mocks.shiftOpen = false;
  render(<SalePage />);
  await user.click(await screen.findByRole("button", { name: /churro clásico/i }));
  expect(await screen.findByText(/abrir el turno/i)).toBeVisible();
});
```

**Lo que se repite en cualquier vista:**
- queries con claves por recurso que se invalidan con SSE;
- mutaciones por `useCommand` (ids y clave estables);
- errores por `code` con una salida clara para cada uno;
- el handler de MSW;
- un test por estado importante.
