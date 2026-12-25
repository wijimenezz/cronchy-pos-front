import { describe, expect, it } from "vitest";
import type { MenuProduct } from "@/lib/api/types";
import { sectionKey, toSelections } from "./product-dialog";

// Como en la carta real: «Salsa» viene incluida y también como adicional, con el mismo grupo.
const SALSA = "33333333-0000-0000-0000-000000000003";
const section = (kind: string) => ({ kind, groupId: SALSA, title: kind, helpText: null, minSelect: 0, maxSelect: 2, allowsQuantity: false, maxPerOption: 1, options: [] });
const product = { sections: [section("included"), section("extra")] } as unknown as MenuProduct;

describe("toSelections", () => {
  it("separa el mismo grupo en incluido y adicional", () => {
    const picks: Record<string, Record<string, number>> = {
      [sectionKey({ kind: "included", groupId: SALSA })]: { arequipe: 1 },
      [sectionKey({ kind: "extra", groupId: SALSA })]: { nutella: 1 },
    };
    expect(toSelections(product, picks)).toEqual([
      { groupId: SALSA, kind: "included", options: [{ optionId: "arequipe", quantity: 1 }] },
      { groupId: SALSA, kind: "extra", options: [{ optionId: "nutella", quantity: 1 }] },
    ]);
  });

  it("elegir en una sección no marca la otra", () => {
    const picks: Record<string, Record<string, number>> = { [sectionKey({ kind: "included", groupId: SALSA })]: { arequipe: 1 } };
    expect(toSelections(product, picks)).toEqual([
      { groupId: SALSA, kind: "included", options: [{ optionId: "arequipe", quantity: 1 }] },
    ]);
  });
});
