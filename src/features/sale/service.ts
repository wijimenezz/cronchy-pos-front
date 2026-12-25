import type { OrderItem } from "@/lib/api/types";

export type ServiceGroup = { label: "EN MESA" | "PARA LLEVAR" | null; items: OrderItem[] };

/**
 * Agrupa las líneas como las separa la comanda (BR-ORDER-015): EN MESA arriba y PARA LLEVAR
 * abajo, sin bloques vacíos. Si todo es de un solo tipo, un solo grupo sin título; salvo que todo
 * sea para llevar, que conserva su título para que se vea de un vistazo.
 */
export function groupByService(items: OrderItem[]): ServiceGroup[] {
  const sorted = [...items].sort((a, b) => a.sort - b.sort);
  const here = sorted.filter((i) => !i.isTakeaway);
  const takeaway = sorted.filter((i) => i.isTakeaway);
  if (takeaway.length === 0) return here.length ? [{ label: null, items: here }] : [];
  if (here.length === 0) return [{ label: "PARA LLEVAR", items: takeaway }];
  return [
    { label: "EN MESA", items: here },
    { label: "PARA LLEVAR", items: takeaway },
  ];
}
