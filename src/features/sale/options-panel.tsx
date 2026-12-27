"use client";

import { Check, Loader2, Minus, Plus, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/es";
import type { MenuProduct, OrderItem } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  count,
  editable,
  picksFromItem,
  SectionPicker,
  sectionKey,
  toSelections,
  type Picks,
  type ProductChoice,
} from "./product-dialog";

/** Lo que tiene la línea hoy, en la forma en que se manda al guardar. */
export function choiceFromItem(product: MenuProduct, item: OrderItem): ProductChoice {
  return {
    quantity: item.quantity,
    selections: toSelections(product, picksFromItem(item)),
    notes: item.notes ?? undefined,
    isTakeaway: item.isTakeaway,
  };
}

/** ¿Cambió algo respecto de la línea? Solo entonces vale la pena guardar (`PATCH`). */
export const choiceChanged = (a: ProductChoice, b: ProductChoice) =>
  a.quantity !== b.quantity ||
  a.isTakeaway !== b.isTakeaway ||
  (a.notes ?? "") !== (b.notes ?? "") ||
  JSON.stringify(a.selections) !== JSON.stringify(b.selections);

/**
 * Toma rápida (pedido del 2026-12-27): la línea ya está anotada en la cuenta y aquí se
 * completan sus opciones **sin bloquear la carta**. Si el mesero toca otro producto, la pantalla
 * guarda lo elegido aquí (lo recibe por `onChange`) y el panel pasa a la línea nueva.
 * Se monta con `key={item.id}`: cada línea arranca de lo que ya tenía.
 */
export function OptionsPanel({
  product,
  item,
  saving,
  onChange,
  onDone,
  onRemove,
  onClose,
  className,
}: {
  product: MenuProduct;
  item: OrderItem;
  saving: boolean;
  /** Cada cambio: la pantalla lo guarda al pasar a otro producto. */
  onChange: (choice: ProductChoice) => void;
  /** «Listo»: guardar y cerrar. */
  onDone: (choice: ProductChoice) => void;
  onRemove: () => void;
  /** Cerrar sin más (lo elegido se guarda igual, como al cambiar de producto). */
  onClose: () => void;
  className?: string;
}) {
  const [picks, setPicks] = useState<Picks>(() => picksFromItem(item));
  const [quantity, setQuantity] = useState(item.quantity);
  const [notes, setNotes] = useState(item.notes ?? "");
  const [isTakeaway, setTakeaway] = useState(item.isTakeaway);

  const sections = useMemo(() => editable(product), [product]);
  const missing = sections.filter((s) => count(picks, sectionKey(s)) < s.minSelect);
  const choice = useMemo<ProductChoice>(
    () => ({ quantity, selections: toSelections(product, picks), notes: notes.trim() || undefined, isTakeaway }),
    [quantity, product, picks, notes, isTakeaway],
  );

  useEffect(() => onChange(choice), [choice, onChange]);

  return (
    <section aria-label={`${t.options.panel}: ${product.name}`} className={cn("flex min-h-0 flex-col bg-card", className)}>
      <header className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t.options.panel}</p>
          <h2 className="truncate text-lg font-semibold">{product.name}</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {formatCOP(product.price)}
            {missing.length > 0 && <span className="text-warning"> · {t.sale.missing(missing.map((s) => s.title).join(", "))}</span>}
          </p>
        </div>
        <Button variant="ghost" size="icon-lg" aria-label={t.options.close} onClick={onClose}>
          <X />
        </Button>
      </header>

      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        {sections.map((s) => (
          <SectionPicker
            key={sectionKey(s)}
            section={s}
            picks={picks[sectionKey(s)] ?? {}}
            onChange={(next) => setPicks((p) => ({ ...p, [sectionKey(s)]: next }))}
          />
        ))}

        <section className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto]">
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

      <footer className="flex items-center gap-2 border-t border-border bg-muted/40 p-3 pb-safe">
        <Button variant="ghost" size="icon-lg" aria-label={t.options.remove} onClick={onRemove} disabled={saving}>
          <Trash2 />
        </Button>
        <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1">
          <Button variant="ghost" size="icon-lg" aria-label="Menos" onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
            <Minus />
          </Button>
          <span className="w-8 text-center text-lg font-semibold tabular-nums">{quantity}</span>
          <Button variant="ghost" size="icon-lg" aria-label="Más" onClick={() => setQuantity((q) => q + 1)}>
            <Plus />
          </Button>
        </div>
        <Button className="h-12 flex-1 text-base" disabled={saving} onClick={() => onDone(choice)}>
          {saving ? <Loader2 className="animate-spin" /> : <Check />}
          {missing.length > 0 ? t.options.doneLater : t.options.done}
        </Button>
      </footer>
    </section>
  );
}
