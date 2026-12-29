"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useRegisterMovement, type MovementBody } from "./api";

export type SimpleKind = "other_income" | "withdrawal" | "float_in" | "float_out";

export const SIMPLE_LABEL: Record<SimpleKind, string> = {
  other_income: "Otro ingreso",
  withdrawal: "Retiro",
  float_in: "Subir la base",
  float_out: "Bajar la base",
};

const QUICK_REASONS: Partial<Record<SimpleKind, string[]>> = {
  withdrawal: ["Consignación", "Propinas a meseros"],
  other_income: ["Venta de cartón", "Sobrante del domiciliario"],
};

/** El cuerpo de un movimiento simple. Otro ingreso no pide código; los demás sí (BR-CASH-005/006). */
export function simpleMovementBody(kind: SimpleKind, amount: number, reason: string): MovementBody {
  const r = reason.trim();
  if (kind === "other_income") return { type: "other_income", amount, reason: r };
  if (kind === "withdrawal") return { type: "withdrawal", amount, reason: r };
  return { type: "float_adjustment", amount, reason: r, direction: kind === "float_in" ? "in" : "out" };
}

/** Monto + motivo (mínimo 3 letras). Al guardar, la API pide el código si hace falta. */
export function SimpleMovementForm({ kind, shiftId, onDone }: { kind: SimpleKind; shiftId: string; onDone: () => void }) {
  const register = useRegisterMovement(shiftId);
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState("");
  const ok = amount > 0 && reason.trim().length >= 3;

  const save = async () => {
    try {
      const r = await withManagerAuth(`${SIMPLE_LABEL[kind]} de ${formatCOP(amount)}`, (auth) =>
        register.mutateAsync({ body: simpleMovementBody(kind, amount, reason), managerAuthorization: auth }),
      );
      if (r) {
        toast.success(`${SIMPLE_LABEL[kind]} registrado`);
        onDone();
      }
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  };

  return (
    <div className="space-y-4">
      <label className="block space-y-2">
        <span className="text-sm font-medium">Monto</span>
        <Input
          aria-label="Monto"
          inputMode="numeric"
          value={amount ? amount.toLocaleString("es-CO") : ""}
          onChange={(e) => setAmount(Number(e.target.value.replace(/\D/g, "").slice(0, 10) || 0))}
          className="h-12 text-right text-xl tabular-nums"
          placeholder="0"
        />
      </label>
      <div className="space-y-2">
        <span className="text-sm font-medium">Motivo</span>
        {QUICK_REASONS[kind] && (
          <div className="flex flex-wrap gap-2">
            {QUICK_REASONS[kind]!.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setReason(q)}
                className={cn("h-9 rounded-full border px-3 text-sm", reason === q ? "border-primary bg-primary-soft" : "border-border")}
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <Input aria-label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Escribe el motivo" className="h-11" />
      </div>
      <Button className="h-12 w-full text-base" disabled={!ok || register.isPending} onClick={save}>
        {register.isPending && <Loader2 className="animate-spin" />} Registrar {SIMPLE_LABEL[kind].toLowerCase()}
      </Button>
    </div>
  );
}
