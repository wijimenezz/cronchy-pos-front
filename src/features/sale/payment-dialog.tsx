"use client";

import { useQuery } from "@tanstack/react-query";
import { Banknote, CreditCard, Loader2, Printer, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";
import { Numpad } from "@/components/pos/numpad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchReceipt, useCloseOrder, useMethodLabel, usePay, usePaymentMethods } from "@/features/pos/api";
import { printReceipt } from "@/features/printing/print-actions";
import { t } from "@/i18n/es";
import type { Order, PaymentMethod, PaymentResult } from "@/lib/api/types";
import { mensajeDeError } from "@/lib/errors/api-error";
import { newId } from "@/lib/mutations/command";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DoneBadge } from "./dialogs";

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

/**
 * Cobrar. El POS manda método, monto y lo recibido; el servidor responde el cambio y el saldo.
 * Aquí no se resta nada: el cambio que se muestra es el que calculó el backend.
 */
export function PaymentDialog({
  order,
  open,
  onClose,
  onClosed,
}: {
  order: Order | undefined;
  open: boolean;
  onClose: () => void;
  /** La cuenta quedó cerrada: el POS vuelve a una cuenta nueva. */
  onClosed: (order: Order) => void;
}) {
  const { data: methods } = usePaymentMethods();
  const methodLabel = useMethodLabel();
  const pay = usePay();
  const close = useCloseOrder();
  // El padre lo monta con `key` en cada apertura: todo arranca limpio, con un id de pago nuevo
  // (el mismo id viaja en los reintentos de ESTE cobro).
  const [chosen, setMethod] = useState<PaymentMethod | null>(null);
  const method = chosen ?? methods?.[0] ?? null;
  const [amount, setAmount] = useState(order?.balance ?? 0);
  const [received, setReceived] = useState("");
  const [editing, setEditing] = useState<"received" | "amount">("received");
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
  const receivedNum = Number(received || 0);
  const suggestions = useMemo(() => quickCash(amount), [amount]);

  if (!order) return null;

  const submit = () =>
    method &&
    pay.mutate(
      {
        orderId: order.id,
        paymentId,
        storePaymentMethodId: method.id,
        amount,
        receivedAmount: isCash ? Math.max(receivedNum, amount) : undefined,
      },
      { onSuccess: setResult },
    );

  const keypad = (d: string) => {
    if (editing === "received") setReceived((r) => (r + d).replace(/^0+/, "").slice(0, 8));
    else setAmount((a) => Math.min(order.balance, Number(`${a}${d}`.slice(0, 8))));
  };
  const del = () => {
    if (editing === "received") setReceived((r) => r.slice(0, -1));
    else setAmount((a) => Math.floor(a / 10));
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pay.isPending && onClose()}>
      <DialogContent className="sm:max-w-[min(48rem,calc(100%-2rem))]">
        {!result ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl">
                {t.pay.title} · #{order.displayNumber}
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

                {isCash && (
                  <div className="space-y-2">
                    <button
                      onClick={() => setEditing("received")}
                      className={cn("w-full rounded-lg border p-3 text-left", editing === "received" ? "border-primary" : "border-border")}
                    >
                      <span className="text-sm text-muted-foreground">{t.pay.received}</span>
                      <span className="block text-2xl font-semibold tabular-nums">{received ? formatCOP(receivedNum) : "—"}</span>
                    </button>
                    <div className="grid grid-cols-4 gap-2">
                      <Button variant="outline" className="h-11" onClick={() => setReceived(String(amount))}>
                        {t.pay.exact}
                      </Button>
                      {suggestions.map((s) => (
                        <Button key={s} variant="outline" className="h-11 tabular-nums" onClick={() => setReceived(String(s))}>
                          {formatCOP(s)}
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {pay.isError && <p className="text-sm text-destructive">{mensajeDeError(pay.error)}</p>}
              </div>

              <div className="space-y-3">
                <Numpad onKey={keypad} onDelete={del} extraKey="000" />
                <Button
                  className="h-14 w-full text-base"
                  disabled={!method || amount <= 0 || pay.isPending || (isCash && received !== "" && receivedNum < amount)}
                  onClick={submit}
                >
                  {pay.isPending && <Loader2 className="animate-spin" />}
                  {t.pay.confirm(formatCOP(amount))}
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
                  {t.pay.finish}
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
