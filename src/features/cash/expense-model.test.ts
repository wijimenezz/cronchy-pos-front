import { describe, expect, it } from "vitest";
import {
  applyAllocation,
  arrivable,
  monthRange,
  toggleArrived,
  toLineInput,
  weekRange,
  cashExpenseBody,
  externalExpenseBody,
  lineProblems,
  unpaidDeliveries,
  type DraftLine,
} from "./expense-model";

const supply: DraftLine = { key: "1", kind: "supply", supplyId: "s1", label: "Fresa", quantity: 2, amount: 20000, costSource: "entered" };
const free: DraftLine = { key: "2", kind: "free", label: "Bolsas", expenseCategoryId: "c1", amount: 5000, costSource: "entered" };

describe("cuerpo del gasto", () => {
  it("gasto de caja: total = suma de líneas, cada línea con lo suyo, sin CUFE", () => {
    const b = cashExpenseBody({ reason: " Mercado ", lines: [supply, free], doc: { documentType: "electronic_invoice", documentNumber: "F1", cufe: "a".repeat(96) } });
    expect(b.amount).toBe(25000);
    expect(b.reason).toBe("Mercado");
    expect(b.lines).toEqual([
      { supplyId: "s1", quantity: 2, amount: 20000, costSource: "entered" },
      { expenseCategoryId: "c1", amount: 5000, costSource: "entered" },
    ]);
    expect(b).not.toHaveProperty("cufe");
    expect(b.documentType).toBe("electronic_invoice");
  });

  it("gasto externo: el CUFE solo con factura electrónica", () => {
    const withCufe = externalExpenseBody({ lines: [free], doc: { documentType: "electronic_invoice", cufe: "A".repeat(96) }, paidOn: "2026-12-28", paidWith: "bank_transfer" });
    expect(withCufe.cufe).toBe("a".repeat(96));
    const paper = externalExpenseBody({ lines: [free], doc: { documentType: "paper_invoice", cufe: "a".repeat(96) }, paidOn: "2026-12-28", paidWith: "card" });
    expect(paper).not.toHaveProperty("cufe");
  });

  it("el reparto marca las líneas como estimadas", () => {
    const out = applyAllocation([supply, free], [18000, 7000]);
    expect(out.map((l) => [l.amount, l.costSource])).toEqual([
      [18000, "allocated"],
      [7000, "allocated"],
    ]);
  });

  it("problemas antes de guardar", () => {
    expect(lineProblems([])).toHaveLength(1);
    expect(lineProblems([{ ...free, expenseCategoryId: undefined, amount: 0 }])).toHaveLength(2);
    expect(lineProblems([supply])).toEqual([]);
  });
});

describe("pago a domiciliario", () => {
  it("quita las cuentas que ya tienen su gasto (no anulado)", () => {
    const orders = [{ displayNumber: "#021" }, { displayNumber: "#022" }, { displayNumber: "#023" }];
    const moves = [
      { reason: "Domicilio #021", voidedAt: null },
      { reason: "Domicilio #022", voidedAt: "2026-12-28T10:00:00Z" },
    ];
    expect(unpaidDeliveries(orders, moves).map((o) => o.displayNumber)).toEqual(["#022", "#023"]);
  });
});

describe("¿Qué llegó? (productos del proveedor)", () => {
  const caja = {
    id: "a1", supplyId: "s1", supplyName: "Crema de leche", unit: "ml" as const, presentationId: "p1", presentationName: "Caja x12",
    lastQuantity: 2, lastAmount: 96000, isActive: true, supplyIsActive: true, presentationIsActive: true,
  };
  const base = { ...caja, id: "a2", supplyId: "s2", supplyName: "Queso", unit: "g" as const, presentationId: "pb", presentationName: null, lastQuantity: null, lastAmount: null };

  it("marcar crea la línea con la presentación, la última cantidad y el último precio; desmarcar la quita", () => {
    const lines = toggleArrived([], caja, "k1");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ label: "Crema de leche · Caja x12", unitLabel: "Caja x12", quantity: 2, amount: 96000, supplierItemId: "a1" });
    expect(toLineInput(lines[0])).toEqual({ supplyId: "s1", presentationId: "p1", quantity: 2, amount: 96000, costSource: "entered" });
    expect(toggleArrived(lines, caja, "k2")).toEqual([]);
  });

  it("en unidad base no manda la presentación y queda sin cantidad ni monto si nunca se compró", () => {
    const [l] = toggleArrived([], base, "k");
    expect(l.unitLabel).toBe("g");
    expect(toLineInput(l)).toEqual({ supplyId: "s2" });
    expect(lineProblems([l])).toContain("Falta el monto de «Queso».");
  });

  it("solo se ofrece lo activo", () => {
    expect(arrivable([caja, { ...caja, id: "x", isActive: false }, { ...caja, id: "y", presentationIsActive: false }, { ...caja, id: "z", supplyIsActive: false }]).map((i) => i.id)).toEqual(["a1"]);
  });
});

describe("semana y mes", () => {
  it("la semana va de lunes a domingo", () => {
    expect(weekRange("2026-12-28")).toEqual({ from: "2026-12-28", to: "2027-01-03" }); // lunes
    expect(weekRange("2026-12-27")).toEqual({ from: "2026-12-21", to: "2026-12-27" }); // domingo
    expect(weekRange("2026-12-31")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
  it("el mes va del 1 al último día", () => {
    expect(monthRange("2026-12-28")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
  });
});
