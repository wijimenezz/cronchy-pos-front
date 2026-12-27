import { describe, expect, it } from "vitest";
import { deliveryLabel, deliveryName } from "./account-dialogs";

describe("nombre del domicilio por WhatsApp", () => {
  it("marca el efectivo contra entrega y se puede volver a editar", () => {
    expect(deliveryLabel("Ana")).toBe("DOMICILIO – Ana");
    expect(deliveryLabel(" Ana ", "cash")).toBe("DOMICILIO – Ana (efectivo)");
    expect(deliveryName("DOMICILIO – Ana (efectivo)")).toBe("Ana");
  });
});
