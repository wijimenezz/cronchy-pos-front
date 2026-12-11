"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

/**
 * Lo que la tablet sabe de sí misma y de quién la está usando.
 *
 * - `device`: la credencial que entregó `POST /auth/devices/pair`. Vive hasta que el admin
 *   revoque la tablet.
 * - `session`: los tokens del cajero tras `POST /auth/pin-login` (access 15 min, refresh 12 h).
 *
 * Se guarda en IndexedDB detrás de `StateStorage`: si mañana el POS corre en Capacitor, se cambia
 * este almacenamiento por el Keystore sin tocar nada más.
 */
export type Device = {
  deviceId: string;
  storeId: string;
  name: string;
  numberPrefix: string | null;
  credential: string;
};

export type Session = {
  accessToken: string;
  /** ISO. Calculado al recibir el token (`expiresIn`). */
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
  user: { id: string; name: string };
};

type State = {
  hydrated: boolean;
  device: Device | null;
  session: Session | null;
  setDevice(device: Device | null): void;
  setSession(session: Session | null): void;
};

const DB = "cronchy-pos";
const STORE = "kv";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Al renderizar en el servidor no hay IndexedDB: la sesión solo vive en el navegador.
const hasIdb = () => typeof indexedDB !== "undefined";

const indexedDbStorage: StateStorage = {
  getItem: async (name) =>
    hasIdb() ? ((await tx<string | undefined>("readonly", (s) => s.get(name))) ?? null) : null,
  setItem: async (name, value) => {
    if (hasIdb()) await tx("readwrite", (s) => s.put(value, name));
  },
  removeItem: async (name) => {
    if (hasIdb()) await tx("readwrite", (s) => s.delete(name));
  },
};

export const useSessionStore = create<State>()(
  persist(
    (set) => ({
      hydrated: false,
      device: null,
      session: null,
      setDevice: (device) => set({ device, session: null }),
      setSession: (session) => set({ session }),
    }),
    {
      name: "pos-session",
      storage: createJSONStorage(() => indexedDbStorage),
      partialize: ({ device, session }) => ({ device, session }),
      onRehydrateStorage: () => () => useSessionStore.setState({ hydrated: true }),
    },
  ),
);
