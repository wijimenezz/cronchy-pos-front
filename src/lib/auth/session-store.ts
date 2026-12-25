"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";

/**
 * Lo que la tablet sabe de sí misma y de quién la está usando.
 *
 * - `device`: la credencial que entregó `POST /auth/devices/pair`. Vive hasta que el admin
 *   revoque la tablet. `kind` dice si es POS o cocina; `profile` (solo POS) lo elige quien la
 *   vincula: «principal» cobra y maneja la caja, «mesero» solo toma pedidos, envía e imprime.
 * - `session`: los tokens del cajero tras `POST /auth/pin-login` (access 15 min, refresh 12 h).
 *
 * Se guarda en IndexedDB detrás de `StateStorage`: si mañana el POS corre en Capacitor, se cambia
 * este almacenamiento por el Keystore sin tocar nada más.
 */
export type DeviceKind = "pos" | "kds";
export type DeviceProfile = "principal" | "mesero";

export type Device = {
  deviceId: string;
  kind: DeviceKind;
  /** null en la cocina. */
  profile: DeviceProfile | null;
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

/**
 * Varias pestañas del mismo navegador comparten IndexedDB, o sea, son la MISMA tablet.
 * Cuando una cambia la tablet o la sesión, avisa a las otras para que relean: si no, la otra
 * seguiría con tokens viejos (el refresh rota y el reusado cierra la sesión → 401).
 */
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("pos-session") : null;
let lastRaw: string | null = null;

const indexedDbStorage: StateStorage = {
  getItem: async (name) => {
    const raw = hasIdb() ? ((await tx<string | undefined>("readonly", (s) => s.get(name))) ?? null) : null;
    lastRaw = raw;
    return raw;
  },
  setItem: async (name, value) => {
    if (!hasIdb()) return;
    await tx("readwrite", (s) => s.put(value, name));
    if (value !== lastRaw) {
      lastRaw = value;
      channel?.postMessage("changed");
    }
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
      // Tablets vinculadas antes de guardar `kind`/`profile`: eran POS principales.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<State>;
        const old = p.device as (Omit<Device, "kind" | "profile"> & Partial<Device>) | null | undefined;
        const device: Device | null = old
          ? { ...old, kind: old.kind ?? "pos", profile: old.profile ?? (old.kind === "kds" ? null : "principal") }
          : null;
        return { ...current, ...p, device };
      },
      onRehydrateStorage: () => () => useSessionStore.setState({ hydrated: true }),
    },
  ),
);

channel?.addEventListener("message", () => void useSessionStore.persist.rehydrate());
