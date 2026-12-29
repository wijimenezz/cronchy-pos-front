"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { keys, useCommand } from "@/features/pos/api";
import { api, unwrap } from "@/lib/api/client";
import type { Order } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";
import type { CommandContext } from "@/lib/mutations/command";
import { columnOf, isWebChannel, paymentKindOf, pendingTransfers, ticketsReady, type ColumnId, type PaymentKind } from "./board-model";

const storeId = () => {
  const id = useSessionStore.getState().device?.storeId;
  if (!id) throw new Error("La tablet no está vinculada");
  return id;
};
const idem = (ctx: CommandContext) => ({ "idempotency-key": ctx.idempotencyKey });
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

export const webKeys = {
  all: ["web-orders"] as const,
  board: (day: string) => ["web-orders", "board", day] as const,
  proof: (paymentId: string) => ["web-orders", "proof", paymentId] as const,
  contacts: ["delivery-contacts"] as const,
};

type OrderSummary = { id: string; status: string; channel: string; displayNumber: string; total: number; deliveryFee: number; createdAt: string; scheduledFor: string | null; promisedAt: string | null; customerName: string | null };
export type BoardCard = OrderSummary & {
  column: ColumnId;
  /** Detalle completo (solo los que siguen vivos: por aceptar y abiertos). */
  detail?: Order;
  deliveryStatus?: string | null;
  neighborhoodName?: string | null;
  kitchenReady: boolean;
  hasPendingTransfer: boolean;
  balance: number;
  /** Tarifa del domicilio (0 en recoger). */
  deliveryFee: number;
  /** Cómo paga el cliente (solo de los vivos; los terminados no la traen). */
  paymentKind?: PaymentKind;
};

async function listOrders(query: Record<string, string>) {
  const r = await unwrap(
    api.GET("/api/v1/stores/{storeId}/orders", { params: { path: { storeId: storeId() }, query: { limit: 100, ...query } as never } }),
  );
  return r.data as OrderSummary[];
}

/**
 * El tablero del día: por aceptar y abiertos (con su detalle, para saber el domicilio, la
 * comanda y el pago) y los terminados de hoy. Solo domicilio y recoger.
 */
export function useWebBoard(enabled = true) {
  const day = today();
  return useQuery({
    queryKey: webKeys.board(day),
    enabled,
    queryFn: async (): Promise<BoardCard[]> => {
      const live = (
        await Promise.all(
          ["pending_acceptance", "open"].flatMap((status) => ["delivery", "pickup"].map((channel) => listOrders({ status, channel }))),
        )
      ).flat();
      const done = (
        await Promise.all(
          ["closed", "rejected", "cancelled"].flatMap((status) =>
            ["delivery", "pickup"].map((channel) => listOrders({ status, channel, businessDate: day })),
          ),
        )
      ).flat();
      const details = await Promise.all(live.map((o) => unwrap(api.GET("/api/v1/orders/{id}", { params: { path: { id: o.id } } }))));
      const cards: BoardCard[] = live.map((o, i) => {
        const d = details[i];
        const card = {
          ...o,
          detail: d,
          deliveryStatus: d.delivery?.status ?? null,
          neighborhoodName: d.delivery?.neighborhoodName ?? null,
          kitchenReady: ticketsReady(d.kitchenTickets),
          hasPendingTransfer: pendingTransfers(d.payments).length > 0,
          balance: d.balance,
          deliveryFee: d.deliveryFee,
          paymentKind: paymentKindOf(d.payments),
        };
        return { ...card, column: columnOf(card) };
      });
      for (const o of done) {
        if (!isWebChannel(o.channel)) continue;
        cards.push({ ...o, kitchenReady: true, hasPendingTransfer: false, balance: 0, deliveryFee: o.deliveryFee ?? 0, column: "done" });
      }
      return cards.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
  });
}

/** Cuántos pedidos web esperan ser aceptados (el número del botón «Pedidos»). */
export function usePendingWebCount(enabled = true) {
  const board = useWebBoard(enabled);
  return board.data?.filter((c) => c.column === "new") ?? [];
}

export function useProof(paymentId: string | null) {
  return useQuery({
    queryKey: webKeys.proof(paymentId ?? "none"),
    queryFn: () => unwrap(api.GET("/api/v1/payments/{id}/proof", { params: { path: { id: paymentId! } } })),
    enabled: !!paymentId,
    // La URL firmada vence a los 5 minutos.
    staleTime: 4 * 60_000,
  });
}

export function useDeliveryContacts() {
  return useQuery({
    queryKey: webKeys.contacts,
    queryFn: () => unwrap(api.GET("/api/v1/delivery-contacts")).then((r) => r.data.filter((c) => c.isActive)),
    staleTime: 5 * 60_000,
  });
}

/** Lo que cambia tras cualquier acción sobre un pedido web. */
function useRefresh() {
  const qc = useQueryClient();
  return (orderId?: string) => {
    qc.invalidateQueries({ queryKey: webKeys.all });
    if (orderId) qc.invalidateQueries({ queryKey: keys.order(orderId) });
  };
}

const post = (path: string, id: string, ctx: CommandContext, body?: unknown) =>
  unwrap(api.POST(path as never, { params: { path: { id }, header: idem(ctx) }, ...(body !== undefined ? { body } : {}) } as never)) as Promise<unknown>;

// ---- Pagos ----
export function useVerifyPayment() {
  const refresh = useRefresh();
  return useCommand(
    (v: { orderId: string; paymentId: string; receivedAmount?: number; reference?: string }, ctx) =>
      post("/api/v1/payments/{id}/verify", v.paymentId, ctx, {
        ...(v.receivedAmount ? { receivedAmount: v.receivedAmount } : {}),
        ...(v.reference?.trim() ? { reference: v.reference.trim() } : {}),
      }),
    { onSuccess: (_r, v) => refresh(v.orderId) },
  );
}
export function useInvalidatePayment() {
  const refresh = useRefresh();
  return useCommand((v: { orderId: string; paymentId: string; reason: string }, ctx) => post("/api/v1/payments/{id}/invalidate", v.paymentId, ctx, { reason: v.reason }), {
    onSuccess: (_r, v) => refresh(v.orderId),
  });
}

// ---- Aceptar, rechazar, avisar, hora ----
export function useAcceptOrder() {
  const refresh = useRefresh();
  return useCommand((orderId: string, ctx) => post("/api/v1/orders/{id}/accept", orderId, ctx) as Promise<Order>, { onSuccess: (_r, id) => refresh(id) });
}
export function useRejectOrder() {
  const refresh = useRefresh();
  return useCommand(
    (v: { orderId: string; reason: string; contactAttempt: "reached" | "unreachable" }, ctx) =>
      post("/api/v1/orders/{id}/reject", v.orderId, ctx, { reason: v.reason, contactAttempt: v.contactAttempt }),
    { onSuccess: (_r, v) => refresh(v.orderId) },
  );
}
export type Milestone = "accepted" | "on_the_way" | "ready_for_pickup" | "time_changed" | "rejected" | "cancelled";
export type NoticeResult = { milestone: Milestone; text: string; waLink: string; sentAt: string | null; alreadySentAt: string | null };
export function useNotifyCustomer() {
  const refresh = useRefresh();
  return useCommand(
    (v: { orderId: string; milestone: Milestone }, ctx) =>
      post("/api/v1/orders/{id}/notifications", v.orderId, ctx, { milestone: v.milestone }) as Promise<NoticeResult>,
    { onSuccess: (_r, v) => refresh(v.orderId) },
  );
}
export function useMovePromisedTime() {
  const refresh = useRefresh();
  return useCommand(
    (v: { orderId: string; minutes?: number; promisedAt?: string }, ctx) =>
      post("/api/v1/orders/{id}/promised-time", v.orderId, ctx, v.promisedAt ? { promisedAt: v.promisedAt } : { minutes: v.minutes }) as Promise<{
        kitchenTicketAlreadyFired?: boolean;
      }>,
    { onSuccess: (_r, v) => refresh(v.orderId) },
  );
}
export function useHandOver() {
  const refresh = useRefresh();
  return useCommand((orderId: string, ctx) => post("/api/v1/orders/{id}/hand-over", orderId, ctx) as Promise<Order>, { onSuccess: (_r, id) => refresh(id) });
}

// ---- Cocina (adelantado de la Fase 6) ----
export function useTicketReady() {
  const refresh = useRefresh();
  return useCommand((v: { orderId: string; ticketId: string }, ctx) => post("/api/v1/kitchen-tickets/{id}/ready", v.ticketId, ctx), {
    onSuccess: (_r, v) => refresh(v.orderId),
  });
}
export function useFireNow() {
  const refresh = useRefresh();
  return useCommand((v: { orderId: string; ticketId: string }, ctx) => post("/api/v1/kitchen-tickets/{id}/fire-now", v.ticketId, ctx), {
    onSuccess: (_r, v) => refresh(v.orderId),
  });
}

// ---- Domicilios ----
export function useRequestCourier() {
  const refresh = useRefresh();
  return useCommand(
    (v: { orderId: string; deliveryId: string; deliveryContactId: string }, ctx) =>
      post("/api/v1/deliveries/{id}/request", v.deliveryId, ctx, { deliveryContactId: v.deliveryContactId }) as Promise<{ text: string; waUrl: string }>,
    { onSuccess: (_r, v) => refresh(v.orderId) },
  );
}
export function useDispatch() {
  const refresh = useRefresh();
  return useCommand((v: { orderId: string; deliveryId: string }, ctx) => post("/api/v1/deliveries/{id}/dispatch", v.deliveryId, ctx, {}), {
    onSuccess: (_r, v) => refresh(v.orderId),
  });
}
export function useDeliver() {
  const refresh = useRefresh();
  return useCommand((v: { orderId: string; deliveryId: string }, ctx) => post("/api/v1/deliveries/{id}/deliver", v.deliveryId, ctx), {
    onSuccess: (_r, v) => refresh(v.orderId),
  });
}
export function useFailDelivery() {
  const refresh = useRefresh();
  return useCommand((v: { orderId: string; deliveryId: string; reason: string }, ctx) => post("/api/v1/deliveries/{id}/fail", v.deliveryId, ctx, { reason: v.reason }), {
    onSuccess: (_r, v) => refresh(v.orderId),
  });
}

// ---- La web de la sede ----
export function useOnlineOrders() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: keys.store });
  const pause = useCommand(
    (reason: string, ctx) =>
      unwrap(api.POST("/api/v1/stores/{storeId}/online-orders/pause", { params: { path: { storeId: storeId() }, header: idem(ctx) } as never, body: { reason } })),
    { onSuccess: refresh },
  );
  const resume = useCommand(
    (_: void, ctx) => unwrap(api.POST("/api/v1/stores/{storeId}/online-orders/resume", { params: { path: { storeId: storeId() }, header: idem(ctx) } as never })),
    { onSuccess: refresh },
  );
  const estimate = useCommand(
    (v: { minMinutes: number; maxMinutes: number }, ctx) =>
      unwrap(api.PUT("/api/v1/stores/{storeId}/estimated-time", { params: { path: { storeId: storeId() }, header: idem(ctx) } as never, body: v })),
    { onSuccess: refresh },
  );
  return { pause, resume, estimate };
}
