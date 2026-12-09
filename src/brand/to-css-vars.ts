import type { Brand } from "./schema";

/**
 * Traduce el documento de marca a las variables CSS que usan Tailwind y shadcn.
 * Los tonos suaves de estado se derivan con `color-mix`, así la marca solo
 * define colores base.
 */
export function brandToCssVars(brand: Brand): Record<string, string> {
  const c = brand.colors;
  const soft = (color: string, pct: number) =>
    `color-mix(in oklab, ${color} ${pct}%, ${c.surface})`;

  return {
    "--background": c.background,
    "--foreground": c.foreground,
    "--card": c.surface,
    "--card-foreground": c.foreground,
    "--popover": c.surface,
    "--popover-foreground": c.foreground,
    "--primary": c.primary,
    "--primary-foreground": c.primaryForeground,
    "--secondary": c.surfaceMuted,
    "--secondary-foreground": c.foreground,
    "--muted": c.surfaceMuted,
    "--muted-foreground": c.mutedForeground,
    "--accent": c.surfaceMuted,
    "--accent-foreground": c.foreground,
    "--destructive": c.danger,
    "--border": c.border,
    "--input": c.border,
    "--ring": c.primary,
    "--radius": `${brand.radius}rem`,

    "--success": c.success,
    "--success-soft": soft(c.success, 12),
    "--warning": c.warning,
    "--warning-soft": soft(c.warning, 14),
    "--danger": c.danger,
    "--danger-soft": soft(c.danger, 10),
    "--info": c.info,
    "--info-soft": soft(c.info, 10),
    "--primary-soft": soft(c.primary, 10),

    "--pos-control-h": brand.density === "compact" ? "2.75rem" : "3.25rem",
    "--pos-gap": brand.density === "compact" ? "0.5rem" : "0.75rem",
  };
}

export function brandToCss(brand: Brand): string {
  const vars = Object.entries(brandToCssVars(brand))
    .map(([k, v]) => `${k}:${v};`)
    .join("");
  return `html:root{${vars}}`;
}
