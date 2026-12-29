import { expect, test, type Page } from "@playwright/test";
import { adminLogin, CASHIER, e2eDevice, MANAGER, resetAuthy, restockProduct } from "./support/admin-api";
import { authorizeWithTotp, linkAuthy } from "./support/authy";
import { addProduct, enterWithPin, FRAPPE, pair, panel, switchPerson } from "./support/pos";

test.beforeAll(async () => {
  await adminLogin();
  await resetAuthy(MANAGER.name);
  await restockProduct("Frappe de Maracumango");
});

// Si el recorrido falla a mitad, que no deje el producto agotado.
test.afterAll(async () => {
  await adminLogin();
  await restockProduct("Frappe de Maracumango");
});

const more = async (page: Page, action: RegExp) => {
  await panel(page).getByRole("button", { name: "Más opciones de la cuenta" }).click();
  await panel(page).getByRole("button", { name: action }).click();
};

test("encargado: anular sin preparar, descuento, cupones, cancelar con pagos y agotar", async ({ page }) => {
  test.setTimeout(420_000);
  const used = new Set<string>();
  const auth = (p: Page) => authorizeWithTotp(p, MANAGER.name, secret, used);

  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page, MANAGER);
  await expect(page).toHaveURL(/\/venta/);
  const openShift = page.getByRole("button", { name: "Abrir turno" });
  if (await openShift.isVisible().catch(() => false)) await openShift.click();
  const later = page.getByRole("button", { name: "Siguen agotados" });
  if (await later.isVisible().catch(() => false)) await later.click();
  const { secret } = await linkAuthy(page, used);
  await switchPerson(page, CASHIER);
  const account = panel(page);

  // ---- 1) Anular lo enviado: «No se preparó» (vuelve al inventario), con el código ----
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  await account.getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await account.getByRole("button", { name: "Anular" }).first().click();
  const voidDialog = page.getByRole("dialog");
  await voidDialog.getByRole("button", { name: "Error al tomar el pedido" }).click();
  await expect(voidDialog.getByRole("button", { name: "Anular", exact: true })).toBeDisabled();
  await voidDialog.getByRole("radio", { name: /No se preparó/ }).click();
  await voidDialog.getByRole("button", { name: "Anular", exact: true }).click();
  await auth(page);
  await expect(page.getByRole("dialog").getByText(/Anulación/)).toBeVisible(); // la comanda de anulación
  await page.getByRole("button", { name: "Ahora no" }).click();
  await expect(account.getByText("Anulado").first()).toBeVisible();
  // Toda anulada: se cancela para no dejarla abierta (salió a cocina, así que pide el código).
  await more(page, /Cancelar cuenta/);
  await page.getByRole("dialog").getByRole("button", { name: "Pedido duplicado" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar cuenta" }).click();
  await auth(page);
  await expect(page.getByText(/Cuenta #.* cancelada/)).toBeVisible();
  const voidSlip = page.getByRole("button", { name: "Ahora no" });
  if (await voidSlip.isVisible().catch(() => false)) await voidSlip.click();

  // ---- 2) Descuento del 10 % con código, y quitarlo ----
  await page.getByRole("button", { name: /Nueva cuenta/ }).first().click();
  await addProduct(page, "Frappe de Maracumango", FRAPPE);
  await more(page, /Descuento/);
  const disc = page.getByRole("dialog", { name: "Descuento" });
  await disc.getByRole("radio", { name: "10 %" }).click();
  await disc.getByRole("button", { name: "Cliente frecuente" }).click();
  await disc.getByRole("button", { name: /Aplicar descuento/ }).click();
  await auth(page);
  await expect(account.getByText("Descuento 10 %")).toBeVisible();
  await account.getByRole("button", { name: "Quitar Descuento 10 %" }).click();
  await auth(page);
  await expect(account.getByText("Descuento 10 %")).toHaveCount(0);

  // ---- 3) Cupones: PRUEBA10 y quitarlo; CHURROGRATIS agrega el regalo ----
  await more(page, /Cupón/);
  await page.getByLabel("Código del cupón").fill("prueba10");
  await page.getByRole("button", { name: /Aplicar cupón/ }).click();
  await expect(account.getByText("Cupón PRUEBA10")).toBeVisible();
  await account.getByRole("button", { name: "Quitar Cupón PRUEBA10" }).click();
  await expect(account.getByText("Cupón PRUEBA10")).toHaveCount(0);
  await more(page, /Cupón/);
  await page.getByLabel("Código del cupón").fill("NOEXISTE");
  await page.getByRole("button", { name: /Aplicar cupón/ }).click();
  await expect(page.getByText("Ese cupón no existe.")).toBeVisible();
  await page.getByLabel("Código del cupón").fill("CHURROGRATIS");
  await page.getByRole("button", { name: /Aplicar cupón/ }).click();
  await expect(account.getByText("Regalo")).toBeVisible();

  // ---- 4) Cancelar una cuenta enviada y cobrada en parte: queda en devoluciones pendientes ----
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE); // para que quede saldo
  await account.getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await account.getByRole("button", { name: /^Cobrar/ }).click();
  const pay = page.getByRole("dialog");
  await pay.getByRole("tab", { name: "Por ítems" }).click();
  await pay.getByRole("button", { name: "Más Frappe de Maracumango" }).click();
  await pay.getByRole("button", { name: "Cobrar 1 unidad" }).click();
  await expect(pay.getByText("Queda por cobrar")).toBeVisible();
  await pay.getByRole("button", { name: "Volver a la cuenta" }).click();
  await more(page, /Cancelar cuenta/);
  const cancel = page.getByRole("dialog");
  await expect(cancel.getByRole("alert")).toContainText("quedarán en devoluciones pendientes");
  await cancel.getByRole("button", { name: "Pedido duplicado" }).click();
  await cancel.getByRole("radio", { name: /Sí, ya lo preparó/ }).click();
  await cancel.getByRole("button", { name: "Cancelar cuenta" }).click();
  await auth(page);
  await expect(page.getByText(/Cuenta #.* cancelada/)).toBeVisible();
  await page.getByRole("button", { name: "Ahora no" }).click(); // la comanda de anulación

  // ---- 5) «Qué hay hoy»: agotar; en la carta sale «Agotado»; mantener presionado lo vuelve a tener ----
  await page.getByRole("button", { name: "Qué hay hoy" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Qué hay hoy" });
  await sheet.getByLabel("Buscar en qué hay hoy").fill("Maracumango");
  await sheet.getByRole("radiogroup", { name: "Estado de Frappe de Maracumango" }).getByRole("radio", { name: "Agotado" }).click();
  await expect(sheet.getByRole("radiogroup", { name: "Estado de Frappe de Maracumango" }).getByRole("radio", { name: "Agotado" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Buscar producto").fill("Maracumango");
  const tile = page.getByRole("button", { name: /^Frappe de Maracumango/ }).first();
  await expect(tile).toContainText("Agotado");
  // En PC, clic derecho = mantener presionado. Con force porque Playwright no toca un aria-disabled, una persona sí.
  await tile.click({ button: "right", force: true });
  const quick = page.getByRole("dialog", { name: "Frappe de Maracumango" });
  await quick.getByRole("button", { name: "Ya hay" }).click();
  await expect(page.getByText("Frappe de Maracumango: ya hay")).toBeVisible();
  await expect(tile).not.toContainText("Agotado");
});
