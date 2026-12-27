"use client";

import { Minus } from "lucide-react";
import { t } from "@/i18n/es";
import type { ItemSelection, MenuProduct, MenuSection, OrderItem } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * sección → optionId → cantidad. La sección es `kind:groupId`: un mismo grupo puede venir dos
 * veces en la ficha (p. ej. «Salsa» incluida y «Salsa» adicional) y cada una se elige aparte.
 */
export type Picks = Record<string, Record<string, number>>;

export const sectionKey = (s: { kind: string; groupId: string }) => `${s.kind}:${s.groupId}`;

/** La línea de la cuenta dice `mode` (`additional`); la ficha y el cuerpo dicen `kind` (`extra`). */
const kindFromMode = (mode: string) => (mode === "additional" ? "extra" : mode);

export type ProductChoice = {
  quantity: number;
  selections: ItemSelection[];
  notes?: string;
  isTakeaway: boolean;
};

/** Tiene algo que elegir (los acompañantes no cuentan): al tocarlo se abre el panel de opciones. */
export const hasOptions = (p: MenuProduct) => editable(p).length > 0;

/** Secciones que el POS maneja. Los acompañantes (`upsell`) van como línea aparte (guía §9). */
export const editable = (p: MenuProduct) => p.sections.filter((s) => s.kind !== "upsell");

const without = (o: Record<string, number>, key: string) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

export const count = (picks: Picks, key: string) => Object.values(picks[key] ?? {}).reduce((a, n) => a + n, 0);

export function picksFromItem(item: OrderItem): Picks {
  const picks: Picks = {};
  for (const m of item.modifiers) {
    (picks[sectionKey({ kind: kindFromMode(m.mode), groupId: m.groupId })] ??= {})[m.optionId] = m.quantity;
  }
  return picks;
}

export function toSelections(product: MenuProduct, picks: Picks): ItemSelection[] {
  return editable(product)
    .map((s) => ({
      groupId: s.groupId,
      kind: s.kind as ItemSelection["kind"],
      options: Object.entries(picks[sectionKey(s)] ?? {})
        .filter(([, q]) => q > 0)
        .map(([optionId, quantity]) => ({ optionId, quantity })),
    }))
    .filter((s) => s.options.length > 0);
}

export function SectionPicker({
  section,
  picks,
  onChange,
}: {
  section: MenuSection;
  picks: Record<string, number>;
  onChange: (next: Record<string, number>) => void;
}) {
  const total = Object.values(picks).reduce((a, n) => a + n, 0);
  const single = section.maxSelect === 1 && !section.allowsQuantity;
  const required = section.minSelect > 0;
  const done = total >= section.minSelect;

  const tap = (optionId: string) => {
    if (single) return onChange(picks[optionId] ? {} : { [optionId]: 1 });
    if (section.allowsQuantity) {
      if (total >= section.maxSelect) return;
      return onChange({ ...picks, [optionId]: (picks[optionId] ?? 0) + 1 });
    }
    if (picks[optionId]) {
      return onChange(without(picks, optionId));
    }
    if (total < section.maxSelect) onChange({ ...picks, [optionId]: 1 });
  };

  const decrement = (optionId: string) => {
    const n = (picks[optionId] ?? 0) - 1;
    const rest = without(picks, optionId);
    onChange(n > 0 ? { ...rest, [optionId]: n } : rest);
  };

  return (
    <section className="space-y-3">
      <header className="flex items-baseline justify-between gap-3">
        <div>
          <h3 className="font-semibold">{section.title}</h3>
          {section.helpText && <p className="text-sm text-muted-foreground">{section.helpText}</p>}
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium",
            required && !done ? "bg-warning-soft text-warning" : "bg-muted text-muted-foreground",
          )}
        >
          {required ? `${t.options.required} · ${total}/${section.minSelect}` : `${t.options.optional} · ${t.options.upTo(section.maxSelect)}`}
        </span>
      </header>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
        {section.options.map((o) => {
          const q = picks[o.id] ?? 0;
          return (
            <div key={o.id} className="relative">
              <button
                type="button"
                disabled={!o.isAvailable}
                onClick={() => tap(o.id)}
                className={cn(
                  "flex h-14 w-full flex-col items-start justify-center rounded-lg border px-3 text-left text-sm transition-colors disabled:opacity-40",
                  q > 0 ? "border-primary bg-primary-soft font-medium" : "border-border bg-card active:bg-muted",
                )}
              >
                <span className="line-clamp-1">{o.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {!o.isAvailable ? t.sale.soldOut : o.price ? `+ ${formatCOP(o.price)}` : " "}
                </span>
              </button>
              {section.allowsQuantity && q > 0 && (
                <span className="absolute -top-2 -right-2 flex items-center gap-1 rounded-full border border-border bg-card p-0.5 shadow-sm">
                  <button type="button" aria-label="Quitar uno" onClick={() => decrement(o.id)} className="flex size-8 items-center justify-center rounded-full active:bg-muted md:size-6">
                    <Minus className="size-3.5" />
                  </button>
                  <span className="min-w-4 text-center text-xs font-semibold tabular-nums">{q}</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
