"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n/es";
import type { Menu, MenuProduct } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";

const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export const SEARCH_INPUT_ID = "pos-search";

function ProductTile({
  product,
  disabledReason,
  onPick,
}: {
  product: MenuProduct;
  disabledReason: string | null;
  onPick: (p: MenuProduct) => void;
}) {
  const hasOptions = product.sections.some((s) => s.kind !== "upsell");
  return (
    <button
      type="button"
      disabled={!!disabledReason}
      onClick={() => onPick(product)}
      className="group relative flex h-28 flex-col justify-between rounded-xl border border-border bg-card p-3 text-left shadow-xs transition-[background-color,transform] active:scale-[0.98] active:bg-muted disabled:active:scale-100"
    >
      <span className={cn("line-clamp-2 font-medium leading-snug", disabledReason && "text-muted-foreground")}>
        {product.name}
      </span>
      <span className="flex items-end justify-between gap-2">
        <span className={cn("text-sm tabular-nums", disabledReason ? "text-muted-foreground" : "text-foreground/80")}>
          {formatCOP(product.price)}
        </span>
        {hasOptions && !disabledReason && <SlidersHorizontal className="size-3.5 text-muted-foreground" aria-label="Con opciones" />}
      </span>
      {disabledReason && (
        <span className="absolute top-2 right-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {disabledReason}
        </span>
      )}
      {!product.soldAlone && !disabledReason && (
        <span className="absolute top-2 right-2 rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
          Acompañante
        </span>
      )}
    </button>
  );
}

export function MenuPanel({
  menu,
  loading,
  hasOtherItems,
  onPick,
}: {
  menu: Menu | undefined;
  loading: boolean;
  /** Para los acompañantes: solo se venden si la cuenta ya tiene otra compra. */
  hasOtherItems: boolean;
  onPick: (p: MenuProduct) => void;
}) {
  const categories = useMemo(() => menu?.categories.filter((c) => c.products.some((p) => p.isVisible)) ?? [], [menu]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const active = categories.find((c) => c.id === activeId) ?? categories[0];

  const products = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return active?.products.filter((p) => p.isVisible) ?? [];
    return categories.flatMap((c) => c.products).filter((p) => p.isVisible && normalize(p.name).includes(q));
  }, [query, active, categories]);

  const reason = (p: MenuProduct) =>
    !p.isAvailable ? t.sale.soldOut : !p.soldAlone && !hasOtherItems ? t.sale.onlyWithOther : null;

  return (
    <>
      <nav aria-label="Categorías" className="flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-border bg-muted/40 p-2">
        {loading
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)
          : categories.map((c) => {
              const selected = !query && c.id === active?.id;
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    setActiveId(c.id);
                    setQuery("");
                  }}
                  className={cn(
                    "relative min-h-14 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors",
                    selected ? "bg-card text-foreground shadow-xs" : "text-muted-foreground active:bg-card/60",
                  )}
                >
                  {selected && <span className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-primary" />}
                  {c.name}
                  <span className="block text-xs font-normal text-muted-foreground tabular-nums">
                    {c.products.filter((p) => p.isVisible).length} productos
                  </span>
                </button>
              );
            })}
      </nav>

      <section className="flex min-h-0 flex-col">
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id={SEARCH_INPUT_ID}
              aria-label={t.sale.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`${t.sale.search}  ( / )`}
              className="h-11 w-full rounded-lg border border-input bg-card pr-10 pl-9 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
              onKeyDown={(e) => {
                if (e.key === "Enter" && products[0] && !reason(products[0])) onPick(products[0]);
                if (e.key === "Escape") setQuery("");
              }}
            />
            {query && (
              <button aria-label="Limpiar" onClick={() => setQuery("")} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground">
                <X className="size-4" />
              </button>
            )}
          </label>
          <h2 className="hidden w-48 truncate text-right text-sm text-muted-foreground xl:block">
            {query ? `${products.length} ${products.length === 1 ? "resultado" : "resultados"}` : active?.subtitle}
          </h2>
        </div>
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 overflow-y-auto p-4">
          {loading
            ? Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
            : products.map((p) => <ProductTile key={p.id} product={p} disabledReason={reason(p)} onPick={onPick} />)}
          {!loading && products.length === 0 && (
            <p className="col-span-full py-12 text-center text-muted-foreground">Sin resultados para “{query}”.</p>
          )}
        </div>
      </section>
    </>
  );
}
