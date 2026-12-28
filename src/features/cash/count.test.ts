import { describe, expect, it } from "vitest";
import { cierre } from "@/lib/printing/cierre";
import { authHeader, countBody, looksMisclassified } from "./api";

describe("cuerpo del conteo", () => {
  it("por billetes manda solo los que hay, con las monedas", () => {
    expect(
      countBody({ mode: "bills", bills: { "50000": 2, "20000": 0, "2000": 3 }, coins: 1500, cashTotal: 999, methods: { bold: 30000 } }),
    ).toEqual({
      cash: { denominations: { "50000": 2, "2000": 3 }, coins: 1500 },
      methods: [{ storePaymentMethodId: "bold", reported: 30000 }],
    });
  });

  it("solo el total", () => {
    expect(countBody({ mode: "total", bills: { "50000": 2 }, coins: 0, cashTotal: 120000, methods: {} }).cash).toEqual({ total: 120000 });
  });
});

describe("pago mal clasificado", () => {
  const r = (cash: number, method: number, total: number) => ({
    cash: { expected: 0, reported: 0, difference: cash },
    methods: [{ storePaymentMethodId: "b", code: "bold", label: "Bold", expected: 0, reported: 0, difference: method }],
    total: { expected: 0, reported: 0, difference: total },
  });
  it("avisa si el total cuadra y un método sobra mientras otro falta", () => {
    expect(looksMisclassified(r(5000, -5000, 0))).toBe(true);
    expect(looksMisclassified(r(5000, -3000, 2000))).toBe(false);
    expect(looksMisclassified(r(0, 0, 0))).toBe(false);
  });
});

describe("autorización en GET", () => {
  it("arma el header Manager-Authorization", () => {
    expect(authHeader({ method: "totp", userId: "u1", code: "123456" })).toEqual({ "manager-authorization": "totp u1 123456" });
    expect(authHeader(undefined)).toEqual({});
  });
});

describe("cierre impreso", () => {
  it("arma el ticket con la diferencia y el motivo", () => {
    const bytes = cierre({
      storeName: "Cronchy",
      businessDate: "2026-12-27",
      openedAt: "2026-12-27T14:00:00Z",
      closedAt: "2026-12-27T23:00:00Z",
      openingFloat: 100000,
      cash: { payments: 50000, tips: 0, refunds: 0, movements: { expenses: 0, withdrawals: 0, otherIncome: 0, floatIn: 0, floatOut: 0, deliveryPayouts: 0 }, expected: 150000 },
      methods: [{ label: "Bold", payments: 20000, tips: 0, refunds: 0, expected: 20000 }],
      expectedTotal: 170000,
      rappi: { amount: 0, count: 0 },
      closing: { expectedTotal: 170000, reportedTotal: 168000, difference: -2000, differenceReason: "Faltó cambio" },
      lateAdjustmentsTotal: 0,
    });
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text).toContain("CIERRE DE CAJA");
    expect(text).toContain("Faltó cambio".replace("ó", "ó").slice(0, 4));
    expect(text).toMatch(/DIFERENCIA\s+-\$2\.000/);
  });
});
