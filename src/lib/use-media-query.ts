"use client";

import { useSyncExternalStore } from "react";

/** `true` mientras la media query se cumple. En el servidor responde `false`. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Teléfono (< 768 px, el `md` de Tailwind): diseño compacto. Si cobra lo decide el perfil (`useCanCharge`). */
export const PHONE_QUERY = "(max-width: 767px)";
export const useIsPhone = () => useMediaQuery(PHONE_QUERY);
