"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Estado de la pantalla que no es del servidor: qué cuenta está activa. */
type PosUi = {
  activeOrderId: string | null;
  setActiveOrder(id: string | null): void;
};

export const usePosUi = create<PosUi>()(
  persist(
    (set) => ({
      activeOrderId: null,
      setActiveOrder: (activeOrderId) => set({ activeOrderId }),
    }),
    { name: "pos-ui" },
  ),
);
