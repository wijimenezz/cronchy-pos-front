/**
 * Servidor simulado para la maqueta (MSW). Imita el contrato del backend: mismas rutas, mismas
 * formas y los mismos `code` de error. AQUÍ sí se calculan precios —hace de servidor—; el POS
 * nunca lo hace.
 */
import { http, HttpResponse, delay } from "msw";
import type { KitchenTicket, NewOrderItem, Order, OrderItem, Receipt } from "@/lib/api/types";
import {
  DEVICE_ID,
  MOCK_PIN,
  MOCK_TOTP,
  STORE_ID,
  findProduct,
  findTable,
  menu,
  paymentMethods,
  staff,
  store,
  tables,
} from "./data";

const BASE = `${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000"}/api/v1`;

const problem = (status: number, code: string, detail: string, extra: object = {}) =>
  HttpResponse.json({ type: "about:blank", title: detail, status, detail, code, ...extra }, {
    status,
    headers: { "Content-Type": "application/problem+json" },
  });

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

// ---------------- Estado en memoria ----------------
type Shift = { id: string; status: "open"; businessDate: string; openedBy: { id: string; name: string }; openedAt: string; isStale: boolean; openingFloat: number };
let shift: Shift | null = null;
const orders = new Map<string, Order>();
const tickets = new Map<string, KitchenTicket>();
let orderSeq = 11;
let currentUser: (typeof staff)[number] = staff[0];

function tokenFor(userId: string) {
  return `mock-access.${userId}.${Date.now()}`;
}
function userFromRequest(request: Request) {
  const auth = request.headers.get("Authorization") ?? "";
  const userId = auth.startsWith("Bearer mock-access.") ? auth.split(".")[1] : null;
  return staff.find((s) => s.id === userId) ?? null;
}

// ---------------- Precios (lado servidor) ----------------
function priceItem(input: NewOrderItem, existing?: OrderItem): OrderItem {
  const found = findProduct(input.productId);
  if (!found) throw problem(404, "PRODUCT_NOT_FOUND", "Producto no encontrado");
  const { product, category } = found;
  const modifiers: OrderItem["modifiers"] = [];
  const missing: string[] = [];

  for (const section of product.sections) {
    const chosen = input.selections?.find((s) => s.groupId === section.groupId);
    const count = chosen?.options.reduce((a, o) => a + o.quantity, 0) ?? 0;
    if (count < section.minSelect) missing.push(section.title);
    for (const o of chosen?.options ?? []) {
      const opt = section.options.find((x) => x.id === o.optionId);
      if (!opt) continue;
      modifiers.push({
        groupId: section.groupId,
        optionId: opt.id,
        groupName: section.title,
        optionName: opt.name,
        mode: section.kind,
        quantity: o.quantity,
        unitPrice: opt.price ?? 0,
      });
    }
  }

  const unitPrice = product.price + modifiers.reduce((a, m) => a + m.unitPrice * m.quantity, 0);
  return {
    id: existing?.id ?? input.id ?? uuid(),
    parentItemId: null,
    status: existing?.status ?? "pending",
    productId: product.id,
    productName: product.name,
    categoryId: category.id,
    categoryName: category.name,
    subcategoryId: null,
    subcategoryName: null,
    quantity: input.quantity,
    unitPrice,
    lineTotal: unitPrice * input.quantity,
    discountAmount: 0,
    taxRateBps: 800,
    taxAmount: Math.round((unitPrice * input.quantity * 800) / 10800),
    comboSnapshot: null,
    notes: input.notes ?? null,
    isTakeaway: input.isTakeaway ?? false,
    missing,
    imageKey: null,
    sort: existing?.sort ?? 0,
    sentAt: existing?.sentAt ?? null,
    kitchenTicketSequence: existing?.kitchenTicketSequence ?? null,
    paidQuantity: 0,
    pendingQuantity: input.quantity,
    pendingAmount: unitPrice * input.quantity,
    modifiers,
  } as unknown as OrderItem;
}

function recompute(order: Order): Order {
  const live = order.items.filter((i) => i.status !== "voided");
  const subtotal = live.reduce((a, i) => a + i.lineTotal, 0);
  const paid = order.payments.filter((p) => p.status === "verified").reduce((a, p) => a + p.amount, 0);
  const total = subtotal - order.discountTotal;
  Object.assign(order, {
    subtotal,
    total,
    taxTotal: live.reduce((a, i) => a + i.taxAmount, 0),
    paid,
    balance: Math.max(0, total - paid),
    updatedAt: now(),
  });
  return order;
}

type NewOrderHeader = { channel?: string; tableId?: string | null; referenceLabel?: string | null };

function newOrder(items: NewOrderItem[], id?: string, header: NewOrderHeader = {}): Order {
  orderSeq += 1;
  const order = {
    id: id ?? uuid(),
    storeId: STORE_ID,
    channel: header.channel ?? (header.tableId ? "table" : "counter"),
    source: "pos",
    status: "open",
    displayNumber: `T1-${String(orderSeq).padStart(3, "0")}`,
    businessDate: today(),
    tableId: header.tableId ?? null,
    referenceLabel: header.referenceLabel ?? null,
    externalRef: null,
    customerName: null,
    customerPhone: null,
    notes: null,
    scheduledFor: null,
    cashTendered: null,
    promisedAt: null,
    subtotal: 0,
    discountTotal: 0,
    deliveryFee: 0,
    taxTotal: 0,
    total: 0,
    createdByUserId: currentUser.id,
    deviceId: DEVICE_ID,
    createdAt: now(),
    updatedAt: null,
    items: items.map((i, n) => ({ ...priceItem(i), sort: n })),
    discounts: [],
    kitchenTickets: [],
    statusHistory: [],
    payments: [],
    paid: 0,
    balance: 0,
  } as unknown as Order;
  orders.set(order.id, recompute(order));
  return order;
}

function buildTicket(order: Order, items: OrderItem[], type: "normal" | "void", reason: string | null, qty?: number): KitchenTicket {
  const sequence = order.kitchenTickets.length + 1;
  const ticket: KitchenTicket = {
    ticketId: uuid(),
    type,
    sequence,
    status: "sent",
    reason,
    orderId: order.id,
    displayNumber: order.displayNumber,
    channel: order.channel,
    tableName: findTable(order.tableId)?.name ?? null,
    referenceLabel: order.referenceLabel,
    neighborhoodName: null,
    payment: null,
    externalRef: null,
    customerName: order.customerName,
    notes: order.notes,
    sentAt: now(),
    totalUnits: items.reduce((a, i) => a + (qty ?? i.quantity), 0),
    // BR-ORDER-015: en mostrador y mesa, EN MESA arriba y PARA LLEVAR abajo, sin bloques vacíos.
    sections: (["EN MESA", "PARA LLEVAR"] as const)
      .map((label) => ({
        label,
        items: items
          .filter((i) => i.isTakeaway === (label === "PARA LLEVAR"))
          .map((i) => ({
            itemId: i.id,
            quantity: qty ?? i.quantity,
            productName: i.productName,
            modifiers: i.modifiers.map((m) => ({ groupName: m.groupName, optionName: m.optionName, mode: m.mode, quantity: m.quantity })),
            comboComponents: [],
            notes: i.notes,
            upsellOf: null,
          })),
      }))
      .filter((section) => section.items.length > 0),
  } as KitchenTicket;
  order.kitchenTickets.push({ id: ticket.ticketId, sequence, type, status: "sent", fireAt: null, firedAt: null, createdAt: ticket.sentAt } as Order["kitchenTickets"][number]);
  tickets.set(ticket.ticketId, ticket);
  return ticket;
}

function checkManager(request: Request, auth: { method?: string; userId?: string; code?: string } | undefined) {
  const actor = userFromRequest(request);
  if (actor?.role === "manager") return null;
  if (!auth) return problem(403, "AUTHORIZATION_REQUIRED", "Esta acción requiere autorización del encargado");
  const approver = staff.find((s) => s.id === auth.userId);
  if (auth.method !== "totp" || approver?.role !== "manager" || auth.code !== MOCK_TOTP) {
    return problem(403, "AUTHORIZATION_INVALID", "El código no es válido");
  }
  return null;
}

/** Dos cuentas abiertas de ejemplo para que el cajón no arranque vacío. */
function seedOrders() {
  if (orders.size > 0) return;
  const all = menu.categories.flatMap((c) => c.products);
  const byName = (n: string) => all.find((p) => p.name === n)!;
  const clasico = byName("Cronchy Clásico");
  const a = newOrder(
    [
      {
        productId: clasico.id,
        quantity: 2,
        selections: clasico.sections.slice(0, 3).map((s) => ({ groupId: s.groupId, kind: "included", options: [{ optionId: s.options[0].id, quantity: 1 }] })),
      },
      { productId: byName("Tinto").id, quantity: 1 },
      { productId: byName("Tinto").id, quantity: 1, isTakeaway: true },
    ],
    undefined,
    { tableId: tables[1].id, referenceLabel: "Familia Gómez" },
  );
  a.createdAt = new Date(Date.now() - 23 * 60000).toISOString();
  buildTicket(a, a.items, "normal", null);
  a.items.forEach((i) => Object.assign(i, { status: "sent", sentAt: a.createdAt, kitchenTicketSequence: 1 }));
  const b = newOrder([{ productId: byName("Cronchy Amigos").id, quantity: 1, isTakeaway: true }], undefined, { referenceLabel: "Felipe" });
  b.createdAt = new Date(Date.now() - 6 * 60000).toISOString();
}

/** El listado no trae líneas ni pagos: solo la cabecera de la cuenta. */
function toSummary(o: Order) {
  const summary: Record<string, unknown> = { ...o, staleFromBusinessDate: null };
  for (const k of ["items", "discounts", "kitchenTickets", "statusHistory", "payments", "paid", "balance"]) delete summary[k];
  return summary;
}

/** La cuenta abierta de cada mesa. */
function openOrderOfTable(tableId: string, except?: string) {
  return [...orders.values()].find((o) => o.tableId === tableId && o.status === "open" && o.id !== except) ?? null;
}

function floor() {
  const byArea = new Map<string | null, unknown[]>();
  for (const table of [...tables].sort((a, b) => a.sort - b.sort)) {
    const order = openOrderOfTable(table.id);
    const list = byArea.get(table.area) ?? [];
    list.push({
      id: table.id,
      name: table.name,
      status: order ? "occupied" : "free",
      order: order
        ? {
            id: order.id,
            status: order.status,
            displayNumber: order.displayNumber,
            openMinutes: Math.max(0, Math.floor((Date.now() - Date.parse(order.createdAt)) / 60000)),
            total: order.total,
            balance: order.balance,
            pendingRequests: 0,
            staleFromBusinessDate: null,
          }
        : null,
    });
    byArea.set(table.area, list);
  }
  return { areas: [...byArea].map(([area, list]) => ({ area, tables: list })) };
}

/** Valida la mesa como el backend: que exista y que no tenga otra cuenta abierta. */
function checkTable(tableId: string | null | undefined, exceptOrderId?: string) {
  if (!tableId) return null;
  if (!findTable(tableId)) return problem(404, "TABLE_NOT_FOUND", "La mesa no existe");
  if (openOrderOfTable(tableId, exceptOrderId)) return problem(409, "TABLE_HAS_OPEN_ORDER", "La mesa ya tiene una cuenta abierta");
  return null;
}

// ---------------- Rutas ----------------
export const handlers = [
  http.post(`${BASE}/auth/devices/pair`, async ({ request }) => {
    await delay(400);
    const { pairingCode } = (await request.json()) as { pairingCode: string };
    if (pairingCode.replace(/[-\s]/g, "").length !== 8) {
      return problem(400, "DEVICE_PAIRING_CODE_INVALID", "El código no es válido o ya venció");
    }
    return HttpResponse.json({ deviceId: DEVICE_ID, storeId: STORE_ID, kind: "pos", name: "Caja principal", numberPrefix: "T1", credential: "mock-device-credential" });
  }),

  http.get(`${BASE}/stores/:storeId/staff`, async () => {
    await delay(200);
    return HttpResponse.json({ data: staff.map(({ id, name }) => ({ id, name })) });
  }),

  http.post(`${BASE}/auth/pin-login`, async ({ request }) => {
    await delay(350);
    const { userId, pin } = (await request.json()) as { userId: string; pin: string };
    const user = staff.find((s) => s.id === userId);
    if (!user || pin !== MOCK_PIN) return problem(401, "AUTH_INVALID_CREDENTIALS", "Credenciales inválidas");
    currentUser = user;
    seedOrders();
    return HttpResponse.json({
      accessToken: tokenFor(user.id),
      tokenType: "Bearer",
      expiresIn: 900,
      refreshToken: uuid(),
      refreshExpiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(),
      user: { id: user.id, name: user.name },
    });
  }),

  http.post(`${BASE}/auth/refresh`, () =>
    HttpResponse.json({ accessToken: tokenFor(currentUser.id), tokenType: "Bearer", expiresIn: 900, refreshToken: uuid() }),
  ),
  http.post(`${BASE}/auth/logout`, () => new HttpResponse(null, { status: 204 })),

  http.get(`${BASE}/auth/me`, ({ request }) => {
    const user = userFromRequest(request) ?? currentUser;
    return HttpResponse.json({ id: user.id, name: user.name, stores: [{ id: STORE_ID, name: store.name, slug: store.slug, role: user.role }] });
  }),

  http.get(`${BASE}/stores/:storeId`, () => HttpResponse.json(store)),
  http.get(`${BASE}/stores/:storeId/menu`, async () => {
    await delay(300);
    return HttpResponse.json(menu);
  }),
  http.get(`${BASE}/stores/:storeId/payment-methods`, () => HttpResponse.json({ data: paymentMethods })),

  http.get(`${BASE}/stores/:storeId/cash-shifts/current`, async () => {
    await delay(150);
    return HttpResponse.json({ shift });
  }),
  http.post(`${BASE}/stores/:storeId/cash-shifts`, async ({ request }) => {
    await delay(400);
    if (shift) return problem(409, "CASH_SHIFT_ALREADY_OPEN", "Ya hay un turno abierto");
    const user = userFromRequest(request) ?? currentUser;
    shift = { id: uuid(), status: "open", businessDate: today(), openedBy: { id: user.id, name: user.name }, openedAt: now(), isStale: false, openingFloat: store.defaultCashFloat };
    return HttpResponse.json({ shift, staleOpenOrders: [] }, { status: 201 });
  }),

  http.get(`${BASE}/stores/:storeId/orders`, ({ request }) => {
    const status = new URL(request.url).searchParams.get("status");
    const data = [...orders.values()]
      .filter((o) => !status || o.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(toSummary);
    return HttpResponse.json({ data, nextCursor: null });
  }),

  http.post(`${BASE}/stores/:storeId/orders`, async ({ request }) => {
    await delay(250);
    if (!shift) return problem(409, "CASH_SHIFT_NOT_OPEN", "No hay turno abierto");
    const body = (await request.json()) as { id?: string; items?: NewOrderItem[]; channel?: string; tableId?: string; referenceLabel?: string };
    if (body.channel === "table" && !body.tableId) return problem(400, "ORDER_TABLE_REQUIRED", "Elige la mesa de la cuenta");
    const tableError = checkTable(body.tableId);
    if (tableError) return tableError;
    try {
      return HttpResponse.json(newOrder(body.items ?? [], body.id, body), { status: 201 });
    } catch (r) {
      return r as Response;
    }
  }),

  http.get(`${BASE}/stores/:storeId/tables`, () =>
    HttpResponse.json(tables.map((t) => ({ ...t, storeId: STORE_ID, isActive: true, createdAt: now(), updatedAt: null }))),
  ),
  http.get(`${BASE}/stores/:storeId/floor`, async () => {
    await delay(150);
    return HttpResponse.json(floor());
  }),

  http.patch(`${BASE}/orders/:id`, async ({ params, request }) => {
    await delay(200);
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    if (order.status !== "open") return problem(409, "ORDER_NOT_OPEN", "La cuenta no está abierta");
    const patch = (await request.json()) as { tableId?: string | null; referenceLabel?: string | null; customerName?: string | null };
    if (patch.tableId === null && order.channel === "table") return problem(400, "ORDER_TABLE_REQUIRED", "Una cuenta de mesa necesita su mesa");
    const tableError = checkTable(patch.tableId, order.id);
    if (tableError) return tableError;
    if (patch.tableId !== undefined) order.tableId = patch.tableId as string;
    if (patch.referenceLabel !== undefined) order.referenceLabel = patch.referenceLabel?.trim() || null;
    if (patch.customerName !== undefined) order.customerName = patch.customerName?.trim() || null;
    order.updatedAt = now();
    return HttpResponse.json(order);
  }),

  http.get(`${BASE}/orders/:id`, ({ params }) => {
    const order = orders.get(params.id as string);
    return order ? HttpResponse.json(order) : problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
  }),

  http.post(`${BASE}/orders/:id/items`, async ({ params, request }) => {
    await delay(200);
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    if (order.status !== "open") return problem(409, "ORDER_NOT_OPEN", "La cuenta no está abierta");
    const { items } = (await request.json()) as { items: NewOrderItem[] };
    for (const p of items) {
      const found = findProduct(p.productId);
      if (found && !found.product.isAvailable) return problem(409, "PRODUCT_NOT_AVAILABLE", "Producto agotado");
    }
    order.items.push(...items.map((i, n) => ({ ...priceItem(i), sort: order.items.length + n })));
    return HttpResponse.json(recompute(order), { status: 201 });
  }),

  http.patch(`${BASE}/order-items/:id`, async ({ params, request }) => {
    const order = [...orders.values()].find((o) => o.items.some((i) => i.id === params.id));
    const item = order?.items.find((i) => i.id === params.id);
    if (!order || !item) return problem(404, "ORDER_ITEM_NOT_FOUND", "Ítem no encontrado");
    if (item.status !== "pending") return problem(409, "ORDER_ITEM_NOT_PENDING", "El ítem ya se envió a cocina");
    const body = (await request.json()) as Partial<NewOrderItem>;
    const current: NewOrderItem = {
      productId: item.productId,
      quantity: body.quantity ?? item.quantity,
      notes: body.notes ?? item.notes ?? undefined,
      isTakeaway: body.isTakeaway ?? item.isTakeaway,
      selections:
        body.selections ??
        Object.values(
          item.modifiers.reduce<Record<string, { groupId: string; kind: "included" | "variant" | "extra"; options: { optionId: string; quantity: number }[] }>>((acc, m) => {
            (acc[m.groupId] ??= { groupId: m.groupId, kind: m.mode as "included", options: [] }).options.push({ optionId: m.optionId, quantity: m.quantity });
            return acc;
          }, {}),
        ),
    };
    Object.assign(item, priceItem(current, item));
    return HttpResponse.json(recompute(order));
  }),

  http.delete(`${BASE}/order-items/:id`, ({ params }) => {
    const order = [...orders.values()].find((o) => o.items.some((i) => i.id === params.id));
    const item = order?.items.find((i) => i.id === params.id);
    if (!order || !item) return problem(404, "ORDER_ITEM_NOT_FOUND", "Ítem no encontrado");
    if (item.status !== "pending") return problem(409, "ORDER_ITEM_NOT_PENDING", "El ítem ya se envió a cocina");
    order.items = order.items.filter((i) => i.id !== item.id);
    return HttpResponse.json(recompute(order));
  }),

  http.post(`${BASE}/orders/:id/send`, async ({ params }) => {
    await delay(300);
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    const pending = order.items.filter((i) => i.status === "pending");
    if (pending.length === 0) return problem(409, "ORDER_NOTHING_TO_SEND", "No hay nada nuevo para enviar");
    const incomplete = pending.filter((i) => i.missing.length > 0);
    if (incomplete.length) {
      return problem(409, "ORDER_ITEM_INCOMPLETE", "Hay productos sin completar", { lines: incomplete.map((i) => ({ itemId: i.id, missing: i.missing })) });
    }
    const ticket = buildTicket(order, pending, "normal", null);
    pending.forEach((i) => Object.assign(i, { status: "sent", sentAt: ticket.sentAt, kitchenTicketSequence: ticket.sequence }));
    return HttpResponse.json(ticket, { status: 201 });
  }),

  http.post(`${BASE}/order-items/:id/void`, async ({ params, request }) => {
    await delay(300);
    const order = [...orders.values()].find((o) => o.items.some((i) => i.id === params.id));
    const item = order?.items.find((i) => i.id === params.id);
    if (!order || !item) return problem(404, "ORDER_ITEM_NOT_FOUND", "Ítem no encontrado");
    if (item.status !== "sent") return problem(409, "ORDER_ITEM_NOT_SENT", "El ítem no se ha enviado");
    const body = (await request.json()) as { quantity: number; reason: string; managerAuthorization?: { method: string; userId: string; code: string } };
    const denied = checkManager(request, body.managerAuthorization);
    if (denied) return denied;
    const ticket = buildTicket(order, [item], "void", body.reason, body.quantity);
    if (body.quantity >= item.quantity) item.status = "voided";
    else Object.assign(item, { quantity: item.quantity - body.quantity, lineTotal: item.unitPrice * (item.quantity - body.quantity) });
    recompute(order);
    return HttpResponse.json(ticket, { status: 201 });
  }),

  http.post(`${BASE}/orders/:id/payments`, async ({ params, request }) => {
    await delay(400);
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    if (order.items.some((i) => i.status !== "voided" && i.missing.length > 0)) {
      return problem(409, "ORDER_ITEM_INCOMPLETE", "Hay productos sin completar");
    }
    const body = (await request.json()) as {
      id?: string;
      storePaymentMethodId: string;
      amount?: number;
      items?: { orderItemId: string; quantity: number }[];
      receivedAmount?: number;
      tipAmount?: number;
    };
    const method = paymentMethods.find((m) => m.id === body.storePaymentMethodId);
    if (!method) return problem(404, "PAYMENT_METHOD_NOT_FOUND", "Método no encontrado");
    if (body.tipAmount && order.channel !== "table") return problem(409, "PAYMENT_TIP_NOT_ALLOWED", "La propina solo va en mesa");
    // Por ítems: el mock suma precio × unidades (la API real prorratea descuentos).
    const amount = body.items
      ? body.items.reduce((a, it) => a + (order.items.find((i) => i.id === it.orderItemId)?.unitPrice ?? 0) * it.quantity, 0)
      : (body.amount ?? order.balance);
    if (amount > order.balance) return problem(409, "PAYMENT_EXCEEDS_BALANCE", "El pago supera el saldo");
    if (method.kind === "cash" && body.receivedAmount != null && body.receivedAmount < amount) {
      return problem(422, "PAYMENT_RECEIVED_INSUFFICIENT", "Lo recibido no alcanza");
    }
    const payment = {
      id: body.id ?? uuid(),
      orderId: order.id,
      shiftId: shift?.id ?? "",
      storePaymentMethodId: method.id,
      methodCode: method.code,
      methodKind: method.kind,
      status: "verified",
      amount,
      tipAmount: body.tipAmount ?? 0,
      receivedAmount: method.kind === "cash" ? (body.receivedAmount ?? amount) : null,
      changeAmount: method.kind === "cash" ? (body.receivedAmount ?? amount) - amount : null,
      excessAmount: 0,
      reference: null,
      invalidReason: null,
      verifiedAt: now(),
      verifiedBy: currentUser.id,
      recordedBy: currentUser.id,
      deviceId: DEVICE_ID,
      createdAt: now(),
      items: [],
    } as unknown as Order["payments"][number];
    order.payments.push(payment);
    recompute(order);
    return HttpResponse.json(
      { payment, order: { id: order.id, total: order.total, paid: order.paid, balance: order.balance, paymentStatus: order.balance === 0 ? "paid" : "partial" } },
      { status: 201 },
    );
  }),

  http.post(`${BASE}/orders/:id/close`, async ({ params }) => {
    await delay(250);
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    if (order.balance > 0) return problem(409, "ORDER_BALANCE_DUE", "La cuenta tiene saldo");
    if (order.items.some((i) => i.status === "pending")) return problem(409, "ORDER_HAS_UNSENT_ITEMS", "Hay ítems sin enviar");
    order.status = "closed";
    return HttpResponse.json(order);
  }),

  http.post(`${BASE}/orders/:id/cancel`, async ({ params, request }) => {
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    const body = (await request.json()) as { reason: string; managerAuthorization?: { method: string; userId: string; code: string } };
    if (order.kitchenTickets.length > 0 || order.payments.length > 0) {
      const denied = checkManager(request, body.managerAuthorization);
      if (denied) return denied;
    }
    order.status = "cancelled";
    return HttpResponse.json(order);
  }),

  http.get(`${BASE}/orders/:id/receipt`, ({ params }) => {
    const order = orders.get(params.id as string);
    if (!order) return problem(404, "ORDER_NOT_FOUND", "La cuenta no existe");
    const receipt: Receipt = {
      orderId: order.id,
      displayNumber: order.displayNumber,
      status: order.status,
      isPreliminary: order.status === "open" && order.balance > 0,
      channel: order.channel,
      businessDate: order.businessDate,
      createdAt: order.createdAt,
      store: { name: store.name, address: store.address, phone: store.phone },
      tableName: findTable(order.tableId)?.name ?? null,
      referenceLabel: order.referenceLabel,
      externalRef: null,
      customerName: order.customerName,
      deliveryAddress: null,
      items: order.items
        .filter((i) => i.status !== "voided")
        .map((i) => ({ itemId: i.id, productName: i.productName, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal, modifiers: i.modifiers.map(({ groupName, optionName, mode, quantity, unitPrice }) => ({ groupName, optionName, mode, quantity, unitPrice })), notes: i.notes, upsellOf: null, missing: i.missing })),
      subtotal: order.subtotal,
      discounts: [],
      discountTotal: order.discountTotal,
      deliveryFee: 0,
      taxTotal: order.taxTotal,
      total: order.total,
      payments: order.payments.map((p) => ({ methodCode: p.methodCode, methodKind: p.methodKind, amount: p.amount, tipAmount: p.tipAmount, receivedAmount: p.receivedAmount, changeAmount: p.changeAmount })),
      footer: ["¡Gracias por tu compra!", "RECIBO DE CAJA", "Este documento no constituye", "factura de venta."],
    } as Receipt;
    return HttpResponse.json(receipt);
  }),
];
