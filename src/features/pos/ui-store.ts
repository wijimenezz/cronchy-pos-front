"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { OrderHeader } from "@/lib/api/types";

/** Cómo entran los productos nuevos de la cuenta (BR-ORDER-015). */
export type ServiceMode = "here" | "takeaway";

/** Estado de la pantalla que no es del servidor. */
type PosUi = {
  /** La cuenta abierta en pantalla; `null` = cuenta nueva aún sin productos. */
  activeOrderId: string | null;
  /** Mesa y nombre elegidos para la cuenta nueva, antes de que exista en el servidor. */
  draft: OrderHeader;
  serviceMode: ServiceMode;
  /** Abre una cuenta existente, o una nueva vacía con `null`. */
  setActiveOrder(id: string | null): void;
  /** Cuenta nueva con mesa y nombre ya elegidos (desde el salón). */
  startDraft(draft: OrderHeader): void;
  setDraft(patch: Partial<OrderHeader>): void;
  setServiceMode(mode: ServiceMode): void;
};

const EMPTY_DRAFT: OrderHeader = {};

export const usePosUi = create<PosUi>()(
  persist(
    (set) => ({
      activeOrderId: null,
      draft: EMPTY_DRAFT,
      serviceMode: "here",
      setActiveOrder: (activeOrderId) =>
        set((s) =>
          activeOrderId === s.activeOrderId
            ? s
            : {
                activeOrderId,
                draft: EMPTY_DRAFT,
                // La cuenta recién creada conserva el modo con que se empezó; cualquier otra arranca en mesa.
                serviceMode: activeOrderId && s.activeOrderId === null ? s.serviceMode : "here",
              },
        ),
      startDraft: (draft) => set({ activeOrderId: null, draft, serviceMode: "here" }),
      setDraft: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
      setServiceMode: (serviceMode) => set({ serviceMode }),
    }),
    { name: "pos-ui" },
  ),
);
