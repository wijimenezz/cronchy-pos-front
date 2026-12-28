"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Numpad } from "@/components/pos/numpad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DISCOUNT_PERCENTS, type DiscountChoice } from "./order-model";

const REASONS = ["Cortesía por demora", "Cliente frecuente", "Error de cocina", "Otro"] as const;

/**
 * Descuento manual (BR-PROMO): % (10–50, o «Cortesía 100 %») o un monto fijo, con motivo.
 * Lo autoriza el encargado al confirmar; uno vivo por cuenta.
 */
export function DiscountDialog({
  open,
  total,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  /** Lo que se puede descontar (para no pasarse). */
  total: number;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (choice: DiscountChoice, reason: string) => void;
}) {
  const [choice, setChoice] = useState<DiscountChoice | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<string>("");
  const [other, setOther] = useState("");
  if (!open) return null;

  const fixed = choice?.kind === "fixed";
  const fixedValue = Number(amount || 0);
  const finalReason = reason === "Otro" ? other.trim() : reason;
  const finalChoice: DiscountChoice | null = fixed ? (fixedValue > 0 ? { kind: "fixed", amount: fixedValue } : null) : choice;
  const tooMuch = fixed && fixedValue > total;
  const ready = !!finalChoice && !!finalReason && !tooMuch;

  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Descuento</DialogTitle>
          <DialogDescription>Sobre el total de {formatCOP(total)}. Lo autoriza el encargado.</DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label="Cuánto" className="grid grid-cols-3 gap-2">
          {DISCOUNT_PERCENTS.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={choice?.kind === "percent" && choice.percent === p}
              onClick={() => setChoice({ kind: "percent", percent: p })}
              className={cn(
                "h-12 rounded-lg border text-sm font-semibold",
                choice?.kind === "percent" && choice.percent === p ? "border-primary bg-primary-soft" : "border-border bg-card",
              )}
            >
              {p === 100 ? "Cortesía 100 %" : `${p} %`}
            </button>
          ))}
          <button
            type="button"
            role="radio"
            aria-checked={fixed}
            onClick={() => setChoice({ kind: "fixed", amount: 0 })}
            className={cn("h-12 rounded-lg border text-sm font-semibold", fixed ? "border-primary bg-primary-soft" : "border-border bg-card")}
          >
            Monto fijo
          </button>
        </div>

        {fixed && (
          <div className="space-y-2">
            <p aria-label="Monto del descuento" className={cn("text-center text-3xl font-semibold tabular-nums", tooMuch && "text-destructive")}>
              {formatCOP(fixedValue)}
            </p>
            {tooMuch && <p className="text-center text-sm text-destructive">No puede pasar el total.</p>}
            <Numpad
              extraKey="000"
              onKey={(d) => setAmount((a) => (a + d).replace(/^0+/, "").slice(0, 8))}
              onDelete={() => setAmount((a) => a.slice(0, -1))}
            />
          </div>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">Motivo</p>
          <div className="grid grid-cols-2 gap-2">
            {REASONS.map((r) => (
              <button
                key={r}
                type="button"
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
          {reason === "Otro" && (
            <Input aria-label="Otro motivo" autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder="¿Por qué?" className="h-11" maxLength={200} />
          )}
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Volver
          </Button>
          <Button className="h-11" disabled={!ready || pending} onClick={() => finalChoice && onConfirm(finalChoice, finalReason)}>
            {pending && <Loader2 className="animate-spin" />} Aplicar descuento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const COUPON_REASONS: Record<string, string> = {
  not_found: "Ese cupón no existe.",
  expired: "Ese cupón ya venció.",
  inactive: "Ese cupón está desactivado.",
  store_not_allowed: "Ese cupón no vale en esta sede.",
  no_eligible_items: "Ese cupón no aplica a nada de esta cuenta.",
  below_minimum: "La cuenta no llega al mínimo de compra del cupón.",
  free_product_unavailable: "El producto que regala el cupón no está disponible.",
};

/** El mensaje de un cupón rechazado, según el `reason` del problem (`COUPON_INVALID`). */
export function couponError(e: unknown): string {
  if (e instanceof ApiError && e.code === "COUPON_INVALID") {
    const r = typeof e.problem.reason === "string" ? e.problem.reason : "";
    return COUPON_REASONS[r] ?? "Ese cupón no sirve.";
  }
  return mensajeDeError(e);
}

/** Cupón: se escribe el código (sin código del encargado). Solo mostrador y mesa. */
export function CouponDialog({
  open,
  pending,
  error,
  onClose,
  onConfirm,
}: {
  open: boolean;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (code: string) => void;
}) {
  const [code, setCode] = useState("");
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Cupón</DialogTitle>
          <DialogDescription>Escribe el código que trae el cliente.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) onConfirm(code);
          }}
          className="space-y-3"
        >
          <Input
            aria-label="Código del cupón"
            autoFocus
            autoCapitalize="characters"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Ej.: CHURRO10"
            className="h-12 text-center text-lg font-semibold tracking-widest uppercase"
            maxLength={40}
          />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Volver
            </Button>
            <Button type="submit" className="h-11" disabled={!code.trim() || pending}>
              {pending && <Loader2 className="animate-spin" />} Aplicar cupón
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
