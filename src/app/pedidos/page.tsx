"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { ManagerAuthDialog } from "@/features/manager-auth/manager-auth";
import { useCanCharge } from "@/features/pos/api";
import { StageGate } from "@/features/pos/guard";
import { useStoreEvents } from "@/features/pos/realtime";
import { markSeen, WebOrderAlert } from "@/features/web-orders/alert";
import { useWebBoard } from "@/features/web-orders/api";
import { Board } from "@/features/web-orders/board";
import { OnlineControls } from "@/features/web-orders/online-controls";
import { OrderDetail } from "@/features/web-orders/order-detail";

/**
 * PEDIDOS WEB: el tablero del día (domicilio y recoger), reciclado del panel de cronchy-pedidos,
 * que se apaga cuando la web migre a la API (ADR-022). Solo la caja principal.
 */
function Pedidos() {
  const canCharge = useCanCharge();
  const board = useWebBoard(canCharge);
  const params = useSearchParams();
  const router = useRouter();
  const openId = params.get("pedido");
  useStoreEvents();

  // Abrir un pedido lo marca como visto: deja de sonar.
  useEffect(() => {
    if (openId) markSeen(openId);
  }, [openId]);

  const open = (id: string | null) => router.replace(id ? `/pedidos?pedido=${id}` : "/pedidos");

  if (!canCharge) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-muted-foreground">Los pedidos web se atienden desde la tablet principal.</p>
        <Button asChild>
          <Link href="/venta">Volver a vender</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 border-b border-border bg-card px-3 py-2">
        <Button asChild variant="outline" className="h-11">
          <Link href="/venta">
            <ArrowLeft /> Volver a vender
          </Link>
        </Button>
        <h1 className="text-lg font-semibold">Pedidos web</h1>
        <div className="ml-auto">
          <OnlineControls />
        </div>
      </header>
      <WebOrderAlert onOpen={open} />
      {board.isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <Board cards={board.data ?? []} onOpen={open} />
      )}
      {openId && <OrderDetail key={openId} orderId={openId} onClose={() => open(null)} />}
      <ManagerAuthDialog />
    </div>
  );
}

export default function PedidosPage() {
  return (
    <StageGate stage="sale">
      <Suspense>
        <Pedidos />
      </Suspense>
    </StageGate>
  );
}
