import { describe, expect, it } from "vitest";
import { simpleMovementBody } from "./movement-form";

describe("movimientos simples", () => {
  it("arma cada tipo, con el ajuste de base en su dirección", () => {
    expect(simpleMovementBody("other_income", 5000, " Cartón ")).toEqual({ type: "other_income", amount: 5000, reason: "Cartón" });
    expect(simpleMovementBody("withdrawal", 10000, "Consignación")).toEqual({ type: "withdrawal", amount: 10000, reason: "Consignación" });
    expect(simpleMovementBody("float_out", 20000, "Base del fin")).toEqual({ type: "float_adjustment", amount: 20000, reason: "Base del fin", direction: "out" });
  });
});
