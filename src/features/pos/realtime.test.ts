import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { keys } from "./api";
import { invalidateFor } from "./realtime";

function spyClient() {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, "invalidateQueries");
  const invalidated = () => spy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey ?? "todo"));
  return { qc, invalidated };
}

describe("invalidateFor", () => {
  it("un cambio de cuenta refresca esa cuenta, las abiertas, el tablero web y el salón", () => {
    const { qc, invalidated } = spyClient();
    invalidateFor(qc, { id: "1", type: "order.totals_changed", data: { orderId: "o1" } });
    expect(invalidated()).toEqual([
      JSON.stringify(keys.order("o1")),
      JSON.stringify(keys.openOrders),
      JSON.stringify(["web-orders"]),
      JSON.stringify(keys.floor),
    ]);
  });

  it("reset recarga todo", () => {
    const { qc, invalidated } = spyClient();
    invalidateFor(qc, { id: null, type: "reset", data: {} });
    expect(invalidated()).toEqual([JSON.stringify("todo")]);
  });

  it("el catálogo refresca la carta y la caja refresca el turno", () => {
    const { qc, invalidated } = spyClient();
    invalidateFor(qc, { id: "2", type: "catalog.product_state_changed", data: {} });
    invalidateFor(qc, { id: "3", type: "cash_shift.opened", data: {} });
    expect(invalidated()).toEqual([JSON.stringify(["menu"]), JSON.stringify(keys.shift)]);
  });
});
