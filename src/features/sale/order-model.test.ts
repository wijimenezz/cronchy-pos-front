import { describe, expect, it } from "vitest";
import type { Order, OrderItem } from "@/lib/api/types";
import {
  cancelNeedsCode,
  discountBody,
  discountLabel,
  isGift,
  moreActions,
  notPreparedCandidates,
  ticketNotStarted,
} from "./order-model";

const item = (p: Partial<OrderItem>) =>
  ({ id: "i1", status: "sent", kitchenTicketSequence: 1, parentItemId: null, discountAmount: 0, lineTotal: 12000, ...p }) as OrderItem;
const order = (p: Partial<Order>) =>
  ({ channel: "counter", kitchenTickets: [], items: [], discounts: [], paid: 0, ...p }) as unknown as Order;
const ticket = (sequence: number, status: string, type = "normal") => ({ id: `t${sequence}`, sequence, status, type }) as Order["kitchenTickets"][number];

describe("¿cocina ya lo preparó?", () => {
  it("solo se pregunta si la comanda del ítem sigue sin empezar", () => {
    const o = order({ kitchenTickets: [ticket(1, "sent"), ticket(2, "preparing")] });
    expect(ticketNotStarted(o, item({ kitchenTicketSequence: 1 }))).toBe(true);
    expect(ticketNotStarted(o, item({ kitchenTicketSequence: 2 }))).toBe(false);
    expect(ticketNotStarted(o, item({ status: "pending", kitchenTicketSequence: null }))).toBe(false);
    expect(ticketNotStarted(o, item({ status: "voided" }))).toBe(false);
  });

  it("al cancelar: los enviados sin empezar (sin acompañantes colgados); nunca en Rappi", () => {
    const items = [item({ id: "a" }), item({ id: "b", parentItemId: "a" }), item({ id: "c", kitchenTicketSequence: 2 })];
    const o = order({ items, kitchenTickets: [ticket(1, "sent"), ticket(2, "ready")] });
    expect(notPreparedCandidates(o)).toEqual(["a"]);
    expect(notPreparedCandidates({ ...o, channel: "rappi" })).toEqual([]);
  });
});

describe("cancelar", () => {
  it("pide código si algo salió a cocina, si hay pagos o si es Rappi", () => {
    expect(cancelNeedsCode(order({}))).toBe(false);
    expect(cancelNeedsCode(order({ kitchenTickets: [ticket(1, "sent")] }))).toBe(true);
    expect(cancelNeedsCode(order({ paid: 5000 }))).toBe(true);
    expect(cancelNeedsCode(order({ channel: "rappi" }))).toBe(true);
  });
});

describe("descuento y cupón", () => {
  it("el cuerpo: 10 % son 1000 puntos básicos; la cortesía, 10000; o un monto fijo", () => {
    expect(discountBody({ kind: "percent", percent: 10 }, " Cliente frecuente ")).toEqual({ percentBps: 1000, reason: "Cliente frecuente" });
    expect(discountBody({ kind: "percent", percent: 100 }, "Cortesía por demora")).toEqual({ percentBps: 10000, reason: "Cortesía por demora" });
    expect(discountBody({ kind: "fixed", amount: 5000 }, "Error de cocina")).toEqual({ fixedAmount: 5000, reason: "Error de cocina" });
  });

  it("«⋯ Más»: el mesero no da descuento; Rappi no lleva cupón; con uno vivo no se ofrece otro", () => {
    expect(moreActions(order({}), true)).toEqual({ discount: true, coupon: true, cancel: true });
    expect(moreActions(order({}), false).discount).toBe(false);
    expect(moreActions(order({ channel: "rappi" }), true)).toMatchObject({ discount: false, coupon: false, cancel: true });
    const withBoth = order({
      discounts: [
        { id: "d1", type: "manual", couponCode: null, valueType: "percent", percentBps: 1000, fixedAmount: null, amount: 1200, reason: "x" },
        { id: "d2", type: "coupon", couponCode: "prueba10", valueType: "percent", percentBps: 1000, fixedAmount: null, amount: 1000, reason: null },
      ],
    });
    expect(moreActions(withBoth, true)).toMatchObject({ discount: false, coupon: false });
  });

  it("el nombre del descuento y la línea regalada", () => {
    expect(discountLabel({ valueType: "percent", percentBps: 1000, fixedAmount: null, couponCode: null })).toBe("Descuento 10 %");
    expect(discountLabel({ valueType: "percent", percentBps: 10000, fixedAmount: null, couponCode: null })).toBe("Cortesía");
    expect(discountLabel({ valueType: "free_product", percentBps: null, fixedAmount: null, couponCode: "churrogratis" })).toBe("Cupón CHURROGRATIS");
    const gift = order({ discounts: [{ id: "d", type: "coupon", couponCode: "x", valueType: "free_product", percentBps: null, fixedAmount: null, amount: 5000, reason: null }] });
    expect(isGift(gift, item({ discountAmount: 5000, lineTotal: 5000 }))).toBe(true);
    expect(isGift(gift, item({ discountAmount: 1000, lineTotal: 5000 }))).toBe(false);
    expect(isGift(order({}), item({ discountAmount: 5000, lineTotal: 5000 }))).toBe(false);
  });
});
