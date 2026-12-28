# Pedidos del front al backend

Cambios que el front necesita en la API de Backend-cronchy. Cada pedido explica qué falta, por qué y qué hace el front mientras tanto.

## 1. `GET /stores/{storeId}/staff`: decir quién puede autorizar

**Pedido el:** 2026-12-27 (Fase 3a, Authy).

**Qué falta.** Hoy cada persona trae solo `{ id, name }`. El diálogo de autorización del POS («¿Quién autoriza?») no sabe quién es encargado ni quién tiene Authy, así que muestra a todo el personal, cajeros incluidos.

**Por qué importa.** El cajero puede elegir a otro cajero. La API lo rechaza con `AUTHORIZATION_INVALID` y el mensaje («el código no es válido») confunde, porque el código sí era válido: la persona era la equivocada.

**Qué agregar a cada persona** (cualquiera de las dos formas sirve):
- `role` (`cashier` | `manager` | `admin` | `plant`, el rol en esa sede) y `authorizationMethods: { totp: boolean, nfc: boolean }`; o
- `canAuthorize: boolean`, que ya combine «es encargado o admin» con «tiene un método activo».

Los admins sin rol en la sede, pero que pueden autorizar, también deberían aparecer.

**Seguridad.** Son datos que la tablet ya puede pedir con su credencial. No exponen secretos: solo si la persona tiene un método activo, no el método en sí.

**Qué hace el front mientras tanto.** `authorizers()` en `src/features/manager-auth/manager-auth.tsx` ya filtra por esos campos si vienen. Si no vienen, muestra a todos. Al llegar el cambio, basta con regenerar el contrato (`npm run openapi:export` en el backend y `pnpm api:types` aquí).

## 2. `GET /stores/{storeId}/cash-shifts`: aceptar la autorización del encargado

**Pedido el:** 2026-12-27 (Fase 3b, historial de caja).

**Qué falta.** La ruta pide sesión de encargado (`storeScope(db, 'manager')`). Con la sesión del cajero responde `403`, y no acepta el header `Manager-Authorization` como sí lo hacen `summary` y `payments`.

**Por qué importa.** La tablet queda con el cajero logueado (BR-CASH-006: «sin cambiar de sesión»). Para ver el historial, el encargado tiene que bloquear y entrar con su PIN, a diferencia de ver el resumen de un turno, que se autoriza con su código.

**Qué agregar.** Aceptar `Manager-Authorization` en ese GET, con el mismo validador y la misma auditoría que `summary`.

**Qué hace el front mientras tanto.** Si responde 403, el Historial muestra «El historial de caja lo ve el encargado: entra con su PIN».
