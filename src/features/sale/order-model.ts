/**
 * Reglas del ENCARGADO sobre una cuenta (Fase 4): anular, cancelar, descuento, cupón. Funciones puras.
 * El servidor decide todo; esto solo arma cuerpos y decide qué mostrar.
 */
import type { Order, OrderItem } from "@/lib/api/types";

type TicketsOrder = Pick<Order, "kitchenTickets">;

/**
 * ¿La comanda de este ítem sigue sin empezar (`sent`)? Solo así cabe «No se preparó»
 * (BR-INV-008): lo anulado vuelve al stock. Si cocina ya la empezó, queda como merma.
 */
export function ticketNotStarted(order: TicketsOrder, item: Pick<OrderItem, "status" | "kitchenTicketSequence">): boolean {
  if (item.status !== "sent" || item.kitchenTicketSequence == null) return false;
  const ticket = order.kitchenTickets.find((t) => t.sequence === item.kitchenTicketSequence && t.type !== "void");
  return ticket?.status === "sent";
}

/** Los ítems que podrían volver al stock al cancelar la cuenta (nunca en Rappi). */
export function notPreparedCandidates(order: TicketsOrder & Pick<Order, "channel" | "items">): string[] {
  if (order.channel === "rappi") return [];
  return order.items.filter((i) => !i.parentItemId && ticketNotStarted(order, i)).map((i) => i.id);
}

/**
 * ¿Cancelar pide el código del encargado? Sí si alguna vez salió algo a cocina, si tiene pagos
 * o si es Rappi (BR-ORDER-008). El servidor manda; esto solo decide el aviso.
 */
export function cancelNeedsCode(order: Pick<Order, "channel" | "kitchenTickets" | "paid">): boolean {
  return order.channel === "rappi" || order.paid > 0 || order.kitchenTickets.some((t) => t.type !== "void");
}

export type DiscountChoice = { kind: "percent"; percent: number } | { kind: "fixed"; amount: number };

/** El cuerpo del descuento manual: 10 % → 1000 puntos básicos; o un monto fijo en pesos. */
export function discountBody(choice: DiscountChoice, reason: string) {
  const r = reason.trim();
  return choice.kind === "percent"
    ? { percentBps: Math.round(choice.percent * 100), reason: r }
    : { fixedAmount: Math.round(choice.amount), reason: r };
}

export const DISCOUNT_PERCENTS = [10, 15, 20, 50, 100] as const;

type Discounts = Pick<Order, "discounts">;
export const manualDiscount = (o: Discounts) => o.discounts.find((d) => d.type === "manual");
export const couponDiscount = (o: Discounts) => o.discounts.find((d) => d.type === "coupon");

/** La línea regalada por un cupón de producto gratis: descontada completa. */
export const isGift = (o: Discounts, item: Pick<OrderItem, "discountAmount" | "lineTotal" | "status">) =>
  item.status !== "voided" &&
  item.lineTotal > 0 &&
  item.discountAmount === item.lineTotal &&
  o.discounts.some((d) => d.type === "coupon" && d.valueType === "free_product");

/**
 * Qué ofrece «⋯ Más». El descuento manual es de la caja principal (va con el cobro); el cupón
 * solo en mostrador y mesa (`COUPON_CHANNEL_NOT_ALLOWED`); cancelar, siempre.
 */
export function moreActions(o: Pick<Order, "channel" | "discounts">, canCharge: boolean) {
  return {
    discount: canCharge && o.channel !== "rappi" && !manualDiscount(o),
    coupon: (o.channel === "counter" || o.channel === "table") && !couponDiscount(o),
    cancel: true,
  };
}

/** El texto del descuento: «10 %», «Cortesía» o el monto. */
export function discountLabel(d: { valueType: string; percentBps: number | null; fixedAmount: number | null; couponCode: string | null }): string {
  if (d.couponCode) return `Cupón ${d.couponCode.toUpperCase()}`;
  if (d.valueType === "percent" && d.percentBps != null) return d.percentBps >= 10000 ? "Cortesía" : `Descuento ${d.percentBps / 100} %`;
  return "Descuento";
}
