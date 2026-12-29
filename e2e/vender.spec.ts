import { expect, test } from "@playwright/test";
import { adminLogin, createTable } from "./support/admin-api";
import { addProduct, completeRequired, FRAPPE, openSaleAsCashier, optionsPanel, panel, openCancel } from "./support/pos";

test.beforeAll(adminLogin);

test.beforeEach(async ({ page }) => {
  await openSaleAsCashier(page);
});

test("mostrador: agregar, enviar, cobrar en efectivo con cambio y cerrar", async ({ page }) => {
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  const account = panel(page);
  await expect(account.getByText("Frappe de Sandia Limon")).toBeVisible();

  await account.getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();

  await account.getByRole("button", { name: /^Cobrar/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Efectivo" }).click();
  // Recibido: el primer billete sugerido por encima del monto, para que haya cambio.
  await dialog.locator("button", { hasText: /^\$/ }).first().click();
  await dialog.getByRole("button", { name: /^Cobrar \$/ }).click();

  await expect(dialog.getByText("Cambio")).toBeVisible();
  await expect(dialog.getByText("¿Imprimir recibo?")).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cerrada/)).toBeVisible();
});

test("mesa: cobrar por ítems en dos pagos, uno con propina", async ({ page }) => {
  const tableName = await createTable();
  await page.getByRole("button", { name: "Salón" }).first().click();
  await page.getByRole("button", { name: new RegExp(tableName) }).click();

  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  await addProduct(page, "Frappe de Maracumango", FRAPPE);
  const account = panel(page);
  await account.getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();

  // Pago 1: por ítems, solo el agua grande.
  await account.getByRole("button", { name: /^Cobrar/ }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("tab", { name: "Por ítems" }).click();
  await dialog.getByRole("button", { name: "Más Frappe de Sandia Limon" }).click();
  await dialog.getByRole("button", { name: "Cobrar 1 unidad" }).click();
  await expect(dialog.getByText("Queda por cobrar")).toBeVisible();
  await dialog.getByRole("button", { name: "Volver a la cuenta" }).click();
  // La cuenta muestra qué quedó pagado.
  await expect(account.locator("li").getByText("Pagado", { exact: true })).toBeVisible();

  // Pago 2: por monto el resto, con 10 % de propina (solo en mesa).
  await account.getByRole("button", { name: /^Cobrar/ }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^10 %/ }).click();
  await dialog.getByRole("button", { name: /^Cobrar \$/ }).click();
  await expect(dialog.getByText(/propina/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cerrada/)).toBeVisible();
});

test("domicilio por WhatsApp: nombre, todo para llevar y la tarifa", async ({ page }) => {
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  const account = panel(page);
  await account.getByRole("button", { name: "Domicilio WhatsApp" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre del cliente").fill("Camila");
  await dialog.getByRole("radio", { name: /Transferencia/ }).click();
  await dialog.getByRole("button", { name: /6\.000/ }).click();
  await dialog.getByRole("button", { name: "Agregar domicilio" }).click();

  await expect(account.getByText("Domicilio", { exact: true })).toBeVisible();
  await expect(account.getByRole("textbox").first()).toHaveValue("DOMICILIO – Camila");
  await expect(account.getByText("PARA LLEVAR").first()).toBeVisible();

  // Limpieza: nada se envió, así que se cancela sin código y no queda abierta.
  await openCancel(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cuenta abierta por error" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cancelada/)).toBeVisible();
});

test("domicilio en efectivo contra entrega: sin la línea de tarifa", async ({ page }) => {
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  const account = panel(page);
  await account.getByRole("button", { name: "Domicilio WhatsApp" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Nombre del cliente").fill("Ana");
  await dialog.getByRole("radio", { name: /Efectivo contra entrega/ }).click();
  await dialog.getByRole("button", { name: "Agregar domicilio" }).click();

  await expect(account.getByRole("textbox").first()).toHaveValue("DOMICILIO – Ana (efectivo)");
  await expect(account.getByText("Domicilio", { exact: true })).toHaveCount(0);
  await expect(account.getByText("PARA LLEVAR").first()).toBeVisible();

  await openCancel(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cuenta abierta por error" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cancelada/)).toBeVisible();
});

test("frappe: abre el modal con nivel de dulce, leche y notas", async ({ page }) => {
  await addProduct(page, "Frappe de Sandia Limon", { choices: ["Bajo en dulce", "Deslactosada"], notes: "sin hielo" });
  const account = panel(page);
  await expect(account.getByText("Frappe de Sandia Limon")).toBeVisible();
  await expect(account.getByText(/Bajo en dulce/)).toBeVisible();
  await expect(account.getByText(/Deslactosada/)).toBeVisible();
  await expect(account.getByText(/sin hielo/)).toBeVisible();

  await openCancel(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cuenta abierta por error" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cancelada/)).toBeVisible();
});

test("toma rápida en mesa: anotar tres productos seguidos y completar después", async ({ page }) => {
  const tableName = await createTable();
  await page.getByRole("button", { name: "Salón" }).first().click();
  await page.getByRole("button", { name: new RegExp(tableName) }).click();

  // Los tres seguidos, sin elegir nada: quedan anotados en UNA cuenta.
  for (const p of ["Cronchy Churros", "Chiqui Cronchy", "Latte Frio"]) {
    await page.getByPlaceholder("Buscar producto").fill(p);
    await page.getByRole("button", { name: new RegExp(`^${p}`) }).first().click();
    await expect(optionsPanel(page, p)).toBeVisible();
  }
  await optionsPanel(page, "Latte Frio").getByRole("button", { name: "Cerrar opciones" }).click();
  await page.getByPlaceholder("Buscar producto").fill("");

  const account = panel(page);
  for (const p of ["Cronchy Churros", "Chiqui Cronchy", "Latte Frio"]) await expect(account.getByText(p, { exact: true })).toBeVisible();
  await expect(account.getByText(/Falta:/)).toHaveCount(3);
  await expect(account.getByRole("button", { name: /Enviar a cocina/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Cuentas abiertas/ })).toBeVisible();

  // Completar cada una tocándola.
  for (const p of ["Cronchy Churros", "Chiqui Cronchy", "Latte Frio"]) {
    await panel(page).getByText(p, { exact: true }).click();
    await completeRequired(page, p);
  }
  await expect(panel(page).getByText(/Falta:/)).toHaveCount(0);
  await panel(page).getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();

  // Cobrar y cerrar: el recorrido no deja la mesa abierta.
  await panel(page).getByRole("button", { name: /^Cobrar/ }).click();
  const pay = page.getByRole("dialog");
  await pay.getByRole("button", { name: "Efectivo" }).click();
  await pay.getByRole("button", { name: "Exacto" }).click();
  await pay.getByRole("button", { name: /^Cobrar \$/ }).click();
  await pay.getByRole("button", { name: "Cerrar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cerrada/)).toBeVisible();
});

test("rappi: abrir con código, sin cocina, cobrar con Rappi y cerrar", async ({ page }) => {
  const account = panel(page);
  await account.getByRole("radio", { name: "Rappi" }).click();
  await account.getByLabel("Código del pedido en Rappi (opcional)").fill("RP-12345");
  await account.getByLabel("Código del pedido en Rappi (opcional)").press("Enter");
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);

  await expect(account.getByRole("button", { name: /Enviar a cocina/ })).toHaveCount(0);
  await account.getByRole("button", { name: /^Cobrar/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Efectivo" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Rappi por cobrar" }).click();
  await dialog.getByRole("button", { name: /^Cobrar \$/ }).click();
  await dialog.getByRole("button", { name: "Cerrar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cerrada/)).toBeVisible();
});

test("cancelar una cuenta que no envió nada, sin código", async ({ page }) => {
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  await openCancel(page);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cuenta abierta por error" }).click();
  await dialog.getByRole("button", { name: "Cancelar cuenta" }).click();
  await expect(page.getByText(/Cuenta #.* cancelada/)).toBeVisible();
});
