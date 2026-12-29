import { expect, test } from "@playwright/test";
import { adminLogin, CASHIER, e2eDevice, MANAGER, resetAuthy } from "./support/admin-api";
import { authorizeWithTotp, linkAuthy } from "./support/authy";
import { addProduct, enterWithPin, FRAPPE, pair, panel, switchPerson } from "./support/pos";

/**
 * Arqueo a ciegas de punta a punta. CIERRA el turno de hoy: después la venta queda en
 * «Caja cerrada por hoy». Se corre aparte con `pnpm test:e2e:caja`.
 */
test.beforeAll(async () => {
  await adminLogin();
  await resetAuthy(MANAGER.name);
});

test("arqueo: contar a ciegas, corregir un pago, cerrar con motivo y ver el resumen", async ({ page }) => {
  test.setTimeout(240_000);
  const used = new Set<string>();

  // Entrar como cajero. Si un intento anterior dejó el arqueo empezado, se sigue desde ahí.
  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page);
  await expect(page).toHaveURL(/\/venta/);
  const closedToday = page.getByText("Caja cerrada por hoy");
  const counting = page.getByText("La caja se está contando");
  const openShift = page.getByRole("button", { name: "Abrir turno" });
  const search = page.getByPlaceholder("Buscar producto");
  // Un turno de otra jornada no deja vender: se cierra con el arqueo, sin venta previa.
  const stale = page.getByRole("link", { name: "Cerrar el turno anterior" });
  await expect(closedToday.or(counting).or(openShift).or(search).or(stale).first()).toBeVisible({ timeout: 15_000 });
  test.skip(await closedToday.isVisible(), "La caja de hoy ya se cerró: el arqueo se prueba mañana, con el turno nuevo.");
  const alreadyCounting = await counting.isVisible();
  const isStale = await stale.isVisible();

  if (!alreadyCounting && !isStale) {
    if (await openShift.isVisible()) await openShift.click();
    // Una venta en efectivo para que haya algo que contar.
    await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
    const account = panel(page);
    await account.getByRole("button", { name: /Enviar a cocina/ }).click();
    await page.getByRole("button", { name: "Ahora no" }).click();
    await account.getByRole("button", { name: /^Cobrar/ }).click();
    const pay = page.getByRole("dialog");
    await pay.getByRole("button", { name: "Efectivo" }).click();
    await pay.getByRole("button", { name: "Exacto" }).click();
    await pay.getByRole("button", { name: /^Cobrar \$/ }).click();
    await pay.getByRole("button", { name: "Cerrar cuenta" }).click();
  }

  // El encargado vincula Authy; vuelve el cajero.
  await switchPerson(page, MANAGER);
  const { secret } = await linkAuthy(page, used);
  await switchPerson(page, CASHIER);

  // Caja → Arqueo → iniciar (o continuar), autoriza el encargado.
  await page.getByRole("button", { name: "Caja" }).click();
  await expect(page).toHaveURL(/\/caja/);
  await page.getByRole("tab", { name: "Arqueo" }).click();
  if (alreadyCounting) {
    await page.getByRole("button", { name: "Continuar arqueo" }).click();
  } else {
    await page.getByRole("button", { name: "Iniciar arqueo" }).click();
    // La API revisa primero las cuentas abiertas: si hay, se dejan para el siguiente turno.
    const leave = page.getByRole("button", { name: "Dejarlas para el siguiente turno" });
    const authDialog = page.getByRole("dialog", { name: /Autorización del encargado/ });
    await expect(leave.or(authDialog).first()).toBeVisible();
    if (await leave.isVisible()) await leave.click();
  }
  await authorizeWithTotp(page, MANAGER.name, secret, used);
  await expect(page.getByRole("button", { name: "Ver resultado" })).toBeVisible();

  // Contar a ciegas con la grilla: 1 billete de $50.000 y $1.000 en Bold.
  await page.getByLabel("Billetes de $ 50.000").fill("1");
  await page.getByLabel("Transferencia (Bold)").fill("1000");
  await page.getByRole("button", { name: "Ver resultado" }).click();
  await expect(page.getByRole("cell", { name: "Esperado" }).or(page.getByText("Esperado")).first()).toBeVisible();

  // Corregir el método de un pago.
  await page.getByText("Corregir el método de un pago").click();
  await page.getByRole("button", { name: /Cambiar a/ }).first().click();
  await page.getByRole("button", { name: "Transferencia (Bold)" }).last().click();
  await page.getByLabel("Motivo", { exact: true }).fill("Prueba: era Bold");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText(/Método corregido/)).toBeVisible();

  // Recontar y cerrar con motivo.
  await page.getByRole("button", { name: "Recontar" }).click();
  await page.getByRole("button", { name: "Ver resultado" }).click();
  await page.getByLabel("Motivo de la diferencia (obligatorio)").fill("Prueba automática de arqueo");
  await page.getByRole("button", { name: "Cerrar la caja" }).click();
  await expect(page.getByText("Prueba automática de arqueo")).toBeVisible({ timeout: 15_000 });

  // La venta queda en «Caja cerrada por hoy» (o, si era el turno de ayer, lista para abrir el de hoy).
  await page.getByRole("link", { name: /Volver a vender/ }).click();
  await expect(isStale ? page.getByRole("button", { name: "Abrir turno" }) : page.getByText("Caja cerrada por hoy")).toBeVisible();
});

test("historial: el encargado ve el resumen de un turno cerrado", async ({ page }) => {
  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page, MANAGER);
  await expect(page).toHaveURL(/\/venta/);
  await page.getByRole("button", { name: "Caja" }).click();
  await page.getByRole("tab", { name: "Historial" }).click();
  // Con la sesión del encargado no pide código: lo autoriza su propia sesión.
  await page.getByRole("button", { name: "Ver resumen" }).first().click();
  const summary = page.getByRole("region", { name: "Resumen del turno" });
  await expect(summary).toBeVisible();
  await expect(summary.getByText("Esperado").first()).toBeVisible();
  await expect(summary.getByRole("button", { name: "Imprimir cierre" })).toBeVisible();
});

test("historial: el cajero ve que es solo para el encargado", async ({ page }) => {
  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page, CASHIER);
  await page.getByRole("button", { name: "Caja" }).click();
  await page.getByRole("tab", { name: "Historial" }).click();
  await expect(page.getByText(/El historial de caja lo ve el encargado/)).toBeVisible();
});
