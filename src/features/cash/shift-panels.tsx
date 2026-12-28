"use client";

import { CalendarClock, Lock, Scale } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { create } from "zustand";
import { t } from "@/i18n/es";
import { formatCOP } from "@/lib/money";
import { orderNo } from "@/lib/order-number";
import { horaCorta } from "@/lib/time";
import { fechaJornada, type ShiftView } from "./shift-state";

function Blocker({ icon, title, body, children }: { icon: ReactNode; title: string; body: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-border bg-card p-6 text-center shadow-xs md:p-8">
        <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">{icon}</span>
        <div className="space-y-1">
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          <p className="text-muted-foreground">{body}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Lo que ve la venta cuando no se puede vender: turno de otra jornada, arqueo en curso o caja
 * cerrada por hoy. («Sin turno» lo resuelve `OpenShiftPanel`.)
 */
export function ShiftBlocker({ view, canCharge, closedAt }: { view: ShiftView; canCharge: boolean; closedAt: string | null }) {
  if (view.kind === "stale") {
    return (
      <Blocker icon={<CalendarClock className="size-6" />} title={t.cash.staleTitle(fechaJornada(view.businessDate))} body={canCharge ? t.cash.staleBody : t.cash.staleWaiter}>
        {canCharge && (
          <Button asChild className="h-12 w-full text-base">
            <Link href="/caja?tab=arqueo">{t.cash.staleAction}</Link>
          </Button>
        )}
      </Blocker>
    );
  }
  if (view.kind === "counting") {
    return (
      <Blocker icon={<Scale className="size-6" />} title={t.cash.countingTitle} body={t.cash.countingBody}>
        {canCharge && (
          <Button asChild className="h-12 w-full text-base">
            <Link href="/caja?tab=arqueo">{t.cash.countingAction}</Link>
          </Button>
        )}
      </Blocker>
    );
  }
  if (view.kind === "closed") {
    return (
      <Blocker icon={<Lock className="size-6" />} title={t.cash.closedTitle} body={t.cash.closedBody(closedAt ? horaCorta(closedAt) : null)}>
        {canCharge && (
          <Button asChild variant="outline" className="h-12 w-full text-base">
            <Link href="/caja?tab=historial">{t.cash.closedAction}</Link>
          </Button>
        )}
      </Blocker>
    );
  }
  return null;
}

// ---- Al abrir el turno: las cuentas que siguen abiertas de días anteriores ----

type StaleOrder = { id: string; displayNumber: string; businessDate: string; total: number };
export const useStaleOrdersNotice = create<{ orders: StaleOrder[]; set(o: StaleOrder[]): void }>((set) => ({
  orders: [],
  set: (orders) => set({ orders }),
}));

export function StaleOrdersDialog({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const orders = useStaleOrdersNotice((s) => s.orders);
  const clear = () => useStaleOrdersNotice.getState().set([]);
  if (orders.length === 0) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && clear()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.cash.staleOrdersTitle}</DialogTitle>
          <DialogDescription>{t.cash.staleOrdersBody}</DialogDescription>
        </DialogHeader>
        <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {orders.map((o) => (
            <li key={o.id} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1">
                <span className="font-semibold tabular-nums">{orderNo(o.displayNumber)}</span>
                <span className="text-sm text-muted-foreground"> · {fechaJornada(o.businessDate)}</span>
              </span>
              <span className="tabular-nums">{formatCOP(o.total)}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  clear();
                  onOpenOrder(o.id);
                }}
              >
                {t.cash.open}
              </Button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
