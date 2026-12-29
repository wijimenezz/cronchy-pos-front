"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useCreateCategory, useCreateSubcategory, useExpenseCategories, useUpdateCatalog, type ExpenseCategory } from "../api";
import { authorized, CatalogRow, CatalogSection, listClass, NameEditor, visibleRows } from "./shared";

/** Las subcategorías de una categoría: verlas, crear, renombrar y (des)activar. */
function Subcategories({ category, showInactive }: { category: ExpenseCategory; showInactive: boolean }) {
  const create = useCreateSubcategory();
  const update = useUpdateCatalog("subcategory");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const subs = visibleRows(category.subcategories, "", showInactive);
  return (
    <div className="space-y-2 rounded-lg bg-muted/40 p-3" aria-label={`Subcategorías de ${category.name}`}>
      <p className="text-xs text-muted-foreground">Subcategorías: para separar más fino dentro de «{category.name}» (opcional).</p>
      <ul className="space-y-1 text-sm">
        {subs.length === 0 && <li className="text-muted-foreground">Ninguna.</li>}
        {subs.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2">
            {editing === s.id ? (
              <NameEditor
                label={`Nombre de ${s.name}`}
                initial={s.name}
                saving={update.isPending}
                onCancel={() => setEditing(null)}
                onSave={async (n) =>
                  (await authorized("Renombrar subcategoría", (auth) => update.mutateAsync({ id: s.id, patch: { name: n }, managerAuthorization: auth }))) &&
                  setEditing(null)
                }
              />
            ) : (
              <>
                <span className={cn("flex-1", !s.isActive && "text-muted-foreground line-through")}>{s.name}</span>
                <Button size="sm" variant="ghost" aria-label={`Editar ${s.name}`} disabled={!s.isActive} onClick={() => setEditing(s.id)}>
                  Editar
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className={s.isActive ? "text-destructive" : ""}
                  aria-label={`${s.isActive ? "Desactivar" : "Activar"} ${s.name}`}
                  onClick={() =>
                    authorized(s.isActive ? "Desactivar subcategoría" : "Activar subcategoría", (auth) =>
                      update.mutateAsync({ id: s.id, patch: { isActive: !s.isActive }, managerAuthorization: auth }),
                    )
                  }
                >
                  {s.isActive ? "Desactivar" : "Activar"}
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          const ok = await authorized("Crear subcategoría", (auth) =>
            create.mutateAsync({ categoryId: category.id, name: name.trim(), managerAuthorization: auth }),
          );
          if (ok) setName("");
        }}
      >
        <Input aria-label={`Nueva subcategoría de ${category.name}`} placeholder="Nueva subcategoría" value={name} onChange={(e) => setName(e.target.value)} className="h-10" />
        <Button type="submit" size="sm" className="h-10" disabled={!name.trim() || create.isPending}>
          Crear
        </Button>
      </form>
    </div>
  );
}

/** Categorías de gasto: los grandes grupos con que se suman los gastos de la semana y del mes. */
export function CategoriesSection() {
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const { data } = useExpenseCategories(true);
  const create = useCreateCategory();
  const update = useUpdateCatalog("category");
  const [name, setName] = useState("");
  const rows = visibleRows(data ?? [], query, showInactive, (c) => c.subcategories.map((s) => s.name).join(" "));

  return (
    <CatalogSection
      intro="Los grandes grupos de gasto (Materias primas, Empaques, Servicios…). Con ellos se suman los gastos de la semana y del mes. Toca una categoría para ver sus subcategorías."
      query={query}
      onQuery={setQuery}
      showInactive={showInactive}
      onShowInactive={setShowInactive}
      newLabel="Nueva categoría"
      renderNew={(close) => (
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            if (await authorized("Crear categoría", (auth) => create.mutateAsync({ name: name.trim(), managerAuthorization: auth }))) {
              setName("");
              close();
            }
          }}
        >
          <Input aria-label="Nombre de la categoría" autoFocus placeholder="Ej.: Aseo" value={name} onChange={(e) => setName(e.target.value)} className="h-11" />
          <Button type="submit" className="h-11" disabled={!name.trim() || create.isPending}>
            Crear categoría
          </Button>
        </form>
      )}
    >
      <ul className={listClass} aria-label="Categorías">
        {rows.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Sin resultados.</li>}
        {rows.map((c) => {
          const subs = c.subcategories.filter((s) => s.isActive).map((s) => s.name);
          return (
            <CatalogRow
              key={c.id}
              name={c.name}
              detail={subs.length ? subs.join(" · ") : "Sin subcategorías"}
              isActive={c.isActive}
              busy={update.isPending && update.variables?.id === c.id}
              onToggleActive={() =>
                authorized(c.isActive ? "Desactivar categoría" : "Activar categoría", (auth) =>
                  update.mutateAsync({ id: c.id, patch: { isActive: !c.isActive }, managerAuthorization: auth }),
                )
              }
              renderEdit={(close) => (
                <NameEditor
                  label={`Nombre de ${c.name}`}
                  initial={c.name}
                  saving={update.isPending}
                  onCancel={close}
                  onSave={async (n) =>
                    (await authorized("Renombrar categoría", (auth) => update.mutateAsync({ id: c.id, patch: { name: n }, managerAuthorization: auth }))) &&
                    close()
                  }
                />
              )}
            >
              <Subcategories category={c} showInactive={showInactive} />
            </CatalogRow>
          );
        })}
      </ul>
    </CatalogSection>
  );
}
