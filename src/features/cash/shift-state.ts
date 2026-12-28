/**
 * Qué muestra la venta según el turno de caja (BR-CASH-001). Función pura, para probarla sola.
 *
 * `GET …/cash-shifts/current` devuelve el turno vivo (`open` o `closing`), aunque sea de otra
 * jornada (`isStale`); si no hay vivo, el de hoy ya cerrado; si no, `null`. Un turno por jornada:
 * cerrado hoy, no se abre otro hasta mañana.
 */
export type ShiftLike = { id: string; status: "open" | "closing" | "closed"; businessDate: string; isStale: boolean };

export type ShiftView =
  | { kind: "none" } // se abre el turno
  | { kind: "open"; shiftId: string } // se vende
  | { kind: "stale"; shiftId: string; businessDate: string } // turno de otra jornada: cerrarlo antes de vender
  | { kind: "counting"; shiftId: string } // en arqueo: no se vende
  | { kind: "closed"; shiftId: string }; // la caja de hoy ya cerró

export function shiftView(shift: ShiftLike | null | undefined): ShiftView {
  if (!shift) return { kind: "none" };
  if (shift.status === "closed") return { kind: "closed", shiftId: shift.id };
  if (shift.isStale) return { kind: "stale", shiftId: shift.id, businessDate: shift.businessDate };
  if (shift.status === "closing") return { kind: "counting", shiftId: shift.id };
  return { kind: "open", shiftId: shift.id };
}

/** ¿La venta puede agregar productos y cobrar? */
export const canSell = (v: ShiftView) => v.kind === "open";

/** «2026-12-25» → «25 de diciembre». */
export const fechaJornada = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "long" });
