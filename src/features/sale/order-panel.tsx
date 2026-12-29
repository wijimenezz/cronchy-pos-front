"use client";

import { AlertTriangle, Bike, CheckCircle2, ChefHat, Gift, MoreHorizontal, Percent, Ticket, XCircle, LayoutGrid, Loader2, Minus, Plus, ReceiptText, ShoppingBag, Trash2, Undo2, UtensilsCrossed } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ServiceMode } from "@/features/pos/ui-store";
import { t } from "@/i18n/es";
import type { Order, OrderItem, PosChannel } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { duracionCorta, minutosDesde } from "@/lib/time";
import { cn } from "@/lib/utils";
import { groupByService } from "./service";
import { orderNo } from "@/lib/order-number";
import { discountLabel, isGift, moreActions } from "./order-model";

function modifiersSummary(item: OrderItem): { included: string; extras: string[] } {
  const groups = new Map<string, string[]>();
  const extras: string[] = [];
  for (const m of item.modifiers) {
    // La API dice `additional` en la línea (la ficha dice `extra`).
    if (m.mode === "additional" || m.mode === "extra") {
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
  gift = false,
  busy,
  onEdit,
  onQuantity,
  onRemove,
  onVoid,
  onToggleTakeaway,
}: {
  item: OrderItem;
  /** La línea regalada por un cupón. */
  gift?: boolean;
  busy: boolean;
  onEdit: () => void;
  onQuantity: (q: number) => void;
  onRemove: () => void;
  onVoid: () => void;
  onToggleTakeaway: () => void;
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
          <span className={cn("block font-medium leading-snug", voided && "line-through")}>
            {item.productName}
            {gift && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 align-middle text-[11px] font-semibold text-success">
                <Gift className="size-3" /> Regalo
              </span>
            )}
          </span>
          {included && <span className="block text-sm text-muted-foreground">{included}</span>}
          {extras.map((e) => (
            <span key={e} className="block text-sm text-muted-foreground">
              {e}
            </span>
          ))}
          {item.notes && <span className="block text-sm italic text-muted-foreground">“{item.notes}”</span>}
          {item.missing.length > 0 && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">
              <AlertTriangle className="size-3" /> {t.sale.missing(item.missing.join(", "))}
            </span>
          )}
        </button>
        <span className="flex flex-col items-end gap-1">
          <span className={cn("text-sm font-medium tabular-nums", voided && "line-through")}>{formatCOP(item.lineTotal)}</span>
          <PaidBadge item={item} />
        </span>
      </div>

      <div className="mt-2 flex items-center justify-between pl-9">
        {pending ? (
          <>
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs"
              disabled={busy}
              onClick={onToggleTakeaway}
              aria-label={item.isTakeaway ? t.sale.toHere : t.sale.toTakeaway}
              title={item.isTakeaway ? t.sale.toHere : t.sale.toTakeaway}
            >
              {item.isTakeaway ? <UtensilsCrossed /> : <ShoppingBag />}
              {item.isTakeaway ? t.sale.here : t.sale.takeaway}
            </Button>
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

/**
 * Lo ya pagado por ítems (`paidQuantity` lo da la API): «Pagado» o «1 de 2 pagado».
 * Un cobro por monto no marca líneas, así que ahí no aparece nada.
 */
export function paidLabel(item: Pick<OrderItem, "status" | "paidQuantity" | "pendingQuantity" | "quantity">): string | null {
  if (item.status === "voided" || item.paidQuantity <= 0) return null;
  return item.pendingQuantity === 0 ? t.sale.paidLine : t.sale.paidPartial(item.paidQuantity, item.quantity);
}

function PaidBadge({ item }: { item: OrderItem }) {
  const label = paidLabel(item);
  if (!label) return null;
  const full = item.pendingQuantity === 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
        full ? "bg-success-soft text-success" : "bg-info-soft text-info",
      )}
    >
      <CheckCircle2 className="size-3" /> {label}
    </span>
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

/** Nombre o seña: se guarda al salir del campo o con Enter. Remontar con `key` reinicia el valor. */
function NameField({ initial, disabled, onCommit }: { initial: string; disabled: boolean; onCommit: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  const commit = () => {
    if (value.trim() !== initial.trim()) onCommit(value.trim());
  };
  return (
    <Input
      aria-label={t.sale.nameLabel}
      placeholder={t.sale.namePlaceholder}
      value={value}
      maxLength={60}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="h-11"
    />
  );
}

/** Código del pedido en Rappi: se guarda al salir del campo (como el nombre). */
function RappiCodeField({ initial, disabled, onCommit }: { initial: string; disabled: boolean; onCommit: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  const commit = () => {
    if (value.trim() !== initial) onCommit(value.trim());
  };
  return (
    <Input
      value={value}
      maxLength={40}
      disabled={disabled}
      placeholder={t.channel.rappiCode}
      aria-label={t.channel.rappiCode}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      className="h-11"
    />
  );
}

function ModeSwitch({ mode, onMode }: { mode: ServiceMode; onMode: (m: ServiceMode) => void }) {
  const options: { value: ServiceMode; label: string; icon: React.ReactNode }[] = [
    { value: "here", label: t.sale.here, icon: <UtensilsCrossed className="size-4" /> },
    { value: "takeaway", label: t.sale.takeaway, icon: <ShoppingBag className="size-4" /> },
  ];
  return (
    <div role="radiogroup" aria-label={t.sale.modeHint} title={t.sale.modeHint} className="grid grid-cols-2 rounded-lg bg-muted p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={mode === o.value}
          onClick={() => onMode(o.value)}
          className={cn(
            "flex h-10 items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors",
            mode === o.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type OrderHeaderView = {
  /** Canal de la cuenta (o del borrador). */
  channel: PosChannel;
  /** Código del pedido en Rappi. */
  externalRef: string;
  /** Jornada vieja de una cuenta que sigue abierta («de ayer»). */
  staleFrom: string | null;
  /** `#T1-014`, o null en una cuenta que aún no existe. */
  displayNumber: string | null;
  createdAt: string | null;
  tableName: string | null;
  referenceLabel: string;
  /** Para reiniciar el campo del nombre al cambiar de cuenta. */
  key: string;
};

export function OrderPanel({
  order,
  header,
  mode,
  loading,
  busyItemId,
  sending,
  savingHeader,
  onMode,
  onPickTable,
  onRename,
  onEditItem,
  onQuantity,
  onRemove,
  onVoid,
  onToggleTakeaway,
  onSend,
  onCharge,
  onPreBill,
  onChannel,
  onExternalRef,
  onCancel,
  onDelivery,
  onCloseOrder,
  onDiscount,
  onCoupon,
  onRemoveDiscount,
  onRemoveCoupon,
  canCharge = true,
  correcting = false,
  className,
}: {
  /** Corrigiendo un pedido web antes de aceptarlo: sin enviar, cobrar ni más acciones. */
  correcting?: boolean;
  onDiscount: () => void;
  onCoupon: () => void;
  onRemoveDiscount: (discountId: string) => void;
  onRemoveCoupon: () => void;
  /** Solo en una cuenta nueva: mostrador o Rappi (la mesa la da el salón). */
  onChannel: (c: "counter" | "rappi") => void;
  onExternalRef: (code: string) => void;
  onCancel: () => void;
  onDelivery: () => void;
  onCloseOrder: () => void;
  order: Order | undefined;
  header: OrderHeaderView;
  /** `false` en el teléfono (modo mesero): sin cobrar. */
  canCharge?: boolean;
  className?: string;
  mode: ServiceMode;
  loading: boolean;
  busyItemId: string | null;
  sending: boolean;
  savingHeader: boolean;
  onMode: (m: ServiceMode) => void;
  onPickTable: () => void;
  onRename: (label: string) => void;
  onEditItem: (item: OrderItem) => void;
  onQuantity: (item: OrderItem, q: number) => void;
  onRemove: (item: OrderItem) => void;
  onVoid: (item: OrderItem) => void;
  onToggleTakeaway: (item: OrderItem) => void;
  onSend: () => void;
  onCharge: () => void;
  onPreBill: () => void;
}) {
  const items = order?.items ?? [];
  const groups = groupByService(items);
  const pendingCount = items.filter((i) => i.status === "pending").reduce((a, i) => a + i.quantity, 0);
  const incomplete = items.some((i) => i.status !== "voided" && i.missing.length > 0);
  const live = items.some((i) => i.status !== "voided");
  const isRappi = header.channel === "rappi";
  // «⋯ Más»: descuento (solo la caja principal), cupón (mostrador y mesa) y cancelar.
  const [moreOpen, setMoreOpen] = useState(false);
  const more = order ? moreActions(order, canCharge) : null;
  const readyToClose = !!order && live && order.balance <= 0 && pendingCount === 0 && !incomplete;

  return (
    <aside className={cn("flex min-h-0 flex-col bg-card md:border-l md:border-border", className)}>
      <header className="space-y-3 border-b border-dashed border-border px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-lg font-semibold tabular-nums">{header.displayNumber ? `${orderNo(header.displayNumber)}` : t.sale.newAccount}</p>
          <div className="flex items-center gap-2">
            {header.staleFrom && (
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-medium text-warning">{t.account.stale}</span>
            )}
            {isRappi && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{t.channel.rappi}</span>}
            {savingHeader && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
            {header.createdAt && (
              <span className="text-sm text-muted-foreground tabular-nums">{duracionCorta(minutosDesde(header.createdAt))}</span>
            )}
          </div>
        </div>
        {!order && header.channel !== "table" && (
          <div role="radiogroup" aria-label="Canal" className="grid grid-cols-2 rounded-lg bg-muted p-1">
            {(["counter", "rappi"] as const).map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={header.channel === c}
                onClick={() => onChannel(c)}
                className={cn(
                  "h-9 rounded-md text-sm font-medium",
                  header.channel === c ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                )}
              >
                {t.channel[c]}
              </button>
            ))}
          </div>
        )}
        {isRappi ? (
          <div className="space-y-1">
            <RappiCodeField key={header.key} initial={header.externalRef} disabled={savingHeader} onCommit={onExternalRef} />
            <p className="text-xs text-muted-foreground">{t.channel.rappiHint}</p>
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-[auto_1fr]">
          <Button
            variant={header.tableName ? "secondary" : "outline"}
            className="h-11 justify-start gap-2 min-[400px]:max-w-40"
            onClick={onPickTable}
            disabled={savingHeader}
          >
            <LayoutGrid />
            <span className="truncate">{header.tableName ?? t.sale.chooseTable}</span>
          </Button>
          <NameField key={`${header.key}:${header.referenceLabel}`} initial={header.referenceLabel} disabled={savingHeader} onCommit={onRename} />
        </div>
        )}
        {!isRappi && <ModeSwitch mode={mode} onMode={onMode} />}
        {header.channel === "counter" && (
          <Button variant="outline" className="h-10 w-full" onClick={onDelivery} disabled={savingHeader}>
            <Bike /> {t.account.delivery}
          </Button>
        )}
      </header>

      {!order ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          {loading ? (
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          ) : (
            <>
              <ReceiptText className="size-10 text-muted-foreground/50" />
              <p className="max-w-56 text-muted-foreground">{t.sale.emptyOrder}</p>
            </>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {groups.map((g) => (
            <section key={g.label ?? "all"}>
              {g.label && (
                <h3
                  className={cn(
                    "sticky top-0 z-10 flex items-center gap-2 border-b border-border px-4 py-1.5 text-xs font-semibold tracking-wide",
                    g.label === "PARA LLEVAR" ? "bg-info-soft text-info" : "bg-muted text-muted-foreground",
                  )}
                >
                  {g.label === "PARA LLEVAR" ? <ShoppingBag className="size-3.5" /> : <UtensilsCrossed className="size-3.5" />}
                  {g.label}
                </h3>
              )}
              <ul className="divide-y divide-border">
                {g.items.map((item) => (
                  <Line
                    key={item.id}
                    item={item}
                    gift={isGift(order, item)}
                    busy={busyItemId === item.id}
                    onEdit={() => onEditItem(item)}
                    onQuantity={(q) => onQuantity(item, q)}
                    onRemove={() => onRemove(item)}
                    onVoid={() => onVoid(item)}
                    onToggleTakeaway={() => onToggleTakeaway(item)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {order && (
        <footer className="space-y-3 border-t border-dashed border-border bg-muted/30 p-3 pb-safe md:p-4">
          <div className="space-y-1">
            <Row label={t.sale.subtotal} value={order.subtotal} />
            {order.discounts.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2 text-sm text-success">
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate">{discountLabel(d)}</span>
                  {d.reason && <span className="truncate text-xs text-muted-foreground">· {d.reason}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <span className="tabular-nums">{formatCOP(-d.amount)}</span>
                  {(d.type === "coupon" || canCharge) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs text-muted-foreground"
                      aria-label={`Quitar ${discountLabel(d)}`}
                      onClick={() => (d.type === "coupon" ? onRemoveCoupon() : onRemoveDiscount(d.id))}
                    >
                      Quitar
                    </Button>
                  )}
                </span>
              </div>
            ))}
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

          {correcting && (
            <p className="rounded-md bg-info-soft px-3 py-2 text-sm text-info">Corrigiendo un pedido web: se envía a cocina al aceptarlo.</p>
          )}
          {!correcting && (
          <>
          <div className={cn("grid gap-2", isRappi ? "grid-cols-1" : "grid-cols-[auto_1fr]")}>
            <Button variant="outline" className="h-12" onClick={onPreBill} disabled={!live}>
              {t.sale.preBill}
            </Button>
            {/* Rappi no pasa por cocina (ORDER_CHANNEL_NO_KITCHEN): sus ítems se consumen al cerrar. */}
            {!isRappi && (
              <Button variant={canCharge ? "secondary" : "default"} className="h-12 text-base" disabled={pendingCount === 0 || incomplete || sending} onClick={onSend}>
                {sending ? <Loader2 className="animate-spin" /> : <ChefHat />}
                {t.sale.send}
                {pendingCount > 0 && <span className="rounded-full bg-foreground/10 px-2 text-xs tabular-nums">{pendingCount}</span>}
              </Button>
            )}
          </div>
          {canCharge &&
            (readyToClose ? (
              <Button className="h-14 w-full text-lg" onClick={onCloseOrder}>
                {t.account.close}
              </Button>
            ) : (
              <Button className="h-14 w-full text-lg" disabled={order.balance <= 0 || incomplete} onClick={onCharge}>
                {t.sale.charge} <span className="tabular-nums">{formatCOP(order.balance)}</span>
                <kbd className="ml-2 hidden rounded border border-primary-foreground/30 px-1.5 text-xs font-normal opacity-70 lg:inline">F2</kbd>
              </Button>
            ))}
          {more && (
            <div>
              <Button variant="ghost" className="h-10 w-full text-muted-foreground" aria-label="Más opciones de la cuenta" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                <MoreHorizontal /> Más
              </Button>
              {moreOpen && (
                <div className="grid grid-cols-1 gap-2 pt-1 min-[400px]:grid-cols-3">
                  {more.discount && (
                    <Button variant="outline" className="h-11" onClick={() => (setMoreOpen(false), onDiscount())}>
                      <Percent /> Descuento
                    </Button>
                  )}
                  {more.coupon && (
                    <Button variant="outline" className="h-11" onClick={() => (setMoreOpen(false), onCoupon())}>
                      <Ticket /> Cupón
                    </Button>
                  )}
                  <Button variant="outline" className="h-11 text-destructive" onClick={() => (setMoreOpen(false), onCancel())}>
                    <XCircle /> {t.account.cancel}
                  </Button>
                </div>
              )}
            </div>
          )}
          </>
          )}
        </footer>
      )}
    </aside>
  );
}
