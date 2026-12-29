import { expect, test, type Page } from "@playwright/test";
import { createWebOrder, type WebOrderOptions } from "../scripts/lib/web-order.mts";
import { adminLogin, closeWebOrders, e2eDevice, resetOnlineOrders } from "./support/admin-api";
import { addProduct, enterWithPin, FRAPPE, openSaleAsCashier, pair } from "./support/pos";

const created: string[] = [];
const newOrder = async (opts: WebOrderOptions) => {
  const o = await createWebOrder({ customerName: "Cliente E2E", ...opts });
  created.push(o.id);
  return o;
};

test.beforeAll(async () => {
  await adminLogin();
  await resetOnlineOrders();
});
// Ningún pedido web de prueba queda vivo (abiertos estorban el arqueo).
test.afterAll(async () => {
  await adminLogin();
  await closeWebOrders(created);
  await resetOnlineOrders();
});

/** WhatsApp no se abre en la prueba: se guardan los links que la app intentó abrir. */
async function stubWhatsApp(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(url));
      return window;
    }) as typeof window.open;
  });
}
const openedLinks = (page: Page) => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);

const card = (page: Page, displayNumber: string) => page.getByRole("button", { name: `Pedido ${displayNumber}`, exact: true });
const column = (page: Page, title: string) => page.getByRole("region", { name: title });
const detail = (page: Page) => page.getByRole("dialog", { name: /^Pedido #/ });

async function goToOrders(page: Page) {
  await page.getByRole("button", { name: /^Pedidos web/ }).first().click();
  await expect(page).toHaveURL(/\/pedidos/);
}

test.beforeEach(async ({ page }) => {
  await stubWhatsApp(page);
});

test("domicilio por transferencia: aviso, comprobante, aceptar, domiciliario, despachar y entregar", async ({ page }) => {
  await openSaleAsCashier(page);
  const o = await newOrder({ channel: "delivery", payment: "transfer" });

  // Suena y avisa en la venta.
  await expect(page.getByRole("alert").filter({ hasText: /pedido(s)? web/i })).toBeVisible({ timeout: 15_000 });
  await goToOrders(page);
  await expect(column(page, "Sin aceptar").getByText("Transferencia · por verificar").first()).toBeVisible();
  await card(page, o.displayNumber).click();

  const d = detail(page);
  await expect(d.getByRole("img", { name: "Comprobante de la transferencia" })).toBeVisible();
  await expect(d.getByRole("button", { name: "Aceptar pedido" })).toBeDisabled();
  await d.getByRole("button", { name: "Llegó el dinero" }).click();
  await expect(page.getByText("Pago verificado")).toBeVisible();
  await d.getByRole("button", { name: "Aceptar pedido" }).click();
  await expect(page.getByText(`Pedido ${o.displayNumber} aceptado`)).toBeVisible();
  await expect.poll(async () => (await openedLinks(page)).some((u) => /wa\.me|whatsapp/.test(u))).toBe(true);

  // La tarjeta (sin abrirla): método, pedido + domicilio = total, y cuánto se le paga al domi.
  await page.keyboard.press("Escape");
  const prep = column(page, "En preparación").locator("li").filter({ has: card(page, o.displayNumber) });
  await expect(prep).toContainText("Transferencia ✓");
  await expect(prep).toContainText("Pedido");
  await expect(prep).toContainText("Domicilio");
  await expect(prep).toContainText("Total");

  // «Pedir domiciliario» desde la tarjeta abre de una la lista.
  await prep.getByRole("button", { name: "Pedir domiciliario" }).click();
  await page.getByRole("dialog", { name: /domicilio\?/ }).getByRole("button").filter({ hasText: /Domicilios/ }).first().click();
  await expect(page.getByText("Domiciliario pedido").first()).toBeVisible();
  await card(page, o.displayNumber).click();
  await d.getByRole("button", { name: "Despachar" }).click();
  await expect(page.getByText("Salió el domiciliario")).toBeVisible();
  await expect(d.getByRole("button", { name: "Avisar al cliente" })).toBeVisible(); // sugerido: «en camino»
  await d.getByRole("button", { name: "Entregado", exact: true }).click();
  await expect(page.getByText("Domicilio entregado")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(column(page, "Terminados").getByRole("button", { name: `Pedido ${o.displayNumber}`, exact: true })).toBeVisible();
});

test("recoger en efectivo: aceptar desde la tarjeta, «Listo», cobrar y entregar", async ({ page }) => {
  await openSaleAsCashier(page);
  const o = await newOrder({ channel: "pickup", payment: "cash" });
  await goToOrders(page);
  const newCol = column(page, "Sin aceptar");
  await expect(newCol.locator("li").filter({ has: card(page, o.displayNumber) })).toContainText("Efectivo");
  await newCol.locator("li").filter({ has: card(page, o.displayNumber) }).getByRole("button", { name: "Aceptar" }).click();
  const prep = column(page, "En preparación").locator("li").filter({ has: card(page, o.displayNumber) });
  await prep.getByRole("button", { name: "Listo" }).click();
  const out = column(page, "En camino / Listos").locator("li").filter({ has: card(page, o.displayNumber) });
  await out.getByRole("button", { name: "Cobrar y entregar" }).click();
  await detail(page).getByRole("button", { name: /^Cobrar .* y entregar/ }).click();
  const pay = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Efectivo" }) });
  await pay.getByRole("button", { name: "Efectivo" }).click();
  await pay.getByRole("button", { name: "Exacto" }).click();
  await pay.getByRole("button", { name: /^Cobrar \$/ }).click();
  await page.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(page.getByText(`Pedido ${o.displayNumber} entregado`)).toBeVisible();
});

test("corregir en la venta antes de aceptar, y rechazar otro", async ({ page }) => {
  await openSaleAsCashier(page);
  const o = await newOrder({ channel: "pickup", payment: "cash" });
  await goToOrders(page);
  await card(page, o.displayNumber).click();
  await detail(page).getByRole("link", { name: "Corregir" }).click();
  await expect(page.getByText(`Corrigiendo pedido web ${o.displayNumber}`)).toBeVisible();
  await addProduct(page, "Frappe de Sandia Limon", FRAPPE);
  await expect(page.locator("aside").last().getByText("Frappe de Sandia Limon")).toBeVisible();
  await expect(page.locator("aside").last().getByRole("button", { name: /Enviar a cocina/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Volver al pedido" }).click();
  await expect(detail(page).getByText("Frappe de Sandia Limon")).toBeVisible();
  await detail(page).getByRole("button", { name: "Aceptar pedido" }).click();
  await expect(page.getByText(`Pedido ${o.displayNumber} aceptado`)).toBeVisible();
  await page.keyboard.press("Escape");

  const r = await newOrder({ channel: "delivery", payment: "cash" });
  await card(page, r.displayNumber).click();
  await detail(page).getByRole("button", { name: "Más opciones del pedido" }).click();
  await detail(page).getByRole("button", { name: "Rechazar pedido" }).click();
  const rej = page.getByRole("dialog", { name: /Rechazar el pedido/ });
  await rej.getByRole("radio", { name: "No contestó" }).first().click();
  await rej.getByRole("radiogroup", { name: "Motivo del rechazo" }).getByRole("radio", { name: "Fuera de cobertura" }).click();
  await rej.getByRole("button", { name: "Rechazar pedido" }).click();
  await expect(page.getByText(`Pedido ${r.displayNumber} rechazado`)).toBeVisible();
});

test("programado: «A cocina ya»; pausar la web y el tiempo estimado", async ({ page }) => {
  await openSaleAsCashier(page);
  const o = await newOrder({ channel: "delivery", payment: "cash", scheduled: true });
  await goToOrders(page);
  await expect(card(page, o.displayNumber)).toContainText(/\d/);
  await card(page, o.displayNumber).click();
  await detail(page).getByRole("button", { name: "Aceptar pedido" }).click();
  await expect(detail(page).getByText(/La comanda sale sola a cocina/)).toBeVisible();
  await detail(page).getByRole("button", { name: "A cocina ya" }).click();
  await expect(page.getByText("Enviado a cocina")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Pausar" }).click();
  await page.getByRole("dialog", { name: /Pausar/ }).getByRole("radio", { name: "Cocina llena" }).click();
  await page.getByRole("dialog", { name: /Pausar/ }).getByRole("button", { name: "Pausar" }).click();
  await expect(page.getByRole("banner").getByText("Web pausada", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reanudar" }).click();
  await expect(page.getByRole("banner").getByText("Web abierta", { exact: true })).toBeVisible();
  const est = page.getByRole("radiogroup", { name: "Tiempo estimado" });
  await est.getByRole("radio", { name: "25–30" }).click();
  await expect(est.getByRole("radio", { name: "25–30" })).toHaveAttribute("aria-checked", "true");
  await est.getByRole("radio", { name: "20–25" }).click();
  await expect(est.getByRole("radio", { name: "20–25" })).toHaveAttribute("aria-checked", "true");
});

test("el teléfono del mesero no ve «Pedidos»", async ({ page }) => {
  await pair(page, await e2eDevice("pos"));
  await page.getByRole("button", { name: /Mesero/ }).click();
  await enterWithPin(page);
  await expect(page).toHaveURL(/\/venta/);
  await expect(page.getByRole("button", { name: /^Pedidos web/ })).toHaveCount(0);
  await page.goto("/pedidos");
  await expect(page.getByText("Los pedidos web se atienden desde la tablet principal.")).toBeVisible();
});
