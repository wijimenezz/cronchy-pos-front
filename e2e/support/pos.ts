import { expect, type Page } from "@playwright/test";
import { CASHIER, e2eDevice } from "./admin-api";

export async function pair(page: Page, code: string) {
  await page.goto("/vincular");
  await page.getByPlaceholder("XXXX-XXXX").fill(code.replace("-", ""));
  await page.getByRole("button", { name: "Vincular" }).click();
}

export async function enterWithPin(page: Page) {
  await page.getByRole("button", { name: new RegExp(CASHIER.name, "i") }).click();
  for (const digit of CASHIER.pin) await page.getByRole("button", { name: digit, exact: true }).click();
  await page.getByRole("button", { name: "Entrar" }).click();
}

/** Tablet E2E como caja principal, con el cajero adentro y el turno abierto. */
export async function openSaleAsCashier(page: Page) {
  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page);
  await expect(page).toHaveURL(/\/venta/);
  const openShift = page.getByRole("button", { name: "Abrir turno" });
  const search = page.getByPlaceholder("Buscar producto");
  await expect(openShift.or(search)).toBeVisible({ timeout: 15_000 });
  if (await openShift.isVisible()) await openShift.click();
  await expect(search).toBeVisible();
}

/**
 * Toca un producto de la carta (busca por nombre para no depender de la categoría). Si abre el
 * modal de opciones, elige `choices` (por el texto del botón), escribe la nota y confirma.
 */
export async function addProduct(page: Page, name: string, opts: { choices?: string[]; notes?: string } = {}) {
  await page.getByPlaceholder("Buscar producto").fill(name);
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).first().click();
  if (opts.choices || opts.notes) {
    const panel = optionsPanel(page, name);
    for (const c of opts.choices ?? []) await panel.getByRole("button", { name: new RegExp(`^${c}`) }).click();
    if (opts.notes) await panel.getByLabel("Notas para cocina").fill(opts.notes);
    await panel.getByRole("button", { name: /^Listo/ }).click();
    await expect(panel).toBeHidden();
  }
  await page.getByPlaceholder("Buscar producto").fill("");
}

/** El panel de opciones (toma rápida) de un producto. */
export const optionsPanel = (page: Page, product: string) =>
  page.getByRole("region", { name: `Opciones: ${product}` });

/** En el panel abierto, elige la primera opción disponible de cada sección obligatoria y toca «Listo». */
export async function completeRequired(page: Page, product: string) {
  const panel = optionsPanel(page, product);
  await expect(panel).toBeVisible();
  const required = panel.locator("section").filter({ hasText: "Obligatorio" });
  for (let i = 0; i < (await required.count()); i++) {
    await required.nth(i).locator("button:not([disabled])").first().click();
  }
  await panel.getByRole("button", { name: "Listo", exact: true }).click();
  await expect(panel).toBeHidden();
}

/** Un frappe ya completo: dulce normal y leche entera. */
export const FRAPPE = { choices: ["Normal", "Entera"] };

export const panel = (page: Page) => page.locator("aside").last();
