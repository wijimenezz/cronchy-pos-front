"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCreateSupply, useExpenseCategories, useSupplies, useUpdateCatalog } from "../api";
import { UNIT_LABEL, type Unit } from "../expense-model";
import { SupplyPresentations } from "../supplier-items";
import { authorized, CatalogRow, CatalogSection, listClass, NameEditor, visibleRows } from "./shared";

const selectClass = "h-10 rounded-md border border-input bg-card px-2 text-sm";

/** Elegir la categoría (las activas, más la que ya tenga). */
function CategorySelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const { data } = useExpenseCategories();
  return (
    <select aria-label={label} className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Categoría…</option>
      {(data ?? []).map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

/** Editar un insumo: nombre y categoría. */
function SupplyEditor({ id, name, categoryId, close }: { id: string; name: string; categoryId: string; close: () => void }) {
  const update = useUpdateCatalog("supply");
  const [cat, setCat] = useState(categoryId);
  return (
    <NameEditor
      label={`Nombre de ${name}`}
      initial={name}
      saving={update.isPending}
      extra={<CategorySelect label={`Categoría de ${name}`} value={cat} onChange={setCat} />}
      onCancel={close}
      onSave={async (n) => {
        const patch = { name: n, ...(cat && cat !== categoryId ? { expenseCategoryId: cat, expenseSubcategoryId: null } : {}) };
        if (await authorized("Editar insumo", (auth) => update.mutateAsync({ id, patch, managerAuthorization: auth }))) close();
      }}
    />
  );
}

/** Insumos: las cosas que se compran. Cada uno en su categoría, con sus presentaciones de compra. */
export function SuppliesSection() {
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const { data } = useSupplies();
  const create = useCreateSupply();
  const update = useUpdateCatalog("supply");
  const [form, setForm] = useState<{ name: string; categoryId: string; unit: Unit }>({ name: "", categoryId: "", unit: "unit" });
  const rows = visibleRows(data ?? [], query, showInactive, (s) => s.expenseCategoryName);

  return (
    <CatalogSection
      intro="Las cosas que compras (Mantequilla, Vasos, Harina…). Cada una va en su categoría. Toca un insumo para ver sus presentaciones: cómo viene al comprarlo, por ejemplo «Caja x12»."
      query={query}
      onQuery={setQuery}
      showInactive={showInactive}
      onShowInactive={setShowInactive}
      newLabel="Nuevo insumo"
      renderNew={(close) => (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!form.name.trim() || !form.categoryId) return;
            const ok = await authorized("Crear insumo", (auth) =>
              create.mutateAsync({ name: form.name.trim(), expenseCategoryId: form.categoryId, unit: form.unit, managerAuthorization: auth }),
            );
            if (ok) {
              setForm({ ...form, name: "" });
              close();
            }
          }}
        >
          <Input aria-label="Nombre del insumo" autoFocus placeholder="Ej.: Leche entera" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-10 min-w-48 flex-1" />
          <CategorySelect label="Categoría del insumo" value={form.categoryId} onChange={(v) => setForm({ ...form, categoryId: v })} />
          <select aria-label="Unidad del insumo" className={selectClass} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value as Unit })}>
            <option value="unit">Se cuenta en unidades</option>
            <option value="g">Se pesa en gramos</option>
            <option value="ml">Se mide en mililitros</option>
          </select>
          <Button type="submit" className="h-10" disabled={!form.name.trim() || !form.categoryId || create.isPending}>
            Crear insumo
          </Button>
        </form>
      )}
    >
      <ul className={listClass} aria-label="Insumos">
        {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Sin resultados.</li>}
        {rows.map((s) => (
          <CatalogRow
            key={s.id}
            name={s.name}
            detail={`${s.expenseCategoryName}${s.expenseSubcategoryName ? ` › ${s.expenseSubcategoryName}` : ""} · en ${UNIT_LABEL[s.unit as Unit] ?? s.unit}`}
            isActive={s.isActive}
            busy={update.isPending && update.variables?.id === s.id}
            onToggleActive={() =>
              authorized(s.isActive ? "Desactivar insumo" : "Activar insumo", (auth) =>
                update.mutateAsync({ id: s.id, patch: { isActive: !s.isActive }, managerAuthorization: auth }),
              )
            }
            renderEdit={(close) => <SupplyEditor id={s.id} name={s.name} categoryId={s.expenseCategoryId} close={close} />}
          >
            <SupplyPresentations supply={s} />
          </CatalogRow>
        ))}
      </ul>
    </CatalogSection>
  );
}
