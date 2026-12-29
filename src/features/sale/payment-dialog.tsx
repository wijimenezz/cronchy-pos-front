"use client";

import { useQuery } from "@tanstack/react-query";
import { Banknote, CreditCard, Loader2, Minus, Plus, Printer, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";
import { Numpad } from "@/components/pos/numpad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchReceipt, useCloseOrder, useMethodLabel, usePay, usePaymentMethods, type PayVars } from "@/features/pos/api";
import { printReceipt } from "@/features/printing/print-actions";
import { t } from "@/i18n/es";
import type { Order, PaymentMethod, PaymentResult, PosChannel } from "@/lib/api/types";
import { mensajeDeError } from "@/lib/errors/api-error";
import { newId } from "@/lib/mutations/command";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DoneBadge } from "./dialogs";
import { orderNo } from "@/lib/order-number";

const ICON: Record<string, typeof Banknote> = { cash: Banknote, transfer: Smartphone, aggregator: CreditCard };

/** Billetes para "recibido": los siguientes billetes redondos por encima del monto. */
function quickCash(amount: number): number[] {
  const bills = [2000, 5000, 10000, 20000, 50000, 100000];
  const out = new Set<number>();
  for (const b of bills) {
    const up = Math.ceil(amount / b) * b;
    if (up > amount) out.add(up);
  }
  return [...out].sort((a, b) => a - b).slice(0, 3);
}

/** Sugerencia de propina: 10 % redondeado a la centena. Es solo un botón; la propina la decide el cliente. */
export const suggestedTip = (amount: number) => Math.round((amount * 0.1) / 100) * 100;

type Mode = "amount" | "items";
type Field = "amount" | "received" | "tip";

/** Las líneas que aún se pueden pagar por ítems. */
export const payableLines = (order: Pick<Order, "items">) =>
  order.items.filter((i) => i.status !== "voided" && i.pendingQuantity > 0);

/**
 * Arma lo que se manda al cobrar. Por ítems no lleva monto (lo calcula el servidor); la propina
 * solo existe en mesa; Rappi no lleva recibido ni propina (BR-ORDER-016).
 */
export function buildPayment(input: {
  order: Pick<Order, "id" | "balance">;
  channel: PosChannel;
  method: Pick<PaymentMethod, "id" | "kind">;
  paymentId: string;
  mode: Mode;
  amount: number;
  picked: Record<string, number>;
  received: number;
  tip: number;
}): PayVars {
  const { order, channel, method, mode } = input;
  const items =
    mode === "items"
      ? Object.entries(input.picked)
          .filter(([, q]) => q > 0)
          .map(([orderItemId, quantity]) => ({ orderItemId, quantity }))
      : undefined;
  const isCash = method.kind === "cash";
  return {
    orderId: order.id,
    paymentId: input.paymentId,
    storePaymentMethodId: method.id,
    amount: mode === "amount" ? input.amount : undefined,
    items,
    receivedAmount: isCash && input.received > 0 ? input.received : undefined,
    tipAmount: channel === "table" && input.tip > 0 ? input.tip : undefined,
  };
}

/**
 * Cobrar. El POS manda método y **qué** se paga (un monto o unas líneas), lo recibido y la
 * propina; el servidor responde el cambio y el saldo. Aquí no se resta ni se suma nada.
 */
export function PaymentDialog({
  order,
  open,
  onClose,
  onClosed,
  closeWith,
  finishLabel,
}: {
  order: Order | undefined;
  open: boolean;
  onClose: () => void;
  /** La cuenta quedó cerrada: el POS vuelve a una cuenta nueva. */
  onClosed: (order: Order) => void;
  /** Cómo se termina una vez pagada (p. ej. «Entregar» un pedido para recoger); por defecto, cerrar la cuenta. */
  closeWith?: (orderId: string) => Promise<Order>;
  finishLabel?: string;
}) {
  const channel = (order?.channel ?? "counter") as PosChannel;
  const { data: methods } = usePaymentMethods(channel);
  const methodLabel = useMethodLabel();
  const pay = usePay();
  const closeOrder = useCloseOrder();
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<unknown>(null);
  const close = {
    isPending: closeOrder.isPending || finishing,
    isError: closeOrder.isError || !!finishError,
    error: finishError ?? closeOrder.error,
    mutate: (id: string, o: { onSuccess: (order: Order) => void }) => {
      if (!closeWith) return closeOrder.mutate(id, o);
      setFinishing(true);
      setFinishError(null);
      closeWith(id)
        .then(o.onSuccess)
        .catch(setFinishError)
        .finally(() => setFinishing(false));
    },
  };
  // El padre lo monta con `key` en cada apertura: todo arranca limpio, con un id de pago nuevo
  // (el mismo id viaja en los reintentos de ESTE cobro).
  const [chosen, setMethod] = useState<PaymentMethod | null>(null);
  const method = chosen ?? methods?.[0] ?? null;
  const [mode, setMode] = useState<Mode>("amount");
  const [amount, setAmount] = useState(order?.balance ?? 0);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [received, setReceived] = useState("");
  const [tip, setTip] = useState(0);
  const [editing, setEditing] = useState<Field>("received");
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [paymentId] = useState(newId);

  // El recibo se carga apenas queda pagado, para imprimirlo en el toque.
  const paidOff = result?.order.balance === 0;
  const receipt = useQuery({
    queryKey: ["receipt", order?.id, result?.payment.id],
    queryFn: () => fetchReceipt(order!.id),
    enabled: !!result && !!order,
  });

  const isCash = method?.kind === "cash";
  const isRappi = channel === "rappi";
  const allowsTip = channel === "table";
  const receivedNum = Number(received || 0);
  const suggestions = useMemo(() => quickCash(amount), [amount]);
  const units = Object.values(picked).reduce((a, n) => a + n, 0);

  if (!order) return null;
  const lines = payableLines(order);

  const submit = () =>
    method &&
    pay.mutate(
      buildPayment({ order, channel, method, paymentId, mode, amount, picked, received: receivedNum, tip }),
      { onSuccess: setResult },
    );

  const keypad = (d: string) => {
    if (editing === "received") setReceived((r) => (r + d).replace(/^0+/, "").slice(0, 8));
    else if (editing === "tip") setTip((v) => Number(`${v}${d}`.slice(0, 7)));
    else setAmount((a) => Math.min(order.balance, Number(`${a}${d}`.slice(0, 8))));
  };
  const del = () => {
    if (editing === "received") setReceived((r) => r.slice(0, -1));
    else if (editing === "tip") setTip((v) => Math.floor(v / 10));
    else setAmount((a) => Math.floor(a / 10));
  };

  const canSubmit =
    !!method &&
    !pay.isPending &&
    (mode === "amount" ? amount > 0 && !(isCash && received !== "" && receivedNum < amount) : units > 0);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-[min(48rem,calc(100%-2rem))]">
        {!result ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">
                {t.pay.title} · {orderNo(order.displayNumber)}
              </DialogTitle>
              <DialogDescription>
                Saldo de la cuenta <span className="font-medium text-foreground tabular-nums">{formatCOP(order.balance)}</span>
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-[1fr_260px] lg:grid-cols-[1fr_280px]">
              <div className="space-y-5">
                <div className="space-y-2">
                  <p className="text-sm font-medium">{t.pay.method}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {methods?.map((m) => {
                      const Icon = ICON[m.kind] ?? CreditCard;
                      return (
                        <button
                          key={m.id}
                          onClick={() => setMethod(m)}
                          className={cn(
                            "flex h-16 flex-col items-center justify-center gap-1 rounded-lg border text-sm font-medium",
                            method?.id === m.id ? "border-primary bg-primary-soft" : "border-border bg-card",
                          )}
                        >
                          <Icon className="size-5 text-muted-foreground" />
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!isRappi && (
                  <div role="tablist" className="grid grid-cols-2 rounded-lg bg-muted p-1">
                    {(["amount", "items"] as const).map((m) => (
                      <button
                        key={m}
                        role="tab"
                        aria-selected={mode === m}
                        onClick={() => {
                          setMode(m);
                          if (m === "amount") setEditing("received");
                        }}
                        className={cn(
                          "h-10 rounded-md text-sm font-medium",
                          mode === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                        )}
                      >
                        {m === "amount" ? t.pay.byAmount : t.pay.byItems}
                      </button>
                    ))}
                  </div>
                )}

                {mode === "amount" ? (
                  <button
                    onClick={() => setEditing("amount")}
                    className={cn("w-full rounded-lg border p-3 text-left", editing === "amount" ? "border-primary" : "border-border")}
                  >
                    <span className="text-sm text-muted-foreground">{t.pay.amount}</span>
                    <span className="block text-2xl font-semibold tabular-nums">{formatCOP(amount)}</span>
                    {amount < order.balance && (
                      <span className="text-xs text-muted-foreground">Pago parcial · quedará {formatCOP(order.balance - amount)}</span>
                    )}
                  </button>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm text-muted-foreground">{t.pay.itemsHint}</p>
                    {lines.length === 0 ? (
                      <p className="text-sm">{t.pay.nothingPending}</p>
                    ) : (
                      <ul className="divide-y divide-border rounded-lg border border-border">
                        {lines.map((line) => {
                          const q = picked[line.id] ?? 0;
                          const set = (n: number) => setPicked((p) => ({ ...p, [line.id]: n }));
                          return (
                            <li key={line.id} className="flex items-center gap-3 px-3 py-2">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{line.productName}</span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {line.pendingQuantity} por pagar · {formatCOP(line.unitPrice)} c/u
                                </span>
                              </span>
                              <Button variant="outline" size="icon" aria-label={`Menos ${line.productName}`} disabled={q === 0} onClick={() => set(q - 1)}>
                                <Minus />
                              </Button>
                              <span className="w-6 text-center font-semibold tabular-nums">{q}</span>
                              <Button
                                variant="outline"
                                size="icon"
                                aria-label={`Más ${line.productName}`}
                                disabled={q >= line.pendingQuantity}
                                onClick={() => set(q + 1)}
                              >
                                <Plus />
                              </Button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {allowsTip && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">{t.pay.tip}</p>
                    <div className="grid grid-cols-3 gap-2">
                      <Button variant={tip === 0 ? "secondary" : "outline"} className="h-11" onClick={() => setTip(0)}>
                        {t.pay.noTip}
                      </Button>
                      {mode === "amount" && amount > 0 && (
                        <Button
                          variant={tip === suggestedTip(amount) ? "secondary" : "outline"}
                          className="h-11 tabular-nums"
                          onClick={() => setTip(suggestedTip(amount))}
                        >
                          {t.pay.tenPercent(formatCOP(suggestedTip(amount)))}
                        </Button>
                      )}
                      <Button
                        variant={editing === "tip" ? "secondary" : "outline"}
                        className="h-11 tabular-nums"
                        onClick={() => setEditing("tip")}
                      >
                        {editing === "tip" || (tip > 0 && tip !== suggestedTip(amount)) ? formatCOP(tip) : t.pay.otherTip}
                      </Button>
                    </div>
                  </div>
                )}

                {isCash && (
                  <div className="space-y-2">
                    <button
                      onClick={() => setEditing("received")}
                      className={cn("w-full rounded-lg border p-3 text-left", editing === "received" ? "border-primary" : "border-border")}
                    >
                      <span className="text-sm text-muted-foreground">{mode === "items" ? t.pay.receivedOptional : t.pay.received}</span>
                      <span className="block text-2xl font-semibold tabular-nums">{received ? formatCOP(receivedNum) : "—"}</span>
                    </button>
                    {mode === "amount" && (
                      <div className="grid grid-cols-4 gap-2">
                        <Button variant="outline" className="h-11" onClick={() => setReceived(String(amount + tip))}>
                          {t.pay.exact}
                        </Button>
                        {suggestions.map((s) => (
                          <Button key={s} variant="outline" className="h-11 tabular-nums" onClick={() => setReceived(String(s))}>
                            {formatCOP(s)}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {pay.isError && <p className="text-sm text-destructive">{mensajeDeError(pay.error)}</p>}
              </div>

              <div className="space-y-3">
                <Numpad onKey={keypad} onDelete={del} extraKey="000" />
                <Button className="h-14 w-full text-base" disabled={!canSubmit} onClick={submit}>
                  {pay.isPending && <Loader2 className="animate-spin" />}
                  {mode === "amount" ? t.pay.confirm(formatCOP(amount)) : t.pay.confirmItems(units)}
                </Button>
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-6 py-4 text-center">
            <DoneBadge>{t.pay.done}</DoneBadge>
            <div>
              <DialogTitle className="text-xl">{t.pay.done}</DialogTitle>
              <DialogDescription>
                {methodLabel(result.payment.methodCode)} · {formatCOP(result.payment.amount)}
                {result.payment.tipAmount ? ` · propina ${formatCOP(result.payment.tipAmount)}` : ""}
              </DialogDescription>
            </div>
            {result.payment.changeAmount != null && result.payment.changeAmount > 0 && (
              <div className="mx-auto w-fit rounded-xl bg-muted px-10 py-4">
                <p className="text-sm text-muted-foreground">{t.pay.change}</p>
                <p className="text-4xl font-semibold tabular-nums">{formatCOP(result.payment.changeAmount)}</p>
              </div>
            )}
            {!paidOff && (
              <p className="text-muted-foreground">
                {t.pay.remaining}: <span className="font-semibold text-foreground tabular-nums">{formatCOP(result.order.balance)}</span>
              </p>
            )}
            {paidOff && !isRappi && <p className="font-medium">{t.pay.askReceipt}</p>}
            {close.isError && <p className="text-sm text-destructive">{mensajeDeError(close.error)}</p>}
            <div className="mx-auto grid max-w-md grid-cols-2 gap-2">
              <Button
                variant="outline"
                className="h-12"
                disabled={!receipt.data}
                onClick={() => printReceipt(receipt.data!, methodLabel)}
              >
                <Printer /> {t.pay.printReceipt}
              </Button>
              {paidOff ? (
                <Button
                  className="h-12"
                  disabled={close.isPending}
                  onClick={() => close.mutate(order.id, { onSuccess: (o) => onClosed(o) })}
                >
                  {close.isPending && <Loader2 className="animate-spin" />}
                  {finishLabel ?? t.pay.finish}
                </Button>
              ) : (
                <Button className="h-12" onClick={onClose}>
                  Volver a la cuenta
                </Button>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
