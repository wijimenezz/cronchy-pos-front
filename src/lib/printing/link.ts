/**
 * El deep link que entrega un ticket armado al sistema operativo.
 *
 * Mismo contrato que `cronchy-pedidos` (`src/lib/impresion/enlace.ts`): en la tablet lo atiende
 * la app `com.pos.bluetoothprinter` (`PrintRawActivity`) y en Windows el handler registrado por
 * `scripts/impresion-windows/instalar.ps1`. Ninguno sabe qué es un pedido: reciben bytes.
 *
 * **No cambies el esquema ni el formato sin cambiar antes los dos handlers.**
 */
export const ESQUEMA_IMPRESION = "cronchyprinter";
const VERSION = 1;

/** base64url sin relleno, en el navegador (aquí no hay `Buffer`). */
export function base64url(bytes: Uint8Array): string {
  let binario = "";
  const BLOQUE = 0x8000;
  for (let i = 0; i < bytes.length; i += BLOQUE) {
    binario += String.fromCharCode(...bytes.subarray(i, i + BLOQUE));
  }
  return btoa(binario).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function enlaceImpresion(bytes: Uint8Array): string {
  return `${ESQUEMA_IMPRESION}://raw?v=${VERSION}&d=${base64url(bytes)}`;
}

/**
 * Abre el enlace con un `<a>` invisible.
 *
 * **Debe llamarse dentro del toque del usuario.** Chrome bloquea en silencio un protocolo
 * externo sin gesto reciente; por eso el POS muestra un botón "Imprimir" después de cada
 * respuesta de la API en vez de imprimir solo.
 */
export function dispararImpresion(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}
