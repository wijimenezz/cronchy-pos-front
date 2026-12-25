import { describe, expect, it } from "vitest";
import type { KitchenTicket, Order, Receipt } from "@/lib/api/types";
import { comanda, paymentLine } from "./comanda";
import { ANCHO } from "./escpos";
import { base64url, enlaceImpresion } from "./link";
import { columnasDelTicket, lineasDelTicket, negritasDelTicket } from "./pruebas/decodificar";
import { recibo } from "./recibo";

const label = (code: string) => ({ cash: "Efectivo", nequi: "Nequi" })[code] ?? code;

const ticket: KitchenTicket = {
  ticketId: "t1",
  type: "normal",
  sequence: 1,
  status: "sent",
  reason: null,
  orderId: "o1",
  displayNumber: "T1-014",
  channel: "counter",
  tableName: null,
  referenceLabel: "Camila",
  neighborhoodName: null,
  payment: null,
  externalRef: null,
  customerName: null,
  notes: null,
  sentAt: "2026-12-09T20:42:00.000Z",
  totalUnits: 3,
  sections: [
    {
      label: "PARA LLEVAR",
      items: [
        {
          itemId: "i1",
          quantity: 2,
          productName: "Cronchy Clásico",
          modifiers: [
            { groupName: "Salsas", optionName: "Arequipe", mode: "included", quantity: 1 },
            { groupName: "Salsas", optionName: "Chocolate", mode: "included", quantity: 2 },
            { groupName: "Toppings", optionName: "Oreo", mode: "extra", quantity: 1 },
          ],
          comboComponents: [],
          notes: "sin azúcar",
          upsellOf: null,
        },
        {
          itemId: "i2",
          quantity: 1,
          productName: "Capuccino",
          modifiers: [],
          comboComponents: [],
          notes: null,
          upsellOf: null,
        },
      ],
    },
  ],
};

describe("link", () => {
  it("usa el contrato cronchyprinter://raw?v=1 y base64url sin relleno", () => {
    const url = enlaceImpresion(Uint8Array.from([0x1b, 0x40, 0xa0, 0xff, 0xfb]));
    expect(url.startsWith("cronchyprinter://raw?v=1&d=")).toBe(true);
    const d = new URL(url).searchParams.get("d") ?? "";
    expect(d).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("los bytes llegan enteros (equivalente a Buffer base64url)", () => {
    const original = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(base64url(original)).toBe(Buffer.from(original).toString("base64url"));
  });
});

describe("comanda", () => {
  const bytes = comanda(ticket, "PAGADO · NEQUI");
  const lineas = lineasDelTicket(bytes);

  it("lleva número, canal y la línea de pago", () => {
    expect(lineas.some((l) => l.includes("#T1-014"))).toBe(true);
    expect(lineas.some((l) => l.includes("MOSTRADOR"))).toBe(true);
    expect(lineas.some((l) => l.includes("PAGADO - NEQUI"))).toBe(true);
  });

  it("agrupa lo incluido, marca los extras con + y grita las notas", () => {
    expect(lineas).toContain("   Salsas: Arequipe, Chocolate x2");
    expect(lineas).toContain("   + Oreo");
    expect(lineas).toContain("   >> SIN AZUCAR");
    expect(negritasDelTicket(bytes)).toContain("2x Cronchy Clásico");
  });

  it("no lleva precios", () => {
    expect(lineas.join("\n")).not.toMatch(/\$/);
  });

  it("ninguna línea se pasa del papel", () => {
    for (const c of columnasDelTicket(bytes)) expect(c).toBeLessThanOrEqual(ANCHO);
  });

  it("en mesa: el nombre de la mesa, EN MESA arriba y PARA LLEVAR abajo", () => {
    const [llevar] = ticket.sections;
    const mesa = { ...llevar, label: "EN MESA" as const, items: [{ ...llevar.items[1], itemId: "i3", productName: "Tinto" }] };
    const b = comanda({ ...ticket, channel: "table", tableName: "Mesa 4", sections: [mesa, llevar] }, null);
    const l = lineasDelTicket(b);
    expect(l.some((x) => x.trim() === "MESA 4")).toBe(true);
    expect(l.join("\n")).not.toContain("MESA MESA");
    const enMesa = l.findIndex((x) => x.includes("** EN MESA **"));
    const paraLlevar = l.findIndex((x) => x.includes("** PARA LLEVAR **"));
    const tinto = l.findIndex((x) => x.includes("1x Tinto"));
    const clasico = l.findIndex((x) => x.includes("2x Cronchy Clásico"));
    expect(enMesa).toBeGreaterThan(-1);
    expect(enMesa).toBeLessThan(tinto);
    expect(tinto).toBeLessThan(paraLlevar);
    expect(paraLlevar).toBeLessThan(clasico);
    expect(negritasDelTicket(b)).toContain("** PARA LLEVAR **");
  });

  it("la anulación se anuncia y no lleva línea de pago", () => {
    const anul = lineasDelTicket(comanda({ ...ticket, type: "void", reason: "Cliente cambió" }, "PAGADO"));
    expect(anul.some((l) => l.includes("ANULACION"))).toBe(true);
    expect(anul.some((l) => l.includes("Motivo: Cliente cambió"))).toBe(true);
    expect(anul.some((l) => l.includes("PAGADO"))).toBe(false);
  });
});

describe("paymentLine", () => {
  const base = { total: 30000, paid: 0, balance: 30000, cashTendered: null, payments: [] };
  const pago = (over: Partial<Order["payments"][number]>) =>
    ({ methodCode: "nequi", status: "verified", ...over }) as Order["payments"][number];

  it("sin pagos: POR COBRAR", () => expect(paymentLine(base, label)).toBe("POR COBRAR"));
  it("pedido web que paga al recoger: POR COBRAR · EFECTIVO", () =>
    expect(paymentLine({ ...base, cashTendered: 50000 }, label)).toBe("POR COBRAR · EFECTIVO"));
  it("pagado completo: PAGADO · NEQUI", () =>
    expect(paymentLine({ ...base, paid: 30000, balance: 0, payments: [pago({})] }, label)).toBe(
      "PAGADO · NEQUI",
    ));
  it("parcial: dice cuánto falta", () =>
    expect(
      paymentLine({ ...base, paid: 10000, balance: 20000, payments: [pago({ methodCode: "cash" })] }, label),
    ).toBe("PAGO PARCIAL · FALTA $ 20.000"));
  it("transferencia por verificar", () =>
    expect(
      paymentLine({ ...base, payments: [pago({ status: "pending_verification" })] }, label),
    ).toBe("POR VERIFICAR · NEQUI"));
});

describe("recibo", () => {
  const r: Receipt = {
    orderId: "o1",
    displayNumber: "T1-014",
    status: "closed",
    isPreliminary: false,
    channel: "counter",
    businessDate: "2026-12-09",
    createdAt: "2026-12-09T20:42:00.000Z",
    store: { name: "Cronchy", address: "Cra 1 # 2-3", phone: "3000000000" },
    tableName: null,
    referenceLabel: null,
    externalRef: null,
    customerName: null,
    deliveryAddress: null,
    items: [
      {
        itemId: "i1",
        productName: "Cronchy Clásico",
        quantity: 2,
        unitPrice: 15000,
        lineTotal: 30000,
        modifiers: [{ groupName: "Toppings", optionName: "Oreo", mode: "extra", quantity: 1, unitPrice: 1000 }],
        notes: null,
        upsellOf: null,
        missing: [],
      },
    ],
    subtotal: 30000,
    discounts: [],
    discountTotal: 0,
    deliveryFee: 0,
    taxTotal: 0,
    total: 30000,
    payments: [
      { methodCode: "cash", methodKind: "cash", amount: 30000, tipAmount: 0, receivedAmount: 50000, changeAmount: 20000 },
    ],
    footer: ["RECIBO DE CAJA", "No constituye factura de venta."],
  };

  it("usa las cifras del servidor y muestra recibido y cambio", () => {
    const lineas = lineasDelTicket(recibo(r, label));
    expect(lineas.some((l) => /^TOTAL:\s+\$30\.000$/.test(l))).toBe(true);
    expect(lineas.some((l) => /Recibido:\s+\$50\.000$/.test(l))).toBe(true);
    expect(lineas.some((l) => /Cambio:\s+\$20\.000$/.test(l))).toBe(true);
    expect(lineas.some((l) => l.includes("RECIBO DE CAJA"))).toBe(true);
  });

  it("la precuenta se marca como tal", () => {
    const lineas = lineasDelTicket(recibo({ ...r, isPreliminary: true, payments: [] }, label));
    expect(lineas.some((l) => l.includes("PRECUENTA"))).toBe(true);
  });

  it("ninguna línea se pasa del papel", () => {
    for (const c of columnasDelTicket(recibo(r, label))) expect(c).toBeLessThanOrEqual(ANCHO);
  });
});
