import { expect, test, type Page } from "@playwright/test";
import { adminLogin, cancelE2eOrders, CASHIER, MANAGER, resetAuthy } from "./support/admin-api";
import { addProduct, FRAPPE, openSaleAsCashier, panel, switchPerson } from "./support/pos";
import { nextTotp } from "./support/totp";

test.beforeAll(async () => {
  await adminLogin();
  await resetAuthy(MANAGER.name);
});

// Las cuentas anuladas por completo quedan abiertas: se cancelan al final.
test.afterAll(async () => {
  await adminLogin();
  await cancelE2eOrders();
});

async function typeOnNumpad(scope: ReturnType<Page["getByRole"]>, digits: string) {
  for (const d of digits) await scope.getByRole("button", { name: d, exact: true }).click();
}

/** Una cuenta con un producto ya enviado, y «Anular» sobre esa línea: pide autorización. */
async function startVoid(page: Page) {
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  const account = panel(page);
  await account.getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await account.getByRole("button", { name: "Anular" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "El cliente cambió de opinión" }).click();
  // Sin pantalla de cocina la comanda sigue sin empezar: se pregunta si ya se preparó.
  const prepared = dialog.getByRole("radio", { name: /Sí, ya lo preparó/ });
  if (await prepared.isVisible()) await prepared.click();
  await dialog.getByRole("button", { name: "Anular", exact: true }).click();
  const auth = page.getByRole("dialog", { name: /Autorización del encargado/ });
  await expect(auth).toBeVisible();
  await auth.getByRole("button", { name: MANAGER.name }).click();
  return auth;
}

test("el encargado vincula Authy y el cajero autoriza con el código y con uno de recuperación", async ({ page }) => {
  test.setTimeout(150_000);
  const used = new Set<string>();

  // 1) El encargado entra: ve el aviso y vincula Authy.
  await openSaleAsCashier(page);
  await switchPerson(page, MANAGER);
  await expect(page.getByText("Vincula Authy para autorizar desde la tablet del cajero.")).toBeVisible();
  await page.getByRole("button", { name: "Vincular", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: /Vincular Authy/ });
  await dialog.getByRole("button", { name: "Empezar" }).click();
  await dialog.getByRole("button", { name: "¿No puedes escanear?" }).click();
  const secret = (await dialog.getByTestId("totp-secret").innerText()).replace(/\s/g, "");
  await typeOnNumpad(dialog, await nextTotp(secret, used));
  await dialog.getByRole("button", { name: "Confirmar" }).click();

  dialog = page.getByRole("dialog", { name: /Guarda tus códigos de recuperación/ });
  const items = dialog.getByRole("list", { name: "Códigos de recuperación" }).getByRole("listitem");
  await expect(items).toHaveCount(10);
  const codes = await items.allInnerTexts();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Listo" }).click();
  await expect(page.getByText("Vincula Authy para autorizar desde la tablet del cajero.")).toHaveCount(0);

  // 2) El cajero anula un producto enviado: autoriza con el código de Authy.
  await switchPerson(page, CASHIER);
  let auth = await startVoid(page);
  await typeOnNumpad(auth, await nextTotp(secret, used));
  await auth.getByRole("button", { name: "Autorizar" }).click();
  await expect(auth).toBeHidden();
  await page.getByRole("button", { name: "Ahora no" }).click(); // la comanda de anulación
  await expect(panel(page).getByText("Anulado").first()).toBeVisible();

  // 3) Otra vez, con un código de recuperación.
  await page.getByRole("button", { name: /Nueva cuenta/ }).first().click();
  auth = await startVoid(page);
  await auth.getByRole("tab", { name: "Código de recuperación" }).click();
  await auth.getByLabel("Código de recuperación").fill(codes[0]);
  await auth.getByRole("button", { name: "Autorizar" }).click();
  await expect(auth).toBeHidden();
  await page.getByRole("button", { name: "Ahora no" }).click(); // la comanda de anulación
  await expect(panel(page).getByText("Anulado").first()).toBeVisible();
});
