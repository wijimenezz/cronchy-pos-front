"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { t } from "@/i18n/es";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { horaCorta } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useShiftMovements, useVoidMovement } from "./api";
import { MovementSheet } from "./movement-sheet";
import type { SimpleKind } from "./movement-form";
import { fechaJornada, type ShiftLike } from "./shift-state";

const TYPE: Record<string, string> = {
  expense: "Gasto",
  withdrawal: "Retiro",
  other_income: "Otro ingreso",
  float_adjustment: "Ajuste de base",
  delivery_fee_payout: "Pago a domiciliario",
};

type Shift = ShiftLike & { openedAt: string; openedBy: { name: string | null } };

/** El turno y sus movimientos tal como los ve el cajero: cada uno con su monto, sin sumas. */
export function ShiftTab({ shift, openingFloat }: { shift: Shift | null | undefined; openingFloat: number | undefined }) {
  const movements = useShiftMovements(shift && shift.status !== "closed" ? shift.id : undefined);
  const voidMovement = useVoidMovement(shift?.id);
  const [sheet, setSheet] = useState<SimpleKind | null>(null);
  if (!shift) return <p className="text-muted-foreground">{t.cash.noShift}</p>;
  const canMove = shift.status === "open" && !shift.isStale;

  const voidOne = async (id: string) => {
    const reason = window.prompt("Motivo para anular este movimiento")?.trim();
    if (!reason || reason.length < 3) return;
    try {
      const r = await withManagerAuth("Anular movimiento", (auth) => voidMovement.mutateAsync({ movementId: id, reason, managerAuthorization: auth }));
      if (r) toast.success("Movimiento anulado");
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  };
  return (
    <div className="max-w-2xl space-y-5">
      <div className="rounded-xl border border-border bg-card p-4">
        <p className="text-lg font-semibold capitalize">{fechaJornada(shift.businessDate)}</p>
        <p className="text-sm text-muted-foreground">{t.cash.openedBy(shift.openedBy.name ?? "—", horaCorta(shift.openedAt))}</p>
        {openingFloat !== undefined && (
          <p className="mt-2 text-sm">
            {t.cash.float}: <span className="font-semibold tabular-nums">{formatCOP(openingFloat)}</span>
          </p>
        )}
      </div>
      {canMove && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" className="h-11" onClick={() => setSheet("other_income")}>
            Otro ingreso
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setSheet("withdrawal")}>
            Retiro
          </Button>
          <Button variant="outline" className="h-11" onClick={() => setSheet("float_in")}>
            Ajuste de base
          </Button>
        </div>
      )}
      <section className="space-y-2">
        <h3 className="font-semibold">{t.cash.movements}</h3>
        {movements.data && movements.data.length === 0 && <p className="text-sm text-muted-foreground">{t.cash.noMovements}</p>}
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {movements.data?.map((m) => (
            <li key={m.id} className={cn("flex items-center gap-3 px-4 py-2", m.voidedAt && "opacity-50")}>
              <span className="flex-1">
                <span className="font-medium">{TYPE[m.type] ?? m.type}</span>
                <span className="text-sm text-muted-foreground"> · {m.reason}</span>
                {m.voidedAt && <span className="text-xs text-destructive"> · {t.cash.voided}</span>}
              </span>
              <span className={cn("tabular-nums", m.direction === "out" ? "text-destructive" : "text-success")}>
                {m.direction === "out" ? "−" : "+"}
                {formatCOP(m.amount)}
              </span>
              <span className="w-12 text-right text-xs text-muted-foreground">{horaCorta(m.createdAt)}</span>
              {canMove && !m.voidedAt && (
                <Button size="sm" variant="ghost" onClick={() => voidOne(m.id)}>
                  Anular
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <MovementSheet key={sheet ?? "closed"} open={!!sheet} shiftId={shift.id} initial={sheet ?? "other_income"} onClose={() => setSheet(null)} />
    </div>
  );
}
