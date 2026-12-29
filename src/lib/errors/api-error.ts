/**
 * Errores de la API (RFC 7807 `application/problem+json`).
 *
 * **El POS decide por `code`, nunca por el texto.** `title`/`detail` son para humanos; el `code`
 * es estable y no cambia de significado (docs/api.md §8).
 */
export type Problem = {
  type?: string;
  title?: string;
  status: number;
  detail?: string;
  code: string;
  requestId?: string;
  [extra: string]: unknown;
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title ?? problem.code);
    this.name = "ApiError";
    this.status = problem.status;
    this.code = problem.code;
    this.problem = problem;
  }

  /** Campos extra que trae el problema (`lines`, `missing`, `openOrders`…). */
  extra<T = unknown>(key: string): T | undefined {
    return this.problem[key] as T | undefined;
  }
}

/** Sin respuesta del servidor (caída de red, backend apagado). Se puede reintentar. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super("Sin conexión con el servidor");
    this.name = "NetworkError";
    this.cause = cause;
  }
}

export function toProblem(status: number, body: unknown): Problem {
  if (body && typeof body === "object" && "code" in body) {
    return { status, ...(body as object) } as Problem;
  }
  return { status, code: status >= 500 ? "INTERNAL_ERROR" : "UNKNOWN_ERROR" };
}

/**
 * Mensajes para el cajero, en su idioma. Lo que no está aquí cae en `detail` del servidor
 * (que ya viene en español) y, si no hay, en uno genérico.
 */
const MENSAJES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: "PIN incorrecto.",
  AUTH_LOCKED: "Demasiados intentos. Espera un momento antes de volver a intentar.",
  AUTH_SESSION_REVOKED: "La sesión se cerró. Vuelve a entrar con tu PIN.",
  UNAUTHENTICATED: "La sesión venció. Vuelve a entrar con tu PIN.",
  STORE_INACTIVE: "La sede está inactiva.",
  CASH_SHIFT_NOT_OPEN: "No hay turno abierto. Abre el turno para vender.",
  CASH_SHIFT_ALREADY_OPEN: "Ya hay un turno abierto.",
  ORDER_ITEM_INCOMPLETE: "Hay productos sin completar. Elige lo que falta antes de seguir.",
  ORDER_NOTHING_TO_SEND: "No hay productos nuevos para enviar a cocina.",
  ORDER_BALANCE_DUE: "La cuenta todavía tiene saldo por cobrar.",
  ORDER_HAS_UNSENT_ITEMS: "Hay productos sin enviar a cocina.",
  ORDER_NOT_OPEN: "La cuenta ya no está abierta.",
  PAYMENT_EXCEEDS_BALANCE: "El pago supera el saldo de la cuenta.",
  PAYMENT_RECEIVED_INSUFFICIENT: "Lo recibido no alcanza para el pago.",
  PRODUCT_NOT_AVAILABLE: "Ese producto está agotado.",
  PRODUCT_NOT_SOLD_ALONE: "Ese producto solo se vende con otra compra.",
  AUTHORIZATION_REQUIRED: "Esta acción requiere autorización del encargado.",
  AUTHORIZATION_INVALID: "El código del encargado no es válido.",
  IDEMPOTENCY_IN_PROGRESS: "La operación anterior sigue en curso. Espera un momento.",
  DEVICE_NOT_POS: "Este dispositivo no es un POS.",
  TOTP_CODE_INVALID: "El código no coincide. Revisa la hora del celular y escribe el código nuevo.",
  TOTP_ENROLLMENT_NOT_STARTED: "Primero toca «Empezar» para generar el código QR.",
  TOTP_ALREADY_ENABLED: "Ya tienes Authy vinculado. Para cambiar de celular, pide al administrador que lo resetee.",
  AUTHORIZATION_METHOD_DISABLED: "Ese método de autorización no está habilitado en la organización.",
  DEVICE_REVOKED: "Esta tablet fue revocada. Pide al administrador un código nuevo.",
  DEVICE_UNAUTHORIZED: "Esta tablet no está registrada. Vincúlala de nuevo.",
  DEVICE_PAIRING_CODE_INVALID: "Código inválido o vencido. Pide uno nuevo al administrador.",
  RATE_LIMITED: "Demasiadas peticiones. Espera un momento.",
  ORDER_PAYMENT_NOT_VERIFIED: "Primero verifica el comprobante de la transferencia.",
  NOTIFICATION_NOT_AVAILABLE: "Ese aviso no se puede enviar: el cliente no dejó teléfono o no aceptó recibir mensajes.",
  DELIVERY_IN_TRANSIT: "El domicilio va en camino: márcalo entregado o fallido.",
  DELIVERY_CONTACT_REQUIRED: "Elige a qué domiciliario pedirle el domicilio.",
  DELIVERY_CONTACT_NOT_FOUND: "Ese domiciliario ya no está en la lista.",
  STORE_NOT_ACCEPTING_ORDERS: "La sede no está recibiendo pedidos.",
  SUPPLIER_ITEM_TAKEN: "Ese proveedor ya tiene ese producto con esa presentación.",
  SUPPLIER_ITEM_CODE_TAKEN: "Ese proveedor ya usa ese código en otro producto.",
  SUPPLIER_INACTIVE: "Ese proveedor está desactivado.",
  SUPPLY_PRESENTATION_NAME_TAKEN: "Ese insumo ya tiene una presentación con ese nombre.",
  SUPPLY_PRESENTATION_INACTIVE: "Esa presentación está desactivada.",
};

export function mensajeDeError(error: unknown): string {
  if (error instanceof NetworkError) return "Sin conexión con el servidor. Revisa el internet.";
  if (error instanceof ApiError) {
    return MENSAJES[error.code] ?? error.problem.detail ?? error.problem.title ?? "Algo salió mal.";
  }
  return "Algo salió mal.";
}
