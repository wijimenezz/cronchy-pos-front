"use client";

import { API_URL, apiFetch, isDeviceRejected, refreshSession } from "@/lib/api/client";
import { useSessionStore } from "@/lib/auth/session-store";
import { SseParser, type SseMessage } from "./sse-parser";

/**
 * Stream de la sede: `GET /stores/{storeId}/events` (docs/frontend/README.md, «Tiempo real»).
 *
 * - Cliente con `fetch`, porque `EventSource` no deja mandar `Authorization`.
 * - Con sesión del personal manda `Bearer`; la tablet de cocina, `Device`.
 * - Guarda el último `id:` y reconecta con `Last-Event-ID`; si se perdió demasiado llega `reset`.
 * - El stream del personal se cierra al vencer el token: se reconecta con uno fresco.
 * - Credencial revocada o desconocida → se olvida la tablet (vuelve a «vincular»).
 */
export type StoreEvent = { id: string | null; type: string; data: Record<string, unknown> };
export type StreamStatus = "connecting" | "open" | "retrying";

type Options = {
  storeId: string;
  onEvent(event: StoreEvent): void;
  onStatus?(status: StreamStatus): void;
};

const MAX_BACKOFF_MS = 30_000;
const REFRESH_MARGIN_MS = 60_000;

async function authHeader(): Promise<string | null> {
  const { device } = useSessionStore.getState();
  let { session } = useSessionStore.getState();
  if (session) {
    if (new Date(session.accessExpiresAt).getTime() - Date.now() < REFRESH_MARGIN_MS) {
      session = await refreshSession();
    }
    return session ? `Bearer ${session.accessToken}` : null;
  }
  return device ? `Device ${device.credential}` : null;
}

function toEvent(msg: SseMessage): StoreEvent {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = msg.data ? JSON.parse(msg.data) : {};
    if (parsed && typeof parsed === "object") data = parsed as Record<string, unknown>;
  } catch {
    // datos no JSON: el evento igual sirve para invalidar
  }
  return { id: msg.id, type: msg.event, data };
}

/** Abre el stream y lo mantiene vivo. Devuelve la función para cerrarlo. */
export function connectStoreEvents({ storeId, onEvent, onStatus }: Options): () => void {
  const abort = new AbortController();
  let lastEventId: string | null = null;
  let attempt = 0;

  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      abort.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    });

  (async () => {
    while (!abort.signal.aborted) {
      onStatus?.(attempt === 0 ? "connecting" : "retrying");
      try {
        const auth = await authHeader();
        if (!auth) return; // sin tablet ni sesión: nada que escuchar
        const headers: Record<string, string> = { Accept: "text/event-stream", Authorization: auth };
        if (lastEventId) headers["Last-Event-ID"] = lastEventId;

        const res = await apiFetch(`${API_URL}/api/v1/stores/${storeId}/events`, {
          headers,
          signal: abort.signal,
          cache: "no-store",
        });

        if (await isDeviceRejected(res)) {
          useSessionStore.getState().setDevice(null);
          return;
        }
        if (res.status === 401 && auth.startsWith("Bearer ")) {
          // Token vencido: el próximo intento refresca.
          const fresh = await refreshSession();
          if (!fresh) return; // la sesión se cerró: vuelve a la lista de personal
          continue;
        }
        if (!res.ok || !res.body) throw new Error(`events ${res.status}`);

        onStatus?.("open");
        attempt = 0;
        const parser = new SseParser();
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const msg of parser.push(value)) {
            if (msg.id) lastEventId = msg.id;
            onEvent(toEvent(msg));
          }
        }
        // El servidor cerró (token vencido, reinicio): reconecta enseguida.
      } catch {
        if (abort.signal.aborted) return;
      }
      attempt++;
      const backoff = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(attempt - 1, 5));
      await wait(attempt === 1 ? 500 : backoff);
    }
  })();

  return () => abort.abort();
}
