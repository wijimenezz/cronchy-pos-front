"use client";

import { Loader2, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { withManagerAuth } from "@/features/manager-auth/manager-auth";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  allocateExpense,
  useCreateExternalExpense,
  useExpenseCategories,
  useRegisterMovement,
  useSupplierItems,
  useSuppliers,
  useSupplies,
  type ExternalExpenseBody,
  type MovementBody,
} from "./api";
import {
  applyAllocation,
  arrivable,
  itemLabel,
  toggleArrived,
  cashExpenseBody,
  externalExpenseBody,
  lineProblems,
  linesTotal,
  toLineInput,
  type DocumentType,
  type DraftLine,
  type PaidWith,
  type Unit,
} from "./expense-model";

const DOCS: { value: DocumentType; label: string }[] = [
  { value: "none", label: "Sin documento" },
  { value: "paper_invoice", label: "Factura en papel" },
  { value: "electronic_invoice", label: "Factura electrónica" },
  { value: "support_document", label: "Documento soporte" },
];
const PAID_WITH: { value: PaidWith; label: string }[] = [
  { value: "bank_transfer", label: "Transferencia del banco" },
  { value: "owner_cash", label: "Efectivo del dueño" },
  { value: "card", label: "Tarjeta" },
  { value: "other", label: "Otro" },
];
const UNITS: { value: Unit; label: string }[] = [
  { value: "unit", label: "Unidades" },
  { value: "g", label: "Gramos" },
  { value: "ml", label: "Mililitros" },
];

const money = (v: string) => Number(v.replace(/\D/g, "").slice(0, 10) || 0);
let seq = 0;
const key = () => `l${++seq}`;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

export type ExpensePreset = { reason: string; lines: DraftLine[] };

/**
 * GASTO (BR-CASH-004/008): de caja (sale del cajón, afecta el arqueo) o externo (pagado fuera,
 * no lo afecta). Líneas por insumo, insumo nuevo o línea libre; con «Solo tengo el total» la API
 * propone el reparto. Lo autoriza el encargado al guardar.
 */
export function ExpenseForm({
  mode,
  shiftId,
  preset,
  onDone,
}: {
  mode: "cash" | "external";
  shiftId?: string;
  preset?: ExpensePreset;
  onDone: () => void;
}) {
  const { data: categories } = useExpenseCategories();
  const { data: supplies } = useSupplies();
  const { data: suppliers } = useSuppliers();
  const register = useRegisterMovement(shiftId);
  const createExternal = useCreateExternalExpense();

  const [reason, setReason] = useState(preset?.reason ?? "");
  const [lines, setLines] = useState<DraftLine[]>(preset?.lines ?? []);
  const [supplierId, setSupplierId] = useState("");
  const [documentType, setDocumentType] = useState<DocumentType>("none");
  const [documentNumber, setDocumentNumber] = useState("");
  const [cufe, setCufe] = useState("");
  const [paidOn, setPaidOn] = useState(today());
  const [paidWith, setPaidWith] = useState<PaidWith>("bank_transfer");
  const [description, setDescription] = useState("");
  const [onlyTotal, setOnlyTotal] = useState(false);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [allocating, setAllocating] = useState(false);
  const supplierItems = useSupplierItems(supplierId || undefined);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return (supplies ?? []).filter((s) => s.isActive && s.name.toLowerCase().includes(q)).slice(0, 6);
  }, [search, supplies]);

  const update = (k: string, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)));
  const addSupply = (id: string, name: string) =>
    setLines((ls) => [...ls, { key: key(), kind: "supply", supplyId: id, label: name, costSource: "entered" }]);
  const firstCategory = categories?.find((c) => c.isActive)?.id ?? "";

  const items = arrivable(supplierItems.data ?? []);
  const arrived = new Set(lines.map((l) => l.supplierItemId).filter(Boolean));
  const chooseSupplier = (id: string) => {
    setSupplierId(id);
    setLines((ls) => ls.filter((l) => !l.supplierItemId)); // lo marcado era del proveedor anterior
  };

  const propose = async () => {
    if (!total || lines.length === 0) return;
    setAllocating(true);
    try {
      const r = await allocateExpense({
        total,
        ...(supplierId ? { supplierId } : {}),
        lines: lines.map((l) => toLineInput(l, false)) as never,
      });
      setLines((ls) => applyAllocation(ls, r.lines.map((x) => x.amount)));
    } catch (e) {
      toast.error(mensajeDeError(e));
    } finally {
      setAllocating(false);
    }
  };

  const problems = [
    ...lineProblems(lines),
    ...(mode === "cash" && reason.trim().length < 3 ? ["Escribe el motivo del gasto."] : []),
    ...(mode === "external" && paidWith === "other" && !description.trim() ? ["Con «Otro», describe cómo se pagó."] : []),
  ];
  const doc = { supplierId: supplierId || undefined, documentType, documentNumber, cufe };
  const pending = register.isPending || createExternal.isPending;

  const save = async () => {
    try {
      const done =
        mode === "cash"
          ? await withManagerAuth(`Gasto de ${formatCOP(linesTotal(lines))}`, (auth) =>
              register.mutateAsync({ body: cashExpenseBody({ reason, lines, doc }) as MovementBody, managerAuthorization: auth }),
            )
          : await withManagerAuth(`Gasto externo de ${formatCOP(linesTotal(lines))}`, (auth) =>
              createExternal.mutateAsync({
                body: externalExpenseBody({ lines, doc, paidOn, paidWith, description }) as ExternalExpenseBody,
                managerAuthorization: auth,
              }),
            );
      if (done) {
        toast.success(mode === "cash" ? "Gasto registrado" : "Gasto externo registrado");
        onDone();
      }
    } catch (e) {
      toast.error(mensajeDeError(e));
    }
  };

  return (
    <div className="space-y-5">
      {mode === "cash" && (
        <label className="block space-y-2">
          <span className="text-sm font-medium">Motivo</span>
          <Input aria-label="Motivo del gasto" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej.: compra en la plaza" className="h-11" />
        </label>
      )}

      <section className="space-y-3">
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Proveedor (opcional)</span>
          <select aria-label="Proveedor" className="h-11 w-full rounded-md border border-input bg-card px-2" value={supplierId} onChange={(e) => chooseSupplier(e.target.value)}>
            <option value="">Sin proveedor</option>
            {(suppliers ?? []).filter((s) => s.isActive).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {supplierId && (
          <div className="rounded-lg border border-border p-3">
            <h3 className="mb-2 font-semibold">¿Qué llegó?</h3>
            {supplierItems.isLoading && <p className="text-sm text-muted-foreground">Cargando sus productos…</p>}
            {supplierItems.isSuccess && items.length === 0 && (
              <p className="text-sm text-muted-foreground">Este proveedor todavía no tiene productos. Agrega las líneas abajo: la próxima vez aparecerán aquí.</p>
            )}
            <ul aria-label="Productos del proveedor" className="space-y-1">
              {items.map((it) => (
                <li key={it.id}>
                  <label
                    className={cn(
                      "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-2",
                      arrived.has(it.id) ? "border-primary/40 bg-primary/5" : "border-transparent hover:bg-muted",
                    )}
                  >
                    <input type="checkbox" className="size-5" checked={arrived.has(it.id)} onChange={() => setLines((ls) => toggleArrived(ls, it, key()))} />
                    <span className={cn("flex-1", arrived.has(it.id) ? "font-bold" : "font-normal")}>{itemLabel(it)}</span>
                    {it.lastQuantity != null && it.lastAmount != null && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        última: {it.lastQuantity.toLocaleString("es-CO")} · {formatCOP(it.lastAmount)}
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Líneas</h3>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={onlyTotal} onChange={(e) => setOnlyTotal(e.target.checked)} />
            Solo tengo el total
          </label>
        </div>

        <div className="relative">
          <Input aria-label="Buscar insumo" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar insumo…" className="h-11" />
          {matches.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-card shadow-lg">
              {matches.map((s) => (
                <li key={s.id}>
                  <button type="button" className="w-full px-3 py-2 text-left hover:bg-muted" onClick={() => (addSupply(s.id, s.name), setSearch(""))}>
                    {s.name} <span className="text-xs text-muted-foreground">· {s.expenseCategoryName}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { key: key(), kind: "free", label: "Línea libre", expenseCategoryId: firstCategory, costSource: "entered" }])}>
            <Plus /> Línea libre
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setLines((ls) => [...ls, { key: key(), kind: "new", label: "Insumo nuevo", newSupply: { name: search.trim(), expenseCategoryId: firstCategory, unit: "unit" }, costSource: "entered" }])
            }
          >
            <Plus /> Insumo nuevo
          </Button>
        </div>

        <ul className="space-y-2">
          {lines.map((l) => (
            <li key={l.key} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                {l.kind === "new" ? (
                  <Input aria-label="Nombre del insumo nuevo" value={l.newSupply?.name ?? ""} onChange={(e) => update(l.key, { newSupply: { ...l.newSupply!, name: e.target.value }, label: e.target.value })} placeholder="Nombre del insumo" className="h-10 flex-1" />
                ) : l.kind === "free" ? (
                  <Input aria-label="Descripción de la línea" value={l.description ?? ""} onChange={(e) => update(l.key, { description: e.target.value })} placeholder="Descripción (opcional)" className="h-10 flex-1" />
                ) : (
                  <span className="flex-1 text-base font-bold">{l.label}</span>
                )}
                <Button type="button" variant="ghost" size="icon" aria-label={`Quitar ${l.label}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  <Trash2 />
                </Button>
              </div>
              {(l.kind === "free" || l.kind === "new") && (
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Categoría"
                    className="h-10 rounded-md border border-input bg-card px-2 text-sm"
                    value={l.kind === "free" ? l.expenseCategoryId : l.newSupply?.expenseCategoryId}
                    onChange={(e) =>
                      l.kind === "free"
                        ? update(l.key, { expenseCategoryId: e.target.value, expenseSubcategoryId: undefined })
                        : update(l.key, { newSupply: { ...l.newSupply!, expenseCategoryId: e.target.value, expenseSubcategoryId: undefined } })
                    }
                  >
                    {(categories ?? []).filter((c) => c.isActive).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {(() => {
                    const catId = l.kind === "free" ? l.expenseCategoryId : l.newSupply?.expenseCategoryId;
                    const subs = categories?.find((c) => c.id === catId)?.subcategories.filter((s) => s.isActive) ?? [];
                    if (!subs.length) return null;
                    const value = l.kind === "free" ? l.expenseSubcategoryId : l.newSupply?.expenseSubcategoryId;
                    return (
                      <select
                        aria-label="Subcategoría"
                        className="h-10 rounded-md border border-input bg-card px-2 text-sm"
                        value={value ?? ""}
                        onChange={(e) =>
                          l.kind === "free"
                            ? update(l.key, { expenseSubcategoryId: e.target.value || undefined })
                            : update(l.key, { newSupply: { ...l.newSupply!, expenseSubcategoryId: e.target.value || undefined } })
                        }
                      >
                        <option value="">Sin subcategoría</option>
                        {subs.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    );
                  })()}
                  {l.kind === "new" && (
                    <select aria-label="Unidad" className="h-10 rounded-md border border-input bg-card px-2 text-sm" value={l.newSupply?.unit} onChange={(e) => update(l.key, { newSupply: { ...l.newSupply!, unit: e.target.value as Unit } })}>
                      {UNITS.map((u) => (
                        <option key={u.value} value={u.value}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  Cantidad
                  <Input aria-label={`Cantidad de ${l.label}`} inputMode="decimal" value={l.quantity ?? ""} onChange={(e) => update(l.key, { quantity: Number(e.target.value.replace(",", ".")) || undefined })} className="h-10 w-24 text-right" />
                  {l.unitLabel && <span>{l.unitLabel}</span>}
                </label>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  Monto
                  <Input
                    aria-label={`Monto de ${l.label}`}
                    inputMode="numeric"
                    value={l.amount ? l.amount.toLocaleString("es-CO") : ""}
                    onChange={(e) => update(l.key, { amount: money(e.target.value) || undefined, costSource: "entered" })}
                    className="h-10 w-36 text-right tabular-nums"
                  />
                </label>
                {l.costSource === "allocated" && <span className="rounded-full bg-info-soft px-2 text-xs text-info">estimado</span>}
              </div>
            </li>
          ))}
        </ul>

        {onlyTotal && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/50 p-3">
            <label className="flex items-center gap-2 text-sm">
              Total de la factura
              <Input aria-label="Total de la factura" inputMode="numeric" value={total ? total.toLocaleString("es-CO") : ""} onChange={(e) => setTotal(money(e.target.value))} className="h-10 w-36 text-right tabular-nums" />
            </label>
            <Button type="button" variant="secondary" disabled={!total || lines.length === 0 || allocating} onClick={propose}>
              {allocating && <Loader2 className="animate-spin" />} Proponer reparto
            </Button>
          </div>
        )}
        <p className="text-right text-lg font-semibold tabular-nums">Total {formatCOP(linesTotal(lines))}</p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">
          <span className="font-medium">Documento</span>
          <select aria-label="Documento" className="h-11 w-full rounded-md border border-input bg-card px-2" value={documentType} onChange={(e) => setDocumentType(e.target.value as DocumentType)}>
            {DOCS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        {documentType !== "none" && (
          <label className="space-y-1 text-sm">
            <span className="font-medium">Número</span>
            <Input aria-label="Número del documento" value={documentNumber} onChange={(e) => setDocumentNumber(e.target.value)} className="h-11" />
          </label>
        )}
        {mode === "external" && documentType === "electronic_invoice" && (
          <label className="space-y-1 text-sm sm:col-span-2">
            <span className="font-medium">CUFE (opcional)</span>
            <Input aria-label="CUFE" value={cufe} onChange={(e) => setCufe(e.target.value)} className="h-11 font-mono text-xs" />
          </label>
        )}
        {mode === "external" && (
          <>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Fecha del pago</span>
              <Input aria-label="Fecha del pago" type="date" max={today()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className="h-11" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Se pagó con</span>
              <select aria-label="Se pagó con" className="h-11 w-full rounded-md border border-input bg-card px-2" value={paidWith} onChange={(e) => setPaidWith(e.target.value as PaidWith)}>
                {PAID_WITH.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={cn("space-y-1 text-sm sm:col-span-2", paidWith !== "other" && "hidden")}>
              <span className="font-medium">Descripción</span>
              <Input aria-label="Descripción del pago" value={description} onChange={(e) => setDescription(e.target.value)} className="h-11" />
            </label>
          </>
        )}
      </section>

      {problems.length > 0 && lines.length > 0 && <p className="text-sm text-warning">{problems[0]}</p>}
      <Button className="h-12 w-full text-base" disabled={problems.length > 0 || pending} onClick={save}>
        {pending && <Loader2 className="animate-spin" />} {mode === "cash" ? "Registrar gasto" : "Registrar gasto externo"} · {formatCOP(linesTotal(lines))}
      </Button>
    </div>
  );
}
