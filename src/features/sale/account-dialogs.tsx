"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n/es";
import type { MenuProduct } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { orderNo } from "@/lib/order-number";
import { PreparedQuestion } from "./dialogs";

export type CancelChoice = { reason: string; notPrepared?: boolean; leftStore?: boolean };

/**
 * Cancelar la cuenta (BR-ORDER-008). Sin nada enviado ni pagos: solo el motivo. Con algo enviado
 * o con pagos: lo autoriza el encargado; si la comanda no se empezó, se pregunta si cocina ya lo
 * preparó; con pagos, avisa que quedan en devoluciones pendientes. En Rappi: ¿ya salió de la tienda?
 */
export function CancelOrderDialog({
  open,
  displayNumber,
  pending,
  error,
  needsCode = false,
  paid = 0,
  canReturn = false,
  isRappi = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  displayNumber: string;
  pending: boolean;
  error: string | null;
  needsCode?: boolean;
  /** Lo cobrado: queda en devoluciones pendientes. */
  paid?: number;
  /** Hay ítems enviados cuya comanda no se empezó. */
  canReturn?: boolean;
  isRappi?: boolean;
  onClose: () => void;
  onConfirm: (choice: CancelChoice) => void;
}) {
  const [reason, setReason] = useState("");
  const [notPrepared, setNotPrepared] = useState<boolean | null>(null);
  const [leftStore, setLeftStore] = useState<boolean | null>(null);
  if (!open) return null;
  const ready = !!reason && (!canReturn || notPrepared !== null) && (!isRappi || leftStore !== null);
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {t.account.cancelTitle} {orderNo(displayNumber)}
          </DialogTitle>
          <DialogDescription>{needsCode ? "Lo autoriza el encargado con su código." : t.account.cancelHint}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {t.account.cancelReasons.map((r) => (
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
        {canReturn && <PreparedQuestion value={notPrepared} onChange={setNotPrepared} />}
        {isRappi && (
          <div className="space-y-2">
            <p className="text-sm font-medium">¿El pedido ya salió de la tienda?</p>
            <div role="radiogroup" aria-label="¿El pedido ya salió de la tienda?" className="grid grid-cols-2 gap-2">
              {[
                { v: true, label: "Sí, ya salió" },
                { v: false, label: "No, sigue aquí" },
              ].map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={leftStore === o.v}
                  onClick={() => setLeftStore(o.v)}
                  className={cn(
                    "min-h-12 rounded-lg border px-3 py-2 text-left text-sm",
                    leftStore === o.v ? "border-primary bg-primary-soft font-medium" : "border-border bg-card",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        )}
        {paid > 0 && !isRappi && (
          <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
            Tiene {formatCOP(paid)} cobrados: quedarán en devoluciones pendientes.
          </p>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {t.account.keep}
          </Button>
          <Button
            variant="destructive"
            className="h-11"
            disabled={!ready || pending}
            onClick={() =>
              onConfirm({
                reason,
                ...(canReturn && notPrepared ? { notPrepared: true } : {}),
                ...(isRappi && leftStore !== null ? { leftStore } : {}),
              })
            }
          >
            {pending && <Loader2 className="animate-spin" />}
            {t.account.cancelConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** La sección «Tarifa» del producto «Domicilio» (variant: se elige exactamente una). */
export const deliveryFeeSection = (product: MenuProduct | undefined) =>
  product?.sections.find((s) => s.kind === "variant");

/**
 * Cómo paga el cliente un domicilio por WhatsApp:
 * - `transfer`: paga antes; la tarifa va en la cuenta (línea «Domicilio») y la caja le paga al domiciliario;
 * - `cash`: contra entrega; el domiciliario paga el pedido en el local y cobra la tarifa al cliente.
 */
export type DeliveryPay = "transfer" | "cash";

/** El nombre de la cuenta de un domicilio por WhatsApp (BR-DELIVERY-017). */
export const deliveryLabel = (name: string, pay: DeliveryPay = "transfer") =>
  `DOMICILIO – ${name.trim()}${pay === "cash" ? " (efectivo)" : ""}`;

/** El nombre sin el prefijo ni la marca de efectivo, para volver a editarlo. */
export const deliveryName = (label: string) => label.replace(/^DOMICILIO – /, "").replace(/ \(efectivo\)$/, "");

/**
 * Domicilio por WhatsApp: nombre del cliente y tarifa. Lo demás (nombre de la cuenta, todo para
 * llevar, la línea «Domicilio») lo hace la pantalla de venta al confirmar.
 */
export function DeliveryDialog({
  open,
  product,
  initialName,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  /** El producto «Domicilio» de la carta, o undefined si no existe. */
  product: MenuProduct | undefined;
  initialName: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (vars: { name: string; pay: DeliveryPay; optionId: string | null }) => void;
}) {
  const [name, setName] = useState(initialName);
  const [pay, setPay] = useState<DeliveryPay>("transfer");
  const [optionId, setOptionId] = useState<string | null>(null);
  const section = deliveryFeeSection(product);
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t.account.deliveryTitle}</DialogTitle>
          <DialogDescription>{t.account.deliveryHint}</DialogDescription>
        </DialogHeader>
        {pay === "transfer" && (!product || !section) ? (
          <p className="text-sm text-destructive">{t.account.deliveryMissing}</p>
        ) : (
          <div className="space-y-4">
            <label className="block space-y-2">
              <span className="text-sm font-medium">{t.account.deliveryName}</span>
              <Input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} className="h-11" />
            </label>
            <div className="space-y-2">
              <p className="text-sm font-medium">{t.account.deliveryHow}</p>
              <div role="radiogroup" aria-label={t.account.deliveryHow} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    ["transfer", t.account.deliveryTransfer, t.account.deliveryTransferHint],
                    ["cash", t.account.deliveryCash, t.account.deliveryCashHint],
                  ] as const
                ).map(([value, title, hint]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={pay === value}
                    onClick={() => setPay(value)}
                    className={cn(
                      "rounded-lg border p-3 text-left",
                      pay === value ? "border-primary bg-primary-soft" : "border-border bg-card",
                    )}
                  >
                    <span className="block font-medium">{title}</span>
                    <span className="block text-xs text-muted-foreground">{hint}</span>
                  </button>
                ))}
              </div>
            </div>
            {pay === "transfer" && product && section && (
            <div className="space-y-2">
              <p className="text-sm font-medium">{t.account.deliveryFee}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {section.options.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setOptionId(o.id)}
                    disabled={!o.isAvailable}
                    className={cn(
                      "h-14 rounded-lg border text-base font-semibold tabular-nums disabled:opacity-40",
                      optionId === o.id ? "border-primary bg-primary-soft" : "border-border bg-card",
                    )}
                  >
                    {formatCOP(product.price + (o.price ?? 0))}
                  </button>
                ))}
              </div>
            </div>
            )}
          </div>
        )}
        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            {t.account.keep}
          </Button>
          <Button
            className="h-11"
            disabled={!name.trim() || pending || (pay === "transfer" && (!section || !optionId))}
            onClick={() => onConfirm({ name, pay, optionId: pay === "transfer" ? optionId : null })}
          >
            {pending && <Loader2 className="animate-spin" />}
            {t.account.deliveryConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
