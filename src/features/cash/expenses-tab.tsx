"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useExternalExpenses, useVoidExternalExpense } from "./api";
import { DeliveryPayoutList } from "./delivery-payout";
import { ExpenseForm } from "./expense-form";
import { ExpenseTotals } from "./expense-totals";
import { MovementSheet } from "./movement-sheet";
import type { ShiftLike } from "./shift-state";

const PAID: Record<string, string> = { bank_transfer: "Transferencia", owner_cash: "Efectivo del dueño", card: "Tarjeta", other: "Otro" };
const monthStart = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" }).slice(0, 8) + "01";

/** Gastos: de caja (sale del cajón), externos (pagados fuera) y el pago a domiciliarios. */
export function ExpensesTab({ shift }: { shift: ShiftLike | null | undefined }) {
  const [cashOpen, setCashOpen] = useState(false);
  const [externalOpen, setExternalOpen] = useState(false);
  const external = useExternalExpenses(monthStart());
  const voidExt = useVoidExternalExpense();
  const shiftOpen = shift && shift.status === "open" && !shift.isStale ? shift : null;

  const voidExpense = async (id: string) => {
    const reason = window.prompt("Motivo para anular este gasto externo");
    if (!reason || reason.trim().length < 3) return;
    try {
      const r = await withManagerAuth("Anular gasto externo", (auth) => voidExt.mutateAsync({ id, reason: reason.trim(), managerAuthorization: auth }));
      if (r) toast.success("Gasto externo anulado");
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <ExpenseTotals />
      <div className="flex flex-wrap gap-2">
        <Button className="h-12" disabled={!shiftOpen} onClick={() => setCashOpen(true)}>
          Nuevo gasto de caja
        </Button>
        <Button variant="outline" className="h-12" onClick={() => setExternalOpen(true)}>
          Gasto externo
        </Button>
      </div>
      {!shiftOpen && <p className="text-sm text-muted-foreground">El gasto de caja necesita el turno abierto de hoy.</p>}

      {shiftOpen && (
        <section className="space-y-2">
          <h3 className="font-semibold">Pago a domiciliarios</h3>
          <DeliveryPayoutList shiftId={shiftOpen.id} businessDate={shiftOpen.businessDate} />
        </section>
      )}

      <section className="space-y-2">
        <h3 className="font-semibold">Gastos externos del mes</h3>
        {external.data?.length === 0 && <p className="text-sm text-muted-foreground">Todavía no hay gastos externos este mes.</p>}
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {external.data?.map((e) => (
            <li key={e.id} className={cn("flex items-center gap-3 px-4 py-2", e.voidedAt && "opacity-50")}>
              <span className="flex-1 text-sm">
                <span className="font-medium">{e.paidOn}</span> · {PAID[e.paidWith] ?? e.paidWith}
                {e.supplier && ` · ${e.supplier.name}`}
                {e.voidedAt && <span className="text-destructive"> · Anulado</span>}
              </span>
              <span className="tabular-nums">{formatCOP(e.amount)}</span>
              {!e.voidedAt && (
                <Button size="sm" variant="ghost" onClick={() => voidExpense(e.id)}>
                  Anular
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <MovementSheet key={cashOpen ? "cash:open" : "cash:closed"} open={cashOpen} shiftId={shiftOpen?.id} initial="expense" onClose={() => setCashOpen(false)} />
      <Sheet open={externalOpen} onOpenChange={setExternalOpen}>
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader className="text-left">
            <SheetTitle>Gasto externo</SheetTitle>
          </SheetHeader>
          <div className="p-4">{externalOpen && <ExpenseForm mode="external" onDone={() => setExternalOpen(false)} />}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
