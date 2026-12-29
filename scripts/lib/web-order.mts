/**
 * Crea un pedido como si viniera de la web (cronchy-pedidos), por la API pública.
 * Lo usan `pnpm dev:pedido-web` y los recorridos de Playwright (e2e/pedidos-web.spec.ts).
 *
 * Solo para desarrollo: usa la sesión de admin (de .env.local) únicamente para saber el id
 * del método de transferencia, que la API pública no expone.
 */
import { randomUUID } from "node:crypto";

export type WebOrderOptions = {
  channel: "delivery" | "pickup";
  payment: "cash" | "transfer";
  /** Para más tarde: la segunda franja de hoy (o la primera de mañana). */
  scheduled?: boolean;
  /** Producto por slug; por defecto, uno de churros con su salsa. */
  productSlug?: string;
  customerName?: string;
  /** Teléfono del cliente; por defecto uno falso. Solo desarrollo: dev:pedido-web pasa DEV_TEST_PHONE. */
  phone?: string;
  /** Barrio por nombre (búsqueda); por defecto «Centro». */
  neighborhood?: string;
};

export type WebOrderResult = { id: string; displayNumber: string; total: number; scheduledFor: string | null; trackingToken: string };

const API = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000") + "/api/v1";
const SLUG = process.env.DEV_STORE_SLUG ?? "cronchy";

// PNG de 1×1 (el servidor revisa los bytes mágicos del comprobante).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const r = await fetch(API + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  const json = text ? JSON.parse(text) : null;
  if (!r.ok) {
    const e = new Error(`${method} ${path} → ${r.status} ${json?.code ?? ""} ${json?.detail ?? ""}`) as Error & { problem?: unknown };
    e.problem = json;
    throw e;
  }
  return json as T;
}

type Section = { kind: string; groupId: string; minSelect: number; options: { id: string; isAvailable: boolean }[] };

/** Las elecciones obligatorias con la primera opción disponible de cada sección. */
function requiredSelections(sections: Section[]) {
  return sections
    .filter((s) => (s.kind === "included" || s.kind === "variant") && s.minSelect > 0)
    .map((s) => ({
      groupId: s.groupId,
      kind: s.kind as "included" | "variant",
      options: s.options.filter((o) => o.isAvailable).slice(0, Math.max(1, s.minSelect)).map((o) => ({ optionId: o.id, quantity: 1 })),
    }));
}

async function transferMethodId(channel: string): Promise<string> {
  const email = process.env.DEV_ADMIN_EMAIL;
  const password = process.env.DEV_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("Faltan DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD en .env.local");
  const { accessToken } = await call<{ accessToken: string }>("POST", "/auth/login", { email, password });
  const auth = { authorization: `Bearer ${accessToken}` };
  const stores = await call<{ data: { id: string; slug: string }[] }>("GET", "/stores", undefined, auth);
  const store = stores.data.find((s) => s.slug === SLUG);
  if (!store) throw new Error(`No existe la sede ${SLUG}`);
  const methods = await call<{ data: { id: string; kind: string; channels?: string[]; isEnabled?: boolean }[] }>(
    "GET",
    `/stores/${store.id}/payment-methods`,
    undefined,
    auth,
  );
  const m = methods.data.find((x) => x.kind === "transfer" && x.isEnabled !== false && (x.channels ?? []).includes(channel));
  if (!m) throw new Error(`La sede no tiene transferencia para ${channel}`);
  return m.id;
}

async function uploadProof() {
  const up = await call<{ proofKey: string; uploadToken: string; uploadUrl: string }>("POST", "/public/uploads/payment-proofs", {
    storeSlug: SLUG,
    contentType: "image/png",
    size: PNG.length,
  });
  const put = await fetch(up.uploadUrl, { method: "PUT", headers: { "content-type": "image/png", "content-length": String(PNG.length) }, body: PNG });
  if (!put.ok) throw new Error(`Subir el comprobante → ${put.status}`);
  return up;
}

export async function createWebOrder(opts: WebOrderOptions): Promise<WebOrderResult> {
  const { channel } = opts;
  const slug = opts.productSlug ?? "cronchy-churros";
  const product = await call<{ id: string; sections: Section[] }>("GET", `/public/stores/${SLUG}/products/${slug}?channel=${channel}`);
  const items = [{ productId: product.id, quantity: 1, selections: requiredSelections(product.sections) }];

  let delivery: Record<string, unknown> | undefined;
  if (channel === "delivery") {
    const hoods = await call<{ data: { id: string; name: string; stores: { storeSlug: string }[] }[] }>(
      "GET",
      `/public/neighborhoods?q=${encodeURIComponent(opts.neighborhood ?? "Centro")}`,
    );
    const hood = hoods.data.find((h) => h.stores.some((s) => s.storeSlug === SLUG));
    if (!hood) throw new Error("Sin barrio con cobertura para la prueba");
    delivery = {
      neighborhoodId: hood.id,
      address: "Calle 6 # 7-21 (prueba)",
      directions: "Casa esquinera, portón verde",
      location: { lat: 4.3369, lng: -74.3644 },
    };
  }

  let scheduledFor: string | undefined;
  if (opts.scheduled) {
    const slots = await call<{ days: { slots: string[] }[] }>("GET", `/public/stores/${SLUG}/order-slots`);
    const all = slots.days.flatMap((d) => d.slots);
    scheduledFor = all[1] ?? all[0];
    if (!scheduledFor) throw new Error("No hay franjas para programar");
  }

  let payment: Record<string, unknown> = { method: "cash" };
  if (opts.payment === "transfer") {
    const methodId = await transferMethodId(channel);
    const { proofKey, uploadToken } = await uploadProof(); // la respuesta trae más campos (uploadUrl, method del PUT)
    payment = { method: "transfer", methodId, proofKey, uploadToken };
  }

  const body = {
    channel,
    items,
    ...(delivery ? { delivery } : {}),
    ...(scheduledFor ? { scheduledFor } : {}),
    customer: { name: opts.customerName ?? "Cliente Web Prueba", phone: opts.phone ?? "300 123 4567" },
    notes: "Pedido de prueba (dev:pedido-web)",
    policyAccepted: true as const,
    notificationsOptIn: true,
    payment,
    expectedTotal: 0,
  };
  const create = (expectedTotal: number) =>
    call<WebOrderResult>("POST", `/public/stores/${SLUG}/orders`, { ...body, expectedTotal }, { "idempotency-key": randomUUID() });
  try {
    return await create(0);
  } catch (e) {
    // El total lo calcula el servidor: si no coincide, responde la cotización y se reintenta con ella.
    const p = (e as { problem?: { code?: string; quote?: { total?: number }; total?: number; expectedTotal?: number } }).problem;
    const total = p?.quote?.total ?? p?.total;
    if (p?.code !== "ORDER_TOTAL_CHANGED" || typeof total !== "number") throw e;
    return create(total);
  }
}
