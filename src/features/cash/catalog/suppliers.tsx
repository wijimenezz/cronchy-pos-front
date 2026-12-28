"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCreateSupplier, useSuppliers, useUpdateCatalog } from "../api";
import { SupplierProducts } from "../supplier-items";
import { authorized, CatalogRow, CatalogSection, listClass, NameEditor, visibleRows } from "./shared";

/** Proveedores: a quién se le compra, con los productos que se le compran seguido. */
export function SuppliersSection() {
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const { data } = useSuppliers(true);
  const create = useCreateSupplier();
  const update = useUpdateCatalog("supplier");
  const [form, setForm] = useState({ name: "", taxId: "", phone: "" });
  const rows = visibleRows(data ?? [], query, showInactive, (s) => s.taxId ?? "");

  return (
    <CatalogSection
      intro="A quién le compras (Colanta, el molino…). Toca un proveedor para ver los productos que le compras seguido: son los que aparecen en «¿Qué llegó?» al registrarle un gasto. Se agregan solos con cada compra."
      query={query}
      onQuery={setQuery}
      showInactive={showInactive}
      onShowInactive={setShowInactive}
      newLabel="Nuevo proveedor"
      renderNew={(close) => (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!form.name.trim()) return;
            const ok = await authorized("Crear proveedor", (auth) =>
              create.mutateAsync({ name: form.name.trim(), taxId: form.taxId.trim() || null, phone: form.phone.trim() || null, managerAuthorization: auth }),
            );
            if (ok) {
              setForm({ name: "", taxId: "", phone: "" });
              close();
            }
          }}
        >
          <Input aria-label="Nombre del proveedor" autoFocus placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-10 min-w-48 flex-1" />
          <Input aria-label="NIT" placeholder="NIT (opcional)" value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} className="h-10 w-40" />
          <Input aria-label="Teléfono" placeholder="Teléfono (opcional)" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="h-10 w-40" />
          <Button type="submit" className="h-10" disabled={!form.name.trim() || create.isPending}>
            Crear proveedor
          </Button>
        </form>
      )}
    >
      <ul className={listClass} aria-label="Proveedores">
        {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Sin resultados.</li>}
        {rows.map((s) => (
          <CatalogRow
            key={s.id}
            name={s.name}
            detail={[s.taxId && `NIT ${s.taxId}`, s.phone].filter(Boolean).join(" · ") || undefined}
            isActive={s.isActive}
            busy={update.isPending && update.variables?.id === s.id}
            onToggleActive={() =>
              authorized(s.isActive ? "Desactivar proveedor" : "Activar proveedor", (auth) =>
                update.mutateAsync({ id: s.id, patch: { isActive: !s.isActive }, managerAuthorization: auth }),
              )
            }
            renderEdit={(close) => (
              <NameEditor
                label={`Nombre de ${s.name}`}
                initial={s.name}
                saving={update.isPending}
                onCancel={close}
                onSave={async (n) =>
                  (await authorized("Renombrar proveedor", (auth) => update.mutateAsync({ id: s.id, patch: { name: n }, managerAuthorization: auth }))) &&
                  close()
                }
              />
            )}
          >
            <SupplierProducts supplierId={s.id} supplierName={s.name} />
          </CatalogRow>
        ))}
      </ul>
    </CatalogSection>
  );
}
