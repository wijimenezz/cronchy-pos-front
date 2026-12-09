/** Ajustes de operación del POS (no de marca). */
export const POS_CONFIG = {
  /** Minutos sin tocar la pantalla antes de bloquear la tablet y volver a la lista de personal. */
  idleLockMinutes: 5,
  /** Cada cuánto se refrescan las cuentas abiertas (y, más adelante, los pedidos web). */
  pollSeconds: 15,
} as const;
