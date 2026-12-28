import { expect, type Page } from "@playwright/test";
import { nextTotp } from "./totp";

/**
 * Con el encargado logueado y el aviso «Vincula Authy» en pantalla: vincula Authy y devuelve el
 * secreto y los códigos de recuperación. `used` lleva los TOTP ya gastados.
 */
export async function linkAuthy(page: Page, used: Set<string>): Promise<{ secret: string; codes: string[] }> {
  await page.getByRole("button", { name: "Vincular", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: /Vincular Authy/ });
  await dialog.getByRole("button", { name: "Empezar" }).click();
  await dialog.getByRole("button", { name: "¿No puedes escanear?" }).click();
  const secret = (await dialog.getByTestId("totp-secret").innerText()).replace(/\s/g, "");
  for (const d of await nextTotp(secret, used)) await dialog.getByRole("button", { name: d, exact: true }).click();
  await dialog.getByRole("button", { name: "Confirmar" }).click();
  dialog = page.getByRole("dialog", { name: /Guarda tus códigos de recuperación/ });
  const items = dialog.getByRole("list", { name: "Códigos de recuperación" }).getByRole("listitem");
  await expect(items).toHaveCount(10);
  const codes = await items.allInnerTexts();
  await dialog.getByRole("checkbox").check();
  await dialog.getByRole("button", { name: "Listo" }).click();
  return { secret, codes };
}

/** En el diálogo «Autorización del encargado»: elige al encargado y escribe un TOTP nuevo. */
export async function authorizeWithTotp(page: Page, manager: string, secret: string, used: Set<string>) {
  const auth = page.getByRole("dialog", { name: /Autorización del encargado/ });
  await expect(auth).toBeVisible();
  await auth.getByRole("button", { name: manager }).click();
  for (const d of await nextTotp(secret, used)) await auth.getByRole("button", { name: d, exact: true }).click();
  await auth.getByRole("button", { name: "Autorizar" }).click();
  await expect(auth).toBeHidden();
}
