"use client";

import { ChefHat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StageGate } from "@/features/pos/guard";
import { t } from "@/i18n/es";
import { useSessionStore } from "@/lib/auth/session-store";

/**
 * Modo cocina (KDS): la tablet vinculada como `kds` entra aquí sin PIN.
 * Por ahora es un marcador; la pantalla de comandas se construye en la fase del KDS
 * (docs/frontend/kds.md).
 */
function Kitchen() {
  const device = useSessionStore((s) => s.device);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
      <span className="flex size-14 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <ChefHat className="size-7" />
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">
        {t.kds.title} · {device?.name}
      </h1>
      <p className="max-w-sm text-muted-foreground">{t.kds.soon}</p>
      <Button variant="outline" onClick={() => useSessionStore.getState().setDevice(null)}>
        {t.kds.unpair}
      </Button>
    </div>
  );
}

export default function CocinaPage() {
  return (
    <StageGate stage="kitchen">
      <Kitchen />
    </StageGate>
  );
}
