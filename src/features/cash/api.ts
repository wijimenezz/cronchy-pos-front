"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import { keys } from "@/features/pos/api";
import { api, unwrap } from "@/lib/api/client";
import type { ApiBody, ApiResponse, ManagerAuthorization } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";

const storeId = () => {
  const id = useSessionStore.getState().device?.storeId;
  if (!id) throw new Error("La tablet no está vinculada");
  return id;
};

export const cashKeys = {
  movements: (shiftId: string) => ["cash", "movements", shiftId] as const,
  history: ["cash", "history"] as const,
  payments: (shiftId: string) => ["cash", "payments", shiftId] as const,
  summary: (shiftId: string) => ["cash", "summary", shiftId] as const,
};

export type CountBody = ApiBody<"/api/v1/cash-shifts/{id}/counts", "post">;
export type CountResult = ApiResponse<"/api/v1/cash-shifts/{id}/counts", "post", 200>;
export type ShiftSummary = ApiResponse<"/api/v1/cash-shifts/{id}/summary", "get", 200>;
export type StartCountResult = ApiResponse<"/api/v1/cash-shifts/{id}/start-count", "post", 200>;
export type ShiftPayment = ApiResponse<"/api/v1/cash-shifts/{id}/payments", "get", 200>["data"][number];
export type HistoryShift = ApiResponse<"/api/v1/stores/{storeId}/cash-shifts", "get", 200>["data"][number];

/**
 * Header `Manager-Authorization` para los GET (el cuerpo no existe ahí):
 * `totp <userId> <code>` · `recovery <userId> <code>` · `nfc <cardUid>` · `closing <token>`.
 */
export function authHeader(auth: ManagerAuthorization | undefined): Record<string, string> {
  if (!auth) return {};
  if (auth.method === "nfc") return { "manager-authorization": `nfc ${auth.cardUid}` };
  return { "manager-authorization": `${auth.method} ${auth.userId} ${auth.code}` };
}

export const closingHeader = (token: string) => ({ "manager-authorization": `closing ${token}` });

// ---------------- El token del arqueo: solo en memoria, nunca en disco ----------------

type ClosingToken = { shiftId: string; token: string; expiresAt: string };
export const useClosingToken = create<{ current: ClosingToken | null; set(t: ClosingToken | null): void }>((set) => ({
  current: null,
  set: (current) => set({ current }),
}));

/** El token vigente del arqueo de ese turno, o null si no hay o venció. */
export function validClosingToken(shiftId: string, now = Date.now()): string | null {
  const t = useClosingToken.getState().current;
  if (!t || t.shiftId !== shiftId) return null;
  return new Date(t.expiresAt).getTime() - now > 15_000 ? t.token : null;
}

// ---------------- Lecturas ----------------

/** Movimientos del turno, como los ve el cajero: cada uno con su monto, sin sumas (BR-CASH-005). */
export function useShiftMovements(shiftId: string | undefined) {
  return useQuery({
    queryKey: cashKeys.movements(shiftId ?? "none"),
    queryFn: () => unwrap(api.GET("/api/v1/cash-shifts/{id}/movements", { params: { path: { id: shiftId! } } })).then((r) => r.data),
    enabled: !!shiftId,
  });
}

/** Turnos anteriores de la sede, del más nuevo al más viejo. */
export function useShiftHistory(enabled = true) {
  return useQuery({
    enabled,
    queryKey: cashKeys.history,
    queryFn: () =>
      unwrap(api.GET("/api/v1/stores/{storeId}/cash-shifts", { params: { path: { storeId: storeId() }, query: { limit: 30 } } })),
  });
}

/** Pagos del turno (para corregir el método de uno). Durante el arqueo, con el token. */
export function useShiftPayments(shiftId: string | undefined, token: string | null) {
  return useQuery({
    queryKey: cashKeys.payments(shiftId ?? "none"),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/cash-shifts/{id}/payments", {
          params: { path: { id: shiftId! }, header: token ? closingHeader(token) : {} },
        }),
      ).then((r) => r.data),
    enabled: !!shiftId,
  });
}

export function fetchSummary(shiftId: string, headers: Record<string, string>) {
  return unwrap(api.GET("/api/v1/cash-shifts/{id}/summary", { params: { path: { id: shiftId }, header: headers } }));
}

// ---------------- Arqueo y cierre ----------------

function useShiftChanged() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: keys.shift });
    qc.invalidateQueries({ queryKey: cashKeys.history });
  };
}

/** Iniciar el arqueo: el turno pasa a `closing` y llega el token de 30 min. */
export function useStartCount() {
  const changed = useShiftChanged();
  return useMutation({
    mutationFn: (vars: { shiftId: string; acknowledgeOpenOrders?: boolean; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/cash-shifts/{id}/start-count", {
          params: { path: { id: vars.shiftId } },
          body: { acknowledgeOpenOrders: vars.acknowledgeOpenOrders, managerAuthorization: vars.managerAuthorization },
        }),
      ),
    onSuccess: (r, vars) => {
      useClosingToken.getState().set({ shiftId: vars.shiftId, token: r.closingToken, expiresAt: r.expiresAt });
      changed();
    },
  });
}

/** Token nuevo para seguir un arqueo empezado (venció, o se recargó la página). Nunca `cancel-count`. */
export function useRenewClosingToken() {
  return useMutation({
    mutationFn: (vars: { shiftId: string; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/cash-shifts/{id}/closing-token", {
          params: { path: { id: vars.shiftId } },
          body: { managerAuthorization: vars.managerAuthorization },
        }),
      ),
    onSuccess: (r, vars) => useClosingToken.getState().set({ shiftId: vars.shiftId, token: r.closingToken, expiresAt: r.expiresAt }),
  });
}

/** Contar a ciegas: después de enviar se ve lo esperado y la diferencia. Se puede recontar. */
export function useSubmitCount() {
  return useMutation({
    mutationFn: (vars: { shiftId: string; token: string; body: CountBody }) =>
      unwrap(
        api.POST("/api/v1/cash-shifts/{id}/counts", {
          params: { path: { id: vars.shiftId }, header: closingHeader(vars.token) },
          body: vars.body,
        }),
      ),
  });
}

export function useCloseShift() {
  const changed = useShiftChanged();
  return useMutation({
    mutationFn: (vars: { shiftId: string; token: string; differenceReason?: string }) =>
      unwrap(
        api.POST("/api/v1/cash-shifts/{id}/close", {
          params: { path: { id: vars.shiftId }, header: closingHeader(vars.token) },
          body: vars.differenceReason ? { differenceReason: vars.differenceReason } : {},
        }),
      ),
    onSuccess: () => {
      useClosingToken.getState().set(null);
      changed();
    },
  });
}

/** «Volver a vender»: cancela el arqueo (solo encargado). */
export function useCancelCount() {
  const changed = useShiftChanged();
  return useMutation({
    mutationFn: (vars: { shiftId: string; headers: Record<string, string> }) =>
      unwrap(api.POST("/api/v1/cash-shifts/{id}/cancel-count", { params: { path: { id: vars.shiftId }, header: vars.headers as never } })),
    onSuccess: () => {
      useClosingToken.getState().set(null);
      changed();
    },
  });
}

/** Corregir el método de un pago mal clasificado (sin código, BR-CASH-002 nivel 3). */
export function useChangePaymentMethod(shiftId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { paymentId: string; storePaymentMethodId: string; reason: string }) =>
      unwrap(
        api.POST("/api/v1/payments/{id}/change-method", {
          params: { path: { id: vars.paymentId } },
          body: { storePaymentMethodId: vars.storePaymentMethodId, reason: vars.reason },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: cashKeys.payments(shiftId ?? "none") }),
  });
}

// ---------------- El cuerpo del conteo ----------------

/**
 * Lo que se cuenta: por billetes (+ monedas) o solo el total, más lo que dice cada app de
 * transferencias. El servidor suma; el POS no muestra nada esperado hasta enviar.
 */
export function countBody(input: {
  mode: "bills" | "total";
  bills: Record<string, number>;
  coins: number;
  cashTotal: number;
  methods: Record<string, number>;
}): CountBody {
  const cash =
    input.mode === "total"
      ? { total: input.cashTotal }
      : {
          denominations: Object.fromEntries(Object.entries(input.bills).filter(([, n]) => n > 0)),
          coins: input.coins,
        };
  return {
    cash,
    methods: Object.entries(input.methods).map(([storePaymentMethodId, reported]) => ({ storePaymentMethodId, reported })),
  };
}

/**
 * El total cuadra pero un método sobra y otro falta por lo mismo: casi siempre es un pago mal
 * clasificado (efectivo marcado como Nequi…), no plata perdida (BR-CASH-002 nivel 2).
 */
export function looksMisclassified(r: Pick<CountResult, "total" | "cash" | "methods">): boolean {
  if (r.total.difference !== 0) return false;
  const diffs = [r.cash.difference, ...r.methods.map((m) => m.difference)];
  return diffs.some((d) => d > 0) && diffs.some((d) => d < 0);
}

// ---------------- Movimientos, gastos y catálogo de gastos (3c) ----------------

export type ExpenseCategory = ApiResponse<"/api/v1/expense-categories", "get", 200>["data"][number];
export type Supply = ApiResponse<"/api/v1/supplies", "get", 200>["data"][number];
export type Supplier = ApiResponse<"/api/v1/suppliers", "get", 200>["data"][number];
export type SupplierItem = ApiResponse<"/api/v1/suppliers/{id}/items", "get", 200>["data"][number];
export type ExternalExpense = ApiResponse<"/api/v1/stores/{storeId}/external-expenses", "get", 200>["data"][number];
export type MovementBody = ApiBody<"/api/v1/cash-shifts/{id}/movements", "post">;
export type ExternalExpenseBody = ApiBody<"/api/v1/stores/{storeId}/external-expenses", "post">;
export type AllocationBody = ApiBody<"/api/v1/stores/{storeId}/expense-allocations", "post">;

export const catalogKeys = {
  categories: ["expense", "categories"] as const,
  supplies: ["expense", "supplies"] as const,
  suppliers: ["expense", "suppliers"] as const,
  supplierItems: (id: string) => ["expense", "supplier-items", id] as const,
  external: (from: string) => ["expense", "external", from] as const,
};

/** Una clave nueva por operación; el mismo cuerpo reintentado por red la reusa (`useCommand` no aplica a GET). */
const idemHeader = () => ({ "Idempotency-Key": crypto.randomUUID() });

/** Con `all`, también las desactivadas (para el catálogo con «Ver desactivados»). */
export function useExpenseCategories(all = false) {
  return useQuery({
    queryKey: [...catalogKeys.categories, all ? "all" : "active"],
    queryFn: () =>
      unwrap(api.GET("/api/v1/expense-categories", { params: { query: all ? { includeInactive: "true" } : {} } })).then((r) => r.data),
    staleTime: 60_000,
  });
}
export function useSupplies() {
  return useQuery({ queryKey: catalogKeys.supplies, queryFn: () => unwrap(api.GET("/api/v1/supplies")).then((r) => r.data), staleTime: 60_000 });
}
export function useSuppliers(all = false) {
  return useQuery({
    queryKey: [...catalogKeys.suppliers, all ? "all" : "active"],
    queryFn: () => unwrap(api.GET("/api/v1/suppliers", { params: { query: all ? { includeInactive: "true" } : {} } })).then((r) => r.data),
    staleTime: 60_000,
  });
}
/** Los productos que se le compran a un proveedor (alias), lo más reciente primero. Con `all`, también los desactivados. */
export function useSupplierItems(supplierId: string | undefined, all = false) {
  return useQuery({
    queryKey: [...catalogKeys.supplierItems(supplierId ?? "none"), all ? "all" : "active"],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/suppliers/{id}/items", {
          params: { path: { id: supplierId! }, query: all ? { includeInactive: "true" } : {} } as never,
        }),
      ).then((r) => r.data),
    enabled: !!supplierId,
  });
}

/** Lo que cambia al registrar o anular un gasto: los últimos precios del proveedor y los totales. */
function afterExpense(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: catalogKeys.supplies }); // un gasto puede crear insumos
  qc.invalidateQueries({ queryKey: ["expense", "supplier-items"] });
  qc.invalidateQueries({ queryKey: ["expense", "report"] });
}

export type SupplyPresentation = ApiResponse<"/api/v1/supplies/{id}/presentations", "get", 200>["data"][number];

export function usePresentations(supplyId: string | undefined) {
  return useQuery({
    queryKey: ["expense", "presentations", supplyId ?? "none"],
    queryFn: () => unwrap(api.GET("/api/v1/supplies/{id}/presentations", { params: { path: { id: supplyId! } } })).then((r) => r.data),
    enabled: !!supplyId,
  });
}

export function useCreatePresentation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { supplyId: string; name: string; baseQuantity: number; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/supplies/{id}/presentations", {
          params: { path: { id: vars.supplyId } },
          body: { name: vars.name, baseQuantity: vars.baseQuantity, managerAuthorization: vars.managerAuthorization } as never,
        }),
      ),
    onSuccess: (_d, vars) => qc.invalidateQueries({ queryKey: ["expense", "presentations", vars.supplyId] }),
  });
}

export function useCreateSupplierItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      supplierId: string;
      supplyId: string;
      presentationId?: string;
      supplierCode?: string;
      supplierDescription?: string;
      managerAuthorization?: ManagerAuthorization;
    }) => {
      const { supplierId, ...rest } = vars;
      const body = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== ""));
      return unwrap(api.POST("/api/v1/suppliers/{id}/items", { params: { path: { id: supplierId } }, body: body as never }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["expense", "supplier-items"] }),
  });
}

export function useUpdateSupplierItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; isActive?: boolean; presentationId?: string | null; managerAuthorization?: ManagerAuthorization }) => {
      const { id, ...body } = vars;
      return unwrap(api.PATCH("/api/v1/supplier-items/{id}", { params: { path: { id } }, body: body as never }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["expense", "supplier-items"] }),
  });
}

/** La forma JSON (sin ). */
export type ExpenseReport = Exclude<ApiResponse<"/api/v1/reports/expenses", "get", 200>, string>;

/** Gastos de caja + externos por jornada (solo con sesión de encargado o admin; el cajero recibe 403). */
export function useExpenseReport(range: { from: string; to: string }, groupBy: "category" | "businessDate", enabled: boolean) {
  return useQuery({
    queryKey: ["expense", "report", range.from, range.to, groupBy],
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/reports/expenses", {
          params: { query: { from: range.from, to: range.to, storeId: storeId(), groupBy } as never },
        }),
      ) as Promise<ExpenseReport>,
    enabled,
    staleTime: 30_000,
  });
}

/** Registrar un movimiento del turno: otro ingreso, retiro, ajuste de base o gasto. */
export function useRegisterMovement(shiftId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { body: MovementBody; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/cash-shifts/{id}/movements", {
          params: { path: { id: shiftId! } },
          headers: idemHeader(),
          body: { ...vars.body, ...(vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {}) } as MovementBody,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cashKeys.movements(shiftId ?? "none") });
      afterExpense(qc);
    },
  });
}

export function useVoidMovement(shiftId: string | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { movementId: string; reason: string; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/cash-movements/{id}/void", {
          params: { path: { id: vars.movementId } },
          headers: idemHeader(),
          body: { reason: vars.reason, managerAuthorization: vars.managerAuthorization },
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: cashKeys.movements(shiftId ?? "none") });
      afterExpense(qc);
    },
  });
}

/** La vista previa del reparto de un total entre las líneas (no guarda nada). */
export function allocateExpense(body: AllocationBody) {
  return unwrap(
    api.POST("/api/v1/stores/{storeId}/expense-allocations", { params: { path: { storeId: storeId() } }, body }),
  );
}

export function useExternalExpenses(from: string) {
  return useQuery({
    queryKey: catalogKeys.external(from),
    queryFn: () =>
      unwrap(
        api.GET("/api/v1/stores/{storeId}/external-expenses", {
          params: { path: { storeId: storeId() }, query: { from, limit: 100, includeVoided: "true" } },
        }),
      ).then((r) => r.data),
  });
}

export function useCreateExternalExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { body: ExternalExpenseBody; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/stores/{storeId}/external-expenses", {
          params: { path: { storeId: storeId() } },
          headers: idemHeader(),
          body: { ...vars.body, ...(vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {}) } as ExternalExpenseBody,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expense", "external"] });
      afterExpense(qc);
    },
  });
}

export function useVoidExternalExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; reason: string; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/external-expenses/{id}/void", {
          params: { path: { id: vars.id } },
          headers: idemHeader(),
          body: { reason: vars.reason, managerAuthorization: vars.managerAuthorization } as never,
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expense", "external"] });
      afterExpense(qc);
    },
  });
}

// ---- Catálogo (encargado; el cajero con código) ----

export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { name: string; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(api.POST("/api/v1/expense-categories", { body: { name: vars.name, managerAuthorization: vars.managerAuthorization } as never })),
    onSuccess: () => qc.invalidateQueries({ queryKey: catalogKeys.categories }),
  });
}

export function useCreateSubcategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { categoryId: string; name: string; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(
        api.POST("/api/v1/expense-categories/{id}/subcategories", {
          params: { path: { id: vars.categoryId } },
          body: { name: vars.name, managerAuthorization: vars.managerAuthorization },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: catalogKeys.categories }),
  });
}

export function useCreateSupply() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { name: string; expenseCategoryId: string; expenseSubcategoryId?: string; unit: "g" | "ml" | "unit"; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(api.POST("/api/v1/supplies", { body: vars })),
    onSuccess: () => qc.invalidateQueries({ queryKey: catalogKeys.supplies }),
  });
}

export function useCreateSupplier() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { name: string; taxId?: string | null; phone?: string | null; managerAuthorization?: ManagerAuthorization }) =>
      unwrap(api.POST("/api/v1/suppliers", { body: vars })),
    onSuccess: () => qc.invalidateQueries({ queryKey: catalogKeys.suppliers }),
  });
}

export type CatalogKind = "category" | "subcategory" | "supply" | "supplier";
export type CatalogPatch = { name?: string; isActive?: boolean; expenseCategoryId?: string; expenseSubcategoryId?: string | null };

/** El cuerpo del PATCH: solo lo que cambia (el nombre sin espacios de más). */
export function catalogPatchBody(patch: CatalogPatch) {
  return Object.fromEntries(
    Object.entries({ ...patch, name: patch.name?.trim() }).filter(([, v]) => v !== undefined && v !== ""),
  ) as CatalogPatch;
}

/** Editar o (des)activar algo del catálogo de gastos. Nunca se borra: desactivar no cambia los gastos viejos. */
export function useUpdateCatalog(kind: CatalogKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { id: string; patch: CatalogPatch; managerAuthorization?: ManagerAuthorization }): Promise<void> => {
      const body = { ...catalogPatchBody(vars.patch), ...(vars.managerAuthorization ? { managerAuthorization: vars.managerAuthorization } : {}) } as never;
      const path = { params: { path: { id: vars.id } }, body };
      if (kind === "category") await unwrap(api.PATCH("/api/v1/expense-categories/{id}", path));
      else if (kind === "subcategory") await unwrap(api.PATCH("/api/v1/expense-subcategories/{id}", path));
      else if (kind === "supply") await unwrap(api.PATCH("/api/v1/supplies/{id}", path));
      else await unwrap(api.PATCH("/api/v1/suppliers/{id}", path));
    },
    onSuccess: () => {
      // Una categoría renombrada cambia el nombre que muestran los insumos.
      qc.invalidateQueries({ queryKey: catalogKeys.categories });
      qc.invalidateQueries({ queryKey: catalogKeys.supplies });
      qc.invalidateQueries({ queryKey: catalogKeys.suppliers });
    },
  });
}
