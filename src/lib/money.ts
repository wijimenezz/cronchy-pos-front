const cop = new Intl.NumberFormat("es-CO", {
  style: "currency",
  currency: "COP",
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
});

/**
 * Formatea pesos COP enteros: `12500` → `$ 12.500`.
 * Solo formatea: el POS nunca calcula precios, impuestos ni cambio.
 */
export function formatCOP(amount: number): string {
  return cop.format(amount).replace(/ /g, " ");
}
