"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  useCreatePresentation,
  useCreateSupplierItem,
  usePresentations,
  useSupplierItems,
  useSupplies,
  useUpdateSupplierItem,
  type SupplierItem,
  type Supply,
} from "./api";
import { itemLabel, UNIT_LABEL, type Unit } from "./expense-model";

async function authorized<T>(action: string, run: (auth?: Parameters<Parameters<typeof withManagerAuth>[1]>[0]) => Promise<T>) {
  try {
    const r = await withManagerAuth(action, run);
    if (r) toast.success(`${action}: listo`);
    return r;
  } catch (e) {
    toast.error(mensajeDeError(e));
    return null;
  }
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: "America/Bogota" });

/** Elegir la presentación de un insumo (o su unidad base). */
function PresentationSelect({ supplyId, value, onChange, label }: { supplyId: string | undefined; value: string; onChange: (v: string) => void; label: string }) {
  const { data } = usePresentations(supplyId);
  return (
    <select aria-label={label} className="h-10 rounded-md border border-input bg-card px-2 text-sm" value={value} onChange={(e) => onChange(e.target.value)} disabled={!supplyId}>
      <option value="">Unidad base</option>
      {(data ?? []).filter((p) => p.isActive || p.id === value).map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

function ItemRow({ item }: { item: SupplierItem }) {
  const update = useUpdateSupplierItem();
  return (
    <li className={cn("space-y-1 rounded-md border border-border p-2", !item.isActive && "opacity-60")}>
      <div className="flex items-center gap-2">
        <span className="flex-1 font-medium">{itemLabel(item)}</span>
        <Button
          size="sm"
          variant="ghost"
          disabled={update.isPending}
          onClick={() =>
            authorized(item.isActive ? "Desactivar producto" : "Activar producto", (auth) =>
              update.mutateAsync({ id: item.id, isActive: !item.isActive, managerAuthorization: auth }),
            )
          }
        >
          {item.isActive ? "Desactivar" : "Activar"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {item.supplierCode && <span>Código {item.supplierCode}</span>}
        {item.lastAmount != null && item.lastPurchasedAt && (
          <span className="tabular-nums">
            Última: {(item.lastQuantity ?? 0).toLocaleString("es-CO")} · {formatCOP(item.lastAmount)} · {shortDate(item.lastPurchasedAt)}
          </span>
        )}
        {item.isActive && (
          <PresentationSelect
            supplyId={item.supplyId}
            label={`Presentación de ${item.supplyName}`}
            value={item.presentationName ? item.presentationId : ""}
            onChange={(v) =>
              authorized("Cambiar presentación", (auth) => update.mutateAsync({ id: item.id, presentationId: v || null, managerAuthorization: auth }))
            }
          />
        )}
      </div>
    </li>
  );
}

/** «Productos que le compramos»: los alias del proveedor (ADR-018). Al comprarle, se agregan solos. */
export function SupplierProducts({ supplierId, supplierName }: { supplierId: string; supplierName: string }) {
  const items = useSupplierItems(supplierId, true);
  const { data: supplies } = useSupplies();
  const create = useCreateSupplierItem();
  const [form, setForm] = useState({ supplyId: "", presentationId: "", code: "", description: "" });

  const add = async () => {
    const ok = await authorized("Agregar producto", (auth) =>
      create.mutateAsync({
        supplierId,
        supplyId: form.supplyId,
        presentationId: form.presentationId || undefined,
        supplierCode: form.code.trim() || undefined,
        supplierDescription: form.description.trim() || undefined,
        managerAuthorization: auth,
      }),
    );
    if (ok) setForm({ supplyId: "", presentationId: "", code: "", description: "" });
  };

  return (
    <div className="space-y-2 rounded-lg bg-muted/40 p-3" aria-label={`Productos de ${supplierName}`}>
      <h4 className="text-sm font-semibold">Productos que le compramos</h4>
      {items.data?.length === 0 && <p className="text-xs text-muted-foreground">Ninguno todavía. Se agregan solos al registrarle una compra, o aquí.</p>}
      <ul className="space-y-1 text-sm">
        {(items.data ?? []).map((it) => (
          <ItemRow key={it.id} item={it} />
        ))}
      </ul>
      <div className="space-y-2 border-t border-border pt-2">
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Insumo del producto"
            className="h-10 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-sm"
            value={form.supplyId}
            onChange={(e) => setForm({ ...form, supplyId: e.target.value, presentationId: "" })}
          >
            <option value="">Insumo…</option>
            {(supplies ?? []).filter((s) => s.isActive).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <PresentationSelect supplyId={form.supplyId || undefined} label="Presentación del producto" value={form.presentationId} onChange={(v) => setForm({ ...form, presentationId: v })} />
        </div>
        <div className="flex gap-2">
          <Input aria-label="Código en su factura" placeholder="Código en su factura (opcional)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="h-10" />
          <Input aria-label="Cómo lo llama" placeholder="Cómo lo llama (opcional)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="h-10" />
        </div>
        <Button size="sm" className="w-full" disabled={!form.supplyId || create.isPending} onClick={add}>
          Agregar producto
        </Button>
      </div>
    </div>
  );
}

/** Presentaciones de compra de un insumo: «Caja x12» trae 12 unidades base; «Bolsa 1 L», 1000 ml. */
export function SupplyPresentations({ supply }: { supply: Supply }) {
  const { data } = usePresentations(supply.id);
  const create = useCreatePresentation();
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const unit = UNIT_LABEL[supply.unit as Unit] ?? supply.unit;
  const baseQuantity = Number(qty.replace(",", "."));

  return (
    <div className="space-y-2 rounded-lg bg-muted/40 p-3" aria-label={`Presentaciones de ${supply.name}`}>
      <h4 className="text-sm font-semibold">Presentaciones</h4>
      {data?.length === 0 && <p className="text-xs text-muted-foreground">Sin presentaciones: se compra en {unit}.</p>}
      <ul className="text-sm">
        {(data ?? []).filter((p) => p.isActive).map((p) => (
          <li key={p.id}>
            {p.name} <span className="text-muted-foreground">= {p.baseQuantity.toLocaleString("es-CO")} {unit}</span>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <Input aria-label="Nombre de la presentación" placeholder="Ej.: Caja x12" value={name} onChange={(e) => setName(e.target.value)} className="h-10" />
        <Input aria-label="Cuánto trae" inputMode="decimal" placeholder={`Trae (${unit})`} value={qty} onChange={(e) => setQty(e.target.value)} className="h-10 w-28 text-right" />
      </div>
      <Button
        size="sm"
        className="w-full"
        disabled={!name.trim() || !(baseQuantity > 0) || create.isPending}
        onClick={async () => {
          const ok = await authorized("Crear presentación", (auth) =>
            create.mutateAsync({ supplyId: supply.id, name: name.trim(), baseQuantity, managerAuthorization: auth }),
          );
          if (ok) {
            setName("");
            setQty("");
          }
        }}
      >
        Crear presentación
      </Button>
    </div>
  );
}
