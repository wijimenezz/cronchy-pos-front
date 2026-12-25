"use client";

import { ChevronUp } from "lucide-react";
import { t } from "@/i18n/es";
import type { Order } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * Teléfono: barra pegada abajo con el resumen de la cuenta. Tocarla abre la cuenta completa.
 * Resaltada mientras haya productos sin enviar a cocina.
 */
export function AccountBar({ order, label, onOpen }: { order: Order | undefined; label: string; onOpen: () => void }) {
  const live = order?.items.filter((i) => i.status !== "voided") ?? [];
  const units = live.reduce((a, i) => a + i.quantity, 0);
  const pending = live.filter((i) => i.status === "pending").reduce((a, i) => a + i.quantity, 0);

  return (
    <div className="shrink-0 border-t border-border bg-card px-3 pt-2 pb-safe">
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "flex h-14 w-full items-center gap-3 rounded-xl px-4 text-left transition-colors",
          pending > 0 ? "bg-primary text-primary-foreground active:bg-primary/90" : "bg-foreground text-background active:bg-foreground/90",
        )}
      >
        <ChevronUp className="size-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">
            {t.sale.viewOrder}
            {units > 0 && ` (${units})`}
          </span>
          <span className="block truncate text-xs opacity-80">
            {pending > 0 ? t.sale.pendingToSend(pending) : label}
          </span>
        </span>
        <span className="text-lg font-semibold tabular-nums">{formatCOP(order?.total ?? 0)}</span>
      </button>
    </div>
  );
}
