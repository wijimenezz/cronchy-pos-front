"use client";

import { useState } from "react";
import { canAuthorizeHere, useMe } from "@/features/account/api";
import { useSessionStore } from "@/lib/auth/session-store";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useExpenseReport, type ExpenseReport } from "./api";
import { monthRange, weekRange } from "./expense-model";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

function TotalCard({ title, report, open, onToggle }: { title: string; report: ExpenseReport | undefined; open: boolean; onToggle: () => void }) {
  const t = report?.totals;
  return (
    <section className="rounded-xl border border-border bg-card">
      <button className="w-full space-y-1 p-4 text-left" aria-expanded={open} aria-label={`Gastos de ${title.toLowerCase()}`} onClick={onToggle}>
        <span className="text-sm text-muted-foreground">{title}</span>
        <span className="block text-2xl font-semibold tabular-nums">{t ? formatCOP(t.amount) : "…"}</span>
        {t && (
          <span className="block text-sm text-muted-foreground tabular-nums">
            Caja {formatCOP(t.cash)} · Externos {formatCOP(t.external)}
          </span>
        )}
      </button>
      {open && report && (
        <ul className="border-t border-border px-4 py-2 text-sm">
          {report.rows.length === 0 && <li className="text-muted-foreground">Sin gastos.</li>}
          {[...report.rows]
            .sort((a, b) => b.amount - a.amount)
            .map((r) => (
              <li key={r.id ?? "none"} className="flex justify-between py-1">
                <span>{r.name ?? "Sin categoría"}</span>
                <span className="tabular-nums">{formatCOP(r.amount)}</span>
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Los gastos del negocio de la semana (lunes a domingo) y del mes: los de caja y los externos
 * (que no salen del cajón, pero son gasto). Solo para el encargado o el admin: la API no deja al cajero.
 */
export function ExpenseTotals() {
  const me = useMe();
  const store = useSessionStore((s) => s.device?.storeId);
  const allowed = canAuthorizeHere(me.data, store);
  const day = today();
  const week = useExpenseReport(weekRange(day), "category", allowed);
  const month = useExpenseReport(monthRange(day), "category", allowed);
  const [open, setOpen] = useState<"week" | "month" | null>(null);

  if (!allowed) return null;
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2")}>
      <TotalCard title="Esta semana" report={week.data} open={open === "week"} onToggle={() => setOpen(open === "week" ? null : "week")} />
      <TotalCard title="Este mes" report={month.data} open={open === "month"} onToggle={() => setOpen(open === "month" ? null : "month")} />
    </div>
  );
}
