/**
 * LA COMANDA DE COCINA — qué hay que preparar, en papel.
 *
 * Mismo formato que la de cronchy-pedidos, alimentado por el JSON de `POST /orders/:id/send`
 * (o `GET /kitchen-tickets/:id/print`). Sin precios, teléfono ni dirección.
 *
 * Una diferencia pedida por el negocio: lleva una **línea de pago** bajo el número
 * (`PAGADO · NEQUI`, `POR COBRAR · EFECTIVO`…). El backend todavía no la incluye en la comanda,
 * así que la arma el POS desde el detalle de la cuenta (`paymentLine`). Pendiente pedirla al
 * backend con la pantalla de cocina (3.8c).
 */

import type { KitchenTicket, Order } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { horaCorta } from "@/lib/time";
import { crearTicket } from "./escpos";
import { orderNo } from "@/lib/order-number";

type TicketItem = KitchenTicket["sections"][number]["items"][number];
type Modifier = TicketItem["modifiers"][number];

const CANAL: Record<string, string> = {
  counter: "MOSTRADOR",
  table: "MESA",
  pickup: "RECOGE EN TIENDA",
  delivery: "DOMICILIO",
  rappi: "RAPPI",
};

/** "Salsas: Chocolate x2, Arequipe" para lo incluido; "+ Oreo" para lo cobrado aparte. */
function agrupar(modifiers: Modifier[]) {
  const incluidos = new Map<string, string[]>();
  const extras: Modifier[] = [];

  for (const m of modifiers) {
    if (m.mode === "extra") {
      extras.push(m);
      continue;
    }
    const valor = m.quantity > 1 ? `${m.optionName} x${m.quantity}` : m.optionName;
    incluidos.set(m.groupName, [...(incluidos.get(m.groupName) ?? []), valor]);
  }

  return { incluidos: [...incluidos], extras };
}

/**
 * La línea de pago que va bajo el número. `null` cuando no aplica.
 * `methodLabel` traduce `methodCode` (`nequi_bre_b`) a lo que dice el papel (`NEQUI`).
 */
export function paymentLine(
  order: Pick<Order, "payments" | "paid" | "balance" | "cashTendered" | "total">,
  methodLabel: (code: string) => string,
): string {
  const vivos = order.payments.filter(
    (p) => p.status === "verified" || p.status === "pending_verification",
  );
  const metodos = [...new Set(vivos.map((p) => methodLabel(p.methodCode).toUpperCase()))].join(
    " + ",
  );

  if (vivos.some((p) => p.status === "pending_verification")) {
    return `POR VERIFICAR · ${metodos}`;
  }
  if (order.total > 0 && order.balance <= 0 && vivos.length > 0) return `PAGADO · ${metodos}`;
  if (order.paid > 0) return `PAGO PARCIAL · FALTA ${formatCOP(order.balance)}`;
  if (order.cashTendered != null) return "POR COBRAR · EFECTIVO";
  return "POR COBRAR";
}

export function comanda(ticket: KitchenTicket, pago: string | null): Uint8Array {
  const t = crearTicket();
  const anulacion = ticket.type === "void";

  t.separador("=");
  if (anulacion) t.linea("ANULACION", { tamano: "doble", centrado: true, negrita: true });
  t.linea(`${orderNo(ticket.displayNumber)}`, { tamano: "doble", centrado: true, negrita: true });

  // La mesa ya trae su nombre («Mesa 4», «Barra»): se imprime tal cual, en mayúsculas.
  const canal = ticket.tableName ? ticket.tableName.toUpperCase() : (CANAL[ticket.channel] ?? ticket.channel);
  t.linea(canal, { centrado: true, negrita: true });
  if (pago && !anulacion) t.linea(pago, { centrado: true, negrita: true });
  t.separador("=");

  t.linea(`${anulacion ? "Anulada" : "Entró"} ${horaCorta(ticket.sentAt)}`);
  if (ticket.sequence > 1) t.linea(`Envío ${ticket.sequence}`);
  if (ticket.customerName) t.envuelto(ticket.customerName);
  if (ticket.referenceLabel) t.envuelto(`Ref: ${ticket.referenceLabel}`);
  if (anulacion && ticket.reason) t.envuelto(`Motivo: ${ticket.reason}`, { negrita: true });

  t.separador();

  ticket.sections.forEach((seccion, n) => {
    // EN MESA arriba y PARA LLEVAR abajo (BR-ORDER-015): bloques bien separados para empacar.
    if (n > 0) t.separador();
    if (seccion.label) t.linea(`** ${seccion.label} **`, { centrado: true, negrita: true }).linea();

    for (const item of seccion.items) {
      const signo = anulacion ? "-" : "";
      t.envuelto(`${signo}${item.quantity}x ${item.productName}`, { negrita: true });

      for (const c of item.comboComponents) {
        t.envuelto(`${c.quantity}x ${c.name}`, { sangria: 3, negrita: true });
      }

      const { incluidos, extras } = agrupar(item.modifiers);
      for (const [grupo, valores] of incluidos) {
        t.envuelto(`${grupo}: ${valores.join(", ")}`, { sangria: 3, negrita: true });
      }
      for (const e of extras) {
        const cantidad = e.quantity > 1 ? ` x${e.quantity}` : "";
        t.envuelto(`+ ${e.optionName}${cantidad}`, { sangria: 3, negrita: true });
      }
      if (item.notes) {
        t.envuelto(`>> ${item.notes.toUpperCase()}`, { sangria: 3, negrita: true });
      }
      t.linea();
    }
  });

  if (ticket.notes) t.separador().envuelto(`Nota: ${ticket.notes}`, { negrita: true });

  const unidades = ticket.totalUnits;
  const pie = anulacion
    ? `${unidades} ${unidades === 1 ? "ítem anulado" : "ítems anulados"}`
    : `${unidades} ${unidades === 1 ? "ítem para preparar" : "ítems para preparar"}`;

  return t.separador("=").linea(pie, { centrado: true }).cortar().bytes();
}
