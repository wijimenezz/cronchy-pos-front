"use client";

import { AlertTriangle, ChefHat, Loader2, Minus, Plus, ReceiptText, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/es";
import type { Order, OrderItem } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { duracionCorta, minutosDesde } from "@/lib/time";
import { cn } from "@/lib/utils";

function modifiersSummary(item: OrderItem): { included: string; extras: string[] } {
  const groups = new Map<string, string[]>();
  const extras: string[] = [];
  for (const m of item.modifiers) {
    if (m.mode === "extra") {
      extras.push(`+ ${m.optionName}${m.quantity > 1 ? ` x${m.quantity}` : ""}`);
      continue;
    }
    const v = m.quantity > 1 ? `${m.optionName} x${m.quantity}` : m.optionName;
    groups.set(m.groupName, [...(groups.get(m.groupName) ?? []), v]);
  }
  return {
    included: [...groups].map(([g, v]) => `${g}: ${v.join(", ")}`).join(" · "),
    extras,
  };
}

function Line({
  item,
  busy,
  onEdit,
  onQuantity,
  onRemove,
  onVoid,
}: {
  item: OrderItem;
  busy: boolean;
  onEdit: () => void;
  onQuantity: (q: number) => void;
  onRemove: () => void;
  onVoid: () => void;
}) {
  const pending = item.status === "pending";
  const voided = item.status === "voided";
  const { included, extras } = modifiersSummary(item);

  return (
    <li className={cn("group px-4 py-3", voided && "opacity-50")}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 min-w-6 text-sm font-semibold tabular-nums text-muted-foreground">{item.quantity}×</span>
        <button
          type="button"
          disabled={!pending}
          onClick={onEdit}
          className="min-w-0 flex-1 text-left disabled:cursor-default"
        >
          <span className={cn("block font-medium leading-snug", voided && "line-through")}>{item.productName}</span>
          {included && <span className="block text-sm text-muted-foreground">{included}</span>}
          {extras.map((e) => (
            <span key={e} className="block text-sm text-muted-foreground">
              {e}
            </span>
          ))}
          {item.isTakeaway && (
            <span className="mt-1 mr-1 inline-flex rounded-md bg-info-soft px-2 py-0.5 text-xs font-medium text-info">{t.sale.takeaway}</span>
          )}
          {item.notes && <span className="block text-sm italic text-muted-foreground">“{item.notes}”</span>}
          {item.missing.length > 0 && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
              <AlertTriangle className="size-3" /> {t.sale.missing(item.missing.join(", "))}
            </span>
          )}
        </button>
        <span className={cn("text-sm font-medium tabular-nums", voided && "line-through")}>{formatCOP(item.lineTotal)}</span>
      </div>

      <div className="mt-2 flex items-center justify-between pl-9">
        {pending ? (
          <>
            <span className="text-xs font-medium text-muted-foreground">{t.sale.pending}</span>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-lg" aria-label="Quitar" disabled={busy} onClick={onRemove}>
                <Trash2 className="text-muted-foreground" />
              </Button>
              <div className="flex items-center rounded-lg border border-border">
                <Button variant="ghost" size="icon-lg" aria-label="Menos" disabled={busy || item.quantity <= 1} onClick={() => onQuantity(item.quantity - 1)}>
                  <Minus />
                </Button>
                <span className="w-7 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                <Button variant="ghost" size="icon-lg" aria-label="Más" disabled={busy} onClick={() => onQuantity(item.quantity + 1)}>
                  <Plus />
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            <span className={cn("inline-flex items-center gap-1 text-xs font-medium", voided ? "text-destructive" : "text-success")}>
              {voided ? t.sale.voided : <><ChefHat className="size-3.5" /> {t.sale.inKitchen}</>}
            </span>
            {!voided && (
              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onVoid}>
                <Undo2 /> Anular
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between", strong ? "text-lg font-semibold" : "text-sm text-muted-foreground")}>
      <span>{label}</span>
      <span className="tabular-nums">{formatCOP(value)}</span>
    </div>
  );
}

export function OrderPanel({
  order,
  loading,
  busyItemId,
  sending,
  onEditItem,
  onQuantity,
  onRemove,
  onVoid,
  onSend,
  onCharge,
  onPreBill,
}: {
  order: Order | undefined;
  loading: boolean;
  busyItemId: string | null;
  sending: boolean;
  onEditItem: (item: OrderItem) => void;
  onQuantity: (item: OrderItem, q: number) => void;
  onRemove: (item: OrderItem) => void;
  onVoid: (item: OrderItem) => void;
  onSend: () => void;
  onCharge: () => void;
  onPreBill: () => void;
}) {
  if (!order) {
    return (
      <aside className="flex min-h-0 flex-col items-center justify-center gap-3 border-l border-border bg-card p-8 text-center">
        {loading ? (
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        ) : (
          <>
            <ReceiptText className="size-10 text-muted-foreground/50" />
            <p className="max-w-56 text-muted-foreground">{t.sale.emptyOrder}</p>
          </>
        )}
      </aside>
    );
  }

  const items = [...order.items].sort((a, b) => a.sort - b.sort);
  const pendingCount = items.filter((i) => i.status === "pending").reduce((a, i) => a + i.quantity, 0);
  const incomplete = items.some((i) => i.status !== "voided" && i.missing.length > 0);
  const live = items.some((i) => i.status !== "voided");

  return (
    <aside className="flex min-h-0 flex-col border-l border-border bg-card">
      <header className="flex items-baseline justify-between border-b border-dashed border-border px-4 py-3">
        <div>
          <p className="text-lg font-semibold tabular-nums">#{order.displayNumber}</p>
          {order.referenceLabel && <p className="text-sm text-muted-foreground">{order.referenceLabel}</p>}
        </div>
        <p className="text-sm text-muted-foreground tabular-nums">{duracionCorta(minutosDesde(order.createdAt))}</p>
      </header>

      <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
        {items.map((item) => (
          <Line
            key={item.id}
            item={item}
            busy={busyItemId === item.id}
            onEdit={() => onEditItem(item)}
            onQuantity={(q) => onQuantity(item, q)}
            onRemove={() => onRemove(item)}
            onVoid={() => onVoid(item)}
          />
        ))}
      </ul>

      <footer className="space-y-3 border-t border-dashed border-border bg-muted/30 p-4">
        <div className="space-y-1">
          <Row label={t.sale.subtotal} value={order.subtotal} />
          {order.discountTotal > 0 && <Row label={t.sale.discounts} value={-order.discountTotal} />}
          <Row label={t.sale.total} value={order.total} strong />
          {order.paid > 0 && (
            <>
              <Row label={t.sale.paid} value={order.paid} />
              <Row label={t.sale.balance} value={order.balance} strong />
            </>
          )}
        </div>

        {incomplete && (
          <p className="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
            <AlertTriangle className="size-4 shrink-0" /> Completa los productos marcados para enviar o cobrar.
          </p>
        )}

        <div className="grid grid-cols-[auto_1fr] gap-2">
          <Button variant="outline" className="h-12" onClick={onPreBill} disabled={!live}>
            {t.sale.preBill}
          </Button>
          <Button variant="secondary" className="h-12 text-base" disabled={pendingCount === 0 || incomplete || sending} onClick={onSend}>
            {sending ? <Loader2 className="animate-spin" /> : <ChefHat />}
            {t.sale.send}
            {pendingCount > 0 && <span className="rounded-full bg-foreground/10 px-2 text-xs tabular-nums">{pendingCount}</span>}
          </Button>
        </div>
        <Button className="h-14 w-full text-lg" disabled={order.balance <= 0 || incomplete} onClick={onCharge}>
          {t.sale.charge} <span className="tabular-nums">{formatCOP(order.balance)}</span>
          <kbd className="ml-2 hidden rounded border border-primary-foreground/30 px-1.5 text-xs font-normal opacity-70 lg:inline">F2</kbd>
        </Button>
      </footer>
    </aside>
  );
}
