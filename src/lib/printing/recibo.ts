/**
 * EL RECIBO (y la PRECUENTA) — lo que se cobró, en papel.
 *
 * Formato de cronchy-pedidos alimentado por `GET /orders/:id/receipt`. Las cifras son las del
 * servidor: aquí no se suma nada. El pie legal viene en `footer[]` del backend.
 * Con `isPreliminary` sale como PRECUENTA (antes de cobrar).
 */

import type { Receipt } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { fechaHoraCorta } from "@/lib/time";
import { ANCHO, ajustar, centrar, crearTicket, derecha, envolver } from "./escpos";
import { orderNo } from "@/lib/order-number";

const COL_PRODUCTO = 20;
const COL_CANTIDAD = 5;
const COL_PRECIO = 11;
const COL_SUBTOTAL = ANCHO - COL_PRODUCTO - COL_CANTIDAD - COL_PRECIO;

/** En el papel, "$ 12.500" gasta una columna de más: va sin el espacio. */
const pesos = (n: number) => formatCOP(n).replace("$ ", "$");

function filaItem(nombre: string, cantidad: string, precio: string, subtotal: string): string {
  return (
    ajustar(nombre, COL_PRODUCTO) +
    centrar(cantidad, COL_CANTIDAD) +
    derecha(precio, COL_PRECIO) +
    derecha(subtotal, COL_SUBTOTAL)
  );
}

export function recibo(r: Receipt, methodLabel: (code: string) => string): Uint8Array {
  const t = crearTicket();

  t.separador("=").envuelto(r.store.name, { tamano: "doble", centrado: true, negrita: true });
  if (r.store.address) t.envuelto(r.store.address, { centrado: true });
  if (r.store.phone) t.linea(`Tel: ${r.store.phone}`, { centrado: true });
  t.separador("=");

  if (r.isPreliminary) {
    t.linea("PRECUENTA", { tamano: "doble", centrado: true, negrita: true })
      .linea("No es comprobante de pago", { centrado: true })
      .separador();
  }

  t.dato("Pedido:", `${orderNo(r.displayNumber)}`).dato("Fecha:", fechaHoraCorta(r.createdAt));
  if (r.tableName) t.dato("Mesa:", r.tableName);
  if (r.customerName) t.dato("Cliente:", r.customerName);
  if (r.referenceLabel) t.dato("Referencia:", r.referenceLabel);
  if (r.deliveryAddress) t.dato("Dirección:", r.deliveryAddress);

  t.separador()
    .linea(filaItem("Producto", "Cant", "Precio", "Subtotal"), { negrita: true })
    .separador();

  for (const item of r.items) {
    const [primera, ...resto] = envolver(item.productName, COL_PRODUCTO);
    t.linea(filaItem(primera ?? "", String(item.quantity), pesos(item.unitPrice), pesos(item.lineTotal)));
    for (const trozo of resto) t.linea(ajustar(trozo, COL_PRODUCTO));

    const incluidos = new Map<string, string[]>();
    for (const m of item.modifiers) {
      if (m.unitPrice > 0) {
        const cantidad = m.quantity > 1 ? ` x${m.quantity}` : "";
        t.envuelto(`+ ${m.optionName}${cantidad} (${pesos(m.unitPrice * m.quantity)})`, { sangria: 2 });
      } else {
        incluidos.set(m.groupName, [...(incluidos.get(m.groupName) ?? []), m.optionName]);
      }
    }
    for (const [grupo, valores] of incluidos) {
      t.envuelto(`${grupo}: ${valores.join(", ")}`, { sangria: 2 });
    }
    if (item.notes) t.envuelto(`Nota: ${item.notes}`, { sangria: 2 });
  }

  t.separador("=").fila("Valor Productos:", pesos(r.subtotal));
  for (const d of r.discounts) t.fila(`${d.label}:`, `-${pesos(d.amount)}`);
  if (r.deliveryFee > 0) t.fila("Domicilio:", pesos(r.deliveryFee));
  if (r.taxTotal > 0) t.fila("Impuestos incluidos:", pesos(r.taxTotal));
  t.fila("TOTAL:", pesos(r.total), ANCHO, { negrita: true });

  if (r.payments.length > 0) {
    t.separador();
    for (const p of r.payments) {
      t.fila(`${methodLabel(p.methodCode)}:`, pesos(p.amount));
      if (p.receivedAmount != null) t.fila("  Recibido:", pesos(p.receivedAmount));
      if (p.changeAmount != null && p.changeAmount > 0) t.fila("  Cambio:", pesos(p.changeAmount));
      if (p.tipAmount > 0) t.fila("  Propina:", pesos(p.tipAmount));
    }
  }

  t.separador("=");
  for (const renglon of r.footer) t.envuelto(renglon, { centrado: true });

  return t.cortar().bytes();
}
