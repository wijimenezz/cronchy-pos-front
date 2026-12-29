/**
 * El TABLERO de pedidos web (reciclado de cronchy-pedidos, `lib/pedidos/estados.ts`): las mismas
 * cuatro columnas, ahora sobre los estados de la API. Funciones puras.
 */

export const COLUMNS = [
  { id: "new", title: "Sin aceptar", empty: "Nada pendiente por aceptar." },
  { id: "preparing", title: "En preparación", empty: "Nada en el fuego." },
  { id: "out", title: "En camino / Listos", empty: "Nada saliendo." },
  { id: "done", title: "Terminados", empty: "Todavía nada terminado hoy." },
] as const;
export type ColumnId = (typeof COLUMNS)[number]["id"];

export type BoardOrder = {
  id: string;
  status: string;
  channel: string;
  /** Domicilio: `pending` · `requested` · `picked_up` · `delivered` · `failed`. */
  deliveryStatus?: string | null;
  /** Recoger: la comanda ya está lista (o entregada). */
  kitchenReady?: boolean;
};

/** Los canales de la web (los de mesa QR van en la Fase 6). */
export const isWebChannel = (channel: string) => channel === "delivery" || channel === "pickup";

/**
 * En qué columna va un pedido. Siempre una: lo cancelado o rechazado cae en «Terminados»
 * (para la cocina es un pedido que ya no toca), igual que en cronchy-pedidos.
 */
export function columnOf(o: BoardOrder): ColumnId {
  if (o.status === "pending_acceptance") return "new";
  if (o.status !== "open") return "done";
  if (o.channel === "delivery") return o.deliveryStatus === "picked_up" ? "out" : "preparing";
  return o.kitchenReady ? "out" : "preparing";
}

type Tickets = { type: string; status: string }[];

/** ¿Las comandas (normales) del pedido ya están listas? Sin comandas, no. */
export function ticketsReady(tickets: Tickets): boolean {
  const normal = tickets.filter((t) => t.type !== "void");
  return normal.length > 0 && normal.every((t) => t.status === "ready" || t.status === "delivered");
}

/** La comanda que todavía espera su hora (programado): `fireAt` sin `firedAt`. */
export function waitingTicket<T extends { type: string; fireAt: string | null; firedAt: string | null }>(tickets: T[]): T | undefined {
  return tickets.find((t) => t.type !== "void" && t.fireAt && !t.firedAt);
}

/** Pagos de transferencia por verificar: sin verificar no se puede aceptar (`ORDER_PAYMENT_NOT_VERIFIED`). */
export function pendingTransfers<P extends { status: string; methodKind: string }>(payments: P[]): P[] {
  return payments.filter((p) => p.status === "pending_verification");
}

/** El siguiente paso del pedido: el botón principal de la tarjeta. */
export type NextStep = "verify" | "accept" | "request_courier" | "dispatch" | "deliver" | "ready" | "hand_over" | null;
export function nextStep(o: BoardOrder & { hasPendingTransfer?: boolean }): NextStep {
  if (o.status === "pending_acceptance") return o.hasPendingTransfer ? "verify" : "accept";
  if (o.status !== "open") return null;
  if (o.channel === "delivery") {
    if (o.deliveryStatus === "pending") return "request_courier";
    if (o.deliveryStatus === "requested") return "dispatch";
    if (o.deliveryStatus === "picked_up") return "deliver";
    return null;
  }
  return o.kitchenReady ? "hand_over" : "ready";
}

export const STEP_LABEL: Record<Exclude<NextStep, null>, string> = {
  verify: "Ver comprobante",
  accept: "Aceptar",
  request_courier: "Pedir domiciliario",
  dispatch: "Despachar",
  deliver: "Entregado",
  ready: "Listo",
  hand_over: "Entregar",
};

/** El tiempo estimado de la sede: los rangos que se ofrecen en la cabecera. */
export const ESTIMATE_OPTIONS = [
  { min: 20, max: 25 },
  { min: 25, max: 30 },
  { min: 35, max: 40 },
  { min: 45, max: 50 },
] as const;

/** Cada cuánto vuelve a sonar mientras haya pedidos sin abrir. */
export const ALERT_REPEAT_MS = 20_000;

// ---- Pago y montos en la tarjeta (Fase 5b) ----

export type PaymentKind = "cash" | "transfer";

/** Cómo paga el cliente: transferencia si hay un pago por transferencia vivo; si no, efectivo. */
export function paymentKindOf(payments: { methodKind: string; status: string }[]): PaymentKind {
  return payments.some((p) => p.methodKind === "transfer" && p.status !== "invalid") ? "transfer" : "cash";
}

/** ¿Debe sonar? Hay pedidos por aceptar que nadie ha abierto todavía. */
export function unseenOrders(pendingIds: string[], seen: ReadonlySet<string>): string[] {
  return pendingIds.filter((id) => !seen.has(id));
}
