/** Ajustes de operación del POS (no de marca). */
export const POS_CONFIG = {
  /** Minutos sin tocar la pantalla antes de bloquear la tablet y volver a la lista de personal. */
  idleLockMinutes: 5,
  /** Billetes del arqueo (BR-CASH-002). La API no los da: se configuran aquí. */
  bills: [100000, 50000, 20000, 10000, 5000, 2000],
} as const;
