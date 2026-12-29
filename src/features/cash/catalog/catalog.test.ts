import { describe, expect, it } from "vitest";
import { catalogPatchBody } from "../api";
import { visibleRows } from "./shared";

const rows = [
  { name: "Vaso 12 oz", isActive: true, cat: "Empaques" },
  { name: "Harina", isActive: false, cat: "Materias primas" },
  { name: "Ázucar", isActive: true, cat: "Materias primas" },
];

describe("filas del catálogo", () => {
  it("sin «Ver desactivados» solo las activas, por nombre", () => {
    expect(visibleRows(rows, "", false).map((r) => r.name)).toEqual(["Ázucar", "Vaso 12 oz"]);
  });

  it("con «Ver desactivados» todas, las activas primero", () => {
    expect(visibleRows(rows, "", true).map((r) => r.name)).toEqual(["Ázucar", "Vaso 12 oz", "Harina"]);
  });

  it("busca sin tildes ni mayúsculas, también en el detalle", () => {
    expect(visibleRows(rows, "AZU", false).map((r) => r.name)).toEqual(["Ázucar"]);
    expect(visibleRows(rows, "materias", true, (r) => r.cat).map((r) => r.name)).toEqual(["Ázucar", "Harina"]);
  });
});

describe("el PATCH del catálogo", () => {
  it("solo manda lo que cambia, con el nombre limpio", () => {
    expect(catalogPatchBody({ name: "  Vasos  " })).toEqual({ name: "Vasos" });
    expect(catalogPatchBody({ isActive: false })).toEqual({ isActive: false });
    expect(catalogPatchBody({ name: "x", expenseCategoryId: "c1", expenseSubcategoryId: null })).toEqual({ name: "x", expenseCategoryId: "c1", expenseSubcategoryId: null });
  });
});
