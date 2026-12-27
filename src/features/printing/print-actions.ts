"use client";

import type { KitchenTicket, Order, Receipt } from "@/lib/api/types";
import { comanda, paymentLine } from "@/lib/printing/comanda";
import { getPrinter } from "@/lib/printing/printer-port";
import { recibo } from "@/lib/printing/recibo";
import { orderNo } from "@/lib/order-number";

/**
 * Imprime una comanda. **Llamar dentro de un toque**: Chrome bloquea en silencio el protocolo
 * externo sin gesto reciente.
 */
export function printKitchenTicket(ticket: KitchenTicket, order: Order | undefined, methodLabel: (c: string) => string) {
  const pago = order ? paymentLine(order, methodLabel) : null;
  getPrinter().print({
    bytes: comanda(ticket, pago),
    target: "cocina",
    label: `${ticket.type === "void" ? "Anulación" : "Comanda"} ${orderNo(ticket.displayNumber)}`,
  });
}

export function printReceipt(receipt: Receipt, methodLabel: (c: string) => string) {
  getPrinter().print({
    bytes: recibo(receipt, methodLabel),
    target: "caja",
    label: `${receipt.isPreliminary ? "Precuenta" : "Recibo"} ${orderNo(receipt.displayNumber)}`,
  });
}
