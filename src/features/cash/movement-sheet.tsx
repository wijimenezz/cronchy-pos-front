"use client";

import { useState } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { ExpenseForm } from "./expense-form";
import { SIMPLE_LABEL, SimpleMovementForm, type SimpleKind } from "./movement-form";

type Kind = SimpleKind | "expense";
const KINDS: { value: Kind; label: string }[] = [
  { value: "other_income", label: SIMPLE_LABEL.other_income },
  { value: "withdrawal", label: SIMPLE_LABEL.withdrawal },
  { value: "expense", label: "Gasto" },
  { value: "float_in", label: SIMPLE_LABEL.float_in },
  { value: "float_out", label: SIMPLE_LABEL.float_out },
];

/**
 * «Registrar movimiento»: un panel encima de la pantalla (la venta queda como estaba debajo).
 * Otro ingreso sin código; retiro, ajuste de base y gasto con el del encargado.
 */
export function MovementSheet({ open, shiftId, initial = "other_income", onClose }: { open: boolean; shiftId: string | undefined; initial?: Kind; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>(initial);
  if (!shiftId) return null;
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-2xl">
        <SheetHeader className="border-b border-border p-4 text-left">
          <SheetTitle>Registrar movimiento</SheetTitle>
          <SheetDescription>Lo que entra o sale del cajón y no es una venta.</SheetDescription>
        </SheetHeader>
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-border p-2">
          {KINDS.map((k) => (
            <button
              key={k.value}
              role="tab"
              aria-selected={kind === k.value}
              onClick={() => setKind(k.value)}
              className={cn("h-10 rounded-md px-3 text-sm font-medium", kind === k.value ? "bg-primary-soft text-foreground" : "text-muted-foreground")}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="p-4">
          {kind === "expense" ? (
            <ExpenseForm key="expense" mode="cash" shiftId={shiftId} onDone={onClose} />
          ) : (
            <SimpleMovementForm key={kind} kind={kind} shiftId={shiftId} onDone={onClose} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
