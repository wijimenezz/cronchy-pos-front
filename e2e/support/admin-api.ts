/**
 * Lo que los recorridos preparan por la API como admin: códigos de vinculación nuevos,
 * revocar una tablet. Usa las mismas variables que `pnpm dev:setup`.
 */
import createClient from "openapi-fetch";
import type { paths } from "../../src/lib/api/schema";

try {
  process.loadEnvFile(".env.local");
} catch {
  // sin .env.local: se usan las variables del entorno
}

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
export const CASHIER = { name: "Cajero Prueba", pin: "4826" };
export const MANAGER = { name: "Encargado Prueba", pin: "7391" };

let token = "";
const api = createClient<paths>({
  baseUrl: API_URL,
  fetch: (req) => {
    if (token) req.headers.set("Authorization", `Bearer ${token}`);
    return fetch(req);
  },
});

function ok<T>(res: { data?: T; error?: unknown; response: Response }, what: string): T {
  if (!res.response.ok) throw new Error(`${what}: ${res.response.status} ${JSON.stringify(res.error)}`);
  return res.data as T;
}

export async function adminLogin(): Promise<void> {
  const email = process.env.DEV_ADMIN_EMAIL;
  const password = process.env.DEV_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("Faltan DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD en .env.local");
  token = ok(await api.POST("/api/v1/auth/login", { body: { email, password } }), "login admin").accessToken;
}

export async function firstStore() {
  const stores = ok(await api.GET("/api/v1/stores"), "sedes").data;
  const slug = process.env.DEV_STORE_SLUG;
  const store = slug ? stores.find((s) => s.slug === slug) : stores.find((s) => s.isActive);
  if (!store) throw new Error("Sin sede activa");
  return store;
}

async function devices(storeId: string) {
  return ok(await api.GET("/api/v1/stores/{storeId}/devices", { params: { path: { storeId } } }), "tablets").data;
}

/**
 * Código nuevo para una tablet PROPIA de los recorridos (la crea si falta).
 * Nunca usa T1, T2 ni «Cocina»: pedir un código nuevo desvincula a la tablet que lo tenía,
 * y esas son las que se usan para probar a mano.
 */
export async function e2eDevice(kind: "pos" | "kds"): Promise<string> {
  const store = await firstStore();
  const name = kind === "pos" ? "E2E caja" : "E2E cocina";
  const existing = (await devices(store.id)).find((d) => d.name === name && d.kind === kind && d.status !== "revoked");
  if (existing) {
    return ok(
      await api.POST("/api/v1/devices/{id}/pairing-code", { params: { path: { id: existing.id } } }),
      "código",
    ).pairingCode;
  }
  const body = kind === "pos" ? { kind: "pos" as const, name, numberPrefix: "E1" } : { kind: "kds" as const, name };
  return ok(
    await api.POST("/api/v1/stores/{storeId}/devices", { params: { path: { storeId: store.id } }, body }),
    "crear tablet",
  ).pairingCode;
}

/**
 * Una tablet POS desechable (revocar es definitivo y su prefijo queda tomado):
 * usa el primer prefijo libre de Z1…Z99.
 */
export async function throwawayPos(): Promise<{ id: string; pairingCode: string }> {
  const store = await firstStore();
  const taken = new Set((await devices(store.id)).map((d) => d.numberPrefix));
  const prefix = Array.from({ length: 99 }, (_, i) => `Z${i + 1}`).find((p) => !taken.has(p));
  if (!prefix) throw new Error("Sin prefijos libres Z1…Z99");
  const d = ok(
    await api.POST("/api/v1/stores/{storeId}/devices", {
      params: { path: { storeId: store.id } },
      body: { kind: "pos", name: `E2E ${prefix}`, numberPrefix: prefix },
    }),
    "crear tablet",
  );
  return { id: d.id, pairingCode: d.pairingCode };
}

/** Una mesa nueva y libre para el recorrido (nombre único). */
export async function createTable(): Promise<string> {
  const store = await firstStore();
  const name = `E2E ${Date.now().toString(36).slice(-5)}`;
  ok(
    await api.POST("/api/v1/stores/{storeId}/tables", { params: { path: { storeId: store.id } }, body: { name, area: "E2E" } }),
    "crear mesa",
  );
  return name;
}

/** Borra el Authy de una persona (como el admin cuando cambió de celular). */
export async function resetAuthy(name: string): Promise<void> {
  const users = ok(await api.GET("/api/v1/users", { params: { query: { limit: 100 } } }), "personal").data;
  const person = users.find((u) => u.name === name);
  if (!person) throw new Error(`No existe «${name}»: corre pnpm dev:setup`);
  ok(await api.DELETE("/api/v1/users/{id}/totp", { params: { path: { id: person.id } } }), "resetear Authy");
}

export async function revoke(deviceId: string): Promise<void> {
  ok(await api.POST("/api/v1/devices/{id}/revoke", { params: { path: { id: deviceId } } }), "revocar");
}

/** Deja un producto disponible en la sede (lo usan los recorridos que lo agotan). */
export async function restockProduct(name: string): Promise<void> {
  const store = await firstStore();
  const product = ok(await api.GET("/api/v1/products"), "productos").data.find((p) => p.name === name && !p.archivedAt);
  if (!product) throw new Error(`No existe el producto ${name}`);
  ok(
    await api.PUT("/api/v1/stores/{storeId}/products/{productId}/state", {
      params: { path: { storeId: store.id, productId: product.id } },
      body: { isAvailable: true, isVisible: true },
    }),
    `reponer ${name}`,
  );
}

/**
 * Cancela las cuentas que la tablet «E2E caja» dejó abiertas y sin pagos (las de las tablets
 * reales nunca se tocan). El admin actúa directo: no pide el código del encargado.
 */
export async function cancelE2eOrders(): Promise<number> {
  const store = await firstStore();
  const device = (await devices(store.id)).find((d) => d.name === "E2E caja" && d.kind === "pos");
  if (!device) return 0;
  const open = ok(
    await api.GET("/api/v1/stores/{storeId}/orders", { params: { path: { storeId: store.id }, query: { status: "open", limit: 100 } as never } }),
    "cuentas abiertas",
  ).data as { id: string }[];
  let n = 0;
  for (const o of open) {
    const d = ok(await api.GET("/api/v1/orders/{id}", { params: { path: { id: o.id } } }), "cuenta");
    if (d.deviceId !== device.id || d.paid > 0) continue;
    ok(
      await api.POST("/api/v1/orders/{id}/cancel", {
        params: { path: { id: o.id }, header: { "idempotency-key": crypto.randomUUID() } } as never,
        body: { reason: "Limpieza de datos de prueba" },
      }),
      "cancelar cuenta de prueba",
    );
    n++;
  }
  return n;
}

/**
 * Deja cerrados los pedidos web de prueba: por aceptar → rechazado; abierto → cancelado.
 * Los demás (entregados, ya rechazados) no se tocan.
 */
export async function closeWebOrders(ids: string[]): Promise<void> {
  for (const id of ids) {
    const r = await api.GET("/api/v1/orders/{id}", { params: { path: { id } } });
    if (!r.data) continue;
    const header = { "idempotency-key": crypto.randomUUID() };
    if (r.data.status === "pending_acceptance") {
      await api.POST("/api/v1/orders/{id}/reject", {
        params: { path: { id }, header } as never,
        body: { reason: "Limpieza de datos de prueba", contactAttempt: "reached" },
      });
    } else if (r.data.status === "open") {
      await api.POST("/api/v1/orders/{id}/cancel", { params: { path: { id }, header } as never, body: { reason: "Limpieza de datos de prueba" } });
    }
  }
}

/** Deja la web de la sede recibiendo pedidos y con el tiempo estimado normal (un recorrido pudo dejarla pausada). */
export async function resetOnlineOrders(): Promise<void> {
  const store = await firstStore();
  const header = { "idempotency-key": crypto.randomUUID() };
  await api.POST("/api/v1/stores/{storeId}/online-orders/resume", { params: { path: { storeId: store.id }, header } as never });
  await api.PUT("/api/v1/stores/{storeId}/estimated-time", {
    params: { path: { storeId: store.id }, header: { "idempotency-key": crypto.randomUUID() } } as never,
    body: { minMinutes: 20, maxMinutes: 25 },
  });
}
