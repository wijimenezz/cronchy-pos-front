import { describe, expect, it } from "vitest";
import type { OrderItem } from "@/lib/api/types";
import { groupByService } from "./service";

const item = (id: string, sort: number, isTakeaway: boolean) => ({ id, sort, isTakeaway }) as OrderItem;
const ids = (groups: ReturnType<typeof groupByService>) =>
  groups.map((g) => [g.label, g.items.map((i) => i.id)]);

describe("groupByService", () => {
  it("sin productos no hay grupos", () => {
    expect(groupByService([])).toEqual([]);
  });

  it("todo en mesa: un solo grupo sin título, en el orden de la cuenta", () => {
    expect(ids(groupByService([item("b", 2, false), item("a", 1, false)]))).toEqual([[null, ["a", "b"]]]);
  });

  it("todo para llevar: conserva el título", () => {
    expect(ids(groupByService([item("a", 1, true)]))).toEqual([["PARA LLEVAR", ["a"]]]);
  });

  it("mezclado: EN MESA arriba y PARA LLEVAR abajo", () => {
    const groups = groupByService([item("a", 1, true), item("b", 2, false), item("c", 3, true)]);
    expect(ids(groups)).toEqual([
      ["EN MESA", ["b"]],
      ["PARA LLEVAR", ["a", "c"]],
    ]);
  });
});
