import { brandSchema, type Brand } from "./schema";

/**
 * DOCUMENTO DE MARCA DEL POS
 * ==========================
 * Este es el único lugar donde se define el aspecto del POS. Cambia un valor
 * aquí y cambia en toda la app: ningún componente tiene colores escritos a mano.
 * Para otro negocio, basta con reemplazar estos valores.
 *
 * Dirección actual (Cronchy): cálido tirando a neutro, sobrio y profesional.
 * Los neutros dominan; el acento solo marca la acción principal.
 */
const brand: Brand = {
  businessName: "Cronchy",
  logoUrl: null,

  colors: {
    background: "#f6f4f1", // piedra con un leve tinte crema
    surface: "#ffffff",
    surfaceMuted: "#eeeae5",
    border: "#e2dcd4",
    foreground: "#2a211c", // café muy oscuro, desaturado
    mutedForeground: "#6e635a",

    primary: "#b9572b", // naranja Cronchy (#f26b1d) apagado; contraste AA con blanco
    primaryForeground: "#ffffff",

    success: "#4a7c3f",
    warning: "#b5651d",
    danger: "#b83a2d",
    info: "#3a5a8a",
  },

  radius: 0.625,
  font: "geist",
  density: "comfortable",
};

export const BRAND = brandSchema.parse(brand);
