import { v7 as uuidv7 } from "uuid";
import { ApiError, NetworkError } from "@/lib/errors/api-error";

/**
 * LA CAPA DE MUTACIONES (ADR-019).
 *
 * Todo lo que mueve datos pasa por aquí. Hoy ejecuta en línea; con el offline (3.9) esta misma
 * capa podrá encolar sin que cambien las pantallas. Garantiza:
 *
 * - **Una `Idempotency-Key` por operación** y **la misma al reintentar esa operación**: si se
 *   cayó la red a mitad de un cobro, el reintento no cobra dos veces (docs/api.md §5).
 * - Ids propios en UUIDv7 para lo que se crea (`newId`), como pide el offline.
 */
export const newId = (): string => uuidv7();

export type CommandContext = { idempotencyKey: string };

/** ¿Se puede reintentar con la MISMA clave? Solo si el servidor no alcanzó a decidir. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof NetworkError) return true;
  if (error instanceof ApiError) {
    return error.code === "IDEMPOTENCY_IN_PROGRESS" || error.status >= 500;
  }
  return false;
}

/**
 * Recuerda la clave de una operación mientras no termine.
 *
 * Si el último intento con estas variables falló por red, el siguiente reutiliza la clave
 * (es la MISMA operación). Si terminó —éxito o error de negocio—, la próxima es nueva.
 */
export class IdempotencyKeeper {
  private pending: { fingerprint: string; key: string } | null = null;

  keyFor(variables: unknown): string {
    const fingerprint = JSON.stringify(variables ?? null);
    if (this.pending?.fingerprint === fingerprint) return this.pending.key;
    const key = uuidv7();
    this.pending = { fingerprint, key };
    return key;
  }

  settle(error: unknown | null): void {
    if (error === null || !isRetryable(error)) this.pending = null;
  }
}

/**
 * Ejecuta una operación con reintentos automáticos acotados y la misma clave.
 * Pensado para reintentos rápidos (micro-cortes); el reintento manual lo da `IdempotencyKeeper`.
 */
export async function runCommand<T>(
  run: (ctx: CommandContext) => Promise<T>,
  { key = uuidv7(), retries = 2, delayMs = 400 }: { key?: string; retries?: number; delayMs?: number } = {},
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await run({ idempotencyKey: key });
    } catch (error) {
      if (attempt >= retries || !isRetryable(error)) throw error;
      attempt += 1;
      await new Promise((r) => setTimeout(r, delayMs * attempt));
    }
  }
}
