"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { api, unwrap } from "@/lib/api/client";
import type { ApiResponse } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";

const storeId = () => {
  const id = useSessionStore.getState().device?.storeId;
  if (!id) throw new Error("La tablet no está vinculada");
  return id;
};

export type Availability = ApiResponse<"/api/v1/stores/{storeId}/availability", "get", 200>;
export const availabilityKey = ["availability"] as const;

/** «Qué hay hoy»: productos y opciones que se venden en la sede, con su estado (BR-CATALOG-002/003). */
export function useAvailability(enabled = true) {
  return useQuery({
    queryKey: availabilityKey,
    queryFn: () => unwrap(api.GET("/api/v1/stores/{storeId}/availability", { params: { path: { storeId: storeId() } } })),
    enabled,
  });
}

/** Lo que cambia al agotar: la carta (todos los canales) y esta lista. */
function useRefresh() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: availabilityKey });
    qc.invalidateQueries({ queryKey: ["menu"] });
  };
}

/** Agotar o volver a tener un producto en la sede. Cajero o más, sin código. Solo agota: ocultar es del admin. */
export function useSetProductAvailable() {
  const refresh = useRefresh();
  return useMutation({
    // La API pide los dos interruptores: se manda el isVisible que ya tiene (agotar nunca oculta).
    mutationFn: (vars: { productId: string; isAvailable: boolean; isVisible: boolean }) =>
      unwrap(
        api.PUT("/api/v1/stores/{storeId}/products/{productId}/state", {
          params: { path: { storeId: storeId(), productId: vars.productId } },
          body: { isAvailable: vars.isAvailable, isVisible: vars.isVisible },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Agotar o volver a tener una opción (salsa, topping) en la sede. */
export function useSetOptionAvailable() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (vars: { optionId: string; isAvailable: boolean }) =>
      unwrap(
        api.PUT("/api/v1/stores/{storeId}/modifier-options/{optionId}/state", {
          params: { path: { storeId: storeId(), optionId: vars.optionId } },
          body: { isAvailable: vars.isAvailable },
        }),
      ),
    onSuccess: refresh,
  });
}

/** Se pide al abrir el turno: revisar lo que quedó agotado de la jornada anterior. */
export const useSoldOutReview = create<{ pending: boolean; ask(): void; done(): void }>((set) => ({
  pending: false,
  ask: () => set({ pending: true }),
  done: () => set({ pending: false }),
}));

/** Lo agotado: productos visibles y opciones, con su nombre (para el aviso del día). */
export function soldOut(a: Availability | undefined) {
  if (!a) return { products: [], options: [] };
  return {
    products: a.products.filter((p) => p.isVisible && !p.isAvailable),
    options: a.optionGroups.flatMap((g) => g.options.filter((o) => !o.isAvailable).map((o) => ({ ...o, groupName: g.name }))),
  };
}
