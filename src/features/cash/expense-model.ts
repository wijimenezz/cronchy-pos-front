/**
 * El GASTO como lo arma el POS (BR-CASH-004/008): un comprobante con líneas. Funciones puras.
 *
 * Cada línea es un insumo del catálogo, un insumo nuevo que se crea con el gasto, o una línea
 * libre (solo la categoría). El total es la suma de las líneas; con «Solo tengo el total» la API
 * propone el reparto y esas líneas van como `allocated` (costo estimado).
 */
export type Unit = "g" | "ml" | "unit";
export type DocumentType = "electronic_invoice" | "paper_invoice" | "support_document" | "none";
export type PaidWith = "bank_transfer" | "owner_cash" | "card" | "other";

export type DraftLine = {
  key: string;
  kind: "supply" | "new" | "free";
  /** Insumo del catálogo. */
  supplyId?: string;
  /** Presentación de compra («Caja x12»): la cantidad va en ella. */
  presentationId?: string;
  /** Cómo se lee la cantidad: el nombre de la presentación o la unidad base. */
  unitLabel?: string;
  /** El producto del proveedor del que salió («¿Qué llegó?»). */
  supplierItemId?: string;
  label: string;
  /** Insumo nuevo. */
  newSupply?: { name: string; expenseCategoryId: string; expenseSubcategoryId?: string; unit: Unit };
  /** Línea libre. */
  expenseCategoryId?: string;
  expenseSubcategoryId?: string;
  description?: string;
  quantity?: number;
  amount?: number;
  costSource: "entered" | "allocated";
};

export type LineInput = {
  supplyId?: string;
  presentationId?: string;
  newSupply?: { name: string; expenseCategoryId: string; expenseSubcategoryId?: string; unit: Unit };
  expenseCategoryId?: string;
  expenseSubcategoryId?: string;
  quantity?: number;
  amount?: number;
  costSource?: "entered" | "allocated";
  description?: string;
};

/** La línea en el formato de la API (sin los campos que no van con su tipo). */
export function toLineInput(l: DraftLine, withAmount = true): LineInput {
  const base: LineInput = {
    ...(l.quantity ? { quantity: l.quantity } : {}),
    ...(withAmount && l.amount ? { amount: l.amount, costSource: l.costSource } : {}),
    ...(l.description?.trim() ? { description: l.description.trim() } : {}),
  };
  if (l.kind === "supply") return { supplyId: l.supplyId, ...(l.presentationId ? { presentationId: l.presentationId } : {}), ...base };
  if (l.kind === "new") return { newSupply: l.newSupply, ...base };
  return { expenseCategoryId: l.expenseCategoryId, ...(l.expenseSubcategoryId ? { expenseSubcategoryId: l.expenseSubcategoryId } : {}), ...base };
}

/** ¿Se puede guardar? Cada línea con su monto y lo mínimo de su tipo. */
export function lineProblems(lines: DraftLine[]): string[] {
  const out: string[] = [];
  if (lines.length === 0) out.push("Agrega al menos una línea.");
  for (const l of lines) {
    if (!l.amount || l.amount <= 0) out.push(`Falta el monto de «${l.label || "línea"}».`);
    if (l.kind === "free" && !l.expenseCategoryId) out.push("Una línea libre necesita su categoría.");
    if (l.kind === "new" && (!l.newSupply?.name.trim() || !l.newSupply.expenseCategoryId)) out.push("El insumo nuevo necesita nombre y categoría.");
  }
  return out;
}

export const linesTotal = (lines: DraftLine[]) => lines.reduce((a, l) => a + (l.amount ?? 0), 0);

/** Lo que propone la API al repartir un total: cada línea recibe su monto, marcado estimado. */
export function applyAllocation(lines: DraftLine[], amounts: number[]): DraftLine[] {
  return lines.map((l, i) => ({ ...l, amount: amounts[i] ?? l.amount, costSource: "allocated" as const }));
}

// ---- «¿Qué llegó?»: los productos que se le compran a un proveedor (ADR-018) ----

export const UNIT_LABEL: Record<Unit, string> = { unit: "unid.", g: "g", ml: "ml" };

export type SupplierItemLike = {
  id: string;
  supplyId: string;
  supplyName: string;
  unit: Unit;
  presentationId: string | null;
  presentationName: string | null;
  lastQuantity: number | null;
  lastAmount: number | null;
  isActive: boolean;
  supplyIsActive: boolean;
  presentationIsActive: boolean | null;
};

/** Lo que se puede marcar: activo, con su insumo y su presentación activos. */
export const arrivable = <T extends SupplierItemLike>(items: T[]) =>
  items.filter((i) => i.isActive && i.supplyIsActive && i.presentationIsActive !== false);

/** El nombre del producto como se ve en la lista: «Crema de leche · Caja x12». */
export const itemLabel = (i: Pick<SupplierItemLike, "supplyName" | "presentationName">) =>
  i.presentationName ? `${i.supplyName} · ${i.presentationName}` : i.supplyName;

/** Un producto marcado como llegado: la línea con su presentación, la última cantidad y el último precio. */
export function arrivedLine(item: SupplierItemLike, key: string): DraftLine {
  return {
    key,
    kind: "supply",
    supplyId: item.supplyId,
    // Sin nombre es la unidad base: la cantidad va en ella y no hace falta mandar la presentación.
    ...(item.presentationId && item.presentationName ? { presentationId: item.presentationId } : {}),
    unitLabel: item.presentationName ?? UNIT_LABEL[item.unit],
    supplierItemId: item.id,
    label: itemLabel(item),
    quantity: item.lastQuantity ?? undefined,
    amount: item.lastAmount ?? undefined,
    costSource: "entered",
  };
}

/** Marcar o desmarcar un producto del proveedor: agrega su línea o la quita. */
export function toggleArrived(lines: DraftLine[], item: SupplierItemLike, key: string): DraftLine[] {
  return lines.some((l) => l.supplierItemId === item.id) ? lines.filter((l) => l.supplierItemId !== item.id) : [...lines, arrivedLine(item, key)];
}

// ---- Semana y mes (jornadas, YYYY-MM-DD) ----

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** La semana de lunes a domingo que contiene esa jornada. */
export function weekRange(day: string): { from: string; to: string } {
  const d = new Date(`${day}T00:00:00Z`);
  const fromMonday = (d.getUTCDay() + 6) % 7;
  const from = new Date(d.getTime() - fromMonday * 86_400_000);
  return { from: ymd(from), to: ymd(new Date(from.getTime() + 6 * 86_400_000)) };
}

/** El mes de esa jornada, del 1 al último día. */
export function monthRange(day: string): { from: string; to: string } {
  const [y, m] = day.split("-").map(Number);
  return { from: `${day.slice(0, 8)}01`, to: ymd(new Date(Date.UTC(y, m, 0))) };
}

export type DocumentInput ={ supplierId?: string; documentType: DocumentType; documentNumber?: string; cufe?: string };

/** El documento: el CUFE solo existe en la factura electrónica (96 hex). */
export function documentFields(d: DocumentInput) {
  return {
    ...(d.supplierId ? { supplierId: d.supplierId } : {}),
    ...(d.documentType !== "none" ? { documentType: d.documentType } : {}),
    ...(d.documentType !== "none" && d.documentNumber?.trim() ? { documentNumber: d.documentNumber.trim() } : {}),
    ...(d.documentType === "electronic_invoice" && d.cufe?.trim() ? { cufe: d.cufe.trim().toLowerCase() } : {}),
  };
}

/** Cuerpo de un GASTO DE CAJA (`POST /cash-shifts/{id}/movements`). El CUFE no va aquí. */
export function cashExpenseBody(input: { reason: string; lines: DraftLine[]; doc: DocumentInput }) {
  const { cufe: _cufe, ...doc } = documentFields(input.doc);
  void _cufe;
  return { type: "expense" as const, reason: input.reason.trim(), amount: linesTotal(input.lines), lines: input.lines.map((l) => toLineInput(l)), ...doc };
}

/** Cuerpo de un GASTO EXTERNO (pagado fuera de la caja, no afecta el arqueo). */
export function externalExpenseBody(input: { lines: DraftLine[]; doc: DocumentInput; paidOn: string; paidWith: PaidWith; description?: string }) {
  return {
    amount: linesTotal(input.lines),
    paidOn: input.paidOn,
    paidWith: input.paidWith,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    ...documentFields(input.doc),
    lines: input.lines.map((l) => toLineInput(l)),
  };
}

// ---- Pago al domiciliario (BR-DELIVERY-017) ----

export const deliveryPayoutReason = (displayNumber: string) => `Domicilio ${displayNumber.startsWith("#") ? displayNumber : `#${displayNumber}`}`;

/** Las cuentas de domicilio que ya tienen su gasto, reconocidas por el motivo «Domicilio #NNN». */
export function unpaidDeliveries<T extends { displayNumber: string }>(orders: T[], movements: { reason: string; voidedAt: string | null }[]): T[] {
  const paid = new Set(movements.filter((m) => !m.voidedAt).map((m) => m.reason));
  return orders.filter((o) => !paid.has(deliveryPayoutReason(o.displayNumber)));
}
