"use client";

import { Nfc, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import { Numpad } from "@/components/pos/numpad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useStaff } from "@/features/pos/api";
import { t } from "@/i18n/es";
import type { ManagerAuthorization } from "@/lib/api/types";
import { ApiError } from "@/lib/errors/api-error";
import { cn } from "@/lib/utils";

/**
 * AUTORIZACIÓN DEL ENCARGADO (docs/frontend-guide.md §4).
 *
 * Las acciones restringidas no cierran la sesión del cajero: la tablet pide el código del
 * encargado para ESA petición. Uso:
 *
 *   const result = await withManagerAuth("Anular Cronchy Clásico", (auth) => mutateAsync({ ...vars, managerAuthorization: auth }));
 *
 * Primero intenta sin código (si quien está logueado ya es encargado, el backend lo deja pasar).
 * Solo si responde `AUTHORIZATION_REQUIRED` abre el modal. Un TOTP se gasta al usarse: si el
 * código es inválido se pide otro, nunca se reutiliza.
 */
type Pending = { action: string; resolve: (auth: ManagerAuthorization | null) => void; error?: string };

const useManagerAuthStore = create<{ pending: Pending | null; set: (p: Pending | null) => void }>((set) => ({
  pending: null,
  set: (pending) => set({ pending }),
}));

function requestAuthorization(action: string, error?: string): Promise<ManagerAuthorization | null> {
  return new Promise((resolve) => useManagerAuthStore.getState().set({ action, resolve, error }));
}

export async function withManagerAuth<T>(
  action: string,
  run: (auth?: ManagerAuthorization) => Promise<T>,
): Promise<T | null> {
  let auth: ManagerAuthorization | undefined;
  let error: string | undefined;
  for (;;) {
    try {
      return await run(auth);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      if (e.code === "AUTHORIZATION_REQUIRED") error = undefined;
      else if (e.code === "AUTHORIZATION_INVALID") error = "El código no es válido. Pide uno nuevo.";
      else if (e.code === "AUTHORIZATION_METHOD_DISABLED") error = "Ese método no está habilitado. Usa otro.";
      else throw e;
      const next = await requestAuthorization(action, error);
      if (!next) return null; // el cajero canceló
      auth = next;
    }
  }
}

/**
 * Quién puede autorizar. `/staff` hoy solo trae id y nombre; cuando el backend agregue el rol y
 * si tiene Authy (docs/pedidos-al-backend.md), se muestran solo encargados y admins con Authy.
 * Mientras tanto, todo el personal: la API rechaza a quien no pueda autorizar.
 */
type StaffLike = { id: string; name: string; role?: string; canAuthorize?: boolean; authorizationMethods?: { totp?: boolean } };
export function authorizers<T extends StaffLike>(staff: T[]): T[] {
  const knowsRole = staff.some((m) => m.role !== undefined || m.canAuthorize !== undefined);
  if (!knowsRole) return staff;
  return staff.filter(
    (m) => (m.canAuthorize ?? (m.role === "manager" || m.role === "admin")) && m.authorizationMethods?.totp !== false,
  );
}

/** Código de recuperación: `XXXXX-XXXXX` (mayúsculas, se acepta sin guion). */
export const normalizeRecovery = (raw: string) => {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  return clean.length > 5 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
};

/** ¿El navegador puede leer tarjetas NFC? (Chrome Android) */
const hasWebNfc = () => typeof window !== "undefined" && "NDEFReader" in window;

export function ManagerAuthDialog() {
  const pending = useManagerAuthStore((s) => s.pending);
  const setPending = useManagerAuthStore((s) => s.set);
  const { data: staff } = useStaff();
  const [managerId, setManagerId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [method, setMethod] = useState<"totp" | "recovery">("totp");
  const [recovery, setRecovery] = useState("");

  const finish = (auth: ManagerAuthorization | null) => {
    pending?.resolve(auth);
    setPending(null);
    // Un código se gasta: nunca queda escrito para la próxima vez.
    setCode("");
    setRecovery("");
  };

  // Web NFC: si la tablet lo soporta, la tarjeta del encargado autoriza sin escribir nada.
  useEffect(() => {
    if (!pending || !hasWebNfc()) return;
    const controller = new AbortController();
    type Reader = { scan(o: { signal: AbortSignal }): Promise<void>; onreading: ((e: { serialNumber: string }) => void) | null };
    const Ctor = (window as unknown as { NDEFReader: new () => Reader }).NDEFReader;
    const reader = new Ctor();
    reader.onreading = (e) => finish({ method: "nfc", cardUid: e.serialNumber });
    reader.scan({ signal: controller.signal }).catch(() => undefined);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  const ready = !!managerId && (method === "totp" ? code.length === 6 : recovery.length === 11);
  const people = authorizers(staff ?? []);

  return (
    <Dialog open={!!pending} onOpenChange={(open) => !open && finish(null)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-muted-foreground" /> {t.manager.title}
          </DialogTitle>
          <DialogDescription>{pending?.action}</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t.manager.who}</p>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
              {people.map((m) => (
                <button
                  key={m.id}
                  onClick={() => setManagerId(m.id)}
                  className={cn(
                    "h-12 rounded-lg border px-3 text-left font-medium transition-colors",
                    managerId === m.id ? "border-primary bg-primary-soft" : "border-border bg-card active:bg-muted",
                  )}
                >
                  {m.name}
                </button>
              ))}
            </div>
            {hasWebNfc() && (
              <p className="flex items-center gap-2 pt-2 text-sm text-muted-foreground">
                <Nfc className="size-4" /> {t.manager.nfc}
              </p>
            )}
          </div>

          <div className="space-y-3">
            <div role="tablist" className="grid grid-cols-2 rounded-lg bg-muted p-1">
              {(["totp", "recovery"] as const).map((m) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    "h-9 rounded-md text-sm font-medium",
                    method === m ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                  )}
                >
                  {m === "totp" ? t.manager.byTotp : t.manager.byRecovery}
                </button>
              ))}
            </div>
            {method === "totp" ? (
              <>
                <p className="text-sm font-medium">{t.manager.code}</p>
                <div className="flex h-14 items-center justify-center gap-2 rounded-lg border border-border bg-muted/40 font-mono text-3xl tracking-[0.4em] tabular-nums">
                  {code.padEnd(6, "·")}
                </div>
                <p className="min-h-5 text-sm text-destructive">{pending?.error}</p>
                <Numpad
                  onKey={(d) => setCode((c) => (c.length < 6 ? c + d : c))}
                  onDelete={() => setCode((c) => c.slice(0, -1))}
                />
              </>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">{t.manager.recoveryHint}</p>
                <input
                  aria-label={t.manager.byRecovery}
                  value={recovery}
                  onChange={(e) => setRecovery(normalizeRecovery(e.target.value))}
                  placeholder="XXXXX-XXXXX"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-14 w-full rounded-lg border border-input bg-card px-3 text-center font-mono text-2xl tracking-widest uppercase outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
                />
                <p className="min-h-5 text-sm text-destructive">{pending?.error}</p>
              </>
            )}
            <Button
              className="h-12 w-full text-base"
              disabled={!ready}
              onClick={() =>
                finish(
                  method === "totp"
                    ? { method: "totp", userId: managerId!, code }
                    : { method: "recovery", userId: managerId!, code: recovery },
                )
              }
            >
              {t.manager.authorize}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
