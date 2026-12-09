# ADR-019 — El MVP del POS sale en línea; el offline llega después

**Estado:** Aceptada (2026-12-07). Modifica el calendario de [ADR-014](014-offline-mostrador-y-mesas.md); su diseño se mantiene.

## Contexto
ADR-014 define que el POS vende, envía a cocina y cobra sin internet, y sincroniza al reconectar (`/sync/push`, 3.9). Al cerrar el 3.3g, el backend del mostrador y de los pedidos web para recoger está completo, pero el 3.9 no existe. Esperar al 3.9 para empezar el front del POS retrasa ver la operación completa en pantalla.

## Decisión
- **El MVP del POS de mostrador sale en línea:** usa los endpoints REST y, sin conexión, no vende.
- **El offline se construye después** (3.9), con el diseño de ADR-014 sin cambios: las mismas operaciones, la credencial del dispositivo firmando el lote y lo que pasó se registra y se marca.
- **El front se prepara desde el día 1** para no rehacerse:
  - genera sus propios ids (UUIDv7; `id` opcional al crear cuentas, ítems y pagos);
  - reintenta con la misma `Idempotency-Key`;
  - sus llamadas que mueven datos pasan por una capa propia que después podrá encolar.

## Consecuencias
- **Riesgo operativo:** mientras no exista el 3.9, una caída de internet detiene la venta en el POS. Hay que tener un plan de respaldo manual (comanda en papel y registro posterior) hasta el offline.
- **El 3.9 sigue en el roadmap** después de 3.6–3.8. Volver a exigir el offline antes de salir a producción es otra decisión.
- **Los documentos de diseño quedan vigentes:** `sync-protocol.md` y la sección sync de `api.md` describen lo diseñado, marcado como no implementado.
