"use client";

import { AlertTriangle, ExternalLink, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useInvalidatePayment, useProof, useVerifyPayment } from "./api";

const money = (v: string) => Number(v.replace(/\D/g, "").slice(0, 9) || 0);
const NOT_ARRIVED = ["No ha llegado a la cuenta", "El comprobante no es válido", "El monto no coincide"] as const;

/**
 * El comprobante de una transferencia (reciclado de `VisorComprobante` de cronchy-pedidos).
 * Es solo una pista: el dinero se confirma en la app del banco antes de verificar (BR-PAY-004).
 */
export function ProofViewer({ orderId, payment }: { orderId: string; payment: { id: string; amount: number; methodCode: string } }) {
  const proof = useProof(payment.id);
  const verify = useVerifyPayment();
  const invalidate = useInvalidatePayment();
  const [amount, setAmount] = useState(payment.amount);
  const [reference, setReference] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const p = proof.data;
  const busy = verify.isPending || invalidate.isPending;

  const confirm = () =>
    verify.mutate(
      { orderId, paymentId: payment.id, receivedAmount: amount !== payment.amount ? amount : undefined, reference },
      { onSuccess: () => toast.success("Pago verificado"), onError: (e) => toast.error(mensajeDeError(e)) },
    );
  const reject = () =>
    invalidate.mutate(
      { orderId, paymentId: payment.id, reason },
      { onSuccess: () => toast.success("Comprobante marcado como no válido"), onError: (e) => toast.error(mensajeDeError(e)) },
    );

  return (
    <div className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft/40 p-3" aria-label="Comprobante de transferencia">
      <p className="text-sm font-medium">
        Transferencia por verificar · {formatCOP(payment.amount)} · {payment.methodCode}
      </p>
      {proof.isLoading && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
      {p && !p.url && <p className="text-sm text-muted-foreground">El archivo del comprobante ya no está (se borra a los 60 días).</p>}
      {p?.url &&
        (p.contentType === "application/pdf" ? (
          <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline">
            Abrir comprobante (PDF) <ExternalLink className="size-4" />
          </a>
        ) : (
          <a href={p.url} target="_blank" rel="noreferrer" title="Ver en grande">
            {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada de 5 min, no pasa por el optimizador */}
            <img src={p.url} alt="Comprobante de la transferencia" className="max-h-80 w-full rounded-lg border border-border bg-card object-contain" />
          </a>
        ))}
      {p && p.duplicates.length > 0 && (
        <p className="flex items-start gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" /> Este mismo archivo ya se usó en otro pago. Confírmalo en la app del banco.
        </p>
      )}
      <p className="text-xs text-muted-foreground">Confirma en la app de Nequi o del banco que el dinero llegó antes de verificar.</p>

      {!rejecting ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              Llegó
              <Input
                aria-label="Monto recibido"
                inputMode="numeric"
                value={amount ? amount.toLocaleString("es-CO") : ""}
                onChange={(e) => setAmount(money(e.target.value))}
                className={cn("h-10 w-32 text-right tabular-nums", amount !== payment.amount && "border-warning")}
              />
            </label>
            <Input aria-label="Referencia (opcional)" placeholder="Referencia (opcional)" value={reference} onChange={(e) => setReference(e.target.value)} className="h-10 min-w-36 flex-1" maxLength={80} />
          </div>
          {amount !== payment.amount && amount > 0 && (
            <p className="text-xs text-warning">{amount < payment.amount ? "Llegó menos: lo que falta queda por cobrar." : "Llegó de más: el excedente queda como devolución pendiente."}</p>
          )}
          <div className="flex gap-2">
            <Button className="h-11 flex-1" disabled={!amount || busy} onClick={confirm}>
              {verify.isPending && <Loader2 className="animate-spin" />} Llegó el dinero
            </Button>
            <Button variant="outline" className="h-11" disabled={busy} onClick={() => setRejecting(true)}>
              No llegó
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {NOT_ARRIVED.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={cn("rounded-lg border px-3 py-2 text-sm", reason === r ? "border-primary bg-primary-soft font-medium" : "border-border bg-card")}
              >
                {r}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setRejecting(false)}>
              Volver
            </Button>
            <Button variant="destructive" className="h-11 flex-1" disabled={!reason || busy} onClick={reject}>
              {invalidate.isPending && <Loader2 className="animate-spin" />} Marcar como no válido
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
