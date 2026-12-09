"use client";

import { Clock, Lock, Plus, Receipt, Wifi, WifiOff } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { t } from "@/i18n/es";
import type { OrderSummary } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { duracionCorta, horaCorta, minutosDesde } from "@/lib/time";
import { cn } from "@/lib/utils";

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** Re-render cada 30 s para que los tiempos de las cuentas avancen. */
function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** Verde hasta 15 min, ámbar hasta 30, rojo después: cuánto lleva esperando la cuenta. */
function ageTone(min: number) {
  if (min >= 30) return "text-destructive";
  if (min >= 15) return "text-warning";
  return "text-muted-foreground";
}

export function OrdersDrawer({
  open,
  onOpenChange,
  orders,
  activeId,
  onSelect,
  onNew,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orders: OrderSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  useTick();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[420px] gap-0 p-0 sm:max-w-[420px]">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>{t.sale.openOrders}</SheetTitle>
          <SheetDescription>{orders.length} abiertas en mostrador</SheetDescription>
        </SheetHeader>
        <div className="p-3">
          <Button className="h-12 w-full" variant="outline" onClick={onNew}>
            <Plus /> {t.sale.newOrder}
          </Button>
        </div>
        <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-3 pt-0">
          {orders.map((o) => {
            const min = minutosDesde(o.createdAt);
            return (
              <li key={o.id}>
                <button
                  onClick={() => onSelect(o.id)}
                  className={cn(
                    "flex h-28 w-full flex-col justify-between rounded-xl border p-3 text-left transition-colors",
                    o.id === activeId ? "border-primary bg-primary-soft" : "border-border bg-card active:bg-muted",
                  )}
                >
                  <span className="flex items-baseline justify-between">
                    <span className="font-semibold tabular-nums">#{o.displayNumber}</span>
                    <span className={cn("flex items-center gap-1 text-xs font-medium tabular-nums", ageTone(min))}>
                      <Clock className="size-3" />
                      {duracionCorta(min)}
                    </span>
                  </span>
                  <span className="line-clamp-1 text-sm text-muted-foreground">{o.referenceLabel ?? "Mostrador"}</span>
                  <span className="text-lg font-semibold tabular-nums">{formatCOP(o.total)}</span>
                </button>
              </li>
            );
          })}
          {orders.length === 0 && <li className="col-span-2 py-10 text-center text-sm text-muted-foreground">No hay cuentas abiertas.</li>}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

export function TopBar({
  storeName,
  shiftOpenedAt,
  userName,
  openCount,
  onOrders,
  onNew,
  onLock,
}: {
  storeName: string | undefined;
  shiftOpenedAt: string | null;
  userName: string | undefined;
  openCount: number;
  onOrders: () => void;
  onNew: () => void;
  onLock: () => void;
}) {
  const online = useOnline();
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card px-3">
      <Button variant="outline" className="h-11 gap-2 px-3" onClick={onOrders}>
        <Receipt />
        {t.sale.openOrders}
        <span className="rounded-full bg-foreground px-2 text-xs font-semibold text-background tabular-nums">{openCount}</span>
      </Button>
      <Button variant="ghost" className="h-11" onClick={onNew}>
        <Plus /> {t.sale.newOrder}
      </Button>

      <div className="mx-auto flex items-center gap-3 text-sm">
        <span className="font-semibold">{storeName}</span>
        {shiftOpenedAt && (
          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success">
            {t.shift.openSince(horaCorta(shiftOpenedAt))}
          </span>
        )}
      </div>

      <span
        className={cn("flex items-center gap-1.5 text-xs font-medium", online ? "text-muted-foreground" : "text-destructive")}
        title={online ? t.app.online : t.app.offline}
      >
        {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
        {!online && t.app.offline}
      </span>
      <span className="text-sm text-muted-foreground">{userName}</span>
      <Button variant="outline" className="h-11" onClick={onLock}>
        <Lock /> {t.app.lock}
      </Button>
    </header>
  );
}
