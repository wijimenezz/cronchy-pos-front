import { expect, test, type Page } from "@playwright/test";
import { adminLogin, CASHIER, e2eDevice, MANAGER, resetAuthy } from "./support/admin-api";
import { authorizeWithTotp, linkAuthy } from "./support/authy";
import { addProduct, enterWithPin, FRAPPE, pair, panel, switchPerson, openCancel } from "./support/pos";

test.beforeAll(async () => {
  await adminLogin();
  await resetAuthy(MANAGER.name);
});

const sheet = (page: Page) => page.getByRole("dialog", { name: "Registrar movimiento" });

/** Responde el `window.prompt` del motivo. */
const answerPrompt = (page: Page, text: string) => page.once("dialog", (d) => void d.accept(text));

test("caja: movimientos, gastos, catálogo, pagar domicilio y el atajo", async ({ page }) => {
  test.setTimeout(300_000);
  const used = new Set<string>();

  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page, MANAGER);
  await expect(page).toHaveURL(/\/venta/);
  const openShift = page.getByRole("button", { name: "Abrir turno" });
  if (await openShift.isVisible().catch(() => false)) await openShift.click();
  const { secret } = await linkAuthy(page, used);

  // ---- El cajero: otro ingreso sin código; retiro y anularlo con el código del encargado ----
  await switchPerson(page, CASHIER);
  await page.getByRole("button", { name: "Caja" }).click();
  await page.getByRole("button", { name: "Otro ingreso" }).click();
  await sheet(page).getByLabel("Monto").fill("5000");
  await sheet(page).getByRole("button", { name: "Venta de cartón" }).click();
  await sheet(page).getByRole("button", { name: /^Registrar otro ingreso/ }).click();
  await expect(page.getByText("Otro ingreso registrado")).toBeVisible();

  await page.getByRole("button", { name: "Retiro" }).click();
  await sheet(page).getByLabel("Monto").fill("10000");
  await sheet(page).getByRole("button", { name: "Consignación" }).click();
  await sheet(page).getByRole("button", { name: /^Registrar retiro/ }).click();
  await authorizeWithTotp(page, MANAGER.name, secret, used);
  await expect(page.getByText("Retiro registrado")).toBeVisible();

  const retiro = page.getByRole("listitem").filter({ hasText: "Retiro" }).filter({ hasText: "Consignación" }).filter({ hasNotText: "Anulado" }).first();
  answerPrompt(page, "Prueba: anular retiro");
  await retiro.getByRole("button", { name: "Anular" }).click();
  await authorizeWithTotp(page, MANAGER.name, secret, used);
  await expect(page.getByText("Movimiento anulado")).toBeVisible();

  // ---- El encargado (actúa directo): gastos, externo, catálogo ----
  await page.getByRole("link", { name: /Volver a vender/ }).click();
  await switchPerson(page, MANAGER);
  await page.getByRole("button", { name: "Caja" }).click();
  await page.getByRole("tab", { name: "Gastos" }).click();

  // Gasto de caja: un insumo y una línea libre, con proveedor y documento.
  await page.getByRole("button", { name: "Nuevo gasto de caja" }).click();
  await sheet(page).getByLabel("Motivo del gasto").fill("Compra en la plaza (prueba)");
  await sheet(page).getByLabel("Buscar insumo").fill("Fresa");
  await sheet(page).getByRole("button", { name: /^Fresa/ }).click();
  await sheet(page).getByLabel("Cantidad de Fresa").fill("2");
  await sheet(page).getByLabel("Monto de Fresa").fill("20000");
  await sheet(page).getByRole("button", { name: "Línea libre" }).click();
  await sheet(page).getByLabel("Monto de Línea libre").fill("5000");
  await sheet(page).getByLabel("Proveedor").selectOption({ label: "Colanta (prueba)" });
  await sheet(page).getByLabel("Documento").selectOption("paper_invoice");
  await sheet(page).getByLabel("Número del documento").fill("F-001");
  await sheet(page).getByRole("button", { name: /^Registrar gasto/ }).click();
  await expect(page.getByText("Gasto registrado")).toBeVisible();

  // Gasto con «Solo tengo el total»: la API propone el reparto.
  await page.getByRole("button", { name: "Nuevo gasto de caja" }).click();
  await sheet(page).getByLabel("Motivo del gasto").fill("Factura con solo el total (prueba)");
  for (const s of ["Fresa", "Banano"]) {
    await sheet(page).getByLabel("Buscar insumo").fill(s);
    await sheet(page).getByRole("button", { name: new RegExp(`^${s}`) }).click();
    await sheet(page).getByLabel(`Cantidad de ${s}`).fill("1");
  }
  await sheet(page).getByLabel("Solo tengo el total").check();
  await sheet(page).getByLabel("Total de la factura").fill("30000");
  await sheet(page).getByRole("button", { name: "Proponer reparto" }).click();
  await expect(sheet(page).getByText("estimado").first()).toBeVisible();
  await sheet(page).getByRole("button", { name: /^Registrar gasto/ }).click();
  await expect(page.getByText("Gasto registrado")).toBeVisible();

  // Gasto externo.
  await page.getByRole("button", { name: "Gasto externo" }).click();
  const ext = page.getByRole("dialog", { name: "Gasto externo" });
  await ext.getByRole("button", { name: "Línea libre" }).click();
  await ext.getByLabel("Monto de Línea libre").fill("50000");
  await ext.getByRole("button", { name: /^Registrar gasto externo/ }).click();
  await expect(page.getByText("Gasto externo registrado")).toBeVisible();

  // Catálogo: un insumo de prueba FIJO (se crea solo la primera vez): editar, desactivar y
  // activar. Termina desactivado, para no ensuciar el catálogo.
  const SUP = "Insumo de prueba E2E";
  await page.getByRole("tab", { name: "Catálogo" }).click();
  await page.getByRole("tab", { name: "Insumos" }).click();
  await page.getByLabel("Ver desactivados").check();
  await page.getByLabel("Buscar en el catálogo").fill(SUP);
  const supplies = page.getByRole("list", { name: "Insumos" });
  const row = supplies.getByRole("listitem").filter({ hasText: SUP });
  await expect(row.or(supplies.getByText("Sin resultados."))).toBeVisible();
  if ((await row.count()) === 0) {
    await page.getByRole("button", { name: "Nuevo insumo" }).click();
    await page.getByLabel("Nombre del insumo").fill(SUP);
    await page.getByLabel("Categoría del insumo").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Crear insumo" }).click();
  }
  await expect(row).toHaveCount(1);
  const activate = row.getByRole("button", { name: `Activar ${SUP}`, exact: true });
  if (await activate.isVisible()) await activate.click();
  await row.getByRole("button", { name: `Editar ${SUP}`, exact: true }).click();
  await page.getByLabel(`Nombre de ${SUP}`, { exact: true }).fill(`${SUP} 2`);
  await page.getByRole("button", { name: "Guardar" }).click();
  await row.getByRole("button", { name: `Editar ${SUP} 2`, exact: true }).click();
  await page.getByLabel(`Nombre de ${SUP} 2`, { exact: true }).fill(SUP);
  await page.getByRole("button", { name: "Guardar" }).click();
  await row.getByRole("button", { name: `Desactivar ${SUP}`, exact: true }).click();
  await expect(row.getByText("Desactivado")).toBeVisible();
  await page.getByLabel("Ver desactivados").uncheck();
  await expect(row).toHaveCount(0);

  // ---- Pagar domicilio al cerrar un domicilio por WhatsApp pagado ----
  await page.getByRole("link", { name: /Volver a vender/ }).click();
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  const account = panel(page);
  await account.getByRole("button", { name: "Domicilio WhatsApp" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Nombre del cliente").fill("Ana E2E");
  await dlg.getByRole("radio", { name: /Transferencia/ }).click();
  await dlg.getByRole("button", { name: /6\.000/ }).click();
  await dlg.getByRole("button", { name: "Agregar domicilio" }).click();
  await account.getByRole("button", { name: /Enviar a cocina/ }).click();
  await page.getByRole("button", { name: "Ahora no" }).click();
  await account.getByRole("button", { name: /^Cobrar/ }).click();
  const pay = page.getByRole("dialog");
  await pay.getByRole("button", { name: "Efectivo" }).click();
  await pay.getByRole("button", { name: "Exacto" }).click();
  await pay.getByRole("button", { name: /^Cobrar \$/ }).click();
  await pay.getByRole("button", { name: "Cerrar cuenta" }).click();
  const payout = page.getByRole("dialog", { name: "Pagar domicilio" });
  await expect(payout).toBeVisible();
  await payout.getByRole("button", { name: /Pagar .* al domiciliario/ }).click();
  await expect(page.getByText(/Pago al domiciliario registrado/)).toBeVisible();

  // ---- El atajo desde la venta no pierde la cuenta abierta ----
  await addProduct(page, "Frappe de Maracumango", FRAPPE);
  await page.getByRole("button", { name: "Registrar movimiento" }).click();
  await sheet(page).getByLabel("Monto").fill("2000");
  await sheet(page).getByLabel("Motivo").fill("Sobrante (prueba)");
  await sheet(page).getByRole("button", { name: /^Registrar otro ingreso/ }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(panel(page).getByText("Frappe de Maracumango")).toBeVisible();
  await openCancel(page);
  await page.getByRole("dialog").getByRole("button", { name: "Cuenta abierta por error" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar cuenta" }).click();
});

const pesos = (s: string | null) => Number((s ?? "").replace(/\D/g, ""));

test("compras por proveedor: presentación, «¿Qué llegó?» y totales de la semana y el mes", async ({ page }) => {
  test.setTimeout(240_000);
  const tag = Date.now().toString(36).slice(-4);
  // Presentación y producto de proveedor FIJOS: se crean solo la primera vez.
  const caja = "Caja E2E";

  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Caja principal/ }).click();
  await enterWithPin(page, MANAGER);
  await expect(page).toHaveURL(/\/venta/);
  const later = page.getByRole("button", { name: "Después" });
  if (await later.isVisible().catch(() => false)) await later.click();
  const openShift = page.getByRole("button", { name: "Abrir turno" });
  if (await openShift.isVisible().catch(() => false)) await openShift.click();
  await page.getByRole("button", { name: "Caja" }).click();

  // ---- Catálogo: la presentación «Caja E2E» de Fresa y el producto en el proveedor ----
  await page.getByRole("tab", { name: "Catálogo" }).click();
  await page.getByRole("tab", { name: "Insumos" }).click();
  await page.getByLabel("Buscar en el catálogo").fill("Fresa");
  await page.getByRole("list", { name: "Insumos" }).getByRole("button", { name: /^Fresa / }).click();
  const presentations = page.getByLabel("Presentaciones de Fresa");
  const cajaRow = presentations.getByText(/^Caja E2E =/);
  await expect(presentations.getByRole("button", { name: "Crear presentación" })).toBeVisible();
  if ((await cajaRow.count()) === 0) {
    await presentations.getByLabel("Nombre de la presentación").fill(caja);
    await presentations.getByLabel("Cuánto trae").fill("12");
    await presentations.getByRole("button", { name: "Crear presentación" }).click();
  }
  await expect(cajaRow).toBeVisible();

  await page.getByRole("tab", { name: "Proveedores" }).click();
  await page.getByRole("list", { name: "Proveedores" }).getByRole("button", { name: /^Colanta \(prueba\)/ }).click();
  const products = page.getByLabel("Productos de Colanta (prueba)");
  await expect(products.getByRole("button", { name: "Agregar producto" })).toBeVisible();
  const alias = products.getByText(`Fresa · ${caja}`, { exact: true });
  if ((await alias.count()) === 0) {
    await products.getByLabel("Insumo del producto").selectOption({ label: "Fresa" });
    await products.getByLabel("Presentación del producto").selectOption({ label: caja });
    await products.getByRole("button", { name: "Agregar producto" }).click();
  }
  await expect(alias).toBeVisible();

  // ---- Totales antes ----
  await page.getByRole("tab", { name: "Gastos" }).click();
  const week = page.getByRole("button", { name: "Gastos de esta semana" });
  await expect(week).toContainText("Externos");
  const before = pesos(await week.locator("span").nth(1).textContent());

  // ---- Gasto de caja: marcar lo que llegó ----
  await page.getByRole("button", { name: "Nuevo gasto de caja" }).click();
  await sheet(page).getByLabel("Motivo del gasto").fill(`Pedido Colanta ${tag} (prueba)`);
  await sheet(page).getByLabel("Proveedor").selectOption({ label: "Colanta (prueba)" });
  const label = `Fresa · ${caja}`;
  await sheet(page).getByLabel("Productos del proveedor").getByRole("listitem").filter({ hasText: label }).getByRole("checkbox").check();
  await sheet(page).getByLabel(`Cantidad de ${label}`).fill("3");
  await sheet(page).getByLabel(`Monto de ${label}`).fill("36000");
  await expect(sheet(page).getByText(caja, { exact: true })).toBeVisible(); // la cantidad se lee en cajas
  await sheet(page).getByRole("button", { name: /^Registrar gasto/ }).click();
  await expect(page.getByText("Gasto registrado")).toBeVisible();

  // La próxima compra lo trae con la última cantidad y el último precio.
  await page.getByRole("button", { name: "Nuevo gasto de caja" }).click();
  await sheet(page).getByLabel("Proveedor").selectOption({ label: "Colanta (prueba)" });
  const row = sheet(page).getByLabel("Productos del proveedor").getByRole("listitem").filter({ hasText: label });
  await expect(row).toContainText("última: 3");
  await row.getByRole("checkbox").check();
  await expect(sheet(page).getByLabel(`Monto de ${label}`)).toHaveValue("36.000");
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toBeHidden();

  // ---- Un gasto externo sube los totales (caja + externos) ----
  await expect.poll(async () => pesos(await week.locator("span").nth(1).textContent())).toBe(before + 36000);
  await page.getByRole("button", { name: "Gasto externo" }).click();
  const ext = page.getByRole("dialog", { name: "Gasto externo" });
  await ext.getByRole("button", { name: "Línea libre" }).click();
  await ext.getByLabel("Monto de Línea libre").fill("10000");
  await ext.getByRole("button", { name: /^Registrar gasto externo/ }).click();
  await expect(page.getByText("Gasto externo registrado")).toBeVisible();
  await expect.poll(async () => pesos(await week.locator("span").nth(1).textContent())).toBe(before + 46000);
  await week.click();
  await expect(page.getByText("Sin categoría").or(page.getByRole("listitem").filter({ hasText: "$" })).first()).toBeVisible();

  // ---- El cajero no ve los totales ----
  await page.getByRole("link", { name: /Volver a vender/ }).click();
  await switchPerson(page, CASHIER);
  await page.getByRole("button", { name: "Caja" }).click();
  await page.getByRole("tab", { name: "Gastos" }).click();
  await expect(page.getByRole("button", { name: "Nuevo gasto de caja" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Gastos de esta semana" })).toHaveCount(0);
});
