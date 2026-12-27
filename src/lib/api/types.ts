import type { paths } from "./schema";

type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;

/** Cuerpo de la respuesta `status` de `method path`, tal como lo publica el OpenAPI. */
export type ApiResponse<
  P extends keyof paths,
  M extends keyof paths[P],
  S extends number,
> = paths[P][M] extends { responses: infer R }
  ? S extends keyof R
    ? Json<R[S]>
    : never
  : never;

/** Cuerpo de la petición de `method path`. */
export type ApiBody<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody?: infer B;
}
  ? Json<NonNullable<B>>
  : never;

// ---- Alias de dominio (lo que usan las pantallas) ----
export type Menu = ApiResponse<"/api/v1/stores/{storeId}/menu", "get", 200>;
export type MenuCategory = Menu["categories"][number];
export type MenuProduct = MenuCategory["products"][number];
export type MenuSection = MenuProduct["sections"][number];

export type Order = ApiResponse<"/api/v1/orders/{id}", "get", 200>;
export type OrderItem = Order["items"][number];
export type OrderSummary = ApiResponse<"/api/v1/stores/{storeId}/orders", "get", 200>["data"][number];

type NewOrderItemBody = ApiBody<"/api/v1/orders/{id}/items", "post">["items"][number];
/**
 * Lo que el POS arma al agregar un producto. `selections`/`upsells` tienen default `[]` en el
 * backend; el tipo generado los marca obligatorios, así que aquí son opcionales y
 * `toItemBody` los completa antes de enviar.
 */
export type NewOrderItem = Omit<NewOrderItemBody, "selections" | "upsells"> &
  Partial<Pick<NewOrderItemBody, "selections" | "upsells">>;
export type ItemSelection = NewOrderItemBody["selections"][number];

export const toItemBody = (i: NewOrderItem): NewOrderItemBody => ({
  ...i,
  selections: i.selections ?? [],
  upsells: i.upsells ?? [],
});

export type CreateOrderBody = ApiBody<"/api/v1/stores/{storeId}/orders", "post">;
export type UpdateOrderBody = ApiBody<"/api/v1/orders/{id}", "patch">;
/** Canales que abre el POS. `table` lo da la mesa; `rappi` se elige a mano (BR-ORDER-016). */
export type PosChannel = "counter" | "table" | "rappi";

/** Datos de la cuenta que el POS elige antes del primer producto. */
export type OrderHeader = Pick<CreateOrderBody, "tableId" | "referenceLabel" | "externalRef"> & {
  /** Solo `rappi` se guarda aquí; mostrador o mesa salen de `tableId`. */
  channel?: "rappi";
};

/** El canal de la cuenta nueva según lo elegido en el borrador. */
export function draftChannel(h: OrderHeader): PosChannel {
  if (h.channel === "rappi") return "rappi";
  return h.tableId ? "table" : "counter";
}

/** Rappi usa la carta y los precios de mostrador (BR-ORDER-016). */
export const menuChannel = (c: PosChannel): "counter" | "table" => (c === "table" ? "table" : "counter");

export type Floor = ApiResponse<"/api/v1/stores/{storeId}/floor", "get", 200>;
export type FloorArea = Floor["areas"][number];
export type FloorTable = FloorArea["tables"][number];

export type KitchenTicket =ApiResponse<"/api/v1/orders/{id}/send", "post", 201>;
export type Receipt = ApiResponse<"/api/v1/orders/{id}/receipt", "get", 200>;

export type PaymentResult = ApiResponse<"/api/v1/orders/{id}/payments", "post", 201>;
export type PaymentMethod = ApiResponse<
  "/api/v1/stores/{storeId}/payment-methods",
  "get",
  200
>["data"][number];

export type CurrentShift = ApiResponse<"/api/v1/stores/{storeId}/cash-shifts/current", "get", 200>;
export type Store = ApiResponse<"/api/v1/stores/{storeId}", "get", 200>;
export type StaffMember = ApiResponse<"/api/v1/stores/{storeId}/staff", "get", 200>["data"][number];
export type PinLoginResult = ApiResponse<"/api/v1/auth/pin-login", "post", 200>;
export type PairResult = ApiResponse<"/api/v1/auth/devices/pair", "post", 200>;

export type ManagerAuthorization =
  | { method: "totp"; userId: string; code: string }
  | { method: "recovery"; userId: string; code: string }
  | { method: "nfc"; cardUid: string };
