import { describe, expect, it, vi } from "vitest";
import { ApiError, NetworkError } from "@/lib/errors/api-error";
import { IdempotencyKeeper, isRetryable, runCommand } from "./command";

const negocio = new ApiError({ status: 409, code: "ORDER_BALANCE_DUE" });
const enCurso = new ApiError({ status: 409, code: "IDEMPOTENCY_IN_PROGRESS" });

describe("isRetryable", () => {
  it("red, 5xx y operación en curso se reintentan con la misma clave", () => {
    expect(isRetryable(new NetworkError())).toBe(true);
    expect(isRetryable(enCurso)).toBe(true);
    expect(isRetryable(new ApiError({ status: 503, code: "DATABASE_UNAVAILABLE" }))).toBe(true);
  });
  it("un error de negocio no: el servidor ya decidió", () => {
    expect(isRetryable(negocio)).toBe(false);
  });
});

describe("runCommand", () => {
  it("reintenta tras un corte de red con LA MISMA clave", async () => {
    const keys: string[] = [];
    const run = vi.fn(async ({ idempotencyKey }: { idempotencyKey: string }) => {
      keys.push(idempotencyKey);
      if (keys.length === 1) throw new NetworkError();
      return "ok";
    });
    await expect(runCommand(run, { delayMs: 0 })).resolves.toBe("ok");
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it("no reintenta un error de negocio", async () => {
    const run = vi.fn(async () => {
      throw negocio;
    });
    await expect(runCommand(run, { delayMs: 0 })).rejects.toBe(negocio);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("se rinde después de los reintentos", async () => {
    const run = vi.fn(async () => {
      throw new NetworkError();
    });
    await expect(runCommand(run, { retries: 2, delayMs: 0 })).rejects.toBeInstanceOf(NetworkError);
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe("IdempotencyKeeper", () => {
  it("el reintento manual de la misma operación tras un corte reutiliza la clave", () => {
    const k = new IdempotencyKeeper();
    const a = k.keyFor({ amount: 10000 });
    k.settle(new NetworkError());
    expect(k.keyFor({ amount: 10000 })).toBe(a);
  });

  it("una operación terminada libera la clave: la siguiente es nueva", () => {
    const k = new IdempotencyKeeper();
    const a = k.keyFor({ amount: 10000 });
    k.settle(null);
    expect(k.keyFor({ amount: 10000 })).not.toBe(a);
  });

  it("otra operación (otras variables) lleva otra clave", () => {
    const k = new IdempotencyKeeper();
    const a = k.keyFor({ amount: 10000 });
    k.settle(new NetworkError());
    expect(k.keyFor({ amount: 20000 })).not.toBe(a);
  });

  it("un error de negocio también libera la clave", () => {
    const k = new IdempotencyKeeper();
    const a = k.keyFor({ x: 1 });
    k.settle(negocio);
    expect(k.keyFor({ x: 1 })).not.toBe(a);
  });
});
