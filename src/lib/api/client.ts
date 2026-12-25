"use client";

import createClient, { type Middleware } from "openapi-fetch";
import { useSessionStore, type Session } from "@/lib/auth/session-store";
import { ApiError, NetworkError, toProblem } from "@/lib/errors/api-error";
import type { paths } from "./schema";
import type { PinLoginResult } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

/**
 * `fetch` que, en modo maqueta, espera a que MSW esté escuchando (lo arranca
 * `instrumentation-client.ts`). Fuera de la maqueta es el `fetch` normal.
 */
export const apiFetch: typeof fetch = async (input, init) => {
  if (typeof window !== "undefined" && window.__mocksReady) await window.__mocksReady;
  return fetch(input, init);
};

export const api = createClient<paths>({ baseUrl: API_URL, fetch: (request) => apiFetch(request) });

/** Cabecera de la credencial de la tablet: `/staff`, `/auth/pin-login`, `/auth/refresh`. */
export function deviceAuth(): { Authorization: string } {
  const device = useSessionStore.getState().device;
  if (!device) throw new ApiError({ status: 401, code: "DEVICE_NOT_PAIRED" });
  return { Authorization: `Device ${device.credential}` };
}

export function sessionFromLogin(r: PinLoginResult, now = Date.now()): Session {
  return {
    accessToken: r.accessToken,
    accessExpiresAt: new Date(now + r.expiresIn * 1000).toISOString(),
    refreshToken: r.refreshToken,
    refreshExpiresAt: r.refreshExpiresAt,
    user: r.user,
  };
}

// ------------------------------------------------------------
// Refresh: UNA sola promesa en vuelo.
// El refresh rota en cada uso; dos refrescos simultáneos con el mismo token se leen como robo y
// el backend cierra la sesión (docs/api.md, "Un solo refresh en vuelo").
// ------------------------------------------------------------
let refreshing: Promise<Session | null> | null = null;

export function refreshSession(): Promise<Session | null> {
  refreshing ??= (async () => {
    const { session, device } = useSessionStore.getState();
    if (!session || !device) return null;
    try {
      const res = await apiFetch(`${API_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Device ${device.credential}` },
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      });
      if (!res.ok) {
        if (await isDeviceRejected(res)) useSessionStore.getState().setDevice(null);
        else useSessionStore.getState().setSession(null);
        return null;
      }
      const body = (await res.json()) as { accessToken: string; expiresIn: number; refreshToken?: string; refreshExpiresAt?: string };
      const next: Session = {
        ...session,
        accessToken: body.accessToken,
        accessExpiresAt: new Date(Date.now() + body.expiresIn * 1000).toISOString(),
        refreshToken: body.refreshToken ?? session.refreshToken,
        refreshExpiresAt: body.refreshExpiresAt ?? session.refreshExpiresAt,
      };
      useSessionStore.getState().setSession(next);
      return next;
    } catch {
      return session; // sin red: se reintenta en la próxima petición
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

const REFRESH_MARGIN_MS = 60_000;

/**
 * La credencial de la tablet ya no sirve:
 * - `401 DEVICE_REVOKED`: el admin la revocó;
 * - `401 DEVICE_UNAUTHORIZED`: no existe (en local pasa tras `db:reset`).
 * En los dos casos hay que vincular de nuevo.
 */
export async function isDeviceRejected(response: Response): Promise<boolean> {
  if (response.status !== 401) return false;
  try {
    const body = (await response.clone().json()) as { code?: string };
    return body?.code === "DEVICE_REVOKED" || body?.code === "DEVICE_UNAUTHORIZED";
  } catch {
    return false;
  }
}

const authMiddleware: Middleware = {
  async onRequest({ request }) {
    if (request.headers.has("Authorization")) return request;
    let session = useSessionStore.getState().session;
    if (!session) return request;
    if (new Date(session.accessExpiresAt).getTime() - Date.now() < REFRESH_MARGIN_MS) {
      session = await refreshSession();
    }
    if (session) request.headers.set("Authorization", `Bearer ${session.accessToken}`);
    return request;
  },
  async onResponse({ request, response }) {
    if (response.status !== 401) return response;
    // Tablet revocada o desconocida: se olvida la credencial y vuelve a «vincular».
    if (await isDeviceRejected(response)) {
      useSessionStore.getState().setDevice(null);
      return response;
    }
    // Token vencido o revocado: la tablet vuelve a la lista de personal.
    if (request.headers.get("Authorization")?.startsWith("Bearer ")) {
      useSessionStore.getState().setSession(null);
    }
    return response;
  },
};

api.use(authMiddleware);

/**
 * Desenvuelve una llamada de openapi-fetch: devuelve `data` o lanza `ApiError` /
 * `NetworkError`. Así los hooks trabajan con excepciones tipadas por `code`.
 */
export async function unwrap<T>(
  call: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let result: { data?: T; error?: unknown; response: Response };
  try {
    result = await call;
  } catch (cause) {
    throw new NetworkError(cause);
  }
  if (!result.response.ok) throw new ApiError(toProblem(result.response.status, result.error));
  return result.data as T;
}
