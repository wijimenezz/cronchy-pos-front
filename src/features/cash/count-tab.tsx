"use client";

import { AlertTriangle, Loader2, Scale } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { POS_CONFIG } from "@/config/pos";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { useAllPaymentMethods } from "@/features/pos/api";
import { t } from "@/i18n/es";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { orderNo } from "@/lib/order-number";
import { cn } from "@/lib/utils";
import {
  authHeader,
  closingHeader,
  countBody,
  fetchSummary,
  looksMisclassified,
  useCancelCount,
  useChangePaymentMethod,
  useClosingToken,
  useCloseShift,
  useRenewClosingToken,
  useShiftPayments,
  useStartCount,
  useSubmitCount,
  validClosingToken,
  type CountResult,
  type ShiftSummary,
  type StartCountResult,
} from "./api";
import type { ShiftLike } from "./shift-state";
import { SummaryView } from "./summary";

const digits = (v: string) => Number(v.replace(/\D/g, "").slice(0, 10) || 0);

/** Un campo de cantidad/monto para el conteo (teclado numérico en la tablet). */
function NumField({ label, value, onChange, money }: { label: string; value: number; onChange: (n: number) => void; money?: boolean }) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="text-sm font-medium">{label}</span>
      <Input
        aria-label={label}
        inputMode="numeric"
        value={value ? (money ? value.toLocaleString("es-CO") : String(value)) : ""}
        placeholder="0"
        onChange={(e) => onChange(digits(e.target.value))}
        className="h-11 w-40 text-right text-lg tabular-nums"
      />
    </label>
  );
}

function ResultTable({ r }: { r: CountResult }) {
  const rows = [
    { label: t.cash.cashTitle, ...r.cash },
    ...r.methods.map((m) => ({ label: m.label, expected: m.expected, reported: m.reported, difference: m.difference })),
  ];
  const diff = (n: number) => (
    <span className={cn("tabular-nums", n < 0 && "text-destructive", n > 0 && "text-success")}>
      {n > 0 ? "+" : ""}
      {formatCOP(n)}
    </span>
  );
  return (
    <table className="w-full text-sm">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-2 text-left font-medium" />
          <th className="py-2 text-right font-medium">{t.cash.expected}</th>
          <th className="py-2 text-right font-medium">{t.cash.counted}</th>
          <th className="py-2 text-right font-medium">{t.cash.difference}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((row) => (
          <tr key={row.label}>
            <td className="py-2">{row.label}</td>
            <td className="py-2 text-right tabular-nums">{formatCOP(row.expected)}</td>
            <td className="py-2 text-right tabular-nums">{formatCOP(row.reported)}</td>
            <td className="py-2 text-right">{diff(row.difference)}</td>
          </tr>
        ))}
        <tr className="font-semibold">
          <td className="py-2">{t.cash.total}</td>
          <td className="py-2 text-right tabular-nums">{formatCOP(r.total.expected)}</td>
          <td className="py-2 text-right tabular-nums">{formatCOP(r.total.reported)}</td>
          <td className="py-2 text-right">{diff(r.total.difference)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Corregir el método de un pago mal clasificado (sin código, con motivo). */
function FixPayments({ shiftId, token }: { shiftId: string; token: string }) {
  const { data: payments } = useShiftPayments(shiftId, token);
  const { data: methods } = useAllPaymentMethods();
  const change = useChangePaymentMethod(shiftId);
  const [editing, setEditing] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const usable = (methods ?? []).filter((m) => m.isEnabled && (m.kind === "cash" || m.kind === "transfer"));
  const label = (id: string) => methods?.find((m) => m.id === id)?.label ?? "";
  const list = (payments ?? []).filter((p) => p.status === "verified" && (p.methodKind === "cash" || p.methodKind === "transfer"));
  if (list.length === 0) return null;

  return (
    <details className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer font-semibold">{t.cash.fixPayment}</summary>
      <ul className="mt-3 divide-y divide-border">
        {list.map((p) => (
          <li key={p.id} className="py-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">
                {label(p.storePaymentMethodId)} · <span className="tabular-nums">{formatCOP(p.amount)}</span>
              </span>
              <Button size="sm" variant="outline" onClick={() => (setEditing(p.id), setTarget(null), setReason(""))}>
                {t.cash.changeTo}…
              </Button>
            </div>
            {editing === p.id && (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap gap-2">
                  {usable
                    .filter((m) => m.id !== p.storePaymentMethodId)
                    .map((m) => (
                      <Button key={m.id} size="sm" variant={target === m.id ? "secondary" : "outline"} onClick={() => setTarget(m.id)}>
                        {m.label}
                      </Button>
                    ))}
                </div>
                <Input aria-label={t.cash.reason} placeholder={t.cash.reasonPlaceholder} value={reason} onChange={(e) => setReason(e.target.value)} />
                {change.isError && <p className="text-sm text-destructive">{mensajeDeError(change.error)}</p>}
                <Button
                  size="sm"
                  disabled={!target || !reason.trim() || change.isPending}
                  onClick={() =>
                    change.mutate(
                      { paymentId: p.id, storePaymentMethodId: target!, reason: reason.trim() },
                      { onSuccess: () => (setEditing(null), toast.success("Método corregido: vuelve a contar para ver el cuadre")) },
                    )
                  }
                >
                  {t.cash.save}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * ARQUEO A CIEGAS (BR-CASH-002/003): se cuenta sin ver lo esperado; después se ve la diferencia,
 * se puede recontar o corregir el método de un pago, y el encargado cierra (con motivo si no
 * cuadra). El token del cierre vive en memoria; si vence se pide otro (nunca `cancel-count`).
 */
export function CountTab({ shift, onClosed }: { shift: ShiftLike | null | undefined; onClosed: () => void }) {
  const start = useStartCount();
  const renew = useRenewClosingToken();
  const submit = useSubmitCount();
  const close = useCloseShift();
  const cancel = useCancelCount();
  const { data: allMethods } = useAllPaymentMethods();
  const transfers = (allMethods ?? []).filter((m) => m.isEnabled && m.kind === "transfer");
  useClosingToken((s) => s.current); // re-render cuando cambia el token

  const [openOrders, setOpenOrders] = useState<{ id: string; displayNumber: string }[] | null>(null);
  const [pendingSync, setPendingSync] = useState<StartCountResult["devicesWithPendingSync"]>([]);
  const [mode, setMode] = useState<"bills" | "total">("bills");
  const [bills, setBills] = useState<Record<string, number>>({});
  const [coins, setCoins] = useState(0);
  const [cashTotal, setCashTotal] = useState(0);
  const [reported, setReported] = useState<Record<string, number>>({});
  const [result, setResult] = useState<CountResult | null>(null);
  const [reason, setReason] = useState("");
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [closed, setClosed] = useState<{ shiftId: string; result: CountResult; reason: string } | null>(null);

  if (summary) return <SummaryView summary={summary} />;
  // Recién cerrada: el resultado que devolvió el cierre. El resumen completo pide el código
  // (el token del arqueo ya no sirve con el turno cerrado).
  if (closed) {
    const openSummary = async () => {
      try {
        const s = await withManagerAuth("Ver el resumen del turno", (auth) => fetchSummary(closed.shiftId, authHeader(auth)));
        if (s) setSummary(s);
      } catch (e) {
        toast.error(mensajeDeError(e));
      }
    };
    return (
      <section aria-label={t.cash.closedTitle} className="max-w-2xl space-y-4">
        <h2 className="text-xl font-semibold">{t.cash.closedTitle}</h2>
        <div className="rounded-xl border border-border bg-card p-4">
          <ResultTable r={closed.result} />
          {closed.reason && <p className="pt-2 text-sm text-muted-foreground">{closed.reason}</p>}
        </div>
        <Button className="h-12 text-base" onClick={openSummary}>
          {t.cash.viewSummary}
        </Button>
      </section>
    );
  }
  if (!shift || shift.status === "closed") {
    return <p className="text-muted-foreground">{t.cash.noShift}</p>;
  }

  const shiftId = shift.id;
  const token = validClosingToken(shiftId);
  // Un token que el servidor rechaza (venció): se olvida y se ofrece «Continuar arqueo».
  const onTokenError = (e: unknown) => {
    if (e instanceof ApiError && (e.code === "AUTHORIZATION_INVALID" || e.code === "AUTHORIZATION_REQUIRED")) useClosingToken.getState().set(null);
  };

  const begin = async (acknowledgeOpenOrders = false) => {
    try {
      const r = await withManagerAuth("Iniciar el arqueo", (auth) =>
        start.mutateAsync({ shiftId, acknowledgeOpenOrders, managerAuthorization: auth }),
      );
      if (r) {
        setOpenOrders(null);
        setPendingSync(r.devicesWithPendingSync);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === "CASH_SHIFT_HAS_OPEN_ORDERS") {
        setOpenOrders(e.extra<{ id: string; displayNumber: string }[]>("openOrders") ?? []);
      } else toast.error(mensajeDeError(e));
    }
  };

  const resume = async () => {
    try {
      await withManagerAuth("Continuar el arqueo", (auth) => renew.mutateAsync({ shiftId, managerAuthorization: auth }));
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  };

  const backToSelling = async () => {
    if (!window.confirm(t.cash.cancelCountConfirm)) return;
    try {
      const done = await withManagerAuth("Cancelar el arqueo y volver a vender", (auth) =>
        cancel.mutateAsync({ shiftId, headers: auth ? authHeader(auth) : token ? closingHeader(token) : {} }),
      );
      if (done) {
        setResult(null);
        toast.success("Se volvió a vender");
      }
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  };

  // 1) Sin arqueo empezado: iniciarlo.
  if (shift.status === "open") {
    return (
      <div className="max-w-xl space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-border bg-card p-4">
          <Scale className="mt-0.5 size-5 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t.cash.startCountHint}</p>
        </div>
        {openOrders && (
          <div className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft p-4">
            <p className="font-semibold text-warning">{t.cash.openOrdersTitle}</p>
            <p className="text-sm">{t.cash.openOrdersBody}</p>
            <p className="text-sm tabular-nums">{openOrders.map((o) => orderNo(o.displayNumber)).join(" · ")}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => begin(true)} disabled={start.isPending}>
                {t.cash.leaveForNext}
              </Button>
              <Button variant="outline" asChild>
                <a href="/venta">{t.cash.goClose}</a>
              </Button>
            </div>
          </div>
        )}
        {!openOrders && (
          <Button className="h-12 text-base" onClick={() => begin(false)} disabled={start.isPending}>
            {start.isPending && <Loader2 className="animate-spin" />} {t.cash.startCount}
          </Button>
        )}
      </div>
    );
  }

  // 2) Arqueo empezado pero sin token (venció o se recargó): pedir uno nuevo.
  if (!token) {
    return (
      <div className="max-w-xl space-y-4">
        <p className="text-muted-foreground">{t.cash.continueHint}</p>
        <div className="flex flex-wrap gap-2">
          <Button className="h-12 text-base" onClick={resume} disabled={renew.isPending}>
            {renew.isPending && <Loader2 className="animate-spin" />} {t.cash.continueCount}
          </Button>
          <Button variant="ghost" className="h-12" onClick={backToSelling}>
            {t.cash.cancelCount}
          </Button>
        </div>
      </div>
    );
  }

  const sendCount = () =>
    submit.mutate(
      {
        shiftId,
        token,
        // La API exige TODOS los métodos de transferencia de la sede: los vacíos van en $0.
        body: countBody({ mode, bills, coins, cashTotal, methods: Object.fromEntries(transfers.map((m) => [m.id, reported[m.id] ?? 0])) }),
      },
      { onSuccess: setResult, onError: onTokenError },
    );

  const finish = () => {
    const tokenNow = token;
    close.mutate(
      { shiftId, token: tokenNow, differenceReason: reason.trim() || undefined },
      {
        onSuccess: (r) => {
          toast.success("Caja cerrada");
          setClosed({ shiftId, result: r as CountResult, reason: reason.trim() });
          onClosed();
        },
        onError: onTokenError,
      },
    );
  };

  const needsReason = !!result && result.total.difference !== 0;

  return (
    <div className="space-y-5">
      {pendingSync.length > 0 && (
        <div className="flex gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
          <AlertTriangle className="size-5 shrink-0 text-warning" />
          <div>
            <p>{t.cash.pendingSync}</p>
            <p className="font-medium">{pendingSync.map((d) => `${d.name}${d.pendingOps ? ` (${d.pendingOps})` : ""}`).join(" · ")}</p>
          </div>
        </div>
      )}

      {!result ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <header className="flex items-center justify-between">
              <h3 className="font-semibold">{t.cash.cashTitle}</h3>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" checked={mode === "total"} onChange={(e) => setMode(e.target.checked ? "total" : "bills")} />
                {t.cash.onlyTotal}
              </label>
            </header>
            {mode === "total" ? (
              <NumField label={t.cash.cashTotal} value={cashTotal} onChange={setCashTotal} money />
            ) : (
              <>
                {POS_CONFIG.bills.map((b) => (
                  <NumField key={b} label={`Billetes de ${formatCOP(b)}`} value={bills[String(b)] ?? 0} onChange={(n) => setBills((s) => ({ ...s, [String(b)]: n }))} />
                ))}
                <NumField label={t.cash.coins} value={coins} onChange={setCoins} money />
              </>
            )}
          </section>
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <h3 className="font-semibold">{t.cash.transfers}</h3>
            {transfers.map((m) => (
              <NumField key={m.id} label={m.label} value={reported[m.id] ?? 0} onChange={(n) => setReported((s) => ({ ...s, [m.id]: n }))} money />
            ))}
          </section>
          <div className="flex flex-wrap gap-2 lg:col-span-2">
            {submit.isError && <p className="w-full text-sm text-destructive">{mensajeDeError(submit.error)}</p>}
            <Button className="h-12 text-base" onClick={sendCount} disabled={submit.isPending}>
              {submit.isPending && <Loader2 className="animate-spin" />} {t.cash.submitCount}
            </Button>
            <Button variant="ghost" className="h-12" onClick={backToSelling}>
              {t.cash.cancelCount}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <ResultTable r={result} />
          </div>
          {looksMisclassified(result) && (
            <p className="flex gap-2 rounded-lg bg-info-soft p-3 text-sm text-info">
              <AlertTriangle className="size-4 shrink-0" /> {t.cash.misclassified}
            </p>
          )}
          <FixPayments shiftId={shiftId} token={token} />
          {needsReason && (
            <label className="block space-y-2">
              <span className="text-sm font-medium">{t.cash.differenceReason}</span>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} className="h-11" />
            </label>
          )}
          {close.isError && <p className="text-sm text-destructive">{mensajeDeError(close.error)}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="h-12" onClick={() => setResult(null)}>
              {t.cash.recount}
            </Button>
            <Button className="h-12 text-base" disabled={close.isPending || (needsReason && reason.trim().length < 3)} onClick={finish}>
              {close.isPending && <Loader2 className="animate-spin" />} {t.cash.close}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
