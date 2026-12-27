"use client";

import { Clock, Loader2, Store } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useFloor } from "@/features/pos/api";
import { t } from "@/i18n/es";
import type { FloorTable } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { duracionCorta } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ageTone } from "./top-bar";
import { orderNo } from "@/lib/order-number";

/**
 * El salón (BR-ORDER-005). Dos usos:
 * - `open`: una mesa ocupada abre su cuenta; una libre empieza su cuenta.
 * - `assign`: elige la mesa de la cuenta en pantalla; las ocupadas por otra no se pueden.
 */
export type FloorMode =
  | { kind: "open" }
  | { kind: "assign"; currentTableId: string | null; currentOrderId: string | null; allowNone: boolean };

function TableCard({
  table,
  current,
  disabled,
  onClick,
}: {
  table: FloorTable;
  current: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const order = table.order;
  const busy = table.status !== "free";
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex h-28 flex-col justify-between rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45",
        current
          ? "border-primary bg-primary-soft"
          : busy
            ? "border-border bg-muted active:bg-border"
            : "border-dashed border-border bg-card active:bg-muted",
      )}
    >
      <span className="flex items-baseline justify-between gap-2">
        <span className="line-clamp-1 font-semibold">{table.name}</span>
        {order && (
          <span className={cn("flex shrink-0 items-center gap-1 text-xs font-medium tabular-nums", ageTone(order.openMinutes))}>
            <Clock className="size-3" />
            {duracionCorta(order.openMinutes)}
          </span>
        )}
      </span>
      {order ? (
        <>
          <span className="text-sm text-muted-foreground tabular-nums">
            {orderNo(order.displayNumber)}
            {table.status === "pending" && ` · ${t.floor.pending}`}
            {order.staleFromBusinessDate && ` · ${t.account.stale}`}
            {current && ` · ${t.floor.current}`}
          </span>
          <span className="text-lg font-semibold tabular-nums">{formatCOP(order.total)}</span>
        </>
      ) : (
        <span className="text-sm font-medium text-success">{t.floor.free}</span>
      )}
    </button>
  );
}

export function FloorDialog({
  mode,
  onClose,
  onOpenOrder,
  onStartTable,
  onAssign,
}: {
  mode: FloorMode | null;
  onClose: () => void;
  /** Modo `open`, mesa ocupada. */
  onOpenOrder: (orderId: string) => void;
  /** Modo `open`, mesa libre. */
  onStartTable: (table: FloorTable) => void;
  /** Modo `assign`; `null` = sin mesa. */
  onAssign: (table: FloorTable | null) => void;
}) {
  const floor = useFloor();
  const areas = floor.data?.areas ?? [];
  const assign = mode?.kind === "assign" ? mode : null;

  const choose = (table: FloorTable) => {
    if (assign) onAssign(table);
    else if (table.order) onOpenOrder(table.order.id);
    else onStartTable(table);
  };

  return (
    <Dialog open={!!mode} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-0 p-0 sm:max-w-[min(56rem,calc(100%-2rem))]">
        <DialogHeader className="border-b border-border p-4 pr-12 text-left md:p-5">
          <DialogTitle>{assign ? t.floor.pickTitle : t.floor.title}</DialogTitle>
          <DialogDescription>{assign ? t.floor.pickDescription : t.floor.description}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 md:space-y-6 md:p-5">
          {floor.isLoading && <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />}
          {!floor.isLoading && areas.length === 0 && (
            <p className="py-10 text-center text-sm text-muted-foreground">{t.floor.empty}</p>
          )}

          {assign?.allowNone && (
            <button
              type="button"
              onClick={() => onAssign(null)}
              className={cn(
                "flex h-12 w-full items-center gap-2 rounded-xl border px-4 text-left font-medium",
                assign.currentTableId ? "border-border bg-card active:bg-muted" : "border-primary bg-primary-soft",
              )}
            >
              <Store className="size-4 text-muted-foreground" /> {t.floor.noTable}
            </button>
          )}

          {areas.map((area) => (
            <section key={area.area ?? "_"}>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {area.area ?? t.floor.noArea}
              </h3>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2">
                {area.tables.map((table) => {
                  const current = !!assign && (table.id === assign.currentTableId || (!!table.order && table.order.id === assign.currentOrderId));
                  const takenByOther = !!assign && table.status !== "free" && !current;
                  return (
                    <TableCard
                      key={table.id}
                      table={table}
                      current={current}
                      disabled={takenByOther || (!assign && table.status === "pending")}
                      onClick={() => choose(table)}
                    />
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
