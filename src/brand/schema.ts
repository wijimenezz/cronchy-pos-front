import { z } from "zod";

const hex = z
  .string()
  .regex(/^#([0-9a-fA-F]{6})$/, "Color en formato #rrggbb");

/**
 * Esquema del documento de marca. Hoy vive en `brand.config.ts`; mañana puede
 * llegar desde la API por organización con esta misma forma.
 */
export const brandSchema = z.object({
  /** Nombre del negocio: cabecera del POS y de los tickets. */
  businessName: z.string().min(1),
  /** Logo opcional (ruta en /public o URL). `null` = no se muestra. */
  logoUrl: z.string().nullable(),
  colors: z.object({
    /** Fondo general de la app. */
    background: hex,
    /** Tarjetas, paneles y modales. */
    surface: hex,
    /** Superficies secundarias: rail, chips, filas alternas. */
    surfaceMuted: hex,
    /** Bordes y separadores. */
    border: hex,
    /** Texto principal. */
    foreground: hex,
    /** Texto secundario. */
    mutedForeground: hex,
    /** Acento: solo la acción principal (Cobrar, Enviar) y el foco. */
    primary: hex,
    primaryForeground: hex,
    /** Estados. */
    success: hex,
    warning: hex,
    danger: hex,
    info: hex,
  }),
  /** Radio base de bordes, en rem. */
  radius: z.number().min(0).max(1.5),
  /** Tipografía de la interfaz. */
  font: z.enum(["geist", "nunito"]),
  /** Densidad: afecta altura de botones y espaciado del POS. */
  density: z.enum(["comfortable", "compact"]),
});

export type Brand = z.infer<typeof brandSchema>;
