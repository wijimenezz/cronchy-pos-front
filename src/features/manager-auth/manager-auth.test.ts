import { describe, expect, it } from "vitest";
import { canAuthorizeHere, needsAuthyReminder } from "@/features/account/api";
import { groupSecret } from "@/features/account/totp-dialog";
import { authorizers, normalizeRecovery } from "./manager-auth";

describe("quién autoriza", () => {
  it("sin rol en /staff muestra a todos", () => {
    expect(authorizers([{ id: "1", name: "Ana" }, { id: "2", name: "Luis" }])).toHaveLength(2);
  });

  it("con rol, solo encargados y admins con Authy", () => {
    const staff = [
      { id: "1", name: "Cajera", role: "cashier", authorizationMethods: { totp: true } },
      { id: "2", name: "Encargado", role: "manager", authorizationMethods: { totp: true } },
      { id: "3", name: "Encargado sin Authy", role: "manager", authorizationMethods: { totp: false } },
    ];
    expect(authorizers(staff).map((m) => m.name)).toEqual(["Encargado"]);
  });
});

describe("códigos", () => {
  it("normaliza el código de recuperación", () => {
    expect(normalizeRecovery("abcde12345")).toBe("ABCDE-12345");
    expect(normalizeRecovery("ab cd-e1")).toBe("ABCDE-1");
  });

  it("agrupa el secreto de 4 en 4", () => {
    expect(groupSecret("ABCDEFGHIJ")).toBe("ABCD EFGH IJ");
  });
});

describe("aviso de Authy al entrar", () => {
  const me = (role: string, totp: boolean, isAdmin = false) => ({
    isAdmin,
    stores: [{ id: "s1", name: "Sede", slug: "s", role, plantAccess: false, isActive: true }],
    authorizationMethods: { totp, nfc: false },
  }) as never;

  it("sale a un encargado sin Authy, no a un cajero ni a quien ya lo tiene", () => {
    expect(needsAuthyReminder(me("manager", false), "s1")).toBe(true);
    expect(needsAuthyReminder(me("cashier", false), "s1")).toBe(false);
    expect(needsAuthyReminder(me("manager", true), "s1")).toBe(false);
    expect(canAuthorizeHere(me("cashier", false, true), "s1")).toBe(true);
  });
});
