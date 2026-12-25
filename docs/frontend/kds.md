# Cocina (KDS) — `/cocina` en Fronted-cronchy

Una tablet en la cocina, registrada como dispositivo `kds` de la sede. Es un **modo** de Fronted-cronchy: cuando la tablet vinculada es de cocina, la app entra directo a `/cocina`.

- **Quién:** la tablet de cocina, sin PIN ni persona: el historial guarda el dispositivo. El cajero también puede usar estas rutas desde el POS.
- **Auth:** `Authorization: Device <credencial>`.
  - **Vincular:** el admin crea la tablet con `POST /stores/{storeId}/devices` y `kind: kds` (sin `numberPrefix`); la tablet canjea su código en `POST /auth/devices/pair`.
  - Una tablet de cocina **no abre sesión de personal**: `pin-login` responde `403 DEVICE_NOT_POS`.

## La pantalla
**Para qué:** ver las comandas como salen impresas y moverlas por estado.

**Estados:**
- en espera de un programado (`fireAt` sin `firedAt`);
- `sent` (por empezar), `preparing`, `ready`;
- `delivered`, que sale de la pantalla;
- las **anulaciones** (`type: void`), resaltadas con su `reason`.

**Endpoints:**
- **La lista:** `GET /stores/{storeId}/kitchen-tickets` con `?status=active` (por defecto), `scheduled` (los programados en espera) o `ready`.
  - Cada comanda viene **como la impresa y sin precios**.
  - `payment` solo aparece en pedidos web de domicilio o recoger, para saber si ya se pagó.
- **Botones:**
  - «Empezar»: `POST /kitchen-tickets/{id}/start`;
  - «Listo»: `/ready`;
  - «Volver», un listo por error: `/recall`;
  - «Entregado»: `/deliver`. En recoger, si era la última y el saldo es 0, cierra la cuenta;
  - «Visto», en anulaciones: `/acknowledge`;
  - «A cocina», para adelantar un programado: `/fire-now`.
- **Reimprimir:** `GET /kitchen-tickets/{id}/print`.

**Colores por demora:** los calcula la pantalla con `sentAt`, `startedAt`, `readyAt` y `promisedAt` (o `scheduledFor`). La API no los manda.

**Errores:**
- `INVALID_STATE_TRANSITION`: otra pantalla ya la movió; recarga.
- `KITCHEN_TICKET_NOT_FIRED`: es un programado en espera; primero «A cocina».
- `KITCHEN_TICKET_NOT_VOID`: «Visto» solo es para anulaciones.
- `KITCHEN_TICKET_ALREADY_FIRED`.

**Tiempo real:** `GET /stores/{storeId}/events` con la credencial de la tablet. La cocina recibe **solo** `kitchen_ticket.*` (`created`, `fired`, `status_changed`) y `catalog.*`. Con cada evento, recarga la lista. Con `event: reset`, recarga todo. Revocar la tablet cierra el stream.

**Offline:** la pantalla de cocina necesita conexión. Sin internet, el POS imprime la comanda en el local, y al sincronizar la comanda aparece aquí como cualquier otra.

## Cómo se construye
Sigue los 7 pasos del [README](README.md#3-cómo-se-desarrolla-una-vista-7-pasos):
- la máquina de estados de la comanda está en [`state-machines.md`](../state-machines.md) §2;
- la query de la lista se invalida con cada evento del stream;
- cada botón es una mutación que, si falla con `INVALID_STATE_TRANSITION`, recarga y no insiste.
