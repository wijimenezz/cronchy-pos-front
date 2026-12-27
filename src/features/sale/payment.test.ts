import { describe, expect, it } from "vitest";
import { methodsForChannel, payBody } from "@/features/pos/api";
import { draftChannel, menuChannel } from "@/lib/api/types";
import { paymentMethods } from "@/mocks/data";
import { buildPayment, payableLines, suggestedTip } from "./payment-dialog";

const order = { id: "o1", balance: 30000 };
const cash = { id: "cash", kind: "cash" as const };
const base = { order, method: cash, paymentId: "p1", amount: 30000, picked: {}, received: 0, tip: 0 };

describe("buildPayment", () => {
  it("por ítems manda las líneas y no el monto", () => {
    const v = buildPayment({ ...base, channel: "counter", mode: "items", picked: { a: 2, b: 0, c: 1 } });
    expect(v.items).toEqual([
      { orderItemId: "a", quantity: 2 },
      { orderItemId: "c", quantity: 1 },
    ]);
    expect(payBody(v)).not.toHaveProperty("amount");
  });

  it("la propina solo viaja en mesa", () => {
    expect(buildPayment({ ...base, channel: "table", mode: "amount", tip: 3000 }).tipAmount).toBe(3000);
    expect(buildPayment({ ...base, channel: "counter", mode: "amount", tip: 3000 }).tipAmount).toBeUndefined();
  });

  it("el recibido solo va en efectivo", () => {
    const transfer = { id: "bold", kind: "transfer" as const };
    expect(buildPayment({ ...base, channel: "counter", mode: "amount", received: 50000 }).receivedAmount).toBe(50000);
    expect(buildPayment({ ...base, method: transfer, channel: "counter", mode: "amount", received: 50000 }).receivedAmount).toBeUndefined();
  });
});

describe("líneas a pagar y propina sugerida", () => {
  it("solo las vivas con unidades pendientes", () => {
    const items = [
      { id: "a", status: "sent", pendingQuantity: 2 },
      { id: "b", status: "sent", pendingQuantity: 0 },
      { id: "c", status: "voided", pendingQuantity: 1 },
    ];
    expect(payableLines({ items } as never).map((i) => i.id)).toEqual(["a"]);
  });

  it("10 % redondeado a la centena", () => {
    expect(suggestedTip(34500)).toBe(3500);
  });
});

describe("el canal manda", () => {
  it("canal del borrador y carta que usa", () => {
    expect(draftChannel({})).toBe("counter");
    expect(draftChannel({ tableId: "t1" })).toBe("table");
    expect(draftChannel({ channel: "rappi" })).toBe("rappi");
    expect(menuChannel("rappi")).toBe("counter");
  });

  it("los métodos de pago cambian según el canal", () => {
    const codes = (ch: "counter" | "table" | "rappi") => methodsForChannel(paymentMethods, ch).map((m) => m.code);
    expect(codes("counter")).toEqual(["cash", "bold"]);
    expect(codes("table")).toEqual(["cash", "nequi", "bold"]);
    expect(codes("rappi")).toEqual(["rappi"]);
  });
});
