# Admin — `/admin` en Fronted-cronchy

El admin web, en el PC: configuración, catálogo, personal, compras, inventario y reportes. Es un **modo** de Fronted-cronchy: comparte el cliente de la API, el diseño y el manejo de errores con el POS. Las convenciones están en el [README](README.md).

- **Quién:**
  - el **admin** (toda la organización);
  - el **encargado** ve parte: los reportes de su sede, el catálogo básico (categorías, orden, disponibilidad), las mesas, los insumos y los conteos. Cada endpoint dice su permiso en Swagger.
- **Pantallas grandes:** tablas, filtros y CSV. Lo que el admin hace en el día a día en el local (agotar, pausar la web) también está en el POS.

## 1. Entrar
- **Login:** `POST /auth/login` (email y contraseña). El refresh va en una cookie `httpOnly`; el access, en memoria (Bearer).
- **Contraseña temporal:** con `mustChangePassword`, la única pantalla es «cambiar contraseña» (`POST /auth/me/password`): lo demás responde `403 AUTH_PASSWORD_CHANGE_REQUIRED`.
- **Quién soy:** `GET /auth/me`. **Salir:** `POST /auth/logout`.
- **TOTP propio** (para autorizar): `POST /auth/me/totp` → el QR para Authy → `POST /auth/me/totp/confirm`, que entrega los 10 códigos de recuperación.
- **Errores:** `AUTH_INVALID_CREDENTIALS` (genérico a propósito) y `AUTH_LOCKED`.

## 2. Organización y sedes
- **Organización:** `GET`/`PATCH /organization`, con el grupo de Telegram de stock (`stockTelegramChatId`) y el WhatsApp de compras.
- **Sedes:**
  - `GET /stores` y `POST /stores`;
  - `GET`/`PATCH /stores/{storeId}`: datos, Telegram de la sede, tiempos, impresión de programados y la base de caja;
  - **horario:** `PUT /stores/{storeId}/hours`;
  - **cierres y horarios especiales:** `GET`/`POST /stores/{storeId}/closures` y `DELETE /store-closures/{id}`;
  - **pausa de la web y tiempo estimado:** `POST …/online-orders/pause` y `/resume`, y `PUT …/estimated-time`.
- **Métodos de pago:** `GET`/`POST /stores/{storeId}/payment-methods` y `PATCH /store-payment-methods/{id}`.
  - Los datos de cobro quedan auditados.
  - El QR: `POST /uploads/payment-method-qr` (URL firmada) → `PUT` del archivo a esa URL → `PUT /store-payment-methods/{id}/qr-image`.

## 3. Personal y tablets
- **Personal:** `GET /users` (paginado), `POST /users`, `GET`/`PATCH /users/{id}`.
  - Solo los admins tienen email; el resto entra con PIN.
- **Rol por sede:** `PUT`/`DELETE /users/{id}/store-roles/{storeId}` (`cashier`, `manager` o `plant`, más el permiso «acceso a planta» del cajero).
- **PIN:** `POST /users/{id}/pin`. **Reset de otro admin:** `POST /users/{id}/password-reset`.
- **Autorizar:**
  - tarjeta NFC (encargado o admin): `POST`/`DELETE /users/{id}/nfc-card`, leyendo la tarjeta con una tablet con NFC;
  - resetear el TOTP (cambió de celular): `DELETE /users/{id}/totp`.
- **Tablets:**
  - `GET /stores/{storeId}/devices` y `POST /stores/{storeId}/devices` (`pos` con `numberPrefix` `T1`, o `kds`). El código de vinculación se muestra **una sola vez**;
  - `PATCH /devices/{id}`, `POST /devices/{id}/pairing-code` (reinstalar) y `POST /devices/{id}/revoke`.

## 4. Catálogo
- **Categorías y subcategorías:**
  - `GET`/`POST /categories`, `PATCH /categories/{id}`, `PUT /categories/order`;
  - `POST /categories/{id}/subcategories`, `PATCH /product-subcategories/{id}`, `PUT /categories/{id}/subcategories/order`;
  - el banner de la categoría: `PUT /categories/{id}/banner`.
- **Productos:**
  - `GET`/`POST /products`, `GET`/`PATCH /products/{id}`;
  - `POST /products/{id}/archive` y `/unarchive`; `DELETE /products/{id}`, solo si nunca se vendió;
  - mover de categoría: `PUT /products/{id}/classification`;
  - el orden: `PUT /categories/{id}/products/order`.
- **Precios sede × canal:** `PUT /products/{id}/prices`. Es la matriz completa: mostrador, mesa, domicilio y recoger por sede. Un producto se vende en una sede si tiene precio habilitado ahí.
- **Fotos:** `POST /uploads/product-images` (URL firmada) → `PUT` del archivo → `PUT /products/{id}/images`, con la lista en orden y el punto de foco.
- **Modificadores:**
  - grupos: `GET`/`POST /modifier-groups` y `PATCH /modifier-groups/{id}`;
  - opciones: `POST …/options`, `PATCH /modifier-options/{id}` (los cambios de precio quedan auditados) y `PUT …/options/order`;
  - archivar o desarchivar grupos y opciones;
  - **la ficha del producto por secciones:** `PUT /products/{id}/modifiers`, con el rol explícito de cada grupo: `included`, `variant` o `additional` (ADR-015).
- **Combos:** `PUT /products/{id}/combo-components`.
- **Disponibilidad por sede** (agotado u oculto): `PUT /stores/{storeId}/products/{productId}/state`, y por opción.
- **Tiempo real:** el catálogo emite `catalog.changed` y los POS refrescan solos.

## 5. Mesas, cupones, anuncios y domicilios
- **Mesas y tags QR/NFC:** §6 de [`pos.md`](pos.md). Desactivar un tag dañado: `POST /table-tags/{id}/deactivate`.
- **Cupones:** `GET`/`POST /coupons`, `GET`/`PATCH /coupons/{id}`. Son de porcentaje, monto fijo o producto gratis, con alcance, mínimo y vigencia.
- **Anuncios de la carta:** `GET`/`POST /banners` (imagen por `POST /uploads/banner-images`), `PATCH`/`DELETE /banners/{id}` y `POST /banners/{id}/publish` y `/unpublish`.
- **Domicilios:**
  - barrios: `GET`/`POST /neighborhoods` y `PATCH /neighborhoods/{id}`, con alias y punto;
  - zonas por sede: `GET`/`POST /stores/{storeId}/delivery-zones` y `PATCH /delivery-zones/{id}` (tarifa y color);
  - barrios de una zona: `PUT /delivery-zones/{id}/neighborhoods`;
  - contactos de domiciliarios: `GET`/`POST /delivery-contacts` y `PATCH /delivery-contacts/{id}`;
  - el contacto predeterminado de la sede: `PUT /stores/{storeId}/default-delivery-contact`.

## 6. Compras, gastos e inventario
- **Gastos:**
  - categorías: `GET`/`POST /expense-categories`, `PATCH`;
  - subcategorías: `POST /expense-categories/{id}/subcategories` y `PATCH /expense-subcategories/{id}`.
- **Insumos y compras:**
  - insumos: `GET`/`POST /supplies` y `PATCH /supplies/{id}`;
  - presentaciones («Bolsa 1 L» = 1000 ml): `GET`/`POST /supplies/{id}/presentations` y `PATCH /supply-presentations/{id}`;
  - proveedores: `GET`/`POST /suppliers` y `PATCH /suppliers/{id}`;
  - alias por proveedor: `GET`/`POST /suppliers/{id}/items` y `PATCH /supplier-items/{id}`.
- **Gastos externos** (pagados fuera de la caja, por ejemplo la factura de un proveedor):
  - `GET`/`POST /stores/{storeId}/external-expenses`;
  - la vista previa del reparto: `POST /stores/{storeId}/expense-allocations`;
  - anular: `POST /external-expenses/{id}/void`.
- **Recetas** (qué descuenta cada venta):
  - del producto: `GET`/`PUT`/`DELETE /products/{id}/recipe`;
  - de la opción: `…/modifier-options/{id}/recipe`;
  - lo que falta: `GET /inventory/recipes/missing`.
  - **Una receta vacía** = «no consume»; **sin receta** = «sin configurar».
- **Planta:**
  - preparaciones: `GET`/`POST /preparations` y `PATCH /preparations/{id}`;
  - fórmulas (confidenciales): `GET`/`PUT`/`DELETE /preparations/{id}/formula`.
- **Ubicaciones:**
  - `GET`/`POST /inventory-locations` (la planta, y una por tienda) y `PATCH`;
  - **el arranque** es el primer conteo, con el costo de cada línea: `POST …/stock-counts`, que aprueba el encargado o el admin;
  - mínimos y conteo diario: `PATCH …/item-settings`;
  - kárdex: `GET …/movements`.
- El resto del inventario del día a día (conteos, mermas, traslados, producción) está en [`pos.md` §8](pos.md#8-inventario-tienda-y-planta).

## 7. Reportes
Todos aceptan `from`, `to` (jornadas, máximo 366 días), `storeId` (obligatorio para el encargado; sin él, el admin consolida) y `format=csv`.
- **Resumen:** `GET /reports/summary` (ventas, recaudo por método, gastos y resultado).
- **Ventas:** `GET /reports/sales`, con `groupBy` por canal, categoría, subcategoría o producto, y el ranking.
- **Pedidos:** `GET /reports/orders`.
- **Gastos:** `GET /reports/expenses`, por categoría, subcategoría, insumo o proveedor.
- **Mermas:** `GET /reports/waste`.
- **Control** (solo admin): `GET /reports/control`. Son las acciones sensibles con quién las hizo y quién las autorizó, filtrables por `type`: anulaciones, cancelaciones, descuentos, devoluciones, diferencias de cierre y **`late_payment`** (pagos offline que llegaron con el turno cerrado).
- **Inventario:**
  - `GET /reports/inventory/stock` (saldo valorizado, actual o a una fecha);
  - `…/movements` (kárdex en CSV);
  - `…/count-differences`;
  - `…/losses`;
  - márgenes (solo admin): `…/product-costs` (teórico) y `…/margins` (real).

## 8. Qué reemplaza al `/admin` de cronchy-pedidos
| Pantalla vieja (cronchy-pedidos) | En el admin nuevo |
|---|---|
| Catálogo y productos | §4: categorías, productos, precios por sede y canal, fotos y combos |
| Opciones | §4: modificadores por secciones (ADR-015) |
| Cupones | §5: cupones |
| Zonas | §5: barrios y zonas (por barrio, ya no por polígono, ADR-013) |
| Ajustes: banners, barrios, excepciones, horario semanal | §5 anuncios y barrios; §2 cierres y horario |
| Pedidos | **No va al admin:** los pedidos se manejan en el POS ([`pos.md` §5](pos.md#5-pedidos-remotos-web-y-qr)) |

**Lo nuevo,** que el admin viejo no tenía: sedes, personal y roles, tablets, métodos de pago con QR, mesas, compras e inventario, y los reportes.
