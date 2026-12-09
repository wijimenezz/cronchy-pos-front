/** La API manda instantes en UTC; el negocio vive en Bogotá. */
export const TIMEZONE = "America/Bogota";

const hora = new Intl.DateTimeFormat("es-CO", {
  timeZone: TIMEZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const fechaHora = new Intl.DateTimeFormat("es-CO", {
  timeZone: TIMEZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** "3:42 p. m." → "3:42 pm" (más corto y sin puntos, para el papel y la UI). */
function limpiar(texto: string): string {
  return texto
    .replace(/ | /g, " ")
    .replace(/a\.\s?m\./i, "am")
    .replace(/p\.\s?m\./i, "pm");
}

export function horaCorta(iso: string | Date): string {
  return limpiar(hora.format(new Date(iso)));
}

export function fechaHoraCorta(iso: string | Date): string {
  return limpiar(fechaHora.format(new Date(iso))).replace(",", "");
}

/** Minutos transcurridos desde `iso` hasta `ahora`, nunca negativos. */
export function minutosDesde(iso: string, ahora: Date = new Date()): number {
  return Math.max(0, Math.floor((ahora.getTime() - new Date(iso).getTime()) / 60000));
}

/** "4 min", "1 h 05 min". Para el cajón de cuentas abiertas. */
export function duracionCorta(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${h} h ${String(m).padStart(2, "0")} min`;
}
