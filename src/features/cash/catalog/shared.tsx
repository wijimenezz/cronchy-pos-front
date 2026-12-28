"use client";

import { Loader2, Plus, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { mensajeDeError } from "@/lib/errors/api-error";
import type { ManagerAuthorization } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Qué filas se ven: las activas (o todas con «Ver desactivados») que coinciden con la búsqueda, por nombre. */
export function visibleRows<T extends { name: string; isActive: boolean }>(rows: T[], query: string, showInactive: boolean, extra?: (r: T) => string): T[] {
  const q = normalize(query.trim());
  return rows
    .filter((r) => (showInactive || r.isActive) && (!q || normalize(`${r.name} ${extra?.(r) ?? ""}`).includes(q)))
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name, "es"));
}

/** Corre una acción del catálogo: el encargado directo; el cajero, con el código del encargado. */
export async function authorized<T>(action: string, run: (auth?: ManagerAuthorization) => Promise<T>, ok = `${action}: listo`) {
  try {
    const r = await withManagerAuth(action, run);
    if (r !== null) toast.success(ok);
    return r !== null;
  } catch (e) {
    toast.error(mensajeDeError(e));
    return false;
  }
}

/**
 * El marco de cada sub-pestaña: para qué sirve, buscador, «+ Nuevo …» (abre el formulario) y
 * «Ver desactivados». Las filas van como hijos.
 */
export function CatalogSection({
  intro,
  query,
  onQuery,
  showInactive,
  onShowInactive,
  newLabel,
  renderNew,
  children,
}: {
  intro: ReactNode;
  query: string;
  onQuery: (q: string) => void;
  showInactive: boolean;
  onShowInactive: (v: boolean) => void;
  newLabel: string;
  /** El formulario de crear; recibe con qué cerrarlo. */
  renderNew: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="max-w-3xl space-y-4">
      <p className="rounded-lg bg-info-soft px-4 py-3 text-sm text-info">{intro}</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Buscar en el catálogo" value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Buscar…" className="h-11 pl-9" />
        </label>
        <label className="flex h-11 items-center gap-2 px-1 text-sm text-muted-foreground">
          <input type="checkbox" className="size-4" checked={showInactive} onChange={(e) => onShowInactive(e.target.checked)} />
          Ver desactivados
        </label>
        <Button className="h-11" variant={creating ? "secondary" : "default"} onClick={() => setCreating((v) => !v)}>
          <Plus /> {newLabel}
        </Button>
      </div>
      {creating && <div className="rounded-xl border border-border bg-card p-4">{renderNew(() => setCreating(false))}</div>}
      {children}
    </div>
  );
}

/**
 * Una fila del catálogo: nombre (y detalle), «Editar» abre la edición en la misma fila,
 * «Desactivar» / «Activar». Tocar el nombre despliega `children` (presentaciones, productos…).
 */
export function CatalogRow({
  name,
  detail,
  isActive,
  busy,
  onToggleActive,
  renderEdit,
  children,
}: {
  name: string;
  detail?: ReactNode;
  isActive: boolean;
  busy?: boolean;
  onToggleActive: () => void;
  /** El formulario de editar; recibe con qué cerrarlo. */
  renderEdit: (close: () => void) => ReactNode;
  /** Lo que se despliega al tocar el nombre. */
  children?: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("space-y-2 px-4 py-3", !isActive && "bg-muted/40")}>
      {editing ? (
        renderEdit(() => setEditing(false))
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={cn("min-w-0 flex-1 text-left", !children && "cursor-default")}
            aria-expanded={children ? open : undefined}
            onClick={() => children && setOpen((v) => !v)}
          >
            <span className={cn("font-medium", !isActive && "text-muted-foreground line-through")}>{name}</span>
            {!isActive && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Desactivado</span>}
            {detail && <span className="block text-sm text-muted-foreground">{detail}</span>}
          </button>
          {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          <Button size="sm" variant="ghost" aria-label={`Editar ${name}`} onClick={() => setEditing(true)} disabled={!isActive}>
            Editar
          </Button>
          <Button size="sm" variant="ghost" className={isActive ? "text-destructive" : ""} aria-label={`${isActive ? "Desactivar" : "Activar"} ${name}`} disabled={busy} onClick={onToggleActive}>
            {isActive ? "Desactivar" : "Activar"}
          </Button>
        </div>
      )}
      {open && children}
    </li>
  );
}

/** Editar el nombre en la misma fila (con Guardar / Cancelar). `extra` agrega campos (p. ej. la categoría). */
export function NameEditor({
  label,
  initial,
  extra,
  saving,
  onSave,
  onCancel,
}: {
  label: string;
  initial: string;
  extra?: ReactNode;
  saving?: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial);
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name);
      }}
    >
      <Input aria-label={label} autoFocus value={name} onChange={(e) => setName(e.target.value)} className="h-10 min-w-40 flex-1" maxLength={80} />
      {extra}
      <Button type="submit" size="sm" className="h-10" disabled={!name.trim() || saving}>
        Guardar
      </Button>
      <Button type="button" size="sm" variant="ghost" className="h-10" onClick={onCancel}>
        Cancelar
      </Button>
    </form>
  );
}

export const listClass = "divide-y divide-border overflow-hidden rounded-xl border border-border bg-card";
