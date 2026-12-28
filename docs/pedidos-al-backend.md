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
