import { expect, test, type Page } from "@playwright/test";
import { adminLogin, CASHIER, e2eDevice, revoke, throwawayPos } from "./support/admin-api";

test.beforeAll(adminLogin);

async function pair(page: Page, code: string) {
  await page.goto("/vincular");
  await page.getByPlaceholder("XXXX-XXXX").fill(code.replace("-", ""));
  await page.getByRole("button", { name: "Vincular" }).click();
}

async function enterWithPin(page: Page) {
  await page.getByRole("button", { name: new RegExp(CASHIER.name, "i") }).click();
  for (const digit of CASHIER.pin) await page.getByRole("button", { name: digit, exact: true }).click();
  await page.getByRole("button", { name: "Entrar" }).click();
}

test("caja principal: vincular, elegir perfil, entrar con PIN y ver la carta real", async ({ page }) => {
  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();

  await expect(page).toHaveURL(/\/entrar/);
  await enterWithPin(page);

  await expect(page).toHaveURL(/\/venta/);
  // Con turno: la carta. Sin turno: el panel para abrirlo (el perfil principal sí puede).
  await expect(
    page.getByRole("heading", { name: /turno/i }).or(page.getByPlaceholder(/buscar/i)),
  ).toBeVisible({ timeout: 15_000 });
});

test("tablet de cocina: entra directo a /cocina, sin PIN", async ({ page }) => {
  await pair(page, await e2eDevice("kds"));
  await expect(page).toHaveURL(/\/cocina/);
  await expect(page.getByRole("heading", { name: /Cocina/ })).toBeVisible();
});

test("tablet revocada: vuelve a «vincular»", async ({ page }) => {
  const device = await throwawayPos();
  await pair(page, device.pairingCode);
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await expect(page).toHaveURL(/\/entrar/);

  await revoke(device.id);
  await page.reload(); // la lista de personal se vuelve a pedir con la credencial revocada
  await expect(page).toHaveURL(/\/vincular/, { timeout: 15_000 });
});
