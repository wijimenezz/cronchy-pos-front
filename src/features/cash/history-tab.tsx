"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { t } from "@/i18n/es";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { horaCorta } from "@/lib/time";
import { cn } from "@/lib/utils";
import { authHeader, fetchSummary, useShiftHistory, type ShiftSummary } from "./api";
import { fechaJornada } from "./shift-state";
import { SummaryView } from "./summary";

/** Turnos anteriores; ver el resumen de uno pide el código del encargado (BR-CASH-006). */
export function HistoryTab() {
  const history = useShiftHistory();
  const [loading, setLoading] = useState<string | null>(null);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);

  const open = async (shiftId: string) => {
    setLoading(shiftId);
    try {
      const s = await withManagerAuth("Ver el resumen del turno", (auth) => fetchSummary(shiftId, authHeader(auth)));
      if (s) setSummary(s);
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setLoading(null);
    }
  };

  if (summary) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" onClick={() => setSummary(null)}>
          ← {t.cash.tabs.historial}
        </Button>
        <SummaryView summary={summary} />
      </div>
    );
  }

  const shifts = history.data?.data ?? [];
  if (history.isLoading) return <Loader2 className="animate-spin text-muted-foreground" />;
  // La API solo deja ver el historial con sesión de encargado (no acepta el código en este GET).
  if (history.error instanceof ApiError && history.error.status === 403) {
    return <p className="text-muted-foreground">{t.cash.historyManagerOnly}</p>;
  }
  if (history.isError) return <p className="text-destructive">{mensajeDeError(history.error)}</p>;
  if (shifts.length === 0) return <p className="text-muted-foreground">{t.cash.historyEmpty}</p>;
  return (
    <ul className="max-w-2xl divide-y divide-border rounded-xl border border-border bg-card">
      {shifts.map((s) => (
        <li key={s.id} className="flex items-center gap-3 px-4 py-3">
          <span className="flex-1">
            <span className="font-medium capitalize">{fechaJornada(s.businessDate)}</span>
            <span className="block text-sm text-muted-foreground">
              {horaCorta(s.openedAt)}
              {s.closedAt ? ` → ${horaCorta(s.closedAt)}` : ` · ${s.status === "closing" ? "en arqueo" : "abierto"}`}
            </span>
          </span>
          {s.closing && (
            <span className={cn("tabular-nums text-sm", s.closing.difference < 0 && "text-destructive", s.closing.difference > 0 && "text-success")}>
              {s.closing.difference > 0 ? "+" : ""}
              {formatCOP(s.closing.difference)}
            </span>
          )}
          <Button size="sm" variant="outline" disabled={loading === s.id} onClick={() => open(s.id)}>
            {loading === s.id && <Loader2 className="animate-spin" />} {t.cash.viewSummary}
          </Button>
        </li>
      ))}
    </ul>
  );
}
