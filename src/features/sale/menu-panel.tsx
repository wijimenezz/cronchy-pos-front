"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n/es";
import type { Menu, MenuProduct } from "@/lib/api/types";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";

const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export const SEARCH_INPUT_ID = "pos-search";

/** Mantener presionado ~½ s (o clic derecho en PC). Al dispararse, el toque normal no cuenta. */
function useLongPress(onLong: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fired = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  if (!onLong) return { handlers: {}, consumed: () => false };
  return {
    handlers: {
      onPointerDown: () => {
        fired.current = false;
        clear();
        timer.current = setTimeout(() => {
          fired.current = true;
          onLong();
        }, 500);
      },
      onPointerUp: clear,
      onPointerLeave: clear,
      onPointerCancel: clear,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        clear();
        if (!fired.current) onLong();
        fired.current = true;
      },
    },
    /** ¿Este clic venía de una pulsación larga? (y lo marca como usado). */
    consumed: () => {
      const f = fired.current;
      fired.current = false;
      return f;
    },
  };
}

function ProductTile({
  product,
  disabledReason,
  onPick,
  onLongPress,
}: {
  product: MenuProduct;
  disabledReason: string | null;
  onPick: (p: MenuProduct) => void;
  onLongPress?: (p: MenuProduct) => void;
}) {
  const hasOptions = product.sections.some((s) => s.kind !== "upsell");
  const long = useLongPress(onLongPress ? () => onLongPress(product) : undefined);
  return (
    <button
      type="button"
      // Con pulsación larga no se usa `disabled`: un botón deshabilitado no recibe el toque largo.
      disabled={!!disabledReason && !onLongPress}
      aria-disabled={!!disabledReason || undefined}
      {...long.handlers}
      onClick={() => {
        if (long.consumed() || disabledReason) return;
        onPick(product);
      }}
      className="group relative flex h-28 touch-manipulation select-none flex-col justify-between rounded-xl border border-border bg-card p-3 text-left shadow-xs transition-[background-color,transform] active:scale-[0.98] active:bg-muted disabled:active:scale-100 aria-disabled:active:scale-100"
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
        <span className="absolute top-2 right-2 rounded-full max-md:static max-md:self-start bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {disabledReason}
        </span>
      )}
      {!product.soldAlone && !disabledReason && (
        <span className="absolute top-2 right-2 rounded-full max-md:static max-md:self-start bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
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
  onLongPress,
}: {
  /** Mantener presionado un producto: agotarlo o volver a tenerlo. */
  onLongPress?: (p: MenuProduct) => void;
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
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[180px_1fr]">
      {/* Categorías: chips con desplazamiento horizontal hasta tablet vertical; rail desde lg. */}
      <nav
        aria-label="Categorías"
        className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto border-b border-border bg-muted/40 px-3 py-2 lg:min-h-0 lg:flex-col lg:gap-1 lg:overflow-x-visible lg:overflow-y-auto lg:border-r lg:border-b-0 lg:p-2"
      >
        {loading
          ? Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-11 w-28 shrink-0 rounded-full lg:h-14 lg:w-auto lg:rounded-lg" />)
          : categories.map((c) => {
              const selected = !query && c.id === active?.id;
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    setActiveId(c.id);
                    setQuery("");
                  }}
                  aria-pressed={selected}
                  className={cn(
                    "relative h-11 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors",
                    "lg:h-auto lg:min-h-14 lg:rounded-lg lg:border-0 lg:px-3 lg:py-2 lg:text-left lg:whitespace-normal",
                    selected
                      ? "border-foreground bg-foreground text-background lg:bg-card lg:text-foreground lg:shadow-xs"
                      : "border-border bg-card text-muted-foreground active:bg-muted lg:bg-transparent lg:active:bg-card/60",
                  )}
                >
                  {selected && <span className="absolute inset-y-3 left-0 hidden w-[3px] rounded-full bg-primary lg:block" />}
                  {c.name}
                  <span className="hidden text-xs font-normal text-muted-foreground tabular-nums lg:block">
                    {c.products.filter((p) => p.isVisible).length} productos
                  </span>
                </button>
              );
            })}
      </nav>

      <section className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-border px-3 py-2 md:px-4 md:py-3">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id={SEARCH_INPUT_ID}
              aria-label={t.sale.search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.sale.search}
              className="h-11 w-full rounded-lg border border-input bg-card pr-10 pl-9 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
              onKeyDown={(e) => {
                if (e.key === "Enter" && products[0] && !reason(products[0])) onPick(products[0]);
                if (e.key === "Escape") setQuery("");
              }}
            />
            {!query && (
              <kbd className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded border border-border px-1.5 text-xs text-muted-foreground lg:inline">
                /
              </kbd>
            )}
            {query && (
              <button aria-label="Limpiar" onClick={() => setQuery("")} className="absolute top-1/2 right-1 -translate-y-1/2 rounded p-2 text-muted-foreground">
                <X className="size-4" />
              </button>
            )}
          </label>
          <h2 className="hidden w-48 truncate text-right text-sm text-muted-foreground xl:block">
            {query ? `${products.length} ${products.length === 1 ? "resultado" : "resultados"}` : active?.subtitle}
          </h2>
        </div>
        <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-3 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] md:gap-3 md:p-4">
          {loading
            ? Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
            : products.map((p) => <ProductTile key={p.id} product={p} disabledReason={reason(p)} onPick={onPick} onLongPress={onLongPress} />)}
          {!loading && products.length === 0 && (
            <p className="col-span-full py-12 text-center text-muted-foreground">Sin resultados para “{query}”.</p>
          )}
        </div>
      </section>
    </div>
  );
}
