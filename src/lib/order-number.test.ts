import { describe, expect, it } from "vitest";
import { orderNo } from "./order-number";

describe("orderNo", () => {
  it("no duplica el # que trae la API", () => expect(orderNo("#021")).toBe("#021"));
  it("agrega el # al número offline", () => expect(orderNo("T1-014")).toBe("#T1-014"));
});
