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
      else throw e;
      const next = await requestAuthorization(action, error);
      if (!next) return null; // el cajero canceló
      auth = next;
    }
  }
}

/** ¿El navegador puede leer tarjetas NFC? (Chrome Android) */
const hasWebNfc = () => typeof window !== "undefined" && "NDEFReader" in window;

export function ManagerAuthDialog() {
  const pending = useManagerAuthStore((s) => s.pending);
  const setPending = useManagerAuthStore((s) => s.set);
  const { data: staff } = useStaff();
  const [managerId, setManagerId] = useState<string | null>(null);
  const [code, setCode] = useState("");

  const finish = (auth: ManagerAuthorization | null) => {
    pending?.resolve(auth);
    setPending(null);
    setCode(""); // un TOTP se gasta: nunca queda escrito para la próxima vez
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

  const ready = managerId && code.length === 6;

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
              {staff?.map((m) => (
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
            <p className="text-sm font-medium">{t.manager.code}</p>
            <div className="flex h-14 items-center justify-center gap-2 rounded-lg border border-border bg-muted/40 font-mono text-3xl tracking-[0.4em] tabular-nums">
              {code.padEnd(6, "·")}
            </div>
            <p className="min-h-5 text-sm text-destructive">{pending?.error}</p>
            <Numpad
              onKey={(d) => setCode((c) => (c.length < 6 ? c + d : c))}
              onDelete={() => setCode((c) => c.slice(0, -1))}
            />
            <Button
              className="h-12 w-full text-base"
              disabled={!ready}
              onClick={() => finish({ method: "totp", userId: managerId!, code })}
            >
              {t.manager.authorize}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
