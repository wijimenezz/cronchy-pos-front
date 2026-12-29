"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { CatalogTab } from "@/features/cash/catalog-tab";
import { CountTab } from "@/features/cash/count-tab";
import { ExpensesTab } from "@/features/cash/expenses-tab";
import { HistoryTab } from "@/features/cash/history-tab";
import { ShiftTab } from "@/features/cash/shift-tab";
import { ManagerAuthDialog } from "@/features/manager-auth/manager-auth";
import { useCanCharge, useCurrentShift, useStore } from "@/features/pos/api";
import { StageGate } from "@/features/pos/guard";
import { useStoreEvents } from "@/features/pos/realtime";
import { WebOrderAlert } from "@/features/web-orders/alert";
import { t } from "@/i18n/es";
import { cn } from "@/lib/utils";

const TABS = ["turno", "gastos", "arqueo", "historial", "catalogo"] as const;
type Tab = (typeof TABS)[number];

function Caja() {
  const params = useSearchParams();
  const router = useRouter();
  const tab: Tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "turno";
  const shift = useCurrentShift();
  const { data: store } = useStore();
  const canCharge = useCanCharge();
  // En Caja también entran los pedidos web: el aviso suena aquí.
  useStoreEvents();

  if (!canCharge) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-muted-foreground">La caja se maneja desde la tablet principal.</p>
        <Button asChild>
          <Link href="/venta">{t.cash.backToSale}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border bg-card px-3">
        <Button asChild variant="outline" className="h-11">
          <Link href="/venta">
            <ArrowLeft /> {t.cash.backToSale}
          </Link>
        </Button>
        <h1 className="text-lg font-semibold">
          {t.cash.title} · {store?.name}
        </h1>
      </header>
      <WebOrderAlert />
      <nav role="tablist" className="flex gap-1 border-b border-border bg-card px-3">
        {TABS.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => router.replace(`/caja?tab=${k}`)}
            className={cn(
              "h-12 border-b-2 px-4 text-sm font-medium",
              tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground",
            )}
          >
            {t.cash.tabs[k]}
          </button>
        ))}
      </nav>
      <main className="flex-1 p-4 md:p-6">
        {tab === "turno" && <ShiftTab shift={shift.data} openingFloat={store?.defaultCashFloat} />}
        {tab === "gastos" && <ExpensesTab shift={shift.data} />}
        {tab === "catalogo" && <CatalogTab />}
        {tab === "arqueo" && <CountTab shift={shift.data} onClosed={() => void shift.refetch()} />}
        {tab === "historial" && <HistoryTab />}
      </main>
      <ManagerAuthDialog />
    </div>
  );
}

export default function CajaPage() {
  return (
    <StageGate stage="sale">
      <Suspense>
        <Caja />
      </Suspense>
    </StageGate>
  );
}
