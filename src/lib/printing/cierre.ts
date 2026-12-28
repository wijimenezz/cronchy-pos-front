/**
 * EL CIERRE DE CAJA en papel (opcional): el resumen del turno tal como lo da
 * `GET /cash-shifts/{id}/summary`. Las cifras son del servidor; aquí no se suma nada.
 */
import { formatCOP } from "@/lib/money";
import { fechaHoraCorta } from "@/lib/time";
import { ANCHO, crearTicket } from "./escpos";

const pesos = (n: number) => formatCOP(n).replace("$ ", "$");
const conSigno = (n: number) => (n > 0 ? `+${pesos(n)}` : n < 0 ? `-${pesos(-n)}` : pesos(0));

export type CierreInput = {
  storeName: string;
  businessDate: string;
  openedAt: string;
  closedAt: string | null;
  openingFloat: number;
  cash: {
    payments: number;
    tips: number;
    refunds: number;
    movements: { expenses: number; withdrawals: number; otherIncome: number; floatIn: number; floatOut: number; deliveryPayouts: number };
    expected: number;
  };
  methods: { label: string; payments: number; tips: number; refunds: number; expected: number }[];
  expectedTotal: number;
  rappi: { amount: number; count: number };
  closing: { expectedTotal: number; reportedTotal: number; difference: number; differenceReason: string | null } | null;
  lateAdjustmentsTotal: number;
};

export function cierre(c: CierreInput): Uint8Array {
  const t = crearTicket();
  t.separador("=").envuelto(c.storeName, { tamano: "doble", centrado: true, negrita: true });
  t.linea("CIERRE DE CAJA", { centrado: true, negrita: true }).separador("=");
  t.dato("Jornada:", c.businessDate).dato("Abrió:", fechaHoraCorta(c.openedAt));
  if (c.closedAt) t.dato("Cerró:", fechaHoraCorta(c.closedAt));
  t.separador();

  t.linea("EFECTIVO", { negrita: true });
  t.fila("Base", pesos(c.openingFloat));
  t.fila("Ventas en efectivo", pesos(c.cash.payments));
  if (c.cash.tips) t.fila("Propinas en efectivo", pesos(c.cash.tips));
  if (c.cash.movements.otherIncome) t.fila("Otros ingresos", pesos(c.cash.movements.otherIncome));
  if (c.cash.movements.floatIn) t.fila("Ajuste de base (entra)", pesos(c.cash.movements.floatIn));
  if (c.cash.refunds) t.fila("Devoluciones", `-${pesos(c.cash.refunds)}`);
  if (c.cash.movements.expenses) t.fila("Gastos", `-${pesos(c.cash.movements.expenses)}`);
  if (c.cash.movements.withdrawals) t.fila("Retiros", `-${pesos(c.cash.movements.withdrawals)}`);
  if (c.cash.movements.deliveryPayouts) t.fila("Pagos a domiciliarios", `-${pesos(c.cash.movements.deliveryPayouts)}`);
  if (c.cash.movements.floatOut) t.fila("Ajuste de base (sale)", `-${pesos(c.cash.movements.floatOut)}`);
  t.fila("Esperado en efectivo", pesos(c.cash.expected), ANCHO, { negrita: true });
  t.separador();

  if (c.methods.length) {
    t.linea("TRANSFERENCIAS", { negrita: true });
    for (const m of c.methods) t.fila(m.label, pesos(m.expected));
    t.separador();
  }
  t.fila("TOTAL ESPERADO", pesos(c.expectedTotal), ANCHO, { negrita: true });
  if (c.closing) {
    t.fila("TOTAL CONTADO", pesos(c.closing.reportedTotal), ANCHO, { negrita: true });
    t.fila("DIFERENCIA", conSigno(c.closing.difference), ANCHO, { negrita: true });
    if (c.closing.differenceReason) t.envuelto(`Motivo: ${c.closing.differenceReason}`);
  }
  if (c.rappi.count) {
    t.separador().fila(`Rappi por cobrar (${c.rappi.count})`, pesos(c.rappi.amount));
  }
  if (c.lateAdjustmentsTotal) t.fila("Ajustes posteriores", pesos(c.lateAdjustmentsTotal));
  t.separador("=").linea();
  return t.cortar().bytes();
}
