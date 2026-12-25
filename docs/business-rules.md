# Business Rules — Cronchy Backend Core

**Estado:** v0.8 — v0.8 (2026-12-22): offline precisado (BR-CORE-004, BR-INV-002, ADR-021): precio que cobró la tablet, turno de la hora de la venta, autorización que marca sin rechazar, conflictos y reloj de la tablet. v0.7 (2026-12-15): inventario v1 definido: artículos con saldo (insumos y preparaciones) y recetas con condición de servicio, planta con producción y porcionado, traslados, costo por promedio ponderado, conteos, mínimos con alertas y arranque por ubicación (BR-INV-001..022, ADR-020). v0.6 (2026-12-01): pedidos de Rappi sin cocina (se cargan al final del día), compensación de Rappi por cancelación después de salir de la tienda, devoluciones «Rappi por cobrar» y descuento manual permitido (BR-ORDER-016, ADR-017 act.). v0.5 (2026-11-17): pedidos de Rappi cargados a mano en el POS, con precio de mostrador y pago «Rappi por cobrar» que no entra a la caja del día (BR-ORDER-016, ADR-017). v0.4 (2026-11-02): productos para llevar dentro de una orden (BR-ORDER-015). v0.3 (2026-10-26): tres tipos de cupón (porcentaje, monto fijo y producto gratis), mínimo de compra y prorrateo por alcance (BR-PROMO-003/005, BR-REPORT-001). v0.2: consolidado tras la sesión de definición del 2026-10-13
**Propósito:** definir las reglas de negocio que el backend debe hacer cumplir para las operaciones de Cronchy.
**Alcance:** ventas, catálogo y precios, modificadores, mesas QR/NFC, domicilios y recoger, pagos y caja, promociones, inventario y producción, fidelización, permisos, impuestos y privacidad.

> Este documento describe el comportamiento esperado del negocio. No define el esquema de PostgreSQL ni los endpoints. Los estados y transiciones viven en [`state-machines.md`](state-machines.md). Las decisiones pendientes están identificadas explícitamente y no deben implementarse como si estuvieran aprobadas.

## Convenciones

- **Confirmada:** decisión expresada por Cronchy.
- **Heredada:** regla que ya funciona en producción en `cronchy-pedidos` y que el backend debe conservar para lograr paridad. Fuente: `C:\dev\cronchy-pedidos\CLAUDE.md` (se cita el número de regla).
- **Propuesta:** regla recomendada; requiere validación cuando se indica.
- **Pendiente:** decisión que debe tomar el negocio antes de implementar esa parte.
- **Post-MVP:** confirmada como objetivo, pero fuera del alcance de la primera versión.
- El backend es la autoridad para validar permisos, precios, totales, pagos, estados e inventario. Los clientes envían **qué** eligieron, nunca **cuánto** cuesta.
- Toda operación que cambie dinero, pedidos, caja o inventario es trazable y no pierde historial.
- Importes en pesos colombianos (COP), enteros, sin decimales.

## 0. Alcance del MVP

### BR-SCOPE-001 — Qué entra en la primera versión
**Estado:** Confirmada.

El MVP incluye: **POS de mostrador**, **pedidos en mesa por QR/NFC**, **domicilio y recoger por web**, **caja** y **cocina** (comandas impresas y KDS opcional), y los **reportes de ventas y gastos por categoría, subcategoría y producto/insumo** (BR-REPORT-001..003).

El MVP de domicilio debe tener **paridad total** con `cronchy-pedidos` antes del corte: pedidos para recoger, pedidos programados por franja, cupones, upsells, cierres por fecha, mapeo de barrios, banners, link de confirmación de entrega, export XLSX y alerta por Telegram.

Después del MVP, en este orden: inventario v1 → reportes completos → fidelización → promociones avanzadas → facturación electrónica DIAN → Rappi/DiDi.

---

## 1. Ventas y pedidos

### BR-ORDER-001 — Apertura de una venta
**Estado:** Confirmada.

Una venta de mostrador comienza cuando un empleado autorizado abre un pedido y agrega productos. El destino del pedido tiene tres conceptos independientes:
- **Mesa o ubicación preconfigurada** (Mesa 1, Mesa 2, Barra), elegida con un toque. Elegir una mesa **es** la cuenta de esa mesa: un pedido QR posterior en esa mesa se suma a ella (BR-ORDER-005).
- **Referencia libre** («Chico Gorra», «Chica azul») cuando no hay mesa.
- **Localizador o buscapersonas** (futuro): se agregará como dato propio cuando exista el sistema.

Un pedido puede tener mesa, referencia, ambas o ninguna.

Los pedidos de mostrador nacen **abiertos** (`open`). Los que llegan por QR/NFC o web nacen **pendientes de aceptación** (BR-ORDER-013).

### BR-ORDER-002 — La venta puede cobrarse antes o después de preparar
**Estado:** Confirmada.

Se admiten ambos flujos: pagar al inicio y luego preparar, o preparar y pagar al final. El estado del pedido, el de cocina y el de pago son **ejes independientes** (ver `state-machines.md`): enviar a cocina no exige pago y pagar no exige haber preparado.

Un pedido se **cierra** (`closed`) cuando está completamente pagado y su servicio terminó (entregado, servido o recogido). En mostrador y mesa lo cierra el personal (en mostrador, el POS al cobrar), siempre que no queden ítems sin enviar ni solicitudes QR pendientes; la preparación en cocina no impide el cierre. Una cuenta **sin nada vivo** (vacía o con todo anulado) no se cierra: no fue una venta, se **cancela** (BR-ORDER-008); una en $0 con algo vivo (producto regalado) sí se cierra. Domicilio y recoger los cierra el sistema. (Actualizada 2026-11-10.)

### BR-ORDER-003 — Envío de comanda a cocina
**Estado:** Confirmada.

Un empleado autorizado envía ítems a cocina. El backend genera una **comanda** con solo esos ítems. La comanda y el recibo son documentos distintos y se imprimen por separado.

- La **comanda** no lleva precios ni dirección; el **recibo** lleva precios y, en domicilio, la dirección de entrega (Heredada, regla 22).
- En mostrador y mesa, la comanda separa los ítems en dos bloques: **EN MESA** arriba y **PARA LLEVAR** abajo (BR-ORDER-015).
- El backend entrega comanda y recibo como **datos estructurados (JSON)**; el formateo ESC/POS y la impresión los hace el dispositivo (ver ADR-002 y CLAUDE.md).
- Reimprimir no muta nada ni tiene candado.
- Cada envío incluye **todo lo no enviado**; el personal ve qué se envió en cada comanda y qué falta por enviar. Si una línea tiene opciones obligatorias sin completar (BR-MOD-002), **no sale ninguna** hasta completarla. (Actualizada 2026-11-06.)
- Un **acompañante** es una línea propia que nombra el producto del que salió. (Actualizada 2026-12-04: los acompañantes ya no se agregan después de aceptar, BR-MOD-006.)
- En un pedido **programado**, la comanda espera a su hora de preparar (BR-KDS-002).
- A qué impresora va cada documento lo **configura el dispositivo**: con una impresora se imprimen ambos en ella; con impresora de cocina y de mostrador, comandas a una y recibos a otra. (Actualizada 2026-10-19.)

### BR-ORDER-004 — Cambios en una cuenta abierta
**Estado:** Confirmada.

Mientras la cuenta esté abierta, el personal puede agregar, quitar o cambiar ítems.

- **Antes de enviar a cocina:** el cajero puede quitar o modificar libremente, y un ítem puede estar con sus opciones obligatorias incompletas (toma rápida, BR-MOD-002); enviar a cocina o cobrar exige completarlas. Un borrador quitado se **borra** (nunca salió a cocina ni se cobró: no hay nada que anular); lo enviado siempre se **anula** con registro. (Aclarada 2026-11-13.)
- **Después de enviar:** modificar un ítem equivale a **anularlo y agregar uno nuevo**. Anular un ítem enviado requiere **autorización de encargado** (BR-AUTH-005) y motivo obligatorio. Se genera una **comanda de anulación** («ANULAR 1× Cronchy Amigos»).
- Una nueva comanda contiene solo lo que no se había enviado. Se conserva el historial de qué se envió y cuándo.
- Se puede anular **parte** de la cantidad de un ítem enviado (1 de 3); la línea se divide y solo lo anulado aparece en la comanda de anulación.
- **Acompañantes** colgados (solo existen en pedidos web y QR: en el POS el mesero agrega cada producto suelto, también un acompañante en línea aparte, BR-MOD-009). Anular **completa** una línea principal anula también sus acompañantes enviados, en la misma comanda de anulación, y quita los que siguen en borrador: así no queda suelto algo que tal vez no se vende solo (BR-MOD-009). Anular una **parte** no los toca (llevan su propia cantidad, BR-MOD-006), y un acompañante se puede anular solo. (Actualizada 2026-11-09.)
- Ningún cambio de ítems o descuentos puede dejar el total por debajo de lo ya pagado: primero se registra la devolución. (Actualizada 2026-10-19.)
- No se anulan **unidades ya pagadas por ítems** (BR-ORDER-006): primero se devuelven. Al anular una parte, lo pagado se queda en la fila que conserva las unidades vivas. (Actualizada 2026-10-29.)

### BR-ORDER-005 — Nueva cuenta en una mesa
**Estado:** Confirmada.

Una mesa tiene **como máximo una cuenta abierta**. Después de cerrar una cuenta se puede abrir otra, independiente; nunca se reabre la anterior.

Una cuenta que sigue abierta desde una **jornada anterior** (olvidada al cerrar caja) se marca en la vista del salón y en el listado de pedidos, y se avisa al abrir el turno siguiente para cerrarla primero. (Actualizada 2026-10-20.)

### BR-ORDER-006 — Pagos parciales
**Estado:** Confirmada.

Un pedido admite varios pagos parciales, **por monto** o **por ítems** (dividir la cuenta, como en Toteat). El sistema mantiene total vigente, suma de pagos **aceptados** y saldo pendiente. Un pago por transferencia no verificado **no cuenta** para el saldo. (Actualizada 2026-10-29: antes solo por monto.)

- **Por ítems:** el cajero marca qué unidades de qué líneas paga esa persona (1 de 3 frappés) y el **servidor calcula el monto**. Ejemplo: mesa con frappé de mango, frappé de café y un mega (45.000); alguien paga el mega (17.000) → pendiente 28.000; otro paga un frappé (14.000) → pendiente 14.000.
- **Valor de una unidad:** la venta neta de la línea (`line_total − discount_amount`, con el cupón ya repartido) en partes enteras de `floor(neto / cantidad)`; la última unidad pendiente se lleva el residuo, así la línea siempre cuadra exacto (10.000 en 3 → 3.333 + 3.333 + 3.334).
- Solo se pagan líneas `pending` o `sent` con valor mayor a 0. Lo pendiente de una línea es su neto menos lo asignado por pagos vivos (`pending_verification` o `verified`) más lo devuelto por ítems: un pago en verificación **reserva** sus ítems para que nadie más los pague; uno `invalid` los libera.
- **Se mezclan** con los pagos por monto: un pago por monto no se ata a ningún ítem. Un pago por ítems debe caber en el pendiente de cada línea **y** en el saldo de la cuenta (que pagos por monto pudieron cubrir antes).
- Un pago por ítems se devuelve **por ítems** (sus unidades vuelven a quedar pendientes) o completo; uno por monto, por monto.
- **Mesa QR:** el cliente que paga con comprobante lo hace por monto; elegir ítems desde la mesa es post-MVP.
- **Sin comensales** (decidido 2026-11-03): no se asigna cada ítem a una persona al tomar la orden (como las personas 1–4 de Toteat); basta con marcar las unidades al pagar.
- **La línea pagada no desaparece** de la cuenta (la comanda, el recibo y los reportes la necesitan): queda con su pendiente en 0 y el saldo baja. (Decidido 2026-11-16, junto con lo siguiente.)
- **Descuentos:** con pagos por ítems en la cuenta no se **aplica** un cupón ni un descuento manual (`409 ORDER_HAS_ITEM_PAYMENTS`): bajaría el valor de líneas ya pagadas. Se descuenta antes de dividir la cuenta; retirar un descuento sí se puede (solo sube lo pendiente).
- **Acompañantes:** no se arrastran: cada línea se marca aparte (el POS puede preseleccionarlos).
- **Borradores:** se pueden cobrar por ítems; ya pagados, quedan **congelados**: no se editan, ni se quitan ni se anulan esas unidades (`409 ORDER_ITEM_PAID`) hasta registrar la devolución.

- **Efectivo:** se registra el importe recibido y el cambio entregado; lo aplicado a la cuenta nunca supera el saldo.
- **Transferencia:** no se acepta un monto mayor al saldo, salvo como **propina explícita** (BR-PAY-007).

### BR-ORDER-007 — Cálculo y registro del cambio
**Estado:** Confirmada.

En efectivo, el cajero **puede** introducir el importe recibido y el sistema calcula el cambio. Ejemplo: cuenta $54.000, recibido $100.000, cambio $46.000. El pago aplicado y el cambio entregado quedan registrados por separado. Es **opcional** (decidido 2026-11-16): cuando el cambio es obvio (paga $50.000 una cuenta de $35.000) el cajero cobra sin escribirlo y el pago queda sin recibido ni cambio.

En pedidos web en efectivo, el cliente puede indicar **con cuánto paga** (`paga_con`) para que el domiciliario lleve el cambio (Heredada, regla 18).

### BR-ORDER-008 — Cancelación de una venta
**Estado:** Confirmada.

El cajero no puede cancelar una venta abierta por su cuenta: requiere autorización de encargado o administrador (código o tarjeta NFC que identifica a la persona) y **motivo obligatorio**.

- Una cancelación **no restaura inventario** de lo ya enviado a cocina (queda como merma, BR-INV-008), salvo los ítems que el encargado marca como **no preparados** mientras su comanda sigue en `sent` (inventario v1, decidido 2026-11-17).
- Los pagos ya aceptados se revierten con una **devolución** registrada (BR-CASH-007), nunca borrando el pago. Desde 3.4d-2 (decidido 2026-11-17) una cuenta con pagos verificados **se cancela** (con autorización) y cancelar **no** crea las devoluciones solas: la cuenta queda como **devolución pendiente** (`refunds-due`) y la devolución se registra cuando de verdad se entrega la plata, para que el sistema coincida con el cajón. Un pago **por verificar** se resuelve antes (verificarlo o invalidarlo): así nunca se pierde una transferencia que sí llegó. (Actualizada 2026-11-17.)
- Se genera comanda de anulación de lo pendiente en cocina (lo enviado y no entregado), con el motivo. Los ítems quedan como estaban (`sent`): la cancelación es de la cuenta, y los reportes ya excluyen las cuentas canceladas (BR-REPORT).
- Rechazar un pedido en `pending_acceptance` no es una cancelación: ver BR-ORDER-013.
- **Excepción:** una cuenta que nunca envió nada a cocina y no tiene pagos (abierta por error) la cancela el cajero sin autorización, con motivo. "Nunca envió nada" = ninguna comanda normal, aunque después se anulara todo. (Actualizada 2026-11-09.)

### BR-ORDER-009 — Recibo del cliente
**Estado:** Confirmada.

El recibo muestra productos y cantidades, precio unitario, subtotal por línea, descuento, domicilio (si aplica) y total. El desglose es el mismo en papel, en WhatsApp y en pantalla (Heredada, regla 22). Un recibo operativo **no** es factura electrónica.

Se puede sacar en cualquier estado. Con la cuenta aún abierta o sin aceptar es una **precuenta**: lleva lo pendiente y lo enviado, para que cuadre con el total de la cuenta, y nunca lo anulado. (Actualizada 2026-11-06.)

### BR-ORDER-010 — Datos históricos de una venta
**Estado:** Confirmada.

El pedido conserva una **instantánea** de productos, opciones, precios unitarios, descuentos, impuestos, zona y costo de domicilio. Los cambios posteriores del catálogo no alteran ventas históricas. El precio de cada opción en la instantánea es **unitario** (Heredada, regla 2).

### BR-ORDER-011 — Número visible del pedido
**Estado:** Confirmada.

Cada pedido tiene un **número corto por sede y jornada** (`#001`, reinicia por `business_date`) para cocina y para llamar al cliente. Los pedidos creados offline usan el prefijo del dispositivo (`T1-014`) para no colisionar. La numeración fiscal DIAN es independiente (post-MVP).

### BR-ORDER-012 — Canales
**Estado:** Confirmada.

Canales del MVP: `counter` (mostrador), `table` (mesa QR/NFC o tomada por personal), `delivery` (domicilio web), `pickup` (recoger, web) y `rappi` (pedido de Rappi cargado a mano en el POS, BR-ORDER-016; actualizada 2026-11-17). `didi` queda reservado para después.

### BR-ORDER-016 — Pedidos de Rappi
**Estado:** Confirmada (2026-11-17; actualizada 2026-12-01). ADR-017.

Mientras no haya integración, el cajero carga en el POS, **al final del día**, los pedidos que llegaron por la app de Rappi, para que cuenten en los reportes. Ya se prepararon viendo la app de Rappi: **no pasan por cocina** (2026-12-01).

- **Cuenta `rappi`:** la abre el cajero con turno abierto (BR-CASH-001), sin mesa ni cliente, con el **código del pedido de Rappi** opcional (hasta 40 caracteres, no único, editable mientras está abierta; lo ve el recibo, para cruzarlo con Rappi).
- **Sin cocina (2026-12-01):** enviarla a cocina se rechaza; al **cerrarla o cancelarla**, sus ítems quedan enviados (consumidos) sin comanda ni impresión, porque el pedido ya salió del inventario aunque Rappi lo cancele. Una línea con opciones obligatorias sin elegir se completa antes, para que la receta sea exacta. Con la integración, los pedidos entrarán en vivo y pasarán por cocina.
- **Precio:** el de **mostrador** de la sede. La carta de Rappi está inflada para cubrir su comisión, pero Rappi consigna el precio del POS: ese es el que se registra. Un producto se vende por Rappi si se vende en mostrador.
- **Cobro:** con el método **Rappi** (tipo `aggregator`, BR-PAY-002), que nace verificado. Una cuenta `rappi` solo se cobra con un método de ese tipo, y ese método solo se usa en cuentas `rappi`. Sin propina ni recibido.
- **No es plata del día:** Rappi consigna semanal, así que estos pagos **no suman** al efectivo esperado, al cuadre del turno (BR-CASH-002) ni al recaudo (BR-REPORT-004). Quedan como **Rappi por cobrar**.
- **Sí es venta:** cuenta en su jornada, así el mes suma todo, y los reportes filtran por el canal Rappi en cualquier rango (BR-REPORT-001/004).
- **Descuentos (2026-12-01):** sin cupón; el descuento manual sí, con su autorización de siempre.
- **Devoluciones:** la devolución de un pago Rappi es también «Rappi por cobrar»: no saca plata de la caja y baja lo por cobrar. Un pago Rappi no se reclasifica a otro método.
- **Cancelación (2026-12-01):** exige siempre el código del encargado y que la cuenta no tenga pagos netos (si ya se registró el cobro, primero se devuelve). El cajero indica si el pedido **ya había salido de la tienda**:
  - **Sí:** Rappi devuelve un porcentaje del total (configurable por organización, 30% por defecto). El servidor lo registra como un pago «Rappi por cobrar» de compensación, redondeado al peso. La cuenta queda cancelada: no es venta, pero la compensación suma en «Rappi por cobrar» como línea propia (BR-REPORT-004).
  - **No:** cancelación normal; no queda nada por cobrar.
  - Una cuenta Rappi cancelada no aparece en las devoluciones pendientes.
  - Una cuenta Rappi **cerrada no se cancela** (cerrada es final): un pedido que Rappi canceló se carga directamente como cancelado.
  - Si el cajero marcó por error que salió, se corrige devolviendo la compensación (con el código del encargado). Marcar por error que no salió no se corrige en el MVP.
  - La compensación la registra el servidor con el método Rappi habilitado de la sede y el turno abierto.
- **Sin liquidación en el MVP:** no se registran la consignación semanal ni la comisión.

### BR-ORDER-013 — Aceptación de pedidos remotos
**Estado:** Confirmada.

Los pedidos por QR/NFC y web llegan al POS en **`pending_acceptance`**. Un empleado los **acepta** o los **rechaza**:

- Aceptar registra quién, cuándo y la sede, y deja el pedido abierto **y enviado a cocina en el mismo acto** (Heredada, regla 19: aceptar significa que se va a preparar). Un pedido **programado** también se envía al aceptar, pero su comanda **queda en espera** hasta su hora de preparar (BR-KDS-002). (Actualizada 2026-12-04.)
- Aceptar exige un **turno de caja abierto**.
- Al aceptar, el backend arma el **aviso al cliente** (link `wa.me` que abre un empleado): de «ya», «lo estamos preparando»; programado, «lo empezamos a preparar N minutos antes de la hora que elegiste». En recoger, el POS tiene además el aviso «tu pedido está listo». Sin avisos si el cliente no los aceptó (BR-PRIVACY-002). (Añadido 2026-12-04.)
- Un pedido pagado por transferencia **no puede aceptarse** hasta verificar el pago (BR-PAY-004).
- **Se busca no rechazar:** si falta un producto u opción, el empleado contacta al cliente, acuerdan un cambio y **corrige el pedido antes de aceptarlo** (queda auditado con antes y después; el cliente ve el pedido corregido en su seguimiento).
- El rechazo es el **último recurso** (cliente que no responde, solicitud falsa desde una mesa, fuera de cobertura sin alternativa): se registran el motivo y el resultado del intento de contacto (BR-DELIVERY-004). (Actualizada 2026-10-19.) Una transferencia aún por verificar se **invalida sola** con el motivo del rechazo; una verificada queda como devolución pendiente. (Añadido 2026-12-04.)
- Un pedido **para recoger** se cierra cuando el personal marca **«Entregado»**: exige saldo 0 y marca entregadas sus comandas. (Añadido 2026-12-04.)
- Los pedidos QR de una mesa con cuenta abierta se agregan a esa cuenta al ser aceptados (BR-TABLE-003).

### BR-ORDER-014 — Cancelación por el cliente
**Estado:** Confirmada.

El cliente puede cancelar su pedido web o QR **solo mientras está en `pending_acceptance`**, desde su link de seguimiento. Después debe contactar a la tienda. Como en un rechazo, una transferencia por verificar se invalida sola y una verificada queda como devolución pendiente (2026-12-07).

### BR-ORDER-015 — Productos para llevar en una orden
**Estado:** Confirmada (2026-11-02).

En una orden de mostrador o de mesa, cada ítem puede ser **para comer en el local** o **para llevar**. El cliente puede decirlo al inicio o al final, cuando ya probó y pide algo más para llevarse.

- **Qué cambia:** solo el **empaque** (caja; salsas con tapa). El **precio es el mismo** y el canal de la orden no cambia.
- **Toma del pedido:** al abrir la orden el personal elige *en mesa* o *para llevar*, y eso se usa por defecto en cada ítem nuevo. En una orden en mesa, **un toque** sobre el producto lo marca para llevar.
- **Mesa QR/NFC:** el cliente también puede marcar productos para llevar desde su celular; el personal lo ve y puede corregirlo antes de aceptar.
- **Domicilio y recoger:** todo es para llevar por definición; el cliente no lo marca y la comanda no muestra bloques.
- **Cocina:** lo para llevar se prepara **en la misma tanda** que lo de la mesa. La comanda y el KDS muestran **EN MESA** arriba y **PARA LLEVAR** abajo, sin detalles de empaque (BR-ORDER-003). Lo que se pide para llevar al final sale en una comanda nueva, solo con su bloque.
- **Después de enviar a cocina** la marca no cambia: si el cliente cambia de idea, el empaque se resuelve de palabra.
- **Inventario (post-MVP):** la marca decide qué líneas de receta se descuentan: las «para llevar» o las «en el local» (BR-INV-004).

## 1.1 Cocina

### BR-KDS-001 — Pantalla de cocina opcional
**Estado:** Confirmada (2026-10-20).

- El MVP arranca como hoy: cocina trabaja con la **comanda impresa** y el personal marca **«Listo»** y **«Entregado»** desde el POS (implementado en 3.3g-1 y 3.3f-3a; «Listo» en un pedido para recoger trae el aviso al cliente).
- Se puede sumar una **pantalla de cocina** (tablet táctil en la cocina, registrada como dispositivo de la sede) **sin cambiar nada**: muestra las comandas al instante, cocina toca «Empezar» y «Listo», y el POS recibe el aviso. «Entregado» se puede tocar en la pantalla o en el POS.
- Se marca **por comanda completa** (no por producto) mientras haya una sola estación.
- Un «Listo» por error se **deshace** mientras la comanda no se haya entregado.
- Las **anulaciones** aparecen resaltadas con su motivo y cocina confirma con **«Visto»**, para que quede constancia de que se enteró.
- La pantalla resalta las comandas que se demoran y las que pasaron la hora prometida.

### BR-KDS-002 — Pedidos programados en cocina
**Estado:** Confirmada (2026-10-20).

- La comanda de un pedido programado se crea al aceptarlo, pero **espera** hasta su hora de preparar: hora elegida menos la **anticipación de la sede** (`scheduled_prep_minutes`, 20 min por defecto, editable por sede). Antes de esa hora no aparece en cocina. (Actualizada 2026-12-04: antes era el tiempo estimado máximo.)
- **Disparo automático a su hora** (decidido 2026-12-14, 3.8c-2; antes era manual): cada minuto el sistema manda a cocina los programados cuya hora de preparar llegó, y se imprimen según la sede. El personal o la cocina pueden **adelantar** uno («A cocina») si están libres.
- La sede elige **cuándo se imprime** automáticamente: al aceptar, a la hora de preparar (por defecto) o en ambos momentos. Además, el personal puede **imprimirla cuando quiera**.
- El POS (y la pantalla de cocina) muestra los **programados de hoy** con su hora de preparar, y el personal puede **adelantar** uno si cocina está libre.
- Si se **mueve la hora prometida** de un programado y su comanda aún no salió a cocina, la hora de preparar se recalcula sola. Si ya salió, **no se cancela ni se repite**: la comanda sigue, la nueva hora se muestra en el POS y en la pantalla de cocina, y el sistema avisa al personal para que decida con cocina (esperar, o preparar y guardar).

### BR-KDS-003 — Estaciones de cocina
**Estado:** Post-MVP (registrada 2026-10-20).

Cuando el negocio crezca, la cocina podrá dividirse en **estaciones** (p. ej. churros y bebidas), cada una con su pantalla e impresora, recibiendo solo los productos de sus categorías; entonces «Listo» podrá marcarse por producto.

---

## 2. Catálogo, precios y disponibilidad

### BR-CATALOG-001 — Productos y precios por sede
**Estado:** Confirmada.

Cada sede puede tener su propio catálogo disponible y sus propios precios.

### BR-CATALOG-002 — Visible y disponible son estados independientes
**Estado:** Confirmada + Heredada (panel admin).

Un producto tiene dos interruptores independientes:

| Estado | visible | disponible |
|---|---|---|
| Normal (se puede pedir) | sí | sí |
| Agotado (se ve con etiqueta, no se pide) | sí | no |
| Oculto (no aparece) | no | — |

Los empleados cambian la disponibilidad durante la operación sin eliminar el producto. Esta es la herramienta de control de stock en el MVP (BR-INV-009).

Los interruptores son **por sede**; el producto es uno solo para toda la organización. Un producto recién creado está **visible y disponible** en todas las sedes sin configurar nada: el interruptor de una sede solo se guarda cuando alguien lo cambia por primera vez. Se vende en una sede cuando además tiene precio ahí (BR-PRICE-003). (Actualizada 2026-10-30.)

La pantalla «Qué hay hoy» del cajero muestra **solo lo que se vende en su sede** (con algún precio habilitado ahí). Las opciones de upsell no se agotan por separado: se agota el producto que ofrecen. Si un grupo **obligatorio** de un producto se queda sin ninguna opción disponible en la sede, la carta muestra el producto **agotado** (no se puede pedir). (2026-11-02)

### BR-CATALOG-003 — Activar y desactivar modificadores
**Estado:** Confirmada + Heredada (regla 9).

Los cajeros activan o desactivan opciones (sabores, salsas, toppings) en su sede. Una opción que se deja de vender se **archiva**; solo se puede **borrar** si nunca se vendió (igual que un producto). Una lista entera se **archiva**; los productos que ya la usan la siguen ofreciendo. Los cambios no alteran pedidos históricos. (Actualizada 2026-10-30: en `cronchy-pedidos` solo se borraban opciones de upsell.)

### BR-CATALOG-004 — Administración del catálogo
**Estado:** Confirmada.

Crear productos, cambiar precios, agregar modificadores, configurar zonas, cupones, banners y datos de cobro son acciones del **administrador**. El **encargado** administra además las categorías y subcategorías y mueve productos entre ellas (BR-CATALOG-005). El **cajero** (y el encargado) marcan en su sede un producto u opción como **agotado** u **oculto**. Un cambio de disponibilidad o visibilidad aplica a todos los canales de la sede. (Actualizada 2026-10-19.)

Un producto que **nunca se vendió** puede eliminarse; uno vendido solo se oculta (Heredada, panel admin).

### BR-CATALOG-005 — Categorías y subcategorías
**Estado:** Confirmada (2026-10-19).

Todo producto pertenece a una **categoría** (la que agrupa el menú en web, mesa y POS) y, opcionalmente, a una **subcategoría** de esa categoría (ej. «Bebidas» → «Café»). Una categoría puede no tener subcategorías.

- Las subcategorías se ven en el **POS** (para encontrar y filtrar productos) y en los **reportes** (BR-REPORT-001); **no** en el menú del cliente (web y mesa).
- Las categorías y subcategorías las **administra el encargado en adelante**, desde el POS o el panel: crear, renombrar, ordenar, desactivar y mover un producto a otra categoría o subcategoría. Las ventas ya registradas conservan su categoría (BR-REPORT-003).
- **Categorías** (Heredada, cronchy-pedidos): el slug se genera del nombre (`-2`, `-3`… si ya existe) y **no cambia al renombrar**, para no romper links compartidos. Nunca se borran: desactivarla la saca del menú y es reversible. El subtítulo de la web es del administrador.
- **Subcategorías** (nuevas en este backend, 2026-10-29; cronchy-pedidos no las tiene): sin slug, porque no salen en la web; nombre único dentro de su categoría. Desactivar una que tiene productos **se permite**: los productos se siguen vendiendo y conservan el vínculo; en el POS salen en «Sin subcategoría» de su categoría mientras esté inactiva y vuelven solos al reactivarla. Los reportes no cambian (snapshot).

### BR-PRICE-001 — El precio de una venta no cambia retroactivamente
**Estado:** Confirmada.

El pedido conserva el precio aplicado al crearlo, en todos los canales. En pedidos web, el precio se **recalcula al confirmar**: el servidor ignora el total del navegador. Si el costo de domicilio que vio el cliente no coincide con el que resuelve el servidor, el pedido se **rechaza** con un error explícito en vez de cobrar otra cifra (Heredada, regla 13).

**Extensión (2026-10-19):** aplica a **todo el total**, en web y mesa. El cliente ve una cotización del servidor antes de confirmar y envía el total que vio; si el recalculado difiere (precio cambiado, producto agotado, cupón vencido), el pedido no se crea y se le muestra la cotización nueva. Importa porque el cliente transfiere ese monto antes de confirmar.

### BR-PRICE-002 — El backend determina el precio
**Estado:** Confirmada.

El backend calcula el precio según producto, sede, canal, modificadores, cantidades, cupones y descuentos. El precio que envíe una aplicación cliente no tiene autoridad.

### BR-PRICE-003 — Precio por sede y canal
**Estado:** Confirmada.

El modelo soporta precio por **sede × canal**. En el MVP todos los canales usan el mismo precio; cambiarlo luego es configuración, no código.

- Un producto se **ofrece** en una sede y canal solo si tiene ahí un precio habilitado. Así se maneja un producto que solo se vende en una sede o en algunos canales (ej. solo mostrador y mesa).
- El administrador fija la matriz completa del producto: quitar una celda la **deshabilita** y conserva su último precio para volver a encenderla; nunca se borra. Cada cambio de precio se audita (BR-AUTH-006). (Actualizada 2026-10-30.)
- Canales del MVP: mostrador, mesa, domicilio y recoger. **Rappi** (cargado a mano, BR-ORDER-016) no tiene precios propios: usa el de mostrador. DiDi se habilita con su integración. (Actualizada 2026-11-17.)

---

## 3. Salsas, toppings y modificadores

### BR-MOD-001 — Modificadores configurables por producto
**Estado:** Confirmada.

Cada producto define qué grupos admite y cuántas selecciones incluye. Ejemplos actuales (Heredada, regla 4): Clásico/Chiqui/Frutilla/Ring 1 salsa + 1 topping; Cronchy Mega 1 + 2; Cronchy Amigos 2 salsas; Cronchy Familiar 4 salsas; Cronchy Churros 1 salsa.

### BR-MOD-002 — Reglas de cada grupo
**Estado:** Confirmada.

Cada grupo enganchado a un producto define: obligatorio u opcional, mínimo, máximo, cantidad incluida y si se puede repetir una opción. **El máximo es estricto**: el cliente no puede excederlo.

**Repetible o de marcar** (2026-11-10): si una opción se puede pedir varias veces lo decide **la lista**, no cada producto. Una lista **repetible** (salsas, toppings, «+10 churros») admite la misma opción varias veces, con un tope opcional por opción. Una lista **de marcar** («Azúcar y canela») solo marca o desmarca cada opción. El tope total de unidades del grupo lo pone cada producto al engancharlo. El administrador elige el tipo al crear la lista y lo puede cambiar después sin afectar los pedidos ya hechos.

Lo que el producto incluye es **obligatorio**: si trae salsas o toppings incluidos, deben elegirse todos (`mínimo = máximo`) o el ítem no se puede agregar (Heredada, regla 4).

**Excepción: toma rápida en el POS** (2026-11-02). Cuando varios clientes piden a la vez, el personal agrega los productos primero y completa sus opciones después: tocar un producto abre su ficha pero no bloquea; tocar otro deja el anterior en la orden **incompleto** (borrador `pending`, marcado como tal). Lo obligatorio se exige **al enviar a cocina** y **al cobrar**: cocina nunca recibe un ítem incompleto. En la web y la mesa QR no cambia nada: el cliente elige antes de agregar.

Implementado en `priceLine` (`src/modules/products/line.pricing.ts`, 3.2j-2): valida mínimos, máximos y cantidades, y con `allowIncomplete` (toma rápida) devuelve lo que falta en vez de rechazar.

### BR-MOD-003 — Opciones estándar y premium
**Estado:** Confirmada.

Dentro de lo incluido, una opción **estándar** no cobra y una **premium** cobra su recargo configurado.

### BR-MOD-004 — Extras
**Estado:** Confirmada (reemplaza el recargo automático por exceso).

Lo que el cliente quiera **además** de lo incluido se elige en un grupo de **Extras** separado (ej. «Salsas extra»), sin límite de cantidad salvo el que configure el administrador, con **precio por opción** definido por el administrador (valor inicial $2.000).

En el modelo, un mismo grupo puede engancharse al producto una vez por modo: `included` (precio 0 o recargo premium) y `additional` (precio del extra). El precio del extra es el del enganche y, si no tiene, el de la opción (Heredada, regla 3). La interfaz muestra que se está agregando un extra con su precio; el backend entrega esa información.

### BR-MOD-005 — Composición y precio de modificadores
**Estado:** Propuesta (aplica con inventario v1).

Precio cobrado y consumo de inventario son conceptos diferentes: una opción puede costar $0 y consumir inventario.

### BR-MOD-006 — Upsells
**Estado:** Heredada (regla 8).

Un producto ofrecido desde la ficha de otro (ej. una bebida desde un churro) se convierte en **su propio ítem**, cobrado por su precio de producto (sede × canal), no en un modificador. La opción de upsell no guarda precio propio: en `cronchy-pedidos` esa copia envejecía (ADR-015). El upsell lleva **su propia cantidad** (no se multiplica por la del producto que lo ofrece) y **sus propias opciones** (una Porción de Helado elige tamaño y sabor); al ser una línea propia se puede pagar por separado (BR-ORDER-006). Implementado en `priceLine` (3.2j-2).

**Solo en pedidos web y QR** (2026-12-04, 3.3f-3b): el cliente los arma en su carrito. El personal solo los agrega o corrige en un pedido remoto **antes de aceptarlo** (auditado); el POS no arma acompañantes: el mesero agrega cada producto suelto.

### BR-MOD-007 — Tamaños y elecciones obligatorias con precio
**Estado:** Confirmada (2026-10-30, ADR-015).

Un tamaño (Pequeño / Mediano) o cualquier elección obligatoria donde cada opción tiene su precio (tipo de leche: Deslactosada +$2.000) es un enganche de modo `variant`: se elige **exactamente una** opción y se cobra su precio. Se muestra como parte del producto («Helado — Mediano»), nunca como «extra». En `cronchy-pedidos` se deducía de `adicional` + mínimo > 0 y se imprimía como extra.

### BR-MOD-009 — Acompañantes: nunca se venden sueltos
**Estado:** Confirmada (2026-10-30).

Un producto marcado como **acompañante** (`sold_alone = false`; hoy: Porción de Helado, Mini Churros x6, Churro Loop) solo se vende **dentro de la ficha de otro producto** que lo ofrece como upsell (BR-MOD-006), nunca suelto en la web ni en la mesa QR. No aparece suelto en ningún menú y el pedido lo rechaza si no va colgado (`parent_item_id`) de un producto que lo ofrece. Así se evitan pedidos inviables, como una sola salsa o una sola porción de helado. Lo que se vende en mostrador como producto propio (ej. Cronchy Cono: porción pequeña + mini churro) es otro producto de la carta.

**Excepción: el POS** (2026-12-04). En mostrador, mesa del personal y Rappi el personal lo vende **en línea aparte** (no colgado de otro producto) si el cliente ya consumió: la cuenta tiene, o trae en la misma petición, otra línea viva de un producto que sí se vende solo (el regalo de un cupón no cuenta). Si después se anula esa compra, el acompañante se queda: ya se consumió.

**Excepción: el regalo de un cupón** (2026-11-10). Un cupón de producto gratis (BR-PROMO-003) puede regalar un acompañante como línea suelta (ej. «helado gratis»): no se vende (vale $0 para el cliente) y siempre va con una cuenta que ya compró algo.

En `cronchy-pedidos` esto dependía de tener apagada la categoría «Adicionales»; aquí es una marca del producto, independiente de su categoría. Los productos sueltos que solo existían ahí (Salsa Adicional, Churro Adicional) se archivan: la salsa o el topping extra se elige dentro de la ficha (BR-MOD-004).

### BR-MOD-008 — Precio de una opción elegida
**Estado:** Confirmada (2026-10-30). Precio **unitario**: se multiplica por la cantidad de la opción y por la del ítem (Heredada, regla 2).

| Modo del enganche | Precio por unidad |
|---|---|
| `included` | recargo premium de la opción (`included_surcharge`; 0 si es estándar, BR-MOD-003) |
| `variant` | precio de la opción (`price_delta`) |
| `additional` en grupo de selección | precio del enganche; si no tiene, el de la opción (BR-MOD-004) |
| `additional` en grupo upsell | ítem propio al precio del producto (BR-MOD-006) |

Los precios de opciones son **únicos en la organización**: no varían por sede ni por canal (decisión 2026-10-30; si un día hace falta, se agregan excepciones sin romper el modelo).

**Una misma opción puede cobrar en un producto y no en otro** según el modo del enganche (2026-11-02). Ejemplo, el helado de la semana: el grupo compartido «Sabor de helado» tiene dos sabores y «Combinado de los dos» (`price_delta` 1.000, recargo premium 0). En el **Cronchy Cono** el grupo va como `variant`: el sencillo vale $4.000 y el combinado **$5.000**. En Clásico, Frutilla, Mega y Chiqui va como `included`: el combinado no cobra. Las dos sedes tienen los mismos sabores; **cambiar el sabor de la semana es renombrar la opción una vez** y se actualiza en todos los productos (lo ya vendido conserva el nombre de su semana, BR-ORDER-010).

---

## 4. Mesas QR/NFC

### BR-TABLE-001 — El tag solicita, el POS acepta
**Estado:** Confirmada (reemplaza la exigencia de una sesión de mesa abierta por el personal).

Cada QR/NFC está asignado a una mesa e identifica la mesa. Cualquier persona que lo escanee puede **solicitar** un pedido; el pedido llega al POS en `pending_acceptance` y **la aceptación del personal es el control de seguridad**. Se aplica un límite de solicitudes por mesa: como máximo **2 solicitudes sin resolver a la vez** por mesa, 30 por hora por dispositivo y 5 comprobantes por hora por mesa. (Actualizada 2026-10-20.)

No se exige OTP ni registro: el cliente indica nombre y, opcionalmente, teléfono.

Implementado en el 3.6: los 2 sin resolver se cuentan con la cuenta bloqueada (`429 TABLE_TOO_MANY_PENDING`); los 30 por hora van por IP (el dispositivo) y los 5 comprobantes por hora por **mesa**, cuente el tag (QR o NFC) que sea.

### BR-TABLE-002 — Pago en mesa
**Estado:** Confirmada.

El cliente en mesa paga en efectivo con el personal, o por transferencia Nequi/Bre-B usando el QR o la llave de la sede y **adjuntando el comprobante**, igual que en domicilio (BR-PAY-004).

Al escanear el tag, el cliente ve la **cuenta abierta de su mesa** (productos, total, pagado y saldo, sin datos personales), aunque la haya abierto el personal, y puede subir un comprobante por **todo el saldo o una parte** (cada persona paga lo suyo). El pago queda por verificar como cualquier transferencia. La cuenta muestra además cuánto hay **en comprobantes por verificar**, como aviso para no pagar dos veces; no bloquea, porque un comprobante pendiente puede resultar inválido. Si aun así se paga de más, el excedente se resuelve al verificar (BR-PAY-004). (Actualizada 2026-10-20.)

Implementado en el 3.6d: la cuenta muestra también las líneas de solicitudes aún por aceptar, marcadas «por confirmar» y **sin sumar** al total ni al saldo (decidido 2026-12-10); las anuladas y rechazadas no salen. Cada comprobante va por un monto ≤ saldo, con la cuenta bloqueada. Con un pedido QR aún por aceptar no hay cuenta pública: el cliente lo sigue con su enlace de seguimiento.

### BR-TABLE-003 — Pedidos sobre una cuenta abierta
**Estado:** Confirmada.

Si la mesa ya tiene una cuenta abierta, un nuevo pedido QR es una **solicitud de ítems** sobre esa cuenta y requiere aceptación. Si no la tiene, se crea una cuenta nueva en `pending_acceptance`.

Decidido en el grilling del 2026-12-09 y el 2026-12-10 (implementado en 3.6c-1 y 3.6c-2):
- **Mesa con un pedido QR por aceptar:** otro pedido responde «ya hay un pedido de esta mesa por confirmar» (`409`); cuando lo aceptan, los siguientes entran como solicitudes.
- **Datos:** nombre obligatorio y aceptación de la política en cada pedido y en cada solicitud (BR-PRIVACY-001); teléfono opcional en el pedido que abre la cuenta y no se guarda en la solicitud (en la mesa no hay avisos por WhatsApp).
- **Pago:** opcional al pedir; si adjunta comprobante, va por el total de lo que pide (BR-TABLE-002). El pedido que abre la cuenta exige el pago verificado para aceptarlo (BR-PAY-004); **una solicitud se acepta aunque su comprobante esté por verificar**.
- **Total de la solicitud:** la suma de sus líneas, sin cupón (el cupón se aplica al abrir la cuenta o lo pone el cajero). Si la cuenta ya tiene un cupón de %, al aceptar se reparte también sobre lo nuevo; lo pagado de más se resuelve al verificar.
- **Aceptar** envía a cocina solo las líneas de la solicitud. **Rechazar** pide motivo, queda auditado y no toca su comprobante: el cajero lo verifica (abona al saldo) o lo invalida.
- Una solicitud se acepta o se rechaza **entera**; antes de aceptarla el cajero puede corregirla (3.6c-3).

### BR-TABLE-004 — Frontend de mesa
**Estado:** Confirmada.

El pedido en mesa tendrá un **frontend nuevo**, que se evalúa junto con el diseño del POS. El backend expone el canal `table` sin depender de cuál frontend lo consuma.

### BR-TABLE-005 — Llamar al mesero y pedir la cuenta
**Estado:** Post-MVP (registrada 2026-10-20).

Desde la página de la mesa, el cliente podrá tocar **«Llamar al mesero»** o **«Pedir la cuenta»**; el POS de la sede recibe un aviso al instante con la mesa y el tipo de llamado. Lleva límite por mesa para evitar abuso. En el MVP el cliente se acerca al mostrador.

### BR-TABLE-006 — Administración de mesas y tags
**Estado:** Confirmada (2026-10-20).

El **encargado en adelante** crea, renombra, ordena, agrupa por área y desactiva mesas, desde el POS con su código (sin cambiar de sesión). Una mesa nunca se borra, y no se desactiva con una cuenta abierta. Cada mesa puede tener varios tags (QR impreso y NFC grabado) con un código aleatorio; si un QR se daña o se filtra (fotografiado y usado desde fuera), se **desactiva** y deja de funcionar al instante, y se genera uno nuevo. (Mesas implementadas en 3.6a: el cajero administra con el código del encargado, y cada cambio queda auditado con quién autorizó.)

---

## 5. Domicilios y recoger

### BR-DELIVERY-001 — Aceptación manual del pedido
**Estado:** Confirmada. Ver BR-ORDER-013.

### BR-DELIVERY-002 — Métodos de pago por canal
**Estado:** Confirmada + Heredada.

- **Domicilio:** efectivo contra entrega o transferencia (Nequi/Bre-B) con comprobante.
- **Recoger:** se paga **por adelantado** por transferencia; efectivo solo si la sede no tiene datos de cobro configurados (Heredada, `pago.ts`).
- El estado del pago es independiente del estado del pedido. No hay pasarela de pago en línea ni tarjeta en el MVP.

### BR-DELIVERY-003 — Barrio, dirección y ubicación opcional
**Estado:** Confirmada (2026-10-20, ADR-013; reemplaza «el pin manda», Heredada regla 14).

El cliente **elige su barrio** en una lista (escribe 3 letras y aparecen los que coinciden, sin importar tildes) y escribe la dirección y las referencias. **El barrio fija el costo del domicilio.** Compartir la ubicación del teléfono es **opcional**: si el cliente lo hace, el punto se adjunta para que el domiciliario tenga el link exacto de Google Maps; si no, el link busca por dirección, barrio y ciudad. Así nadie queda bloqueado por no saber activar el GPS.

### BR-DELIVERY-004 — Contacto previo al rechazo
**Estado:** Confirmada.

Antes de rechazar, el empleado intenta contactar al cliente (`wa.me` o llamada) y registra el motivo y el resultado. Sin cancelación automática por tiempo en el MVP.

### BR-DELIVERY-005 — Seguimiento
**Estado:** Confirmada.

El cliente consulta el estado en una página de seguimiento con un **token no adivinable**, de solo lectura. La página muestra el pedido completo: hito, hora prometida, ítems, totales, pago, la sede y el nombre y **teléfono** del cliente (decidido 2026-12-07: quien tenga el link lo ve; el token sigue siendo no adivinable). Los avisos al cliente se envían por **`wa.me` disparados por un empleado** (no hay WhatsApp API). Cada estado se avisa como máximo una vez; un estado que retrocede no avisa (Heredada, regla 11). El aviso de «recibido» no existe: el primero es el de aceptación (Heredada, regla 10).

El **cambio de hora** (BR-DELIVERY-015) es el único aviso que puede repetirse, porque la hora prometida puede moverse más de una vez. Si un aviso ya se envió, el empleado puede reabrir el mismo link (por si WhatsApp falló) sin que cuente como un aviso nuevo. (Actualizada 2026-10-20.)

**Decidido (2026-12-14, 3.7e):**
- **El aviso se registra cuando el empleado toca «Avisar»**, no cuando el backend arma el texto: un link generado y nunca abierto no cuenta como enviado. Aceptar y «Listo» ya no traen el aviso; el POS ve en el detalle qué avisos están disponibles y cuáles se enviaron.
- **Cuándo hay aviso:** solo en domicilio y recoger (la mesa no avisa), con teléfono y avisos aceptados (BR-PRIVACY-002). «Aceptado» tras aceptar; «en camino» cuando el domiciliario recogió; «listo para recoger» con las comandas listas; «cambio de hora» si la hora prometida se movió; «rechazado» y «cancelado» (después de aceptar). Con el pedido rechazado o cancelado solo queda ese aviso.
- **Cambio de hora:** es un aviso nuevo si la hora prometida cambió desde el último aviso; si es la misma, es un reenvío.
- **Rechazado** es propio (cronchy-pedidos usa el de cancelado): dice que no se pudo aceptar y que la tienda contactará al cliente, **sin el motivo**, que es interno (BR-DELIVERY-004). Rechazado y cancelado agregan que se devuelve el dinero si hubo pagos verificados.

### BR-DELIVERY-006 — Empresa de domicilios
**Estado:** Confirmada.

Los domicilios los ejecuta una **empresa externa** que asigna un domiciliario distinto en cada pedido. La organización tiene una **lista de contactos de domicilio** (nombre y WhatsApp) y cada sede tiene uno **predeterminado**; hoy ambas sedes usan la misma empresa (decidido 2026-12-11: la lista es de la organización, como en la migración 002, para no duplicar contactos). Al despachar, el empleado puede elegir otro contacto y anotar opcionalmente el nombre y teléfono del domiciliario que llegó.

### BR-DELIVERY-007 — Solicitud a la empresa por `wa.me`
**Estado:** Confirmada.

El backend genera el mensaje y el POS abre `wa.me/<número>?text=…` con: número de pedido y sede, nombre y teléfono del cliente, dirección, barrio y referencias, link de Google Maps (con el punto si el cliente compartió su ubicación; si no, búsqueda por dirección, barrio y ciudad, indicando cuál es; actualizada 2026-10-20), el link de entrega del domiciliario (BR-DELIVERY-009) y la instrucción de cobro:

- Saldo 0 (pagado por transferencia): **NO COBRAR** (sin cifra al lado).
- Saldo parcial (transfirió una parte): **cobrar $saldo**, indicando cuánto ya transfirió.
- Efectivo: **cobrar $total**, con el cambio calculado si el cliente indicó con cuánto paga.

(Actualizada 2026-10-20: la instrucción sale del saldo, no de «pagado sí o no».)

No incluye el detalle de productos (el texto viaja en una URL). Se registra quién lo envió y cuándo. Enviar la solicitud **no cambia** el estado del pedido (Heredada, regla 18). La plantilla vive en código.

### BR-DELIVERY-008 — Flujo de dinero con el domiciliario
**Estado:** Confirmada.

- **Una sola regla al despachar** (actualizada 2026-10-20): si el pedido tiene saldo, el domiciliario **adelanta el saldo en el local** (pago en efectivo del pedido con el domiciliario como pagador) y luego se lo cobra al cliente; y la caja **le paga la tarifa** con un movimiento `delivery_fee_payout` ligado al pedido. El neto en caja es saldo − tarifa.
  - Todo por transferencia (saldo 0): solo sale la tarifa.
  - Transferencia parcial: entra el saldo y sale la tarifa.
  - Todo en efectivo: entra el total y sale la tarifa; el neto es el subtotal, como antes.
- **Entrega fallida** (rara: si el cliente no contesta, el domiciliario llama al local para ubicarlo): la entrega pasa a `failed` y el pedido queda para revisión. Si se cancela, entra a devoluciones pendientes y lo que el domiciliario adelantó se le devuelve en efectivo como devolución de su pago (BR-ORDER-008, 3.4d). La tarifa ya pagada **no** se devuelve, porque el viaje se hizo. (Actualizada 2026-12-11: antes era un movimiento de caja aparte.)
- Despachar o solicitar el domiciliario con un pago **por verificar** no se permite: el saldo decide si el domiciliario cobra, y un comprobante sin verificar lo deja ambiguo (doble cobro al cliente o pérdida para el negocio). (Añadido 2026-12-11.)
- Los reportes separan **ingreso por productos** de **tarifas de domicilio**, por canal y sede.

### BR-DELIVERY-009 — Confirmación de entrega por el domiciliario
**Estado:** Heredada (regla 18).

El mensaje incluye un link con un **token de entrega** distinto del de seguimiento. Ese link solo permite marcar `picked_up → delivered`, una vez, y muestra solo número, nombre y calle. El evento se registra sin usuario del personal.

### BR-DELIVERY-010 — Zonas, tarifas y asignación de sede
**Estado:** Confirmada + Heredada (regla 13).

- Una **zona es un grupo de barrios** de una sede, con su tarifa (actualizada 2026-10-20, ADR-013; antes eran polígonos). Un barrio está en una sola zona por sede; dos sedes pueden cubrir el mismo barrio con tarifas distintas.
- El sistema **sugiere la sede** que cubre el barrio; si lo cubren varias, la de **menor tarifa**. El cliente **puede cambiar de sede**; se recalcula la tarifa con las zonas de la sede elegida, y si esa sede no cubre el barrio, no se le ofrece.
- Los barrios y las zonas los administra el **administrador**: crear, renombrar, agregar nombres alternativos (alias), desactivar y asignar barrios a zonas (desde una lista o seleccionándolos en un mapa). Se pueden tener barrios de **varias ciudades**; los barrios que falten se crean a mano (decidido 2026-12-11: importar una ciudad nueva desde OpenStreetMap queda para cuando haya una).
- **El domicilio siempre se cobra**: no hay envío gratis, ni pedido mínimo, ni zona de $0.
- El pedido guarda nombre de zona y costo de domicilio como snapshot.

### BR-DELIVERY-011 — Fuera de cobertura
**Estado:** Confirmada + Heredada (regla 13).

Si el barrio **no aparece** en la lista, no lo cubre la sede elegida, o la cotización falla, el checkout se bloquea y ofrece un `wa.me` a la sede con el carrito y la dirección para cotizar a mano (actualizada 2026-10-20). **No se crea pedido en el sistema.** «No sé cuánto cuesta» **nunca** es $0.

### BR-DELIVERY-012 — Pedidos programados
**Estado:** Heredada (regla 16).

El cliente elige «lo antes posible» o una **franja** de 30 minutos, hoy o mañana, dentro del horario de la sede. El servidor genera las franjas y solo acepta una de las suyas. La primera de hoy es la hora actual más el tiempo estimado máximo de la sede, redondeada a la siguiente media hora (a las 18:10 con 45 min → 19:00). Al confirmar se revalida: si la franja ya no se puede cumplir, se pide elegir otra (actualizada 2026-10-20). Programar funciona con la tienda cerrada, pero el interruptor de pausa lo bloquea todo (BR-SCHED-001).

**Decidido (2026-12-03, 3.3f):** las franjas valen también para **recoger**, desde el 3.3f; el domicilio las reusa en el 3.7. Con la sede en pausa no se puede pedir ni programar. El cliente nunca inventa la hora: manda una de las franjas que generó el servidor.

### BR-DELIVERY-013 — Alerta interna por Telegram
**Estado:** Confirmada.

Cuando entra un pedido de domicilio o para recoger, se envía una alerta al chat de Telegram del negocio. El envío ocurre **después** de crear el pedido y su falla nunca afecta al checkout.

**Decidido (2026-12-14, 3.7e):** la alerta sale del outbox (`order.submitted`) por una cola con reintentos, y un evento repetido no manda dos alertas. El chat es **por sede**; el token del bot es opcional en el entorno: sin token, o con la sede sin chat, no se envía y queda registrado en el log. Lleva un botón al pedido en el POS solo si el POS tiene una dirección https configurada.

### BR-DELIVERY-014 — Ciclo completo
**Estado:** Confirmada.

El sistema soporta desde la consulta del menú hasta la entrega, incluidos pago no verificado, falta de disponibilidad, rechazo, cancelación, retraso y entrega fallida. Estados en `state-machines.md`.

En **recoger**, el pedido queda «por entregar» hasta que el cajero toca **«Entregado»** cuando el cliente lo recoge; el pago nunca lo marca como entregado. Se cierra cuando está entregado **y** pagado. (Actualizada 2026-10-20.)

### BR-DELIVERY-015 — Hora prometida y tiempo estimado
**Estado:** Confirmada (2026-10-20). Heredada en parte («cambio de hora de entrega»).

- Al aceptar un pedido de domicilio o recoger se fija una **hora prometida**: la de aceptación más el tiempo estimado máximo de la sede, o la franja elegida si es programado. Se muestra en el seguimiento y en el POS (para ver qué pedidos van tarde).
- El cajero puede **mover la hora prometida** de un pedido, retrasarla o adelantarla según cómo vaya la cocina o la empresa de domicilios; queda auditado y se ofrece el aviso de cambio de hora al cliente. **Decidido (2026-12-14):** solo en pedidos de domicilio o recoger aceptados y en curso (sin cerrar, cancelar ni entregar); hasta 2 horas antes o 4 horas después de la hora actual, o una hora exacta; nunca en el pasado ni igual a la actual. No necesita al encargado. En un programado cuya comanda sigue en espera, también se mueve la hora de disparo; si la comanda ya salió, el POS avisa para que el personal hable con cocina.
- El cajero puede cambiar durante el servicio el **tiempo estimado de la sede** (p. ej. de 30–45 a 60–75 min en hora pico). Aplica a los pedidos que se acepten desde ese momento y a las franjas que se ofrecen en la web; no cambia los ya aceptados.

### BR-DELIVERY-017 — Pedidos por WhatsApp con domicilio
**Estado:** Confirmada (2026-12-11).

El domicilio con barrio, zona y entrega en el sistema entra **solo por la web**. Cuando un cliente pide por WhatsApp (pasa con frecuencia), el pedido se carga en el POS como una **cuenta de mostrador normal**, sin código ni flujo aparte:
- La tarifa que se le dijo al cliente se cobra con el producto **«Domicilio»** (categoría «Domicilios», con un grupo obligatorio «Tarifa» con los valores en uso). Solo tiene precio en el canal `counter`, así que nunca aparece en la web. Sale aparte en el reporte de ventas.
- El cobro va como en cualquier cuenta: efectivo (el domiciliario lo trae) o transferencia verificada en Bold.
- Al domiciliario se le paga la tarifa con un **gasto de caja** de la categoría «Domicilios» (BR-CASH-004), con el número de la cuenta en la nota.
- La dirección **no se guarda**: el cajero reenvía al domiciliario por WhatsApp lo que mandó el cliente. La cuenta lleva una nota («DOMICILIO – nombre») y los ítems van para llevar (BR-ORDER-015).
- Se cobra el precio de mostrador; los precios por canal se editan por sede (BR-PRICE-003).

### BR-DELIVERY-016 — Corrección del barrio antes de aceptar
**Estado:** Confirmada (2026-10-20, ADR-013).

El cajero **no tiene que conocer las direcciones de la ciudad**: el sistema le marca los pedidos sospechosos con dos señales automáticas, (1) el cliente compartió su ubicación y queda lejos del barrio elegido (más de una distancia configurable por la organización, 1,5 km por defecto) y (2) ese teléfono pidió antes desde otro barrio. Sin señales, acepta sin revisar. Con una señal, o si nota algo raro (barrio vecino más barato o error), contacta al cliente (BR-DELIVERY-004) y **corrige el barrio**; la tarifa y el total se recalculan y la diferencia de un pago por transferencia se maneja como cualquier corrección del pedido (saldo pendiente, o devolución si baja). Después de aceptar, la tarifa ya no cambia. Queda auditado.

---

## 6. Horarios

### BR-SCHED-001 — Cuándo se puede pedir
**Estado:** Confirmada + Heredada (regla 6).

Para pedidos web y QR, en este orden:
1. El interruptor **«pausar pedidos online»** de la sede gana sobre todo.
2. Cierres excepcionales por fecha.
3. Horario de atención por día de la semana.

Toda comparación usa la hora de **America/Bogota**. Fuera de horario el menú se puede ver, pero no se puede pedir (salvo programar, BR-DELIVERY-012). El POS de mostrador no depende de este horario.

---

## 7. Pagos, caja y gastos

### BR-PAY-001 — Pagos separados del pedido
**Estado:** Confirmada.

Un pedido puede tener varios pagos; cada pago conserva método, importe, pagador, referencia y estado.

### BR-PAY-002 — Métodos de pago del MVP
**Estado:** Confirmada.

- **En el local:** efectivo; transferencia (Bre-B/Nequi) que el cajero confirma en Bold (que anuncia el pago) o en la app, y registra con **un toque al método**, sin escribir referencia; queda verificada al instante. (Actualizada 2026-10-19.)
- **Web y mesa QR:** efectivo, o transferencia con **comprobante** que verifica la tienda.
- Sin tarjeta ni pasarela en línea en el MVP. Los métodos son configurables por sede y canal sin cambiar las reglas del pedido.
- **Rappi por cobrar** (tipo `aggregator`, 2026-11-17): Rappi paga por el cliente y consigna semanal. Solo se usa en cuentas `rappi` y no entra al cuadre de caja (BR-ORDER-016).
- Offline: el POS registra efectivo y transferencias verificadas en Bold (BR-CORE-004).

### BR-PAY-003 — Datos de cobro por sede
**Estado:** Confirmada.

Cada sede configura su llave Bre-B, número Nequi, titular e imagen QR descargable. El backend los entrega junto con el **total exacto** (productos − descuento + domicilio), que el cliente puede copiar. Cambiar los datos de cobro es acción del **administrador** y queda auditada.

Reglas por tipo de método (2026-10-29): el **efectivo** no lleva datos de cobro ni comprobante; un método **con comprobante** debe indicar a dónde transferir (llave o número de cuenta) y ofrecerse en algún canal donde pide el cliente (mesa, domicilio o recoger), porque en el mostrador la transferencia se verifica en Bold (BR-PAY-002). Toda sede nueva nace con **Efectivo** en todos los canales. Al cliente (web y QR) solo se le ofrecen efectivo y métodos con comprobante: un método sin comprobante, como Bold, lo cobra el personal en el POS aunque esté en el canal mesa. Un método nuevo del mismo tipo (p. ej. Daviplata) lo crea el administrador sin cambios de código.

### BR-PAY-004 — Comprobante y verificación de transferencias
**Estado:** Confirmada.

- Si el cliente web o de mesa elige transferencia, **no puede enviar el pedido sin adjuntar el comprobante** (imagen o PDF). El pedido no existe en el POS hasta que se envía.
- El pago entra como **`pending_verification`**. Un empleado ve el comprobante en el POS, **confirma que el dinero llegó** en la app de Nequi o Bold (el comprobante solo no prueba nada) y lo marca **verificado** (quién, cuándo; la referencia es opcional y nunca se exige, aclarado 2026-11-17) o **inválido** (motivo). Si llegó otro monto lo indica: si es menos, el resto queda como saldo; si es más, el excedente queda como devolución pendiente, o propina en mesa (BR-PAY-007). (Actualizada 2026-10-19.)
- Si es inválido, la tienda contacta al cliente y rechaza, o el cliente sube un **nuevo comprobante** desde el seguimiento; solo se puede reemplazar si fue marcado inválido.
- Un pago no verificado no cuenta para el saldo ni permite aceptar el pedido.
- (Decidido 2026-11-17.) Un pago **por ítems** no se verifica por menos: se invalida y la persona paga otra vez. Si la cuenta ya quedó saldada por otro pago, no se verifica: la transferencia se resuelve con una devolución. Verificar por un monto distinto al del comprobante queda en la auditoría.

### BR-PAY-005 — Retención de comprobantes
**Estado:** Confirmada.

Los archivos de comprobante se borran a los **60 días** desde que se ligan al pago, en cualquier estado del pago (aclarado 2026-11-17; los nunca ligados se descartan pasadas 24 h): después de verificar el pago ya no son útiles. El registro del pago (quién verificó, cuándo, referencia y fecha de borrado del archivo) se conserva para siempre. Solo el personal de la sede puede ver un comprobante.

### BR-PAY-006 — Pago del domiciliario
**Estado:** Confirmada. Ver BR-DELIVERY-008.

### BR-PAY-007 — Propina
**Estado:** Confirmada.

La propina es voluntaria, se registra aparte del total del pedido, no es base gravable y en el MVP solo se ofrece en mesa. Un excedente de transferencia en mesa puede registrarse como propina si el cliente lo autoriza; en los demás canales se devuelve. (Actualizada 2026-10-19.)

### BR-CASH-001 — Turno y base de caja
**Estado:** Confirmada.

Hay **una caja por sede** en el MVP, como máximo **un turno abierto** por caja y **un turno por jornada** (Bold y Nequi reportan por día; actualizada 2026-10-19). El **cajero abre el turno** con la base predeterminada de la sede, sin poder cambiarla. Ajustar la base requiere encargado o administrador y registra valor anterior, nuevo, motivo, responsable y fecha. **No se puede vender sin turno abierto**, tampoco offline. (Decidido 2026-11-12:) vender es crear una cuenta en el POS, agregarle ítems o acompañantes, editar un borrador (cantidad u opciones; decidido 2026-11-13), aceptar un pedido remoto y cobrar; quitar un borrador es corregir; corregir una cuenta que ya existe (enviar, anular, cancelar, descuentos, cerrar) no exige turno, para poder hacerlo durante el arqueo. **Un turno de una jornada anterior que sigue abierto bloquea:** no se vende ni se abre otro hasta cerrarlo, para que el cuadre de cada día quede limpio. **La caja nace con la sede.** Una venta offline que llega después de cerrado su turno queda **en ese turno**, marcada como ajuste posterior, y al iniciar el cierre se avisa si alguna tablet tiene ventas sin sincronizar (ADR-014).

### BR-CASH-002 — Cierre y cuadre de caja
**Estado:** Confirmada.

El cierre tiene **tres niveles**, porque en la operación real a veces no se registra bien si un cliente pagó en efectivo o por Nequi:

1. **Cuadre total (principal):** `base + total vendido (efectivo + Bold + Nequi…) + otros ingresos − gastos de caja − retiros − pagos a domiciliarios − devoluciones` contra `efectivo contado + lo que reporta Bold + lo que reporta Nequi…`.
2. **Cuadre por método (informativo):** esperado frente a reportado por cada método (el efectivo, contra los billetes del cajón). Si el total cuadra pero un método sobra y otro falta por el mismo valor, es un pago mal clasificado, no dinero perdido.
3. **Corrección:** con el turno abierto o en arqueo, el **cajero** puede **cambiar el método** de un pago, sin código del encargado, con motivo y auditoría (actualizada 2026-11-17). El monto no cambia y el cuadre total tampoco; el conteo a ciegas por método deja a la vista una reclasificación indebida.

**Propinas y excedentes en lo esperado (decidido 2026-11-29, 3.4g):**
- **La propina en efectivo** está en el cajón, así que entra a lo esperado del efectivo y se muestra aparte. Si se les entrega a los meseros, se registra como un retiro.
- **Una transferencia que llegó de más** (excedente) cuenta en lo esperado de su método, porque esa plata sí entró a la cuenta. Su devolución se resta.
- **El conteo de efectivo** se puede hacer por billete (la grilla de la organización, incluido el de $100.000, más las monedas como total) o con el total. El sistema suma.

**Rappi no entra al cuadre (2026-11-17):** «total vendido» cuenta solo lo cobrado en efectivo y transferencias. Los pagos Rappi por cobrar (BR-ORDER-016) no los recibió la caja, así que no entran en ningún nivel del cierre.

El conteo de efectivo puede detallarse por denominación (opcional): el POS muestra siempre la grilla de billetes ($2.000, $5.000, $10.000, $20.000, $50.000 y $100.000, configurable por organización) y un campo de monedas, o se escribe solo el total.

**Conteo a ciegas (2026-10-19):** quien cuenta registra efectivo, Bold (total del día en su app) y Nequi (recibido en el día en su app) **sin ver lo esperado**; después de enviar el conteo se muestran esperado, contado y diferencia, y se puede recontar o corregir el método de un pago (nivel 3) antes de cerrar. Al iniciar el cierre, si hay cuentas abiertas o pagos por verificar, el sistema avisa y pide confirmar si quedan para el siguiente turno.

### BR-CASH-003 — Cierre con diferencia
**Estado:** Confirmada.

**Solo el encargado o el administrador cierran caja.** Si el **cuadre total** tiene diferencia, el motivo es obligatorio; se permite cerrar con diferencia y queda auditada. La diferencia nunca se corrige en silencio.

### BR-CASH-004 — Gastos de caja y gastos externos
**Estado:** Confirmada.

- **Gasto de caja:** sale de la caja y afecta el efectivo esperado.
- **Gasto externo:** se registra para la contabilidad mensual y no afecta el cuadre.

Un gasto es un **comprobante con una o más líneas** (ej. compra en el mercado: Fresa $20.000, Banano $8.000); su total es la suma de las líneas. Cada línea es un **insumo** del catálogo de insumos (o una línea libre) y hereda su **categoría → subcategoría** de gasto (ej. «Materias primas e insumos» → «Frutas» → «Fresa»). El catálogo de insumos es el mismo que usará el inventario v1. Las categorías y subcategorías de gasto y los insumos se ven en el **POS** y los administra el **encargado en adelante** (crear, renombrar, desactivar, mover un insumo de subcategoría). Si al registrar un gasto el insumo no existe, se crea en el mismo registro y con la misma autorización. (Actualizada 2026-10-19.) **Producción arranca sin catálogo** (decidido 2026-11-20): lo crea el encargado desde el POS; los seeds de desarrollo traen uno mínimo de prueba.

### BR-CASH-008 — Compras a proveedores
**Estado:** Confirmada (2026-11-23). ADR-018.

Un gasto puede ser una **compra a un proveedor** (Colanta, plaza de mercado…), y se registra una sola vez: como gasto y, para lo que se inventaría, como entrada al inventario (inventario v1).

- **Se registra al recibir** (2026-12-15): en v1 la compra se registra el día que llega la mercancía, con lo que realmente llegó, aunque se pague después. No hay cuentas por pagar ni órdenes de compra (BR-INV-017).

- **Proveedor** opcional, de la lista de la organización. El gasto guarda el tipo de documento (factura electrónica, factura en papel, documento soporte o ninguno), su número y el CUFE de la factura electrónica, que no se puede registrar dos veces.
- **Cantidades por presentación:** «5 bolsas de 1 L» se guardan también como 5000 ml en la unidad base del insumo (BR-INV-013).
- **Qué entra a inventario:** cada insumo dice si se inventaría, y en una compra se puede cambiar para una línea. Lo de plaza de mercado normalmente no entra.
- **Montos:** la suma de las líneas es el total del gasto. Lo que entra a inventario lleva su monto; si solo se tiene el total, el sistema **propone** un reparto por el último costo de cada insumo y el usuario lo confirma o corrige, y esas líneas quedan marcadas como **costo estimado**. Un insumo de inventario que nunca se compró pide su monto la primera vez. Lo que no entra a inventario puede ir solo con el total y su categoría.
- **Cómo se reparte (decidido 2026-11-27):**
  - Cada línea sin monto pesa *cantidad × último costo*. El **último costo** es el de la última compra no anulada de ese insumo, primero la del mismo proveedor.
  - Una línea sin costo conocido pesa el promedio de las demás. Si ninguna tiene costo, se reparte en partes iguales.
  - Lo que sobra del redondeo va a la línea más grande, y cada línea recibe al menos 1 peso.
- **El último precio del proveedor** sale siempre de su compra no anulada más reciente por fecha de pago. Anular una compra lo devuelve al de la compra anterior, y registrar tarde una compra vieja no lo cambia (decidido 2026-11-27).
- **«Repetir la última compra»:** al elegir el proveedor, se precarga lo que se le suele comprar con su último precio, y solo se ajustan cantidades. Cada compra actualiza ese último precio. Solo se precarga lo que se puede comprar hoy: un insumo o una presentación desactivados no aparecen ni se pueden agregar al proveedor (decidido 2026-11-27).
- **Datos del proveedor:** el NIT y el teléfono son opcionales. Se guardan normalizados: el NIT sin puntos (el dígito de verificación no se calcula) y el teléfono en los 10 dígitos colombianos, celular o fijo (decidido 2026-11-27).
- Importar la factura electrónica (XML de la DIAN) y leer la foto de la factura llegan después del MVP, y reusan lo mismo.

### BR-CASH-005 — Retiros y otros movimientos
**Estado:** Confirmada.

Gastos, retiros, pagos a domiciliarios y demás movimientos conservan su motivo y no se confunden con ventas ni pagos de clientes.

**Decidido 2026-11-29 (3.4e):**
- **Otro ingreso:** plata que entra al cajón y que no es una venta (venta de cartón o aceite usado, un sobrante que devuelve el domiciliario). Lo registra el cajero sin código, con su motivo.
- **Ajuste de base:** sube o baja el fondo del cajón. Es un movimiento propio y la base de apertura del turno no cambia.
- **Gasto de caja:** puede ser una compra a un proveedor (con su documento). Usa las mismas líneas, la misma vista previa y el mismo último precio que el gasto externo, con la jornada del turno como fecha.
- **Sin freno por el efectivo del cajón:** no se valida contra lo que hay en el cajón. La diferencia aparece en el arqueo.
- **Lo que ve el cajero:** cada movimiento con su monto, nunca las sumas ni el efectivo esperado del turno.
- **Cuándo se puede:** registrar y anular, solo con el turno abierto.

### BR-CASH-006 — Permisos de caja
**Estado:** Confirmada.

El cajero abre turno, cobra y registra movimientos permitidos. No edita la base ni cierra caja. El encargado y el administrador sí.

**Sin cambiar de sesión (2026-10-19):** la tablet queda logueada con el cajero; toda acción de encargado se hace desde esa sesión con el **código TOTP o la tarjeta NFC** del encargado o administrador (BR-AUTH-005). Piden esa autorización: gasto de caja, gasto externo, retiro, ajuste de base, devolución, anulación de un movimiento, cambios al catálogo de gastos y ver totales del turno. La **corrección del método de un pago** la hace el cajero sin código (BR-CASH-002 nivel 3, actualizada 2026-11-17). Un **otro ingreso** lo registra el cajero sin código. El cierre de caja se autoriza **una sola vez** al iniciarlo.

### BR-CASH-007 — Historial financiero
**Estado:** Confirmada.

Pagos, devoluciones, gastos, retiros y ajustes son operaciones trazables. Una devolución es de encargado+, sale de un turno abierto (efectivo del cajón o transferencia) y puede hacerse también sobre una cuenta ya cerrada, como ajuste: la venta no cambia y la devolución resta en el recaudo de ese turno (decidido 2026-11-17). Una corrección crea un movimiento compensatorio o una reversión autorizada; nunca se borra un movimiento. Un movimiento o gasto externo mal registrado se **anula** (motivo + autorización) y se registra el correcto; un movimiento de caja solo se anula con su turno abierto. (Actualizada 2026-10-19.)

---

## 7.1 Reportes de ventas y gastos (MVP)

### BR-REPORT-001 — Ventas por categoría, subcategoría y producto
**Estado:** Confirmada (2026-10-19).

Se puede consultar cuánto se vendió agrupado por **categoría**, **subcategoría** o **producto**, filtrando por sede (o todas), rango de jornadas (`business_date`, ej. el mes), **canal** (mostrador, mesa, domicilio, recoger) y por una categoría o subcategoría concreta. Cada fila muestra cantidad vendida, venta **bruta**, **descuento** y venta **neta**.

- Cuentan los ítems **no anulados** de pedidos **cerrados** (`closed`); los pedidos cancelados o rechazados no suman.
- Los descuentos del pedido (cupón, descuento manual) se **prorratean entre los ítems que cubren** al venderse, para que la venta neta por categoría sea la real y la suma cuadre con la caja. Un producto regalado por cupón aparece con su venta bruta, el mismo monto de descuento y neto 0. (Actualizada 2026-10-26.)
- Las tarifas de domicilio se reportan aparte (BR-DELIVERY-008), no dentro de ninguna categoría.
- Acceso: no es para el cajero (BR-AUTH-002 le impide consultar el total de ventas). El **administrador** ve todas las sedes (consolidadas o comparadas); el **encargado** ve las de sus sedes con **su propia sesión** (PIN en el POS o email). Los dos exportan a CSV y eligen el rango de fechas (hasta 366 días). (Actualizada 2026-12-02.)
- **Ranking:** los productos se pueden ordenar del más al menos vendido (o al revés), por unidades o por venta neta, en el rango elegido. (2026-12-02.)
  - Se pueden incluir los productos de la sede que **no se vendieron** en el rango, en 0: es la señal para sacar un producto de la carta. Un producto archivado no sale. (2026-12-02, 3.5b.)
  - Cada producto muestra aparte las **unidades de pedidos cancelados** (lo que se preparó de más o se dejó de vender), que no suman a la venta, como la columna «cancelada» de `cronchy-pedidos`. (2026-12-02, 3.5b.)
- **Pedidos del período:** la lista de pedidos cerrados y cancelados, y su detalle por línea con los modificadores, se descargan como las hojas «Pedidos» y «Detalle» de `cronchy-pedidos`. Un cancelado aparece pero no suma. Lleva nombre y teléfono del cliente. (2026-12-02, 3.5b.)
- También se agrupa por **canal**, **jornada** (serie diaria) y **sede**.
- Un **combo** cuenta como un producto en su propia categoría, por su precio de venta.
- Los **extras y recargos premium** suman al producto que los lleva; el reporte por modificador es post-MVP.
- Los pedidos **históricos importados** de `cronchy-pedidos` se incluyen por defecto y pueden excluirse.
- Una venta pertenece a la **jornada del pedido** (`business_date`), aunque se cierre después de medianoche. Si una cuenta se cierra en una jornada posterior (quedó abierta al cerrar caja), sigue contando en la jornada en que se abrió: es de ese día, y ese caso es un error operativo (cuenta olvidada), no un flujo normal. (Actualizada 2026-10-19.)

### BR-REPORT-002 — Gastos por categoría, subcategoría e insumo
**Estado:** Confirmada (2026-10-19).

Se puede consultar cuánto se gastó agrupado por **categoría**, **subcategoría** o **insumo**, con los mismos filtros de sede y rango de jornadas, y filtrando por una categoría, subcategoría o insumo concreto (ej. «Frutas» → «Fresa»). Incluye **gastos de caja y gastos externos**, y permite separarlos.

**Ampliada (2026-12-02, 3.5c):**
- También se agrupa y filtra por **proveedor** («¿cuánto le compré a X en el mes?»), por jornada y por sede. Los gastos sin proveedor, sin insumo o sin subcategoría salen juntos en su propio grupo.
- Por insumo se ve la **cantidad** (en su unidad base), el **costo promedio** por unidad base del período y se ordena de mayor a menor gasto o cantidad (o al revés).
- Se descarga el **detalle línea por línea** con descripción, proveedor y documento, para cruzar con las facturas.
- Lo anulado (gasto de caja o externo) nunca suma.

### BR-REPORT-003 — Los reportes usan la foto del momento
**Estado:** Confirmada (2026-10-19).

Cada línea de venta y de gasto guarda **la categoría, la subcategoría y el nombre que tenía al registrarse** (snapshot). Reorganizar el catálogo después (mover un producto de categoría, renombrar un insumo) **no cambia** los reportes de meses anteriores.

### BR-REPORT-004 — Resumen de período
**Estado:** Confirmada (2026-10-19).

Para una jornada o un rango, por sede o consolidado, el resumen muestra en secciones separadas:
- **Ventas** (pedidos cerrados): número de pedidos, ticket promedio, venta bruta, descuentos (cupón y manual por separado), venta neta y desglose por canal. Se separan en **Ventas propias** (todos los canales menos Rappi) y **Rappi por cobrar** (canal `rappi`, BR-ORDER-016); el total del período suma ambas. (Actualizada 2026-11-17.)
- **Recaudo** (turnos del período): lo cobrado por método de pago, neto de devoluciones; gastos de caja, retiros y la diferencia de cada cierre. Los pagos Rappi por cobrar no son recaudo: no entraron ese día.
- **Gastos externos** del período.
- **Resultado simple:** venta neta − gastos (de caja y externos).

Domicilios y propinas se muestran aparte y **no** entran al resultado: la tarifa de domicilio se le paga al domiciliario y la propina es del personal. Ventas y recaudo pueden diferir (una cuenta pagada un día y cerrada al siguiente); por eso no se mezclan.

**Decidido (2026-12-03, 3.5e):**
- **Resultado** = venta neta (propias + Rappi) + compensación de Rappi por cancelaciones − gastos de caja − gastos externos. Domicilios, propinas, retiros, otros ingresos, ajustes de base y mermas no entran.
- **Recaudo como el arqueo:** por método, pagos + propinas + excedente − devoluciones. El efectivo es un solo cajón; cada transferencia, su cuenta. **Una devolución cuenta en la jornada en que salió la plata**, no en la del pago original, para que el recaudo del período cuadre con la suma de los cierres.
- **Ticket promedio** total (con Rappi) y de ventas propias (sin Rappi), al peso.

**Decidido (2026-12-13, 3.7d-4):** el resumen trae el **promedio de minutos de entrega** de domicilio y de recoger (desde que entra el pedido hasta que llega o se entrega), **sin programados**: uno programado para mañana da horas y desvía la media (Heredada, `cuentaParaPromedio` de `cronchy-pedidos`). Cada pedido trae sus minutos en el reporte de pedidos, también los programados.
- El administrador ve el total y, si quiere, una sección por sede. Las mermas van en su sección, solo en cantidades por unidad (BR-INV-014).

### BR-REPORT-005 — Reporte de control
**Estado:** Confirmada (2026-10-19).

Solo el **administrador** consulta, por período y sede, las acciones sensibles: anulaciones de ítems, cancelaciones (marcando las que tenían comanda enviada, que son merma), descuentos manuales, devoluciones, correcciones de método de pago, anulaciones de movimientos, ajustes de base y diferencias de cierre. Cada fila muestra quién ejecutó, quién autorizó, con qué método, si fue autoautorizado y el motivo, y hay un resumen por autorizador (cuántas acciones y por cuánto). El encargado no lo ve: es quien autoriza esas acciones.

**Decidido (2026-12-03, 3.5e-2):**
- También salen las verificaciones de pago con monto ajustado, las anulaciones de gastos externos y las anulaciones de mermas (BR-INV-014). Una cancelación Rappi siempre cuenta como consumida (ADR-017).
- El resumen por autorizador cubre todo el período filtrado. Lo hecho sin código (el actor ya era encargado o administrador) va como «Directo». Las diferencias de cierre no se autorizan: van en su propio total (cuántas y por cuánto; pueden ser negativas).
- Se filtra por tipo, sede, quién autorizó, quién lo hizo y solo lo que un administrador se autorizó a sí mismo.
- El período es por jornada de la sede (la diferencia de cierre, la de su turno). Se descarga en CSV.

---

## 8. Promociones y combos

### BR-PROMO-001 — Promociones del MVP
**Estado:** Confirmada.

En el MVP: **cupones** (BR-PROMO-003), **combos** de composición fija (BR-PROMO-004) y **descuentos manuales** (BR-PROMO-006). Los descuentos por día u horario son post-MVP.

### BR-PROMO-002 — Condiciones de validez
**Estado:** Propuesta (post-MVP para promociones avanzadas).

Una promoción podrá definir vigencia, días, franja horaria, sede, canal, productos y condiciones de uso. El backend valida siempre; la interfaz no declara válida una promoción.

### BR-PROMO-003 — Cupones
**Estado:** Heredada (regla 20) para el cupón de porcentaje; **Confirmada (2026-10-26)** para el monto fijo, el producto gratis y el mínimo de compra.

Un cupón es de uno de **tres tipos**:
- **Porcentaje:** descuenta un % (1–50%) sobre los ítems que cubre: toda la carta, o categorías y productos seleccionados. Una categoría cubre también sus productos futuros.
- **Monto fijo:** descuenta un monto (ej. $5.000) **sobre el total del pedido**, nunca sobre productos seleccionados. Se topa en el subtotal: un pedido nunca queda en negativo.
- **Producto gratis:** agrega a la orden **un producto fijo en cantidad fija** (ej. 1 porción de helado). El cliente no elige. Entra como una línea más, con el precio del canal y el 100% de descuento. Si ese producto no está disponible en la sede, el cupón se rechaza con su motivo. Si se retira el cupón, la línea regalada sale del pedido: se quita si no se ha enviado a cocina y se anula si ya se envió.

Además:
- **Mínimo de compra opcional,** en cualquier tipo (ej. «helado gratis en compras desde $30.000»). Se compara con el subtotal sin domicilio y sin la línea regalada. Si no se alcanza, el cupón se rechaza con su motivo.
- **El domicilio no entra en la base del descuento.** Un upsell se evalúa como cualquier ítem.
- Se redondea una sola vez sobre la base.
- **El descuento se reparte solo entre las líneas que cubre** (prorrateo por alcance): un cupón de churros no rebaja la venta neta de las bebidas en los reportes (BR-REPORT-001).
- Frenos: fecha de vencimiento (vale todo su último día, hora de Bogotá) y el interruptor activo. Sin tope de usos ni límite por cliente.
- Un cupón inválido **rechaza el pedido** con su motivo; nunca se ignora en silencio.
- Un cupón puede tener un anuncio en la carta; solo uno anunciado a la vez.
- **Alcance por sede (Confirmada):** al crear el cupón, el administrador elige si vale para **todas las sedes** o para **sedes seleccionadas**.
- El pedido guarda el código y el porcentaje como snapshot.

**Decidido (2026-11-10, 3.3e):**
- **El código no se edita.** Es la identidad que se comparte (links, piezas impresas); para otro código se crea otro cupón y se apaga el viejo.
- **Un anuncio a la vez:** anunciar un cupón le quita el anuncio al que lo tenía. La carta solo lo muestra si el cupón se puede usar en esa sede hoy (activo, no vencido, sede en su alcance).
- **En una cuenta abierta, el monto se recalcula en cada cambio de ítems** (una ronda nueva también se descuenta). Vencimiento, interruptor, sede y mínimo se revisan **solo al aplicarlo**: si después la cuenta baja del mínimo, el cupón sigue y descuenta sobre lo que queda (puede quedar en $0, a la vista).
- **Retirar un cupón de producto gratis con el regalo ya enviado a cocina** es una anulación: exige autorización del encargado (BR-AUTH-006), deja comanda de anulación y sale en el reporte de control. Con el regalo sin enviar, el cajero lo retira sin código.
- **Anular parte de una línea regalada:** las dos filas siguen regaladas al 100% (la anulada no fue venta); el monto del cupón baja a lo que queda vivo.
- **Reparto entre líneas** (prorrateo por alcance): en proporción al valor de cada línea, en pesos enteros, por el método del mayor resto. La suma cuadra exacta y ninguna línea recibe más que su valor.
- **En el POS** (3.3e-2): el cajero aplica el cupón solo en cuentas abiertas de **mostrador o mesa**; en domicilio y recoger va con el pedido web.
- **El valor queda congelado; el alcance, no:** el % o el monto se guardan con el pedido al aplicarlo. Qué productos y categorías cubre se lee del cupón al recalcular (si el admin lo cambia, la cuenta abierta lo toma en su siguiente cambio de ítems).
- **El vencimiento se compara con el día calendario de Bogotá** en el momento de aplicarlo (como el aviso de la carta): a las 12:30 am del día siguiente ya venció, aunque sea la misma jornada.
- Aplicar un cupón nunca deja el total por debajo de lo ya pagado: primero va la devolución.
- **El regalo** (3.3e-3): su cantidad la fija el cupón; el personal solo completa sus opciones (ej. el sabor) y notas. **Todo el regalo es gratis**, recargos de sus opciones incluidos, y no lleva extras ni acompañantes. Si el personal anula el regalo entero ya enviado, el cupón sigue aplicado en $0; para reponerlo se retira y se vuelve a aplicar.

Cupón de un solo uso, límites por cliente y producto gratis a elección del cliente: post-MVP.

### BR-PROMO-004 — Combos
**Estado:** Confirmada.

Un combo es un producto con **composición y precio fijos**, sin sustituciones en el MVP. El backend registra sus componentes para la comanda y, con inventario v1, para el consumo.

- **Inventario (2026-12-16):** un combo descuenta la receta **base** de cada componente × su cantidad, las recetas de las opciones elegidas **en el combo** y las líneas propias del combo (ej. una bolsa). Las opciones de los componentes no aplican, porque se eligen en el combo.

- Un producto **es combo mientras tenga componentes**; no hay una marca aparte. (2026-11-02)
- Las elecciones del combo (salsas, sabores…) se configuran en la **ficha del propio combo**, como en cualquier producto; no se piden las fichas de cada componente. (2026-11-02)
- **Sin combos anidados:** un combo no lleva otro combo. Un acompañante (BR-MOD-009) sí puede ser componente.

### BR-PROMO-005 — Combinación de promociones
**Estado:** Confirmada.

Un pedido admite **un cupón** como máximo. Un descuento manual puede coexistir con un cupón; se aplica sobre el total ya descontado y nunca sobre la línea regalada, que ya tiene el 100%. Reglas de prioridad más complejas: post-MVP.

### BR-PROMO-006 — Descuento manual
**Estado:** Confirmada.

Un descuento manual (monto o porcentaje) sobre un pedido requiere **autorización de encargado** y motivo, y queda auditado.

- **Uno vivo a la vez** por pedido (decidido 2026-11-10): para cambiarlo se retira y se aplica otro. Lo garantiza un índice único parcial, como el del cupón.
- **Hasta 100%** (decidido 2026-11-12): una cortesía total se hace con un descuento manual del 100%, con motivo y código. Un monto fijo no puede pasar lo que queda por descontar.
- **Se recalcula como el cupón:** su % queda congelado y se aplica sobre lo vivo en cada cambio de ítems; el monto fijo se mantiene y se topa si la cuenta baja.
- **Retirarlo también exige autorización de encargado** y queda auditado: lo que autorizó un encargado solo lo deshace un encargado.
- **Vale en cualquier cuenta abierta** (mostrador, mesa, domicilio, recoger): sirve para compensar un domicilio tarde o un error de cocina. Nunca deja el total por debajo de lo ya pagado.

### BR-BANNER-001 — Anuncio de la carta
**Estado:** Heredada (regla 20 bis).

La carta muestra un banner con imagen una vez por banner (el cliente recuerda el id visto). Solo un banner activo a la vez: **publicar uno retira el que estaba**, sin despublicarlo a mano. La imagen de un banner no se cambia: para otra pieza se crea otro banner, que por tener otro id sí se vuelve a mostrar (solo se renombra). Un banner sí se puede borrar: es configuración, no catálogo. Es de toda la organización y sale en la carta pública de los tres canales (domicilio, recoger y mesa); el frontend decide cuándo abrir el modal. (Actualizada 2026-11-03.)

---

## 9. Inventario, producción y distribución

> **Post-MVP:** el inventario v1 es el primer módulo después del MVP (ADR-020, definido en el grilling del 2026-12-14/15). Mientras tanto la disponibilidad se controla con BR-CATALOG-002.

### BR-INV-001 — Ubicaciones de inventario
**Estado:** Confirmada (ampliada 2026-12-15, ADR-020).

El inventario se lleva por **ubicación** (`inventory_locations`) de tipo **planta** o **punto de venta**. La planta no es una sede: no vende, no tiene precios ni caja. Cada ubicación tiene su propio saldo; el de una no está disponible en otra.

- Hay **una planta** para la organización y **una ubicación por tienda**. La tienda no tiene bodega y vitrina por separado.
- Hoy la planta funciona en el mismo espacio que la tienda, pero sigue siendo otra ubicación. Lo que pasa de una a otra va siempre por un **traslado** (BR-INV-007), así abrir otra sede no cambia nada.

### BR-INV-002 — Momento del descuento
**Estado:** Confirmada (ampliada 2026-12-15).

El inventario se descuenta **cuando un ítem se envía a cocina**, una sola vez por ítem y para todos los canales, desde la ubicación de la tienda del pedido. Los ítems que no se preparan (ej. una bebida embotellada) se «envían» igual, aunque su comanda no se imprima. Un ítem agregado después descuenta al enviarse.

- **Rappi:** sus ítems descuentan al **cerrar o cancelar** la cuenta, también si se canceló, porque el pedido ya salió (BR-ORDER-016). Siempre como **para llevar**, igual que domicilio y recoger: el pedido sale empacado (2026-12-16). No aplica «no se preparó».
- **En la misma operación que el envío** (2026-12-16): un ítem enviado queda descontado o no se envía. Si la ubicación de la tienda no ha arrancado, el envío sale igual y no descuenta (BR-INV-020).
- **Offline:** una venta hecha sin conexión descuenta cuando el POS sincroniza, con la misma función que en línea. El movimiento lleva la fecha y la jornada de la venta, se valora al costo promedio del momento del sync y sus alertas salen al sincronizar (ADR-021, 2026-12-22).
- **Programados:** descuentan cuando su comanda se dispara a cocina (BR-KDS-002), no al crearse.

### BR-INV-003 — Artículos con saldo y recetas
**Estado:** Confirmada (reescrita 2026-12-15, ADR-020).

Solo tienen saldo las cosas que se pueden contar en un estante:
- **Insumos:** lo que se compra a un proveedor (harina, aceite, vasos, tapas, pitillos, contenedores, una salsa comprada lista, el agua embotellada).
- **Preparaciones:** lo que hace la planta. La masa (g), cada sabor de salsa y de mezcla de helado (ml) y **cada tipo de churro** en unidades: churro de 16 cm, churro de 7 cm, churro loop, mini loop y minichurro (confirmados 2026-12-15). Todos salen de la **misma masa**.

Los **productos de venta y las opciones** no tienen saldo: se arman en el momento y descuentan por **receta**. Ejemplo: Cronchy Amigos = 10 churros grandes + 1 caja (para llevar); cada salsa elegida trae la suya (30 ml de esa salsa + 1 contenedor + 1 tapa). Lo que se vende tal cual tiene una receta de una línea (Agua 600 ml = 1 insumo «Agua 600 ml»).

- **Churros por producto** (confirmado 2026-12-15; es la base de las recetas que se cargan en INV-2):

  | Tipo de churro | Productos y opciones |
  |---|---|
  | 16 cm | Cronchy Churros (5), Cronchy Amigos (10), Cronchy Familiar (20), Churro Adicional, opción «+5 churros» (5) |
  | 7 cm | Chiqui Cronchy (2), Cronchy Fiesta (50) |
  | Minichurro | Cronchy Cono (1), Cronchy Mega (12), Mini Churros x6 (6), frappés y cafés fríos (4), bebidas calientes (2) |
  | Churro loop | Cronchy Clásico (1), Cronchy Frutilla (1), Ring Churro (1), Churro Loop adicional |
  | Mini loop | Ring Churro (1); solo ahí |
- La receta vive en el **producto** (base) y en cada **opción** de modificador. Cada línea dice un insumo o una preparación y su cantidad en unidad base, que se multiplica por la cantidad del ítem y de la opción.
- Un **upsell** es su propio ítem (BR-MOD), así que usa la receta de su producto.
- **Sin receta:** el producto o la opción se vende igual y no descuenta nada. Aparece en el reporte «sin receta». Agregar la receta después **no recalcula** lo vendido antes.
- **Opciones que quitan** algo («Sin azúcar», «Sin canela») no descuentan nada en v1.
- El **administrador** crea, edita y elimina las recetas. Cada cambio queda en la auditoría con el antes y el después. Eliminar o cambiar una receta no altera los movimientos ya hechos.
- **«No consume»** (2026-12-16): guardar una receta vacía la marca como revisada (ej. «Nivel de dulce: Normal»). El reporte «sin receta» muestra solo lo que nunca se configuró.
- **Una receta para toda la organización** (2026-12-16), como el catálogo. Al guardarla solo se aceptan artículos activos de la organización; si uno se desactiva después, la receta sigue descontando.
- El **encargado** lee las recetas con su costo en su sede; el cajero no.

### BR-INV-004 — Empaques y elementos de servicio
**Estado:** Confirmada (ampliada 2026-12-15).

La venta descuenta los empaques de la **presentación elegida**, no todas las alternativas. Cada línea de receta tiene una **condición**:
- **siempre**;
- **solo para llevar** (caja, tapa, bolsa);
- **solo en el local** (bandeja).

La marca por ítem (BR-ORDER-015) decide cuál aplica. Domicilio y recoger son siempre «para llevar». Un cono o un vaso que depende del tamaño va en la receta de la opción de tamaño.

### BR-INV-005 — Producción en planta
**Estado:** Confirmada (reescrita 2026-12-15: dos registros; lotes post-v1).

La planta registra con **cantidades reales** dos cosas distintas:
1. **Producción de una preparación:** los insumos consumidos (harina, aceite, azúcar…) y lo que salió (18 kg de masa, 4 L de salsa de arequipe, 10 L de mezcla de helado de fresa). La **fórmula** de la preparación (BR-INV-015) precarga los insumos, escalados a lo producido, y la persona de planta los corrige a lo real.
2. **Porcionado de churros:** al día siguiente, al contar y embolsar, se registra por línea el **tipo de churro**, la **cantidad contada** y los **gramos de masa** usados en esa línea. La masa sale y los churros entran al saldo de la planta.

Los churros que pasan la noche en refrigeración **sin contar no están en el inventario**. Lo que no salió bien se anota como merma de la masa. Sin lotes, vencimientos ni rendimiento teórico.
**Después:** lotes, rendimiento planeado frente a real.

- **Detalle (2026-12-18, INV-5):**
  - Lo producido **vale lo consumido** (al costo promedio de cada insumo); cada tipo de churro vale **sus gramos** de masa (el último toma el remanente, la suma da exacta).
  - Si un insumo no tenía costo conocido, lo producido entra **marcado** con costo desconocido, y los churros de esa masa también.
  - El **teórico** de cada insumo (lo que pedía la fórmula escalado a lo producido) lo calcula el **servidor** al registrar; la tablet solo precarga y la persona corrige a lo real.
  - La fecha puede ser de **hasta 7 días atrás** (como las mermas); el movimiento va con la jornada en que se registra.
  - Solo en una **planta arrancada**: sin arrancar no se guarda nada.
  - **Anular** lo hacen el encargado o el administrador, aunque lo producido ya se haya usado: el saldo queda negativo para revisión (BR-INV-009) y se registra de nuevo.

### BR-INV-006 — Trazabilidad de movimientos
**Estado:** Confirmada (ampliada 2026-12-15).

Todo movimiento registra artículo, cantidad, unidad, **valor**, ubicación, fecha y hora, jornada, motivo, operación de origen y responsable. Los movimientos **no se editan ni se borran**: las correcciones son movimientos de compensación.

- **Anulación:** una producción, un porcionado o un ajuste de conteo mal registrado lo anula **completo** el encargado o el administrador, con motivo. Se crean los movimientos inversos, queda auditado y luego se registra de nuevo. No hay edición.

### BR-INV-007 — Traslados entre ubicaciones
**Estado:** Confirmada (ampliada 2026-12-15).

Cada traslado identifica origen, destino, artículos y cantidades. El stock **sale del origen al enviarlo** y queda **en tránsito**. No está disponible en el destino antes de confirmar.

- El destino **confirma lo recibido** línea por línea. Si llegó menos o dañado, la diferencia queda como **merma de traslado** con motivo.
- El traslado lleva el **costo promedio del origen**.
- Se traslada en cualquier sentido: de planta a tienda, de tienda a planta (devolución) y entre tiendas.
- La misma persona puede enviar y recibir. Mientras la planta comparte el espacio con la tienda, el traslado se hace en dos toques.
- Un traslado enviado se puede **anular solo antes de confirmarse**; el stock vuelve al origen.
- **Sin pedidos de reposición** en v1: la tienda no los pide en el sistema; se coordina por fuera.
- Solo en línea.
- **Detalle (2026-12-18, INV-6):**
  - En el **destino** entra todo lo enviado, con el valor que traía del origen, y sale como **merma de traslado** lo que faltó, al valor exacto que traía y con su motivo (`short`, `damaged`, `rejected`).
  - Una ubicación **sin arrancar no frena** el traslado y **nunca lo vuelve merma**: en el origen sin arrancar no sale nada (y lo enviado llega con valor 0, marcado); en el destino sin arrancar no entra a ningún saldo, porque el producto está físicamente allí y entra a sus libros con su conteo de arranque (BR-INV-020). Si el destino arranca antes de recibir, al recibir sí entra.
  - El **origen puede quedar negativo** (BR-INV-009).
  - Al enviar, el POS del destino lo ve **por recibir** en tiempo real (`inventory.transfer_sent`).

### BR-INV-008 — Cancelaciones, «no se preparó» y devoluciones al stock
**Estado:** Confirmada (reescrita 2026-12-15; la regla de «no se preparó» se decidió el 2026-11-17).

Lo que se envió a cocina ya salió del inventario. Al **cancelar una cuenta o anular un ítem ya enviado**, el **encargado** (que ya autoriza con su código) puede marcar por ítem **«no se preparó»**:
- Esos ítems **devuelven al stock todo lo de su receta**, empaques incluidos, con un movimiento inverso (motivo y autorización).
- El resto queda como **merma** automática.
- La opción solo existe si la comanda del ítem sigue en `sent`. Si ya está `preparing`, `ready` o `delivered`, es merma siempre. No se decide solo por el estado de la comanda, porque una cocina que trabaja con la comanda impresa y no toca «empezar» en el KDS dejaría todo en `sent` e inflaría el inventario.
- **Detalle (2026-12-17, INV-3b):**
  - Vuelve **al valor con que salió**, en proporción a lo anulado; la devolución que completa lo enviado toma el remanente exacto, así el saldo y el costo quedan como si la venta no hubiera existido.
  - Los **acompañantes** anulados con su ítem lo siguen (si su comanda sigue `sent`), y retirar o cambiar el cupón también puede devolver su **regalo** enviado.
  - Un ítem que no cumple → la operación se **rechaza completa** (no se cancela ni se anula nada). En **Rappi** no existe. Lo que nunca descontó (programado sin disparar, ubicación sin arrancar) no devuelve nada.
  - Marcarlo pide **siempre** el código del encargado, aunque la operación sola no lo pidiera.
  - **Sin deshacer:** un «no se preparó» por error se corrige con un conteo y su ajuste (BR-INV-018); queda auditado quién lo marcó y quién lo autorizó.

Daños, muestras, desperdicios y pérdidas se registran como mermas con motivo (BR-INV-014).

### BR-INV-009 — Stock insuficiente y negativo
**Estado:** Confirmada (reemplaza la propuesta de bloquear el negativo).

Las ventas **nunca se bloquean por stock**, porque el POS vende offline. El saldo puede quedar negativo; eso genera una **alerta** (BR-INV-019) y queda para revisión. El control preventivo es manual: desactivar el producto cuando se acaba.

### BR-INV-010 — Fórmulas confidenciales
**Estado:** Confirmada (2026-12-15, pasa a v1).

Las fórmulas de producción (BR-INV-015) solo las ven el **administrador** y el **rol de planta**. Nunca se exponen al POS, al KDS ni a las superficies públicas.

### BR-INV-011 — Helados, salsas y toppings
**Estado:** Confirmada (2026-12-15, pasa a v1).

- La **mezcla de helado** y las **salsas** se llevan en **ml por sabor**, cada sabor como su propia preparación (o como insumo si se compra lista).
- La receta de cada tamaño u opción dice cuántos ml de mezcla consume. El administrador calibra una vez la equivalencia entre los gramos que se anuncian (Clásico 140 g) y los ml de mezcla.
- «Combinado de los dos» descuenta mitad de cada sabor.
- Los toppings son insumos en g o en unidades.
- Un cambio de sabor o una tanda nueva **no pone en cero** el saldo anterior.

### BR-INV-012 — Concurrencia y sincronización
**Estado:** Confirmada (ampliada 2026-12-15).

Ventas simultáneas, traslados y reintentos de sincronización no descuentan dos veces. Cada operación de origen descuenta una sola vez (idempotencia por origen). El saldo de cada artículo y ubicación se actualiza bloqueando su fila en la misma transacción que el movimiento. Así dos ventas a la vez no leen el mismo saldo viejo.

### BR-INV-013 — Unidades base y presentaciones de compra
**Estado:** Confirmada (2026-11-23). ADR-018.

Cada insumo se mide en **una unidad base**: gramos, mililitros o unidades. Las demás formas de comprarlo son **presentaciones** con su equivalencia (kilo = 1000 g, libra = 500 g, bolsa de 1 L = 1000 ml). Las recetas y el inventario siempre usan la unidad base. El **costo** de un insumo es su **promedio ponderado** por ubicación (NIIF pymes 13.18), y para Cronchy, como no responsable de IVA, el IVA que paga es parte del costo.

- Los **churros** se llevan, se trasladan y se cuentan en **unidades**: cada tipo va en bolsas de distinta cantidad, así que la bolsa no es una unidad del sistema (2026-12-15).

### BR-INV-014 — Registro de mermas
**Estado:** Confirmada (grilling del 3.5, 2026-12-01 y 2026-12-02; ampliada 2026-12-15 para el inventario v1).

Lo que se pierde (la masa que salió mal en planta, la mezcla de helado vencida, los churros que se cayeron) se anota para saber cuánto se desperdicia.

- **Qué se anota:** un encabezado (jornada, motivo, nota) con una o varias líneas. Cada línea es un **insumo**, un **producto** que se vende en la sede o una **preparación** (catálogo pequeño de la organización: masa de churros, mezcla de helado…), con su cantidad. **Solo cantidades, sin pesos.**
- **Unidad:** la pone el sistema y queda guardada (snapshot): el insumo en su unidad base, el producto por unidades y la preparación en la suya. Una preparación con mermas no cambia de unidad.
- **Motivo** de una lista fija: producción fallida, vencido, dañado o caído, muestra o degustación, y otro. Con «otro» la nota es obligatoria.
- **Jornada:** la de hoy en la sede por defecto; se puede anotar en una de hasta **7 días** atrás (lo de anoche se anota en la mañana), nunca en una futura.
- **Quién:** la registran el **cajero o el encargado** de la sede, y en la planta el **rol de planta**. El cajero solo ve las de hoy; el encargado y el administrador consultan cualquier rango.
- **Corrección:** no se edita ni se borra. Se **anula** con motivo: el encargado directamente, el cajero con el código del encargado (BR-AUTH-006). La anulación queda auditada y sale en el reporte de control (BR-REPORT-005).
- **Preparaciones:** las crea y edita el **administrador**; nunca se borran, se desactivan.
- **Solo en línea:** no se registran offline.
- **Dinero:** no toca la caja ni el resultado del período (BR-REPORT-004); el resumen las muestra en una sección aparte, por unidad.
- **Reporte (3.5d-2, 2026-12-03):** el administrador y el encargado ven las mermas por ítem, tipo, motivo, jornada, sede o persona que las registró, con cuántas mermas y líneas hubo. **Nunca se suman unidades distintas** (gramos, mililitros y unidades van por separado). Se puede ordenar «qué se pierde más» por número de veces o, dentro de una misma unidad, por cantidad. Se descarga en CSV, agrupado o línea por línea.
- **Inventario v1 (2026-12-15):**
  - Cada merma indica su **ubicación** (planta o tienda) y cada línea se convierte en su movimiento, valorizado al costo promedio.
  - Una **preparación** descuenta la preparación misma, no su fórmula.
  - Un **producto** descuenta su receta, solo las líneas «siempre»: sin empaques, porque no se sabe cómo se iba a servir.
  - Anular la merma crea los movimientos inversos.
- **Detalle (2026-12-18, INV-4b):**
  - Si no se dice la ubicación, es la **tienda** de la sede. La **planta** se elige a propósito, solo desde su sede anfitriona, y la registran el rol planta, el cajero con acceso a planta o el encargado (BR-INV-021). El rol planta no registra mermas de la tienda.
  - El movimiento va con la **jornada en que se registra**, aunque la merma sea de días atrás; la merma conserva su fecha para el reporte.
  - Un **combo** descuenta la base de sus componentes. Las **opciones** no cuentan: lo extra (la salsa de un Amigos que se cayó) va en otra línea, con su preparación y su cantidad.
  - Una ubicación sin arrancar guarda la merma con su ubicación y no mueve stock.

### BR-INV-015 — Fórmulas de producción
**Estado:** Confirmada (2026-12-15).

Las preparaciones que salen de una **producción** (masa, salsas, mezclas de helado) pueden tener una **fórmula estándar**; los tipos de churro no, porque salen del porcionado. Una fórmula usa insumos y también otras preparaciones, nunca a sí misma (2026-12-16). Dice qué insumos o preparaciones se consumen por una cantidad de referencia (por cada 10 kg de masa: 6 kg de harina, 1 L de aceite…). Al registrar una producción, la fórmula **precarga** el consumo escalado a lo producido y la persona de planta lo **corrige a lo real**. El movimiento siempre guarda lo real. El administrador crea, edita y elimina las fórmulas, con auditoría. Son confidenciales (BR-INV-010).

### BR-INV-016 — Costo del inventario
**Estado:** Confirmada (2026-12-15). ADR-018 y ADR-020.

- El costo es el **promedio ponderado móvil** por artículo y ubicación, guardado como valor total (COP enteros) más cantidad. El costo unitario se deriva.
- Las **salidas** (venta, merma, consumo de producción, traslado) salen al costo promedio actual.
- **Producción:** lo producido entra con el costo total de lo consumido.
- **Porcionado:** cada línea de churros entra con el costo de los gramos de masa de esa línea. Por eso un churro de 16 cm cuesta más que un minichurro.
- **Stock en cero o negativo:** cuando entra una compra o una producción, el nuevo promedio es **el costo de esa entrada**, sin promediar con el saldo negativo.
- **Sin costo conocido** (nunca comprado ni contado con costo): la salida va a costo 0 y queda **marcada** para revisión.
- **Traslado:** entra al destino al costo con el que salió del origen.

### BR-INV-017 — Compras que entran a inventario
**Estado:** Confirmada (2026-12-15). ADR-018.

La compra se registra **una sola vez**, como gasto (BR-CASH-008), y de ahí entra al stock:
- **Destino por línea:** una misma factura puede traer harina para la planta y vasos para la tienda, así que **cada línea** que entra a inventario tiene su destino: la **planta** o la **tienda** (la ubicación de la sede donde se registra la compra).
- **Destino por defecto:** cada insumo dice a dónde va normalmente (harina, aceite y azúcar → planta; vasos, tapas y pitillos → tienda). La línea lo copia y se puede cambiar en una compra puntual.
- Solo entran las líneas marcadas «entra a inventario», con su cantidad en unidad base y su monto como costo.
- **Se registra al recibir y solo lo recibido:** la compra se anota el día que llega la mercancía, con lo que realmente llegó, aunque se pague después. Sin pedidos al proveedor, cuentas por pagar ni faltantes que comparar en v1.
- **Quién:** el cajero y el encargado, como cualquier gasto (BR-CASH-004/008). El rol de planta no registra compras.
- **Plantilla del proveedor:** al elegir el proveedor se precargan sus productos recurrentes (BR-CASH-008) y cada uno muestra su **saldo y su mínimo** en su destino, para decidir cuánto se compra. El sistema no sugiere cantidades.
- **Anular el gasto** crea la salida inversa: la compensación exacta de lo que entró, enlazada al movimiento original (no se puede anular dos veces). Si lo comprado ya se consumió, el saldo queda negativo (BR-INV-009).
- Las compras registradas antes de arrancar el inventario de esa ubicación (BR-INV-020) no se cargan hacia atrás.
- **Detalle (2026-12-18, INV-4a):**
  - La entrada va con la **jornada en que se registra**, aunque el gasto externo diga otra fecha de pago: el kárdex avanza en el orden en que se registra.
  - El **destino se guarda** en la línea aunque esa ubicación no haya arrancado; solo mueve stock si arrancó.
  - Si el destino **no existe** (no hay planta creada, o la tienda no tiene su ubicación), el gasto se registra igual, sin destino y sin mover stock: el inventario nunca frena un gasto.

### BR-INV-018 — Conteos físicos y ajustes
**Estado:** Confirmada (2026-12-15).

- Se puede contar **en cualquier momento**, por ubicación, **a ciegas** (quien cuenta no ve el saldo esperado) y **parcial** (solo churros, solo empaques).
- La diferencia contra el saldo se convierte en un **movimiento de ajuste**, valorizado, que **aprueba el encargado** (en la planta, el encargado o el administrador). Un conteo rechazado no mueve nada.
- Un ajuste mal aprobado se anula con motivo (BR-INV-006).
- Contar los churros al cierre del día es **recomendado, no obligatorio** en v1.
- **Conteo diario esperado (2026-12-18, INV-7b):** el encargado o el administrador marcan por ubicación los artículos que se espera contar cada jornada (churros, helado, masa…). Una jornada queda **cubierta** cuando cada artículo marcado aparece en un conteo regular enviado o aprobado de esa jornada; se puede contar solo una parte y el resto queda pendiente. Es **blando**: el POS lo avisa al cerrar, pero nunca bloquea la caja ni las ventas. Si se vuelve obligatorio, el cierre de turno usará esa misma regla.
- **Detalle (grilling 2026-12-18, INV-7):**
  - Cuenta el personal de la ubicación (cajero, rol planta, cajero con acceso a planta, encargado). El encargado **puede aprobar su propio conteo**: la auditoría guarda quién contó y quién aprobó.
  - **A ciegas también después de enviar:** el cajero y el rol planta ven solo lo que contaron; lo esperado, la diferencia y su valor son del encargado y el administrador.
  - **Siempre parcial:** lo que no se cuenta no se toca; un artículo en cero se cuenta `0`.
  - Un artículo **no puede estar en dos conteos abiertos** de la misma ubicación. Si está en un conteo **enviado y sin aprobar**, el conteo nuevo lo **reemplaza** al enviarse: la línea vieja ya no ajusta.
  - El ajuste va con la **jornada de la aprobación**; lo que falta sale al costo promedio y lo que sobra entra al último costo conocido. Nota opcional al aprobar; sin motivo por línea (el análisis lo hace el reporte de diferencias, BR-INV-022).
  - Un conteo abierto se **descarta** con motivo (quien lo abrió o el encargado). Solo se anula el conteo **más reciente** de cada artículo: si uno posterior ya lo volvió a contar, el error se corrige con un conteo nuevo.
  - El **conteo de arranque no se anula** (BR-INV-020): se corrige con un conteo regular.

### BR-INV-019 — Mínimos y alertas
**Estado:** Confirmada (2026-12-15).

- Cada artículo puede tener un **mínimo por ubicación**. Es opcional, y una lista muestra los artículos sin mínimo.
- Cuando el saldo **cruza el mínimo hacia abajo** o **queda negativo**, sale una alerta **una sola vez**. No se repite hasta que el saldo se recupera por encima del mínimo.
- La alerta llega al POS y al administrador **en tiempo real**, a la lista «por reponer» y a un **grupo de Telegram de stock**, aparte del de pedidos.
- Al abrir la jornada se envía un **resumen diario** de lo que está bajo el mínimo.
- **Detalle (2026-12-21, INV-8):**
  - El mínimo lo fijan el **encargado** (en su tienda y en la planta que hospeda su sede) y el **administrador**, con auditoría.
  - **Llegar al mínimo ya avisa** (saldo ≤ mínimo); se recupera al quedar por encima. Un mínimo de 0 significa «avísame cuando se acabe».
  - Avisa cada vez que el estado **empeora**: de bien a bajo el mínimo, y de ahí a negativo. Si una reposición no alcanza el mínimo y el artículo vuelve a quedar negativo, **avisa otra vez**: es una noticia nueva.
  - **Un aviso por operación**, con todos los artículos que empeoraron en ella. Fijar un mínimo cambia el estado, pero no avisa.
  - Una ubicación **sin arrancar** no tiene alertas. Al aprobar su arranque se calcula el estado de todo, también de lo que tiene mínimo y nadie contó (queda en 0), sin avisar.
  - Los artículos y las ubicaciones desactivados no avisan.
  - Un conteo enviado avisa al POS en vivo que hay algo **por aprobar**, y el resumen diario dice cuántos hay.
- **Mensajes de Telegram (2026-12-21, INV-8c):** van al grupo de stock que configura el administrador; sin grupo no se envían. Un Telegram caído nunca frena una venta ni la apertura de caja.
  - **Alerta:** un mensaje por operación, con el estado de cada artículo **al enviarse**; lo que ya se repuso no sale.
  - **Resumen diario:** uno por turno, al abrirlo, con las ubicaciones de la sede (la planta sale en su sede anfitriona): lo negativo, lo que está bajo el mínimo, lo que **no se contó** y cuántos conteos hay por aprobar. Sin novedades no se envía.
  - «No se contó» revisa la **última jornada con turno**, no «ayer»: un día cerrado no es un día sin contar. Tampoco cuenta una jornada anterior al arranque de la ubicación.
- **Lista de compras (2026-12-21, INV-8b):** desde el admin o el POS, con un clic, lo que está por reponer sale en un mensaje de WhatsApp (`wa.me`, lo envía una persona) al **número de compras** que configura el administrador. Sin número, WhatsApp deja elegir el contacto.
  - Dos secciones: **«Por comprar»** (insumos) y **«Por producir o trasladar»** (preparaciones), agrupadas por ubicación, con saldo y mínimo. **No sugiere cantidades** (BR-INV-017) ni muestra costos.
  - Cada persona manda lo de las ubicaciones que puede ver: el administrador, todas; el cajero, su tienda (y la planta si tiene acceso).
  - No se guarda: al registrar la compra, el artículo sale solo de la lista.

### BR-INV-020 — Arranque del inventario
**Estado:** Confirmada (2026-12-15).

Cada ubicación arranca su inventario con un **conteo inicial** (cantidad y costo unitario por artículo). Lo crea, llena y aprueba el **encargado** de la sede (en la planta, el de su sede anfitriona) o el **administrador**, y **cada línea lleva su costo, obligatorio** (2026-12-16): sin costo, el saldo arrancaría valiendo $0 y la primera compra se promediaría contra ese cero. A la masa o los churros se les pone un costo estimado. Antes de eso, las ventas, compras, mermas y traslados de esa ubicación **no mueven stock**, y nada se recalcula hacia atrás. Así se cargan recetas y fórmulas con calma, y se puede encender primero la planta y luego cada tienda.

### BR-INV-021 — Roles y visibilidad
**Estado:** Confirmada (2026-12-15).

| Rol | Qué hace y qué ve |
|---|---|
| **Planta** (rol nuevo, en la sede anfitriona) | Produce, porciona, envía y recibe traslados, registra mermas y cuenta en la planta. Ve el saldo de la planta. **Sin caja ni ventas** |
| **Cajero** | Ve el saldo actual de su tienda **sin costos**. Recibe traslados, registra mermas y cuenta. Con el permiso **«acceso a planta»** opera también la planta, como el rol planta |
| **Encargado** | Su tienda **con costos**, movimientos, conteos y **mínimos** (2026-12-21). Aprueba ajustes, anula y marca «no se preparó». También puede operar la planta que comparte su sede |
| **Administrador** | Todo, incluido el costo y el margen por producto, recetas, fórmulas y mínimos. También por la web |

- **Un solo rol por sede y un permiso aparte** (2026-12-16): cada persona tiene un rol en la sede (cajero, encargado o planta). El administrador le activa a un cajero el permiso «acceso a planta» cuando también trabaja en la planta; un cajero nuevo no lo tiene. El encargado y el rol planta operan la planta por definición.
- **Una sola tablet** para el POS y la planta: todos entran con su PIN a la misma tablet y lo que pueden hacer lo decide su rol.

Producción, porcionado, traslados y conteos son **solo en línea** (BR-CORE-004).

### BR-INV-022 — Reportes de inventario
**Estado:** Confirmada (2026-12-15).

- **Saldo actual** por ubicación, con su valor.
- **Kárdex:** todos los movimientos de un artículo, con el saldo después de cada uno.
- **Costo y margen por producto (2026-12-21), solo el administrador:**
  - **Teórico:** la receta base × el costo promedio de hoy, y el margen contra su precio en cada canal. No incluye las opciones que elige el cliente.
  - **Real, por período:** lo cobrado menos el descuento, el impuesto y el **costo con que de verdad salió** cada ítem, con sus opciones y empaques. No incluye domicilio, propina ni la comisión de Rappi. Nunca se recalcula con la receta o el costo de hoy.
  - Lo vendido **sin costo confiable** (antes de arrancar, sin receta o sin costo conocido) se marca y se totaliza aparte: un margen incompleto se dice.
- **Diferencias de conteo** valorizadas, en la jornada en que se contó, con quién contó y quién aprobó; y las **jornadas sin contar** de cada artículo de conteo diario (solo días con turno cerrado; usa la marca actual).
- **Mermas valorizadas**, por causa: la merma registrada, el faltante de un traslado y lo que se preparó y se **canceló o anuló** (lo marcado «no se preparó» volvió al stock y no cuenta).
- **Saldo a una fecha (2026-12-21):** el saldo valorizado se puede pedir con fecha de corte, para el cierre de mes o de año.
- **Quién:** el encargado ve saldo, kárdex, diferencias y mermas de su sede (la planta sale en su sede anfitriona); el administrador, todo.
- **Productos y opciones sin receta.**

«Consumo teórico frente a real» por período queda para los reportes completos.

---

## 10. Fidelización de clientes

> **Post-MVP.** Requiere identificar al cliente; hoy el teléfono es su identificador.

### BR-CUSTOMER-001 — Consumo por cliente
**Estado:** Confirmada (MVP).

Para cada cliente (identificado por teléfono, a nivel organización) el sistema muestra: pedidos, **total consumido**, ticket promedio, primer y último pedido, y desglose por canal. Se calcula siempre desde los pedidos cerrados (incluido el historial migrado), sin contadores guardados que se puedan desfasar.

### BR-LOYALTY-001 — Fidelización basada en comportamiento
**Estado:** Confirmada como estrategia; criterios pendientes.

Segmentos deseados: compra única hace más de 7 días, cliente frecuente 30 días sin comprar, solo domicilio, solo local. Periodos y beneficios configurables.

### BR-LOYALTY-002 — Sellos por visita
**Estado:** Confirmada como estrategia; criterios pendientes.

Mecánica «compra 8 y el 9 es gratis», posiblemente con tarjeta NFC o QR. Debe definirse qué cuenta como visita válida.

### BR-LOYALTY-003 — Fidelización vinculada a compras reales
**Estado:** Propuesta.

Los beneficios se basan en compras válidas, no se duplican por reintentos de sincronización y se ajustan ante cancelaciones y devoluciones.

### BR-LOYALTY-004 — Comunicaciones de marketing
**Estado:** Pendiente.

Las campañas requieren una autorización de marketing **separada** del aviso de pedidos, desmarcada por defecto (Heredada, «casilla de avisos»).

---

## 11. Roles y permisos

### BR-AUTH-001 — Roles iniciales
**Estado:** Confirmada.

Roles: **Cajero**, **Encargado** y **Administrador**. El backend comprueba los permisos de cada operación; ocultar un botón no es autorización.

Migración desde `cronchy-pedidos`: `admin` → Administrador; `colaborador` → Cajero o Encargado, decidido persona por persona.

### BR-AUTH-002 — Permisos del cajero
**Estado:** Confirmada.

Puede: tomar y gestionar pedidos; enviar a cocina; cobrar; abrir turno; **aceptar o rechazar** pedidos QR y web; **verificar transferencias**; despachar domicilios (solicitar a la empresa, registrar el pago del domiciliario o la tarifa pagada); activar o desactivar productos y opciones; **corregir el método** de un pago de su turno, con motivo (BR-CASH-002 nivel 3, 2026-11-17).

No puede: anular ítems enviados ni cancelar ventas sin autorización; hacer devoluciones; editar la base; cerrar caja; consultar el total de ventas.

### BR-AUTH-003 — Permisos del encargado
**Estado:** Confirmada.

Todo lo del cajero, más: autorizar anulaciones y cancelaciones; aplicar descuentos manuales; hacer devoluciones; editar la base; cerrar caja; consultar los reportes de ventas, gastos y resumen de sus sedes (no el de control). (Actualizada 2026-10-19.)

### BR-AUTH-004 — Permisos del administrador
**Estado:** Confirmada.

Todo lo anterior, más: catálogo y precios, modificadores, zonas, cupones, banners, datos de cobro, contactos de domicilio, horarios, usuarios y dispositivos, reportes y export.

### BR-AUTH-005 — Autorización sensible mediante código TOTP o tarjeta NFC
**Estado:** Confirmada (actualizada 2026-10-18, ADR-010).

Las operaciones restringidas requieren la autorización de un encargado o administrador que **identifica a la persona** con uno de dos métodos: un **código TOTP** de su app autenticadora (Authy, Google Authenticator…), o uno de sus códigos de recuperación de un solo uso; o su **tarjeta NFC** personal, que basta sola (sin código) para ser rápida en horas pico. La organización elige qué métodos están habilitados. La autorización vale solo para esa operación. Se registra quién ejecutó, quién autorizó y con qué método.

### BR-AUTH-006 — Auditoría de acciones sensibles
**Estado:** Confirmada.

Se auditan: anulaciones, cancelaciones, descuentos manuales, devoluciones, cambios de base, cierres con diferencia, cambios de precio, cambios de datos de cobro y ajustes de inventario, con actor, fecha, sede, operación y motivo.

**Resuelto (2026-10-16, ADR-010):** un administrador **puede autorizarse a sí mismo**; la auditoría lo marca como autoautorizado para que sea visible en los reportes.

### BR-AUTH-007 — Dispositivos y acceso del personal
**Estado:** Confirmada.

El administrador registra cada tablet (POS o KDS) como **dispositivo** de una sede. El personal entra con **PIN** solo en un dispositivo registrado. El administrador también entra con email y contraseña desde cualquier lugar.

Ciclo de la tablet (2026-10-29): el administrador la registra y recibe un código de un solo uso que vence en 10 minutos; la tablet lo canjea por su credencial. Para reemplazar o reinstalar una tablet se genera un código nuevo: la anterior sigue funcionando hasta que se canjea. **Revocar es definitivo** (robo o pérdida): corta la tablet y sus sesiones, y para volver se registra un dispositivo nuevo. El prefijo de numeración de un POS no cambia nunca, ni siquiera al revocarlo.

Entrada con PIN (2026-10-29): la tablet muestra los nombres de quienes pueden entrar en su sede (personal con rol en ella y administradores, todos con PIN). En cada tablet hay **una persona a la vez**: si otra persona entra con su PIN, la sesión anterior de esa tablet se cierra. Las tablets de cocina (KDS) no abren sesión de personal.

---

## 12. Impuestos

### BR-TAX-001 — Precios con impuesto incluido
**Estado:** Confirmada.

Los precios del catálogo **incluyen** el impuesto. La tarifa se configura por producto; el impuesto se extrae del precio por línea y se guarda en la instantánea del pedido.

**Cómo se extrae** (decidido 2026-11-03, igual que Toteat): sobre el total de la línea, `neto = total ÷ (1 + tarifa)` redondeado al peso más cercano, e `impuesto = total − neto`. Así el total al cliente nunca cambia. Al 8%: 12.000 → 11.111 + 889; 25.000 → 23.148 + 1.852; 45.000 → 41.667 + 3.333. Implementado en `includedTax` (`src/modules/products/line.pricing.ts`).

**Con descuentos** (decidido 2026-11-13): el impuesto se extrae del **neto** de la línea, `total − su parte del descuento` (cupón y manual, BR-PROMO-003/005): se declara lo que se cobró. 11.000 con 20% de descuento → 8.800 → impuesto 652 (no 815). La línea regalada por un cupón lleva impuesto 0. Se recalcula en cada cambio (`refreshTotals`, `src/modules/orders/orders.totals.ts`).

### BR-TAX-002 — Régimen actual y transición
**Estado:** Confirmada; régimen definitivo pendiente.

Hoy Cronchy **no es responsable de impoconsumo**: todos los productos tienen tarifa 0% («no responsable»). Cuando lo sea, el administrador activará el **impoconsumo 8%** con **fecha de vigencia**, sin cambiar el precio final al cliente. Las ventas anteriores conservan su tarifa.

### BR-TAX-003 — Documento fiscal
**Estado:** Post-MVP.

La facturación y el POS electrónico DIAN (proveedor tecnológico, numeración y contingencia) van después del MVP. El recibo de POS no es un documento fiscal.

---

## 13. Privacidad de datos (Ley 1581)

### BR-PRIVACY-001 — Consentimiento por pedido
**Estado:** Heredada (regla 21).

Cada pedido web o QR guarda la **fecha y hora de aceptación** de la política de tratamiento de datos (la pone el servidor, nunca el cliente) y la **versión** de la política. El cliente lo acepta en cada pedido, y también en cada **solicitud de ítems** desde la mesa (`order_item_requests`, 3.6c-2). Los pedidos anteriores sin aceptación no se rellenan hacia atrás.

### BR-PRIVACY-002 — Avisos del pedido
**Estado:** Heredada («casilla de avisos»).

El pedido guarda si el cliente acepta avisos del pedido por WhatsApp (sí por defecto, porque es finalidad del servicio). Un «no» apaga los avisos de estado, pero no el contacto operativo (llamar o escribir por una novedad).

### BR-PRIVACY-003 — Supresión
**Estado:** Confirmada.

Si un cliente pide borrar sus datos, se **anonimizan** sus datos personales; sus pedidos se conservan para la contabilidad.

---

## 14. Reglas transversales

### BR-CORE-001 — Sede responsable
**Estado:** Confirmada.

Toda operación se asocia a la sede responsable. Precios, disponibilidad, caja e inventario se evalúan por sede (y por canal donde aplique).

### BR-CORE-002 — Idempotencia
**Estado:** Confirmada.

Un reintento por desconexión, timeout o sincronización repetida no duplica pedidos, pagos, movimientos de caja, descuentos de inventario ni avisos.

### BR-CORE-003 — Historial en lugar de borrado
**Estado:** Confirmada.

Las operaciones con efectos financieros, operativos o de inventario se cancelan, revierten o compensan; nunca desaparecen.

### BR-CORE-004 — Offline
**Estado:** Confirmada.

En el MVP el offline cubre las **cuentas de mostrador y de mesa que atiende el personal** desde el POS (actualizada 2026-10-20, ADR-014): crear la cuenta, agregar y quitar ítems, enviar a cocina con impresión local, anular o cancelar con la tarjeta o el código del encargado (se revalida al reconectar), cobrar en efectivo o con transferencia verificada en Bold y cerrar la cuenta, con un turno ya abierto. No se cambia de cajero sin conexión. Lo que no cuadre al sincronizar (precio desactualizado, autorización inválida, turno ya cerrado, mesa ocupada, rol retirado, reloj adelantado, pago a una cuenta que ya se cerró o canceló) **se registra tal como ocurrió** y queda para revisión del encargado; nunca se descarta. Ampliado 2026-12-22 (ADR-021):

- **Lo cobrado manda:** si un precio cambió mientras la tablet estaba sin conexión, se guarda el que cobró la tablet y se marca. En línea el cliente nunca envía precios.
- **El turno es el de la hora de la venta:** si ya se cerró, el pago entra como ajuste posterior de ese turno.
- **Rappi** requiere conexión.
- Si otra tablet cambió la cuenta mientras tanto, la operación que ya no aplica se rechaza y la ve el encargado. **Un pago nunca se rechaza:** entra marcado y, si sobra plata, queda por devolver. **Requieren conexión:** aceptar pedidos QR/web, verificar comprobantes, despachar domicilios y abrir o cerrar caja. Detalle en `sync-protocol.md`.

### BR-CORE-005 — Zona horaria y jornada
**Estado:** Confirmada.

Toda lógica de horario usa America/Bogota. La jornada operativa (`business_date`) agrupa caja, numeración y reportes, incluso para turnos que cruzan la medianoche.

---

## 15. Decisiones pendientes

1. **Régimen fiscal** definitivo y fecha de paso a responsable de impoconsumo (BR-TAX-002).
2. **Proveedor DIAN**, numeración y contingencia (post-MVP).
3. **Inventario (datos, no reglas):** el modelo quedó decidido (ADR-020, 2026-12-15). Falta **cargar** las recetas de todos los productos y opciones, las fórmulas de la planta y la equivalencia gramos → ml del helado (BR-INV-003/011/015), antes de arrancar cada ubicación (BR-INV-020).
4. **Producción avanzada:** lotes, vencimientos y rendimiento planeado frente a real (BR-INV-005).
5. **Fidelización:** mínimo para sello, definición de cliente frecuente, elegibilidad y ajustes por devolución (BR-LOYALTY-*).
6. **Promociones avanzadas:** por día/horario, producto gratis, límites de uso, sustituciones en combos.
7. **Autoautorización** del administrador (BR-AUTH-006).
8. **Combinado que depende de sus sabores:** hoy, si se agota un sabor en una sede, el cajero agota también «Combinado de los dos» a mano (BR-MOD-008). Automatizarlo requiere modelar la dependencia entre opciones.
9. **Para el contador (compras, ADR-018):** qué grupo NIIF aplica (confirmar el promedio ponderado); si las compras en plaza de mercado requieren documento soporte (Res. DIAN 167 de 2021); y confirmar la regla de costo con el stock en negativo que se adoptó (BR-INV-016: la entrada fija el nuevo promedio).

## 16. Criterio de aceptación del documento

Listo como base del diseño técnico cuando:
- Las reglas que afectan los módulos del MVP están decididas (cumplido en v0.2).
- Cada regla tiene un comportamiento observable y verificable.
- No hay contradicciones entre pedidos, pagos, caja, inventario y permisos.
- Los ejemplos reales de Cronchy se pueden recorrer paso a paso sin supuestos ocultos.
- Las reglas se pueden convertir en pruebas automatizadas.

**Siguiente paso:** ERD (`erd.md`) y catálogo de endpoints (`api.md`).
