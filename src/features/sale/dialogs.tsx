"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChefHat, Loader2, Printer } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchReceipt, useMethodLabel } from "@/features/pos/api";
import { printKitchenTicket, printReceipt } from "@/features/printing/print-actions";
import { t } from "@/i18n/es";
import type { KitchenTicket, Order, OrderItem } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { orderNo } from "@/lib/order-number";

/**
 * Tras enviar a cocina: la comanda ya existe en el servidor y aquí se imprime con UN toque.
 * No se imprime sola porque Chrome bloquea en silencio el protocolo sin gesto del usuario.
 */
export function KitchenTicketDialog({
  ticket,
  order,
  onClose,
}: {
  ticket: KitchenTicket | null;
  order: Order | undefined;
  onClose: () => void;
}) {
  const methodLabel = useMethodLabel();
  if (!ticket) return null;
  const isVoid = ticket.type === "void";
  const print = () => {
    printKitchenTicket(ticket, order, methodLabel);
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="items-center text-center">
          <span className="mb-2 flex size-14 items-center justify-center rounded-full bg-success-soft text-success">
            <ChefHat className="size-7" />
          </span>
          <DialogTitle className="text-xl">
            {isVoid ? `Anulación ${orderNo(ticket.displayNumber)}` : t.kitchen.sent(orderNo(ticket.displayNumber))}
          </DialogTitle>
          <DialogDescription>
            {ticket.totalUnits} {ticket.totalUnits === 1 ? "ítem" : "ítems"} · envío {ticket.sequence}
          </DialogDescription>
        </DialogHeader>
        <Button autoFocus className="h-14 text-base" onClick={print}>
          <Printer /> {isVoid ? t.kitchen.printVoid : t.kitchen.print}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t.kitchen.later}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** Precuenta o recibo: se carga ANTES y se imprime en el toque (sin espera de red de por medio). */
export function ReceiptDialog({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const methodLabel = useMethodLabel();
  const { data, isLoading } = useQuery({
    queryKey: ["receipt", orderId],
    queryFn: () => fetchReceipt(orderId!),
    enabled: !!orderId,
    staleTime: 0,
  });
  if (!orderId) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{data?.isPreliminary === false ? "Recibo" : t.sale.preBill}</DialogTitle>
          <DialogDescription>{data ? `Cuenta ${orderNo(data.displayNumber)}` : "Preparando…"}</DialogDescription>
        </DialogHeader>
        <Button
          autoFocus
          className="h-14 text-base"
          disabled={isLoading || !data}
          onClick={() => {
            printReceipt(data!, methodLabel);
            onClose();
          }}
        >
          {isLoading ? <Loader2 className="animate-spin" /> : <Printer />} Imprimir
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/** Anular un producto ya enviado: motivo + cantidad. La autorización la pide `withManagerAuth`. */
/** «¿Cocina ya lo preparó?»: si no, vuelve al inventario; si sí, queda como merma (BR-INV-008). */
export function PreparedQuestion({ value, onChange }: { value: boolean | null; onChange: (notPrepared: boolean) => void }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">¿Cocina ya lo preparó?</p>
      <div role="radiogroup" aria-label="¿Cocina ya lo preparó?" className="grid grid-cols-2 gap-2">
        {[
          { notPrepared: false, label: "Sí, ya lo preparó", hint: "Queda como merma" },
          { notPrepared: true, label: "No se preparó", hint: "Vuelve al inventario" },
        ].map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={value === o.notPrepared}
            onClick={() => onChange(o.notPrepared)}
            className={cn(
              "min-h-12 rounded-lg border px-3 py-2 text-left text-sm",
              value === o.notPrepared ? "border-primary bg-primary-soft font-medium" : "border-border bg-card",
            )}
          >
            {o.label}
            <span className="block text-xs font-normal text-muted-foreground">{o.hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function VoidDialog({
  item,
  pending,
  canReturn = false,
  onClose,
  onConfirm,
}: {
  item: OrderItem | null;
  pending: boolean;
  /** La comanda sigue sin empezar: se pregunta si cocina ya lo preparó. */
  canReturn?: boolean;
  onClose: () => void;
  onConfirm: (vars: { quantity: number; reason: string; notPrepared?: boolean }) => void;
}) {
  // El padre lo monta con `key={item.id}`: el estado arranca limpio por cada ítem.
  const [reason, setReason] = useState<string>("");
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [notPrepared, setNotPrepared] = useState<boolean | null>(null);
  if (!item) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.void.title}</DialogTitle>
          <DialogDescription>
            {item.quantity}× {item.productName} · sale una comanda de anulación para cocina
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <p className="text-sm font-medium">{t.void.reason}</p>
          <div className="grid grid-cols-2 gap-2">
            {t.void.reasons.map((r) => (
              <button
                key={r}
                onClick={() => setReason(r)}
                className={cn(
                  "min-h-12 rounded-lg border px-3 py-2 text-left text-sm",
                  reason === r ? "border-primary bg-primary-soft font-medium" : "border-border bg-card",
                )}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        {item.quantity > 1 && (
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">{t.void.quantity}</p>
            <div className="flex gap-1">
              {Array.from({ length: item.quantity }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  onClick={() => setQuantity(n)}
                  className={cn("size-11 rounded-lg border text-sm font-medium tabular-nums", quantity === n ? "border-primary bg-primary-soft" : "border-border")}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}
        {canReturn && <PreparedQuestion value={notPrepared} onChange={setNotPrepared} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            className="h-11"
            disabled={!reason || pending || (canReturn && notPrepared === null)}
            onClick={() => onConfirm({ quantity, reason, ...(canReturn && notPrepared ? { notPrepared: true } : {}) })}
          >
            {pending && <Loader2 className="animate-spin" />}
            {t.void.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DoneBadge({ children }: { children: React.ReactNode }) {
  return (
    <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-success-soft text-success">
      <CheckCircle2 className="size-8" />
      <span className="sr-only">{children}</span>
    </span>
  );
}
