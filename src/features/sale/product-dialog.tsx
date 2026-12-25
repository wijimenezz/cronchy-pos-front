"use client";

import { Minus, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/i18n/es";
import type { ItemSelection, MenuProduct, MenuSection, OrderItem } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * sección → optionId → cantidad. La sección es `kind:groupId`: un mismo grupo puede venir dos
 * veces en la ficha (p. ej. «Salsa» incluida y «Salsa» adicional) y cada una se elige aparte.
 */
type Picks = Record<string, Record<string, number>>;

export const sectionKey = (s: { kind: string; groupId: string }) => `${s.kind}:${s.groupId}`;

/** La línea de la cuenta dice `mode` (`additional`); la ficha y el cuerpo dicen `kind` (`extra`). */
const kindFromMode = (mode: string) => (mode === "additional" ? "extra" : mode);

export type ProductChoice = {
  quantity: number;
  selections: ItemSelection[];
  notes?: string;
  isTakeaway: boolean;
};

/** Secciones que el POS maneja. Los acompañantes (`upsell`) van como línea aparte (guía §9). */
const editable = (p: MenuProduct) => p.sections.filter((s) => s.kind !== "upsell");

const without = (o: Record<string, number>, key: string) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

const count = (picks: Picks, key: string) => Object.values(picks[key] ?? {}).reduce((a, n) => a + n, 0);

function picksFromItem(item: OrderItem): Picks {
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

function SectionPicker({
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

/**
 * Elegir opciones de un producto (nuevo o una línea sin enviar).
 * "Toma rápida": se puede agregar sin completar lo obligatorio; la línea queda marcada
 * (`missing`) y no se puede enviar ni cobrar hasta completarla.
 */
export function ProductDialog({
  product,
  item,
  onClose,
  onConfirm,
  pending,
  defaultTakeaway = false,
}: {
  product: MenuProduct | null;
  /** Modo de la cuenta para un producto nuevo (BR-ORDER-015). */
  defaultTakeaway?: boolean;
  /** Si viene, se edita esa línea en vez de agregar una nueva. */
  item?: OrderItem | null;
  onClose: () => void;
  onConfirm: (choice: ProductChoice) => void;
  pending?: boolean;
}) {
  // El padre lo monta con `key` por producto/línea: el estado arranca de lo que ya tenía la línea.
  const [picks, setPicks] = useState<Picks>(() => (item ? picksFromItem(item) : {}));
  const [quantity, setQuantity] = useState(item?.quantity ?? 1);
  const [notes, setNotes] = useState(item?.notes ?? "");
  const [isTakeaway, setTakeaway] = useState(item?.isTakeaway ?? defaultTakeaway);

  const sections = useMemo(() => (product ? editable(product) : []), [product]);
  const incomplete = sections.some((s) => count(picks, sectionKey(s)) < s.minSelect);

  if (!product) return null;

  const confirm = () =>
    onConfirm({
      quantity,
      selections: toSelections(product, picks),
      notes: notes.trim() || undefined,
      isTakeaway,
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-border p-4 pr-12 text-left md:p-5">
          <DialogTitle className="text-xl">{product.name}</DialogTitle>
          <DialogDescription className="tabular-nums">
            {formatCOP(product.price)}
            {product.description ? ` · ${product.description}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4 md:p-5">
          {sections.map((s) => (
            <SectionPicker
              key={sectionKey(s)}
              section={s}
              picks={picks[sectionKey(s)] ?? {}}
              onChange={(next) => setPicks((p) => ({ ...p, [sectionKey(s)]: next }))}
            />
          ))}

          <section className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto] sm:gap-4">
            <label className="space-y-2">
              <span className="text-sm font-semibold">{t.sale.notes}</span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej.: salsa aparte"
                className="h-12 w-full rounded-lg border border-input bg-card px-3 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
              />
            </label>
            <button
              type="button"
              onClick={() => setTakeaway((v) => !v)}
              aria-pressed={isTakeaway}
              className={cn(
                "h-12 rounded-lg border px-4 text-sm font-medium transition-colors",
                isTakeaway ? "border-primary bg-primary-soft" : "border-border bg-card",
              )}
            >
              {t.sale.takeaway}
            </button>
          </section>
        </div>

        <DialogFooter className="m-0 flex-row items-center justify-between gap-3 border-t border-border bg-muted/40 p-3 sm:justify-between md:p-4">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
            <Button variant="ghost" size="icon-lg" aria-label="Menos" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
              <Minus />
            </Button>
            <span className="w-10 text-center text-lg font-semibold tabular-nums">{quantity}</span>
            <Button variant="ghost" size="icon-lg" aria-label="Más" onClick={() => setQuantity((q) => q + 1)}>
              <Plus />
            </Button>
          </div>
          <Button
            className="h-auto min-h-12 flex-1 text-base whitespace-normal md:min-w-56 md:flex-none"
            variant={incomplete ? "outline" : "default"}
            disabled={pending}
            onClick={confirm}
          >
            {item ? t.options.save : incomplete ? t.options.addIncomplete : t.options.add}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
