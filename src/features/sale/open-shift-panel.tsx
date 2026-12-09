"use client";

import { Loader2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useOpenShift, useStore } from "@/features/pos/api";
import { t } from "@/i18n/es";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";

/** Sin turno abierto no se vende (`CASH_SHIFT_NOT_OPEN`). La base la define la sede. */
export function OpenShiftPanel() {
  const { data: store } = useStore();
  const open = useOpenShift();
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-card p-8 shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <Wallet className="size-6" />
        </span>
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold tracking-tight">{t.shift.closedTitle}</h2>
          <p className="text-muted-foreground">{t.shift.closedBody}</p>
        </div>
        <div className="flex items-baseline justify-between rounded-lg bg-muted/60 px-4 py-3">
          <span className="text-sm text-muted-foreground">{t.shift.base}</span>
          <span className="text-2xl font-semibold tabular-nums">{store ? formatCOP(store.defaultCashFloat) : "—"}</span>
        </div>
        {open.isError && <p className="text-sm text-destructive">{mensajeDeError(open.error)}</p>}
        <Button className="h-14 w-full text-base" disabled={open.isPending} onClick={() => open.mutate()}>
          {open.isPending && <Loader2 className="animate-spin" />}
          {t.shift.open}
        </Button>
      </div>
    </div>
  );
}
