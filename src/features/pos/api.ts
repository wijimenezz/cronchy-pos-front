"use client";

import { useMutation, useQuery, useQueryClient, type UseMutationOptions } from "@tanstack/react-query";
import { useRef } from "react";
import { api, deviceAuth, sessionFromLogin, unwrap } from "@/lib/api/client";
import type {
  KitchenTicket,
  ManagerAuthorization,
  NewOrderItem,
  Order,
  OrderHeader,
  PairResult,
  PosChannel,
  UpdateOrderBody,
  PaymentResult,
} from "@/lib/api/types";
import { draftChannel, menuChannel, toItemBody } from "@/lib/api/types";
import { useSessionStore, type DeviceKind, type DeviceProfile } from "@/lib/auth/session-store";
import { IdempotencyKeeper, newId, runCommand, type CommandContext } from "@/lib/mutations/command";
import { usePosUi } from "./ui-store";
import { useStaleOrdersNotice } from "@/features/cash/shift-panels";
import { useSoldOutReview } from "@/features/availability/api";

const storeId = () => {
  const id = useSessionStore.getState().device?.storeId;
  if (!id) throw new Error("La tablet no está vinculada");
  return id;
};

export const keys = {
  staff: ["staff"] as const,
  store: ["store"] as const,
  shift: ["shift", "current"] as const,
  menu: (channel: "counter" | "table") => ["menu", channel] as const,
  paymentMethods: ["payment-methods"] as const,
  openOrders: ["orders", "open"] as const,
  floor: ["floor"] as const,
  order: (id: string) => ["order", id] as const,
};

/**
 * Una mutación que pasa por la capa de comandos: Idempotency-Key estable por operación y
 * reintentos con la misma clave. Ver `lib/mutations/command.ts`.
 */
export function useCommand<V, R>(
  fn: (vars: V, ctx: CommandContext) => Promise<R>,
  options: Omit<UseMutationOptions<R, Error, V>, "mutationFn"> = {},
) {
  const keeper = useRef(new IdempotencyKeeper());
  return useMutation<R, Error, V>({
    ...options,
    mutationFn: async (vars) => {
      const key = keeper.current.keyFor(vars);
      try {
        const result = await runCommand((ctx) => fn(vars, ctx), { key });
        keeper.current.settle(null);
        return result;
      } catch (error) {
        keeper.current.settle(error);
        throw error;
      }
    },
  });
}

const idem = (ctx: CommandContext) => ({ "idempotency-key": ctx.idempotencyKey });

// ---------------- Dispositivo y sesión ----------------

/**
 * Canjea el código de vinculación. No guarda nada: una tablet POS primero elige su perfil
 * (principal o mesero) y recién ahí se guarda con `saveDevice`.
 */
export function usePairDevice() {
  return useMutation({
    mutationFn: (pairingCode: string) =>
      unwrap(api.POST("/api/v1/auth/devices/pair", { body: { pairingCode } })),
  });
}

export function saveDevice(r: PairResult, profile: DeviceProfile | null): void {
  const kind: DeviceKind = r.kind === "kds" ? "kds" : "pos";
  useSessionStore.getState().setDevice({
    deviceId: r.deviceId,
    kind,
    profile: kind === "pos" ? (profile ?? "principal") : null,
    storeId: r.storeId,
    name: r.name,
    numberPrefix: r.numberPrefix,
    credential: r.credential,
  });
}

/** El perfil «principal» cobra, abre la caja y arquea; el «mesero» no. */
export function useCanCharge(): boolean {
  return useSessionStore((s) => s.device?.kind === "pos" && s.device.profile !== "mesero");
}

export function useStaff() {
  return useQuery({
    queryKey: keys.staff,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/staff", {
          params: { path: { storeId: storeId() } },
          headers: deviceAuth(),
        }),
      ).then((r) => r.data),
  });
}

export function usePinLogin() {
  const setSession = useSessionStore((s) => s.setSession);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { userId: string; pin: string }) =>
      unwrap(api.POST("/api/v1/auth/pin-login", { body: vars, headers: deviceAuth() })),
    onSuccess: (r) => {
      // Otra persona: nada de lo cacheado del cajero anterior sirve.
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "staff" });
      usePosUi.getState().setActiveOrder(null);
      setSession(sessionFromLogin(r));
    },
  });
}

export async function logout(): Promise<void> {
  // Primero se cierra en pantalla: así ninguna query sale con el token que se va a revocar.
  const token = useSessionStore.getState().session?.accessToken;
  useSessionStore.getState().setSession(null);
  usePosUi.getState().setActiveOrder(null);
  if (!token) return;
  try {
    await api.POST("/api/v1/auth/logout", { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    // sin red: igual se bloquea la tablet
  }
}

// ---------------- Sede, turno y carta ----------------

export function useStore() {
  return useQuery({
    queryKey: keys.store,
    queryFn: () => unwrap(api.GET("/api/v1/stores/{storeId}", { params: { path: { storeId: storeId() } } })),
    staleTime: 5 * 60_000,
  });
}

export function useCurrentShift() {
  return useQuery({
    queryKey: keys.shift,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/cash-shifts/current", { params: { path: { storeId: storeId() } } }),
      ).then((r) => r.shift),
    refetchInterval: 60_000,
  });
}

export function useOpenShift() {
  const qc = useQueryClient();
  return useCommand(
    (_: void, ctx) =>
      unwrap(
        api.POST("/api/v1/stores/{storeId}/cash-shifts", {
          params: { path: { storeId: storeId() }, header: idem(ctx) },
        }),
      ),
    {
      onSuccess: (r) => {
        qc.invalidateQueries({ queryKey: keys.shift });
        // Cuentas abiertas de jornadas anteriores: se avisan al abrir (BR-ORDER-005).
        if (r.staleOpenOrders.length > 0) useStaleOrdersNotice.getState().set(r.staleOpenOrders);
        // Lo agotado no vuelve solo al otro día: se pregunta si sigue agotado.
        useSoldOutReview.getState().ask();
      },
    },
  );
}

/** La carta del canal de la cuenta: mesa tiene la suya; mostrador y Rappi, la de mostrador. */
export function useMenu(channel: PosChannel = "counter") {
  const ch = menuChannel(channel);
  return useQuery({
    queryKey: keys.menu(ch),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/menu", {
          params: { path: { storeId: storeId() }, query: { channel: ch } },
        }),
      ),
    staleTime: 10 * 60_000,
  });
}

export function useAllPaymentMethods() {
  return useQuery({
    queryKey: keys.paymentMethods,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/payment-methods", { params: { path: { storeId: storeId() } } }),
      ).then((r) => r.data),
    staleTime: 10 * 60_000,
  });
}

/**
 * Los métodos habilitados para el canal de la cuenta. Cada método dice en qué canales sirve
 * (Nequi solo en mesa, Rappi solo en `rappi`…): el POS no lo decide.
 */
export function usePaymentMethods(channel: PosChannel = "counter") {
  const all = useAllPaymentMethods();
  return { ...all, data: all.data && methodsForChannel(all.data, channel) };
}

export const methodsForChannel = <M extends { isEnabled: boolean; channels: string[] }>(all: M[], channel: PosChannel) =>
  all.filter((m) => m.isEnabled && m.channels.includes(channel));

/** `methodCode` → etiqueta legible, para tickets y pantalla (de cualquier canal). */
export function useMethodLabel() {
  const { data } = useAllPaymentMethods();
  return (code: string) => data?.find((m) => m.code === code)?.label ?? code;
}

// ---------------- Cuentas ----------------

export function useOpenOrders() {
  return useQuery({
    queryKey: keys.openOrders,
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/orders", {
          params: { path: { storeId: storeId() }, query: { status: "open" } },
        }),
      ).then((r) => r.data.filter((o) => o.channel === "counter" || o.channel === "table" || o.channel === "rappi")),
    // Sin sondeo: los eventos `order.*` del stream la invalidan (features/pos/realtime.ts).
  });
}

/** El salón: mesas por área con su estado. Lo refrescan `table.changed` y `order.*`. */
export function useFloor() {
  return useQuery({
    queryKey: keys.floor,
    queryFn: () =>
      unwrap(api.GET("/api/v1/stores/{storeId}/floor", { params: { path: { storeId: storeId() } } })),
  });
}

/** Nombre de cada mesa por id (la cuenta solo trae `tableId`). */
export function useTableNames(): Map<string, string> {
  const { data } = useFloor();
  const names = new Map<string, string>();
  for (const area of data?.areas ?? []) for (const table of area.tables) names.set(table.id, table.name);
  return names;
}

export function useOrder(id: string | null) {
  return useQuery({
    queryKey: keys.order(id ?? "none"),
    queryFn: () => unwrap(api.GET("/api/v1/orders/{id}", { params: { path: { id: id! } } })),
    enabled: !!id,
  });
}

function useOrderUpdated() {
  const qc = useQueryClient();
  return (order: Order) => {
    qc.setQueryData(keys.order(order.id), order);
    qc.invalidateQueries({ queryKey: keys.openOrders });
    qc.invalidateQueries({ queryKey: keys.floor });
  };
}

/**
 * Agrega productos. Si no hay cuenta activa, la crea con esos productos (un solo viaje).
 * Los ids de cuenta e ítems los genera el POS (UUIDv7), como pide el offline.
 */
export function useAddItems() {
  const updated = useOrderUpdated();
  const setActive = usePosUi((s) => s.setActiveOrder);
  return useCommand(
    async (vars: { orderId: string | null; items: NewOrderItem[]; newOrderId?: string; header?: OrderHeader }, ctx) => {
      if (!vars.orderId) {
        const header = vars.header ?? {};
        const channel = draftChannel(header);
        return unwrap(
          api.POST("/api/v1/stores/{storeId}/orders", {
            params: { path: { storeId: storeId() }, header: idem(ctx) },
            body: {
              id: vars.newOrderId,
              channel,
              // Rappi no lleva mesa ni nombre; mostrador y mesa no llevan código de Rappi.
              tableId: channel === "table" ? header.tableId || undefined : undefined,
              referenceLabel: channel === "rappi" ? undefined : header.referenceLabel?.trim() || undefined,
              externalRef: channel === "rappi" ? header.externalRef?.trim() || undefined : undefined,
              items: vars.items.map(toItemBody),
            },
          }),
        );
      }
      return unwrap(
        api.POST("/api/v1/orders/{id}/items", {
          params: { path: { id: vars.orderId }, header: idem(ctx) },
          body: { items: vars.items.map(toItemBody) },
        }),
      );
    },
    {
      onSuccess: (order) => {
        updated(order);
        setActive(order.id);
      },
    },
  );
}

/** Variables de `useAddItems` con ids generados una vez (para que un reintento use los mismos). */
export function addItemsVars(orderId: string | null, items: Omit<NewOrderItem, "id">[], header?: OrderHeader) {
  return {
    orderId,
    header: orderId ? undefined : header,
    newOrderId: orderId ? undefined : newId(),
    items: items.map((i) => ({ ...i, id: newId() })),
  };
}

/** Mesa y nombre de una cuenta ya abierta. */
export function useUpdateOrder() {
  const updated = useOrderUpdated();
  return useMutation({
    mutationFn: (vars: { orderId: string; patch: UpdateOrderBody }) =>
      unwrap(api.PATCH("/api/v1/orders/{id}", { params: { path: { id: vars.orderId } }, body: vars.patch })),
    onSuccess: updated,
  });
}

export function useUpdateItem() {
  const updated = useOrderUpdated();
  return useMutation({
    mutationFn: (vars: { itemId: string; patch: { quantity?: number; notes?: string | null; selections?: NewOrderItem["selections"]; isTakeaway?: boolean } }) =>
      unwrap(api.PATCH("/api/v1/order-items/{id}", { params: { path: { id: vars.itemId } }, body: vars.patch })),
    onSuccess: updated,
  });
}

export function useRemoveItem() {
  const updated = useOrderUpdated();
  return useMutation({
    mutationFn: (itemId: string) =>
      unwrap(api.DELETE("/api/v1/order-items/{id}", { params: { path: { id: itemId } } })),
    onSuccess: (order) => {
      if (order && typeof order === "object" && "id" in order) updated(order as Order);
    },
  });
}

export function useSendOrder() {
  const qc = useQueryClient();
  return useCommand(
    (orderId: string, ctx) =>
      unwrap(api.POST("/api/v1/orders/{id}/send", { params: { path: { id: orderId }, header: idem(ctx) }, })),
    {
      onSuccess: (ticket: KitchenTicket) => qc.invalidateQueries({ queryKey: keys.order(ticket.orderId) }),
    },
  );
}

export function useVoidItem() {
  const qc = useQueryClient();
  return useCommand(
    (vars: { itemId: string; quantity: number; reason: string; notPrepared?: boolean; managerAuthorization?: ManagerAuthorization }, ctx) =>
      unwrap(
        api.POST("/api/v1/order-items/{id}/void", {
          params: { path: { id: vars.itemId }, header: idem(ctx) },
          body: {
            quantity: vars.quantity,
            reason: vars.reason,
            ...(vars.notPrepared ? { notPrepared: true } : {}),
            managerAuthorization: vars.managerAuthorization,
          },
        }),
      ),
    {
      onSuccess: (ticket: KitchenTicket) => {
        qc.invalidateQueries({ queryKey: keys.order(ticket.orderId) });
        qc.invalidateQueries({ queryKey: keys.openOrders });
      },
    },
  );
}

export type PayVars = {
  orderId: string;
  paymentId: string;
  storePaymentMethodId: string;
  /** Por monto: cuánto. Por ítems: no va (lo calcula el servidor). */
  amount?: number;
  /** Por ítems: qué líneas y cuántas unidades paga esta persona. */
  items?: { orderItemId: string; quantity: number }[];
  receivedAmount?: number;
  /** Solo en mesa (`PAYMENT_TIP_NOT_ALLOWED` en otro canal). */
  tipAmount?: number;
};

/** El cuerpo del cobro: por monto o por ítems, nunca los dos. */
export function payBody(v: PayVars) {
  return {
    id: v.paymentId,
    storePaymentMethodId: v.storePaymentMethodId,
    ...(v.items?.length ? { items: v.items } : { amount: v.amount }),
    ...(v.receivedAmount ? { receivedAmount: v.receivedAmount } : {}),
    ...(v.tipAmount ? { tipAmount: v.tipAmount } : {}),
  };
}

export function usePay() {
  const qc = useQueryClient();
  return useCommand(
    (vars: PayVars, ctx) =>
      unwrap(
        api.POST("/api/v1/orders/{id}/payments", {
          params: { path: { id: vars.orderId }, header: idem(ctx) },
          body: payBody(vars),
        }),
      ),
    {
      onSuccess: (r: PaymentResult) => qc.invalidateQueries({ queryKey: keys.order(r.order.id) }),
    },
  );
}

export function useCloseOrder() {
  const qc = useQueryClient();
  return useCommand(
    (orderId: string, ctx) =>
      unwrap(api.POST("/api/v1/orders/{id}/close", { params: { path: { id: orderId }, header: idem(ctx) }, })),
    {
      onSuccess: (order: Order) => {
        qc.setQueryData(keys.order(order.id), order);
        qc.invalidateQueries({ queryKey: keys.openOrders });
        qc.invalidateQueries({ queryKey: keys.floor });
      },
    },
  );
}

export type CancelVars = {
  orderId: string;
  reason: string;
  /** Ítems enviados cuya comanda no se empezó: vuelven al stock (BR-INV-008). */
  notPrepared?: string[];
  /** Solo y obligatorio en Rappi: ¿el pedido ya había salido? */
  leftStore?: boolean;
  managerAuthorization?: ManagerAuthorization;
};

/** Cancelar una cuenta. Sin nada enviado ni pagos no pide código; si no, sí (BR-ORDER-008). */
export function useCancelOrder() {
  const qc = useQueryClient();
  return useCommand(
    (vars: CancelVars, ctx) =>
      unwrap(
        api.POST("/api/v1/orders/{id}/cancel", {
          params: { path: { id: vars.orderId }, header: idem(ctx) },
          body: {
            reason: vars.reason,
            ...(vars.notPrepared?.length ? { notPrepared: vars.notPrepared } : {}),
            ...(vars.leftStore !== undefined ? { leftStore: vars.leftStore } : {}),
            ...(vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {}),
          },
        }),
      ),
    {
      onSuccess: (_r, vars) => {
      qc.invalidateQueries({ queryKey: keys.order(vars.orderId) });
      qc.invalidateQueries({ queryKey: keys.openOrders });
      qc.invalidateQueries({ queryKey: keys.floor });
      },
    },
  );
}

// ---------------- Descuento manual y cupón (Fase 4) ----------------

/** Descuento manual: % o monto fijo, con motivo y el código del encargado (uno vivo por cuenta). */
export function useApplyDiscount() {
  const qc = useQueryClient();
  return useCommand(
    (
      vars: { orderId: string; body: { percentBps?: number; fixedAmount?: number; reason: string }; managerAuthorization?: ManagerAuthorization },
      ctx,
    ) =>
      unwrap(
        api.POST("/api/v1/orders/{id}/discounts", {
          params: { path: { id: vars.orderId }, header: idem(ctx) },
          body: { ...vars.body, ...(vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {}) },
        }),
      ),
    { onSuccess: (_r, vars) => qc.invalidateQueries({ queryKey: keys.order(vars.orderId) }) },
  );
}

export function useRemoveDiscount() {
  const qc = useQueryClient();
  return useCommand(
    (vars: { orderId: string; discountId: string; managerAuthorization?: ManagerAuthorization }, ctx) =>
      unwrap(
        api.POST("/api/v1/order-discounts/{id}/remove", {
          params: { path: { id: vars.discountId }, header: idem(ctx) },
          body: vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {},
        }),
      ),
    { onSuccess: (_r, vars) => qc.invalidateQueries({ queryKey: keys.order(vars.orderId) }) },
  );
}

/** Aplica (o reemplaza) el cupón. Solo mostrador y mesa; no pide código salvo al reemplazar un regalo ya enviado. */
export function useApplyCoupon() {
  const qc = useQueryClient();
  return useCommand(
    (vars: { orderId: string; code: string; managerAuthorization?: ManagerAuthorization }, ctx) =>
      unwrap(
        api.PUT("/api/v1/orders/{id}/coupon", {
          params: { path: { id: vars.orderId }, header: idem(ctx) },
          body: { code: vars.code.trim(), ...(vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {}) },
        }),
      ),
    { onSuccess: (_r, vars) => qc.invalidateQueries({ queryKey: keys.order(vars.orderId) }) },
  );
}

export function useRemoveCoupon() {
  const qc = useQueryClient();
  return useCommand(
    (vars: { orderId: string }, ctx) =>
      unwrap(api.DELETE("/api/v1/orders/{id}/coupon", { params: { path: { id: vars.orderId }, header: idem(ctx) } as never })),
    { onSuccess: (_r, vars) => qc.invalidateQueries({ queryKey: keys.order(vars.orderId) }) },
  );
}

export function fetchReceipt(orderId: string) {
  return unwrap(api.GET("/api/v1/orders/{id}/receipt", { params: { path: { id: orderId } } }));
}
