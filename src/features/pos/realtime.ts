"use client";

import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { create } from "zustand";
import { useSessionStore } from "@/lib/auth/session-store";
import { connectStoreEvents, type StoreEvent, type StreamStatus } from "@/lib/realtime/store-events";
import { keys } from "./api";

/** Estado de la conexión en tiempo real, para mostrarlo en pantalla si hace falta. */
export const useRealtimeStatus = create<{ status: StreamStatus | "off" }>(() => ({ status: "off" }));

/**
 * Qué queries invalida cada evento. Los eventos son mínimos (`{ orderId, storeId, … }`):
 * el detalle se vuelve a pedir por REST. Regla: invalidar, nunca copiar el evento al caché.
 */
export function invalidateFor(qc: QueryClient, event: StoreEvent): void {
  const { type, data } = event;
  const orderId = typeof data.orderId === "string" ? data.orderId : null;
  const touchOrder = () => {
    if (orderId) qc.invalidateQueries({ queryKey: keys.order(orderId) });
    qc.invalidateQueries({ queryKey: keys.openOrders });
    // El tablero de pedidos web (Fase 5): pedidos, pagos, domicilios y comandas lo cambian.
    qc.invalidateQueries({ queryKey: ["web-orders"] });
  };

  if (type === "reset") {
    qc.invalidateQueries();
    return;
  }
  if (type.startsWith("order.")) {
    touchOrder();
    qc.invalidateQueries({ queryKey: keys.floor });
    return;
  }
  if (type === "table.changed") {
    qc.invalidateQueries({ queryKey: keys.floor });
    return;
  }
  if (type.startsWith("payment.") || type.startsWith("kitchen_ticket.") || type.startsWith("delivery.")) {
    touchOrder();
    return;
  }
  if (type.startsWith("cash_shift.")) {
    qc.invalidateQueries({ queryKey: keys.shift });
    return;
  }
  if (type.startsWith("catalog.")) {
    qc.invalidateQueries({ queryKey: ["menu"] });
    return;
  }
  // La web pausada o reanudada, y el tiempo estimado.
  if (type.startsWith("store.")) {
    qc.invalidateQueries({ queryKey: keys.store });
  }
}

/** Escucha el stream de la sede mientras la pantalla esté montada. */
export function useStoreEvents(): void {
  const qc = useQueryClient();
  const storeId = useSessionStore((s) => s.device?.storeId);
  const userId = useSessionStore((s) => s.session?.user.id ?? null);

  useEffect(() => {
    // En la maqueta (MSW) no hay stream: los datos falsos no cambian solos.
    if (!storeId || process.env.NEXT_PUBLIC_API_MOCKING === "enabled") return;
    const close = connectStoreEvents({
      storeId,
      onEvent: (event) => invalidateFor(qc, event),
      onStatus: (status) => useRealtimeStatus.setState({ status }),
    });
    return () => {
      close();
      useRealtimeStatus.setState({ status: "off" });
    };
    // Cambiar de persona reabre el stream con su token.
  }, [qc, storeId, userId]);
}
