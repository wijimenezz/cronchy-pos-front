"use client";

import { Clock, LayoutGrid, Lock, Menu, Plus, Receipt, Wifi, WifiOff, ShieldCheck, Wallet, ArrowLeftRight, PackageX, Bike } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { t } from "@/i18n/es";
import type { OrderSummary } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { duracionCorta, horaCorta, minutosDesde } from "@/lib/time";
import { useIsPhone } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { orderNo } from "@/lib/order-number";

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
export function useTick(ms = 30_000) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** Verde hasta 15 min, ámbar hasta 30, rojo después: cuánto lleva esperando la cuenta. */
export function ageTone(min: number) {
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
  tableNames,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  orders: OrderSummary[];
  tableNames: Map<string, string>;
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
}) {
  useTick();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="gap-0 p-0 data-[side=left]:w-full data-[side=left]:sm:w-[420px] data-[side=left]:sm:max-w-[420px]">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>{t.sale.openOrders}</SheetTitle>
          <SheetDescription>{orders.length === 1 ? "1 abierta" : `${orders.length} abiertas`}</SheetDescription>
        </SheetHeader>
        <div className="p-3">
          <Button className="h-12 w-full" variant="outline" onClick={onNew}>
            <Plus /> {t.sale.newOrder}
          </Button>
        </div>
        <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-3 pt-0 pb-safe">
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
                    <span className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums">{orderNo(o.displayNumber)}</span>
                      {o.staleFromBusinessDate && (
                        <span className="rounded-full bg-warning-soft px-2 text-xs font-medium text-warning">{t.account.stale}</span>
                      )}
                    </span>
                    <span className={cn("flex items-center gap-1 text-xs font-medium tabular-nums", ageTone(min))}>
                      <Clock className="size-3" />
                      {duracionCorta(min)}
                    </span>
                  </span>
                  <span className="line-clamp-1 text-sm text-muted-foreground">
                    {o.channel === "rappi"
                      ? [t.channel.rappi, o.externalRef].filter(Boolean).join(" · ")
                      : [o.tableId ? tableNames.get(o.tableId) : null, o.referenceLabel].filter(Boolean).join(" · ") || t.sale.counter}
                  </span>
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

type TopBarProps = {
  storeName: string | undefined;
  shiftOpenedAt: string | null;
  userName: string | undefined;
  openCount: number;
  hasShift: boolean;
  /** La cuenta en pantalla («Mesa 2 · #T1-014»), para el teléfono. */
  currentLabel: string;
  onOrders: () => void;
  onFloor: () => void;
  onNew: () => void;
  onLock: () => void;
  /** Solo para encargado o admin: vincular Authy. */
  onAccount?: () => void;
  /** Pantalla Caja (perfil principal). */
  onCash?: () => void;
  /** «Registrar movimiento» sin salir de la venta. */
  onMovement?: () => void;
  /** «Qué hay hoy»: agotar productos y opciones. */
  onAvailability?: () => void;
  /** «Pedidos» (web): solo la caja principal; con los que esperan ser aceptados. */
  onWebOrders?: () => void;
  webPending?: number;
  webPaused?: boolean;
};

function OnlineBadge() {
  const online = useOnline();
  return (
    <span
      className={cn("flex shrink-0 items-center gap-1.5 text-xs font-medium", online ? "text-muted-foreground" : "text-destructive")}
      title={online ? t.app.online : t.app.offline}
    >
      {online ? <Wifi className="size-4" /> : <WifiOff className="size-4" />}
      {!online && t.app.offline}
    </span>
  );
}

function OpenCount({ n }: { n: number }) {
  return <span className="rounded-full bg-foreground px-2 text-xs font-semibold text-background tabular-nums">{n}</span>;
}

/** Teléfono: menú lateral con las acciones, la cuenta en pantalla al centro y el salón a mano. */
function PhoneTopBar(p: TopBarProps) {
  const [menu, setMenu] = useState(false);
  const run = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-border bg-card px-1.5">
      <Button variant="ghost" size="icon-lg" aria-label="Menú" onClick={() => setMenu(true)}>
        <Menu />
      </Button>
      <div className="min-w-0 flex-1 px-1">
        <p className="truncate text-sm font-semibold">{p.hasShift ? p.currentLabel : p.storeName}</p>
        <p className="truncate text-xs text-muted-foreground">{p.userName}</p>
      </div>
      <OnlineBadge />
      {p.hasShift && (
        <Button variant="ghost" size="icon-lg" aria-label={t.floor.title} onClick={p.onFloor}>
          <LayoutGrid />
        </Button>
      )}

      <Sheet open={menu} onOpenChange={setMenu}>
        <SheetContent side="left" className="gap-0 p-0 data-[side=left]:w-[85vw] data-[side=left]:max-w-80">
          <SheetHeader className="border-b border-border p-4 text-left">
            <SheetTitle>{p.storeName}</SheetTitle>
            <SheetDescription>
              {p.userName}
              {p.shiftOpenedAt && ` · ${t.shift.openSince(horaCorta(p.shiftOpenedAt))}`}
            </SheetDescription>
          </SheetHeader>
          <nav className="flex flex-1 flex-col gap-1 p-3">
            {p.hasShift && (
              <>
                <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onOrders)}>
                  <Receipt /> {t.sale.openOrders} <OpenCount n={p.openCount} />
                </Button>
                <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onFloor)}>
                  <LayoutGrid /> {t.floor.title}
                </Button>
                <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onNew)}>
                  <Plus /> {t.sale.newOrder}
                </Button>
              </>
            )}
            {p.onWebOrders && (
              <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onWebOrders)}>
                <Bike /> Pedidos web
                {!!p.webPending && <span className="rounded-full bg-warning px-2 text-xs text-white tabular-nums">{p.webPending}</span>}
              </Button>
            )}
            {p.onAvailability && (
              <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onAvailability)}>
                <PackageX /> Qué hay hoy
              </Button>
            )}
            {p.onMovement && (
              <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onMovement)}>
                <ArrowLeftRight /> Registrar movimiento
              </Button>
            )}
            {p.onCash && (
              <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onCash)}>
                <Wallet /> {t.cash.title}
              </Button>
            )}
            {p.onAccount && (
              <Button variant="ghost" className="h-12 justify-start gap-3 text-base" onClick={run(p.onAccount)}>
                <ShieldCheck /> {t.authy.menu}
              </Button>
            )}
          </nav>
          <div className="border-t border-border p-3 pb-safe">
            <Button variant="outline" className="h-12 w-full gap-2 text-base" onClick={run(p.onLock)}>
              <Lock /> {t.app.lock}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}

export function TopBar(p: TopBarProps) {
  const phone = useIsPhone();
  if (phone) return <PhoneTopBar {...p} />;
  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b border-border bg-card px-3 lg:gap-3">
      {p.hasShift && (
        <>
          <Button variant="outline" className="h-11 gap-2 px-3" onClick={p.onOrders} aria-label={t.sale.openOrders}>
            <Receipt />
            <span className="hidden lg:inline">{t.sale.openOrders}</span>
            <OpenCount n={p.openCount} />
          </Button>
          <Button variant="outline" className="h-11 gap-2 px-3" onClick={p.onFloor}>
            <LayoutGrid />
            {t.floor.title}
          </Button>
          <Button variant="ghost" className="h-11" onClick={p.onNew} aria-label={t.sale.newOrder}>
            <Plus /> <span className="hidden lg:inline">{t.sale.newOrder}</span>
          </Button>
        </>
      )}

      <div className="mx-auto flex min-w-0 items-center gap-3 text-sm">
        <span className="truncate font-semibold">{p.storeName}</span>
        {p.shiftOpenedAt && (
          <span className="hidden shrink-0 rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-medium text-success lg:inline">
            {t.shift.openSince(horaCorta(p.shiftOpenedAt))}
          </span>
        )}
      </div>

      <OnlineBadge />
      <span className="hidden text-sm text-muted-foreground lg:inline">{p.userName}</span>
      {p.onWebOrders && (
        <Button variant={p.webPending ? "default" : "outline"} className={cn("h-11", p.webPending && "animate-pulse")} onClick={p.onWebOrders} aria-label={p.webPending ? `Pedidos web: ${p.webPending} por aceptar` : "Pedidos web"}>
          <Bike /> Pedidos
          {!!p.webPending && <span className="rounded-full bg-background/20 px-2 text-xs tabular-nums">{p.webPending}</span>}
          {p.webPaused && <span className="rounded-full bg-destructive px-2 text-xs text-white">web pausada</span>}
        </Button>
      )}
      {p.onAvailability && (
        <Button variant="outline" className="h-11" onClick={p.onAvailability} aria-label="Qué hay hoy">
          <PackageX /> <span className="hidden xl:inline">Qué hay hoy</span>
        </Button>
      )}
      {p.onMovement && (
        <Button variant="outline" className="h-11" onClick={p.onMovement} aria-label="Registrar movimiento">
          <ArrowLeftRight /> <span className="hidden xl:inline">Movimiento</span>
        </Button>
      )}
      {p.onCash && (
        <Button variant="outline" className="h-11" onClick={p.onCash}>
          <Wallet /> {t.cash.title}
        </Button>
      )}
      {p.onAccount && (
        <Button variant="outline" className="h-11" onClick={p.onAccount} aria-label={t.authy.menu}>
          <ShieldCheck /> <span className="hidden lg:inline">Authy</span>
        </Button>
      )}
      <Button variant="outline" className="h-11" onClick={p.onLock} aria-label={t.app.lock}>
        <Lock /> <span className="hidden lg:inline">{t.app.lock}</span>
      </Button>
    </header>
  );
}
