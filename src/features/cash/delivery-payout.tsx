"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { Bike, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { api, unwrap } from "@/lib/api/client";
import type { Order } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { orderNo } from "@/lib/order-number";
import { useExpenseCategories, useRegisterMovement, useShiftMovements, type MovementBody } from "./api";
import { deliveryPayoutReason, unpaidDeliveries } from "./expense-model";

type OrderLike = Pick<Order, "displayNumber" | "referenceLabel" | "items">;

/** La tarifa cobrada en la cuenta: la línea «Domicilio» (BR-DELIVERY-017). */
export function deliveryFee(order: OrderLike): number {
  return order.items.filter((i) => i.productName === "Domicilio" && i.status !== "voided").reduce((a, i) => a + i.lineTotal, 0);
}

/** Domicilio por WhatsApp pagado por transferencia: la caja le paga la tarifa al domiciliario. */
export function needsDeliveryPayout(order: OrderLike): boolean {
  const label = order.referenceLabel ?? "";
  return label.startsWith("DOMICILIO – ") && !label.endsWith("(efectivo)") && deliveryFee(order) > 0;
}

function usePayout(shiftId: string | undefined) {
  const register = useRegisterMovement(shiftId);
  const { data: categories } = useExpenseCategories();
  const category = categories?.find((c) => c.name === "Domicilios" && c.isActive);
  const pay = async (order: OrderLike) => {
    if (!category) {
      toast.error("Falta la categoría de gasto «Domicilios» (créala en Caja → Catálogo).");
      return false;
    }
    const fee = deliveryFee(order);
    const body: MovementBody = {
      type: "expense",
      reason: deliveryPayoutReason(order.displayNumber),
      amount: fee,
      lines: [{ expenseCategoryId: category.id, amount: fee, description: "Tarifa del domiciliario" }],
    };
    try {
      const r = await withManagerAuth(`Pagar ${formatCOP(fee)} al domiciliario`, (auth) => register.mutateAsync({ body, managerAuthorization: auth }));
      if (r) toast.success(`Pago al domiciliario registrado (${orderNo(order.displayNumber)})`);
      return !!r;
    } catch (e) {
      toast.error(mensajeDeError(e));
      return false;
    }
  };
  return { pay, pending: register.isPending };
}

/** Al cerrar una cuenta de domicilio por transferencia: pagarle la tarifa al domiciliario. */
export function DeliveryPayoutDialog({ order, shiftId, onClose }: { order: OrderLike | null; shiftId: string | undefined; onClose: () => void }) {
  const { pay, pending } = usePayout(shiftId);
  if (!order) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bike className="size-5" /> Pagar domicilio
          </DialogTitle>
          <DialogDescription>
            {order.referenceLabel} · {orderNo(order.displayNumber)}. Sale de la caja como gasto «Domicilios».
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Button variant="ghost" className="h-12 flex-1" onClick={onClose} disabled={pending}>
            Ahora no
          </Button>
          <Button className="h-12 flex-1 text-base" disabled={pending} onClick={async () => (await pay(order)) && onClose()}>
            {pending && <Loader2 className="animate-spin" />} Pagar {formatCOP(deliveryFee(order))} al domiciliario
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** En Caja → Gastos: las cuentas de domicilio del día que todavía no tienen su pago al domiciliario. */
export function DeliveryPayoutList({ shiftId, businessDate }: { shiftId: string; businessDate: string }) {
  const storeId = useSessionStore((s) => s.device?.storeId);
  const { pay, pending } = usePayout(shiftId);
  const movements = useShiftMovements(shiftId);
  const closed = useQuery({
    queryKey: ["orders", "closed", businessDate],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/orders", {
          params: { path: { storeId: storeId! }, query: { status: "closed", channel: "counter", businessDate, limit: 100 } },
        }),
      ).then((r) => r.data.filter((o) => (o.referenceLabel ?? "").startsWith("DOMICILIO – ") && !(o.referenceLabel ?? "").endsWith("(efectivo)"))),
    enabled: !!storeId,
  });
  const details = useQueries({
    queries: (closed.data ?? []).map((o) => ({
      queryKey: ["order", o.id],
      queryFn: () => unwrap(api.GET("/api/v1/orders/{id}", { params: { path: { id: o.id } } })),
    })),
  });
  const orders = details.map((d) => d.data).filter((o): o is Order => !!o && needsDeliveryPayout(o));
  const pendingOrders = unpaidDeliveries(orders, movements.data ?? []);

  if (closed.isLoading) return <Loader2 className="animate-spin text-muted-foreground" />;
  if (pendingOrders.length === 0) return <p className="text-sm text-muted-foreground">No hay domicilios del día por pagarle al domiciliario.</p>;
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {pendingOrders.map((o) => (
        <li key={o.id} className="flex items-center gap-3 px-4 py-2">
          <span className="flex-1 text-sm">
            <span className="font-semibold tabular-nums">{orderNo(o.displayNumber)}</span> · {o.referenceLabel}
          </span>
          <Button size="sm" disabled={pending} onClick={() => void pay(o)}>
            Pagar {formatCOP(deliveryFee(o))}
          </Button>
        </li>
      ))}
    </ul>
  );
}
