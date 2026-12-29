import { describe, expect, it } from "vitest";
import { columnOf, nextStep, paymentKindOf, pendingTransfers, ticketsReady, unseenOrders, waitingTicket } from "./board-model";

describe("el pago en la tarjeta", () => {
  it("el método: transferencia si hay una viva; si no, efectivo", () => {
    expect(paymentKindOf([{ methodKind: "transfer", status: "pending_verification" }])).toBe("transfer");
    expect(paymentKindOf([{ methodKind: "transfer", status: "invalid" }])).toBe("cash");
    expect(paymentKindOf([])).toBe("cash");
  });
});
import { deliveryFlags } from "./order-detail";

const o = (p: Partial<Parameters<typeof nextStep>[0]>) => ({ id: "o1", status: "open", channel: "delivery", ...p });

describe("columna del tablero (como cronchy-pedidos)", () => {
  it("por aceptar → «Sin aceptar»; cerrado, rechazado o cancelado → «Terminados»", () => {
    expect(columnOf(o({ status: "pending_acceptance" }))).toBe("new");
    for (const status of ["closed", "rejected", "cancelled"]) expect(columnOf(o({ status }))).toBe("done");
  });

  it("domicilio: en preparación hasta que sale el domiciliario", () => {
    expect(columnOf(o({ deliveryStatus: "pending" }))).toBe("preparing");
    expect(columnOf(o({ deliveryStatus: "requested" }))).toBe("preparing");
    expect(columnOf(o({ deliveryStatus: "picked_up" }))).toBe("out");
  });

  it("recoger: en preparación hasta que la comanda está lista", () => {
    expect(columnOf(o({ channel: "pickup", kitchenReady: false }))).toBe("preparing");
    expect(columnOf(o({ channel: "pickup", kitchenReady: true }))).toBe("out");
  });
});

describe("el siguiente paso de la tarjeta", () => {
  it("con transferencia por verificar, primero el comprobante", () => {
    expect(nextStep(o({ status: "pending_acceptance", hasPendingTransfer: true }))).toBe("verify");
    expect(nextStep(o({ status: "pending_acceptance" }))).toBe("accept");
  });
  it("domicilio: pedir domiciliario → despachar → entregado", () => {
    expect(nextStep(o({ deliveryStatus: "pending" }))).toBe("request_courier");
    expect(nextStep(o({ deliveryStatus: "requested" }))).toBe("dispatch");
    expect(nextStep(o({ deliveryStatus: "picked_up" }))).toBe("deliver");
  });
  it("recoger: listo → entregar; terminado, nada", () => {
    expect(nextStep(o({ channel: "pickup", kitchenReady: false }))).toBe("ready");
    expect(nextStep(o({ channel: "pickup", kitchenReady: true }))).toBe("hand_over");
    expect(nextStep(o({ status: "closed" }))).toBeNull();
  });
});

describe("comandas y pagos", () => {
  const t = (type: string, status: string, fireAt: string | null = null, firedAt: string | null = null) => ({ type, status, fireAt, firedAt });
  it("lista solo si todas las normales están listas (o entregadas); las de anulación no cuentan", () => {
    expect(ticketsReady([])).toBe(false);
    expect(ticketsReady([t("normal", "ready"), t("void", "sent")])).toBe(true);
    expect(ticketsReady([t("normal", "ready"), t("normal", "sent")])).toBe(false);
  });
  it("programado: la comanda con hora y sin salir", () => {
    expect(waitingTicket([t("normal", "sent", "2026-12-29T19:00:00Z", null)])).toBeTruthy();
    expect(waitingTicket([t("normal", "sent", "2026-12-29T19:00:00Z", "2026-12-29T19:00:00Z")])).toBeUndefined();
  });
  it("transferencias por verificar", () => {
    expect(pendingTransfers([{ status: "pending_verification", methodKind: "transfer" }, { status: "verified", methodKind: "transfer" }])).toHaveLength(1);
  });
});

describe("el aviso que suena", () => {
  it("suena por los pedidos por aceptar que nadie ha abierto", () => {
    expect(unseenOrders(["a", "b"], new Set(["a"]))).toEqual(["b"]);
    expect(unseenOrders(["a"], new Set(["a"]))).toEqual([]);
  });
});

describe("señales del domicilio", () => {
  it("explican por qué conviene llamar", () => {
    expect(deliveryFlags(null)).toEqual([]);
    expect(
      deliveryFlags({ pinFarFromNeighborhood: { meters: 1520.4 }, neighborhoodDiffersFromHistory: { previousNeighborhood: "Pekín" } }),
    ).toEqual(["la ubicación queda a 1.520 m del barrio", "antes pedía en Pekín"]);
  });
});
