"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStore } from "@/features/pos/api";
import { t } from "@/i18n/es";
import { getPrinter } from "@/lib/printing/printer-port";
import { cierre } from "@/lib/printing/cierre";
import { formatCOP } from "@/lib/money";
import { fechaHoraCorta } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { ShiftSummary } from "./api";

function Row({ label, value, strong, sign }: { label: string; value: number; strong?: boolean; sign?: boolean }) {
  const text = sign && value > 0 ? `+${formatCOP(value)}` : formatCOP(value);
  return (
    <div className={cn("flex items-baseline justify-between gap-3 py-1", strong && "font-semibold")}>
      <span className={strong ? "" : "text-muted-foreground"}>{label}</span>
      <span className={cn("tabular-nums", sign && value < 0 && "text-destructive", sign && value > 0 && "text-success")}>{text}</span>
    </div>
  );
}

/** El resumen del turno (solo encargado). Imprimirlo es opcional. */
export function SummaryView({ summary }: { summary: ShiftSummary }) {
  const { data: store } = useStore();
  const { cash, closing } = summary;
  const mv = cash.movements;

  const print = () =>
    getPrinter().print({
      bytes: cierre({
        storeName: store?.name ?? "",
        businessDate: summary.shift.businessDate,
        openedAt: summary.shift.openedAt,
        closedAt: summary.shift.closedAt,
        openingFloat: cash.openingFloat,
        cash,
        methods: summary.methods,
        expectedTotal: summary.expectedTotal,
        rappi: summary.rappi,
        closing,
        lateAdjustmentsTotal: summary.lateAdjustments.total,
      }),
      target: "caja",
      label: `Cierre ${summary.shift.businessDate}`,
    });

  return (
    <section aria-label={t.cash.summaryTitle} className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">{t.cash.summaryTitle}</h2>
          <p className="text-sm text-muted-foreground">
            {summary.shift.businessDate} · {fechaHoraCorta(summary.shift.openedAt)}
            {summary.shift.closedAt && ` → ${fechaHoraCorta(summary.shift.closedAt)}`}
          </p>
        </div>
        <Button variant="outline" onClick={print}>
          <Printer /> {t.cash.print}
        </Button>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-2 font-semibold">{t.cash.cashTitle}</h3>
          <Row label={t.cash.float} value={cash.openingFloat} />
          <Row label="Ventas en efectivo" value={cash.payments} />
          {cash.tips > 0 && <Row label="Propinas" value={cash.tips} />}
          {mv.otherIncome > 0 && <Row label="Otros ingresos" value={mv.otherIncome} />}
          {mv.floatIn > 0 && <Row label="Ajuste de base (entra)" value={mv.floatIn} />}
          {cash.refunds > 0 && <Row label="Devoluciones" value={-cash.refunds} />}
          {mv.expenses > 0 && <Row label="Gastos" value={-mv.expenses} />}
          {mv.withdrawals > 0 && <Row label="Retiros" value={-mv.withdrawals} />}
          {mv.deliveryPayouts > 0 && <Row label="Pagos a domiciliarios" value={-mv.deliveryPayouts} />}
          {mv.floatOut > 0 && <Row label="Ajuste de base (sale)" value={-mv.floatOut} />}
          <Row label={t.cash.expected} value={cash.expected} strong />
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <h3 className="mb-2 font-semibold">{t.cash.transfers}</h3>
          {summary.methods.map((m) => (
            <Row key={m.storePaymentMethodId} label={m.label} value={m.expected} />
          ))}
          <Row label={`${t.cash.total} ${t.cash.expected.toLowerCase()}`} value={summary.expectedTotal} strong />
          {closing && (
            <>
              <Row label={`${t.cash.total} ${t.cash.counted.toLowerCase()}`} value={closing.reportedTotal} strong />
              <Row label={t.cash.difference} value={closing.difference} strong sign />
              {closing.differenceReason && <p className="pt-1 text-sm text-muted-foreground">{closing.differenceReason}</p>}
            </>
          )}
          {summary.rappi.count > 0 && <Row label={`${t.cash.rappi} (${summary.rappi.count})`} value={summary.rappi.amount} />}
        </div>
      </div>

      {summary.lateAdjustments.total > 0 && (
        <div className="rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
          <p className="font-semibold text-warning">
            {t.cash.late}: {formatCOP(summary.lateAdjustments.total)}
          </p>
          <p className="text-muted-foreground">{t.cash.lateHint}</p>
        </div>
      )}
    </section>
  );
}
