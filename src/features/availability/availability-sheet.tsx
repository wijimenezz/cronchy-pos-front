"use client";

import { Loader2, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { mensajeDeError } from "@/lib/errors/api-error";
import type { MenuProduct } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { soldOut, useAvailability, useSetOptionAvailable, useSetProductAvailable, useSoldOutReview } from "./api";

const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const fail = (e: unknown) => toast.error(mensajeDeError(e));

/** El interruptor de una fila: «Hay» / «Agotado». */
function StateToggle({ name, available, busy, onChange }: { name: string; available: boolean; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <div role="radiogroup" aria-label={`Estado de ${name}`} className="grid shrink-0 grid-cols-2 rounded-lg bg-muted p-1 text-sm">
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={available === v}
          disabled={busy}
          onClick={() => available !== v && onChange(v)}
          className={cn(
            "h-9 rounded-md px-3 font-medium",
            available === v ? (v ? "bg-card text-foreground shadow-sm" : "bg-destructive text-white shadow-sm") : "text-muted-foreground",
          )}
        >
          {v ? "Hay" : "Agotado"}
        </button>
      ))}
    </div>
  );
}

/**
 * «Qué hay hoy» (BR-CATALOG-002/003): agotar o volver a tener productos y opciones en la sede.
 * Cajero o más, sin código. Solo agota: ocultar un producto es del admin.
 */
export function AvailabilitySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, isLoading } = useAvailability(open);
  const setProduct = useSetProductAvailable();
  const setOption = useSetOptionAvailable();
  const [tab, setTab] = useState<"products" | "options">("products");
  const [query, setQuery] = useState("");
  const q = normalize(query.trim());

  const categories = useMemo(() => {
    const byCat = new Map<string, { name: string; products: NonNullable<typeof data>["products"] }>();
    for (const p of data?.products ?? []) {
      if (!p.isVisible || (q && !normalize(p.name).includes(q))) continue;
      const c = byCat.get(p.categoryId) ?? { name: p.categoryName, products: [] };
      c.products.push(p);
      byCat.set(p.categoryId, c);
    }
    return [...byCat.entries()];
  }, [data, q]);

  const groups = useMemo(
    () =>
      (data?.optionGroups ?? [])
        .map((g) => ({ ...g, options: g.options.filter((o) => !q || normalize(o.name).includes(q) || normalize(g.name).includes(q)) }))
        .filter((g) => g.options.length > 0),
    [data, q],
  );
  const out = soldOut(data);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-xl">
        <SheetHeader className="border-b border-border text-left">
          <SheetTitle>Qué hay hoy</SheetTitle>
          <p className="text-sm text-muted-foreground">
            {out.products.length + out.options.length === 0
              ? "Hay de todo."
              : `${out.products.length} productos y ${out.options.length} opciones agotados.`}
          </p>
        </SheetHeader>
        <div className="space-y-3 border-b border-border p-4">
          <div role="tablist" className="grid grid-cols-2 rounded-lg bg-muted p-1 text-sm">
            {(["products", "options"] as const).map((k) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn("h-9 rounded-md font-medium", tab === k ? "bg-card shadow-sm" : "text-muted-foreground")}
              >
                {k === "products" ? "Productos" : "Opciones (salsas, toppings…)"}
              </button>
            ))}
          </div>
          <label className="relative block">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Buscar en qué hay hoy" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar…" className="h-11 pl-9" />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {isLoading && <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />}
          {tab === "products" &&
            categories.map(([id, c]) => (
              <section key={id} className="mb-4">
                <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{c.name}</h3>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {c.products.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                      <span className={cn("flex-1", !p.isAvailable && "text-muted-foreground line-through")}>{p.name}</span>
                      <StateToggle
                        name={p.name}
                        available={p.isAvailable}
                        busy={setProduct.isPending && setProduct.variables?.productId === p.id}
                        onChange={(v) => setProduct.mutate({ productId: p.id, isAvailable: v, isVisible: p.isVisible }, { onError: fail })}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          {tab === "options" &&
            groups.map((g) => (
              <section key={g.id} className="mb-4">
                <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.name}</h3>
                <ul className="divide-y divide-border rounded-lg border border-border">
                  {g.options.map((o) => (
                    <li key={o.id} className="flex items-center gap-3 px-3 py-2">
                      <span className={cn("flex-1", !o.isAvailable && "text-muted-foreground line-through")}>{o.name}</span>
                      <StateToggle
                        name={`${g.name}: ${o.name}`}
                        available={o.isAvailable}
                        busy={setOption.isPending && setOption.variables?.optionId === o.id}
                        onChange={(v) => setOption.mutate({ optionId: o.id, isAvailable: v }, { onError: fail })}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Mantener presionado un producto en la carta: agotarlo o volver a tenerlo, sin salir de la venta. */
export function QuickSoldOutDialog({ product, onClose }: { product: MenuProduct | null; onClose: () => void }) {
  const set = useSetProductAvailable();
  if (!product) return null;
  const next = !product.isAvailable;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{product.name}</DialogTitle>
          <DialogDescription>{product.isAvailable ? "¿Se acabó? Queda agotado en todos los canales hasta que vuelva a haber." : "Está agotado."}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Volver
          </Button>
          <Button
            variant={next ? "default" : "destructive"}
            className="h-11"
            disabled={set.isPending}
            onClick={() =>
              set.mutate(
                { productId: product.id, isAvailable: next, isVisible: product.isVisible },
                {
                  onSuccess: () => {
                    toast.success(next ? `${product.name}: ya hay` : `${product.name}: agotado`);
                    onClose();
                  },
                  onError: fail,
                },
              )
            }
          >
            {set.isPending && <Loader2 className="animate-spin" />}
            {next ? "Ya hay" : "Agotar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** «Siguen agotados desde ayer: …» con «Ya hay de todo» o «Siguen agotados». */
export function StaleSoldOutDialog() {
  const pending = useSoldOutReview((s) => s.pending);
  const done = useSoldOutReview((s) => s.done);
  const { data } = useAvailability(pending);
  const setProduct = useSetProductAvailable();
  const setOption = useSetOptionAvailable();
  const [busy, setBusy] = useState(false);
  const out = soldOut(data);
  const names = [...out.products.map((p) => p.name), ...out.options.map((o) => `${o.name} (${o.groupName})`)];
  if (!pending || !data || names.length === 0) return null;

  const restockAll = async () => {
    setBusy(true);
    try {
      for (const p of out.products) await setProduct.mutateAsync({ productId: p.id, isAvailable: true, isVisible: p.isVisible });
      for (const o of out.options) await setOption.mutateAsync({ optionId: o.id, isAvailable: true });
      toast.success("Ya hay de todo");
      done();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && done()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Siguen agotados desde ayer</DialogTitle>
          <DialogDescription>¿Ya llegó? Si hay de todo, vuelven a la carta.</DialogDescription>
        </DialogHeader>
        <ul className="max-h-60 list-disc space-y-1 overflow-y-auto pl-5 text-sm">
          {names.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={done}>
            Siguen agotados
          </Button>
          <Button className="h-11" disabled={busy} onClick={restockAll}>
            {busy && <Loader2 className="animate-spin" />} Ya hay de todo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
