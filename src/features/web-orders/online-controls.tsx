"use client";

import { Clock, PauseCircle, PlayCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useStore } from "@/features/pos/api";
import { mensajeDeError } from "@/lib/errors/api-error";
import { cn } from "@/lib/utils";
import { useOnlineOrders } from "./api";
import { ESTIMATE_OPTIONS } from "./board-model";
import { PauseDialog } from "./dialogs";

const fail = (e: unknown) => toast.error(mensajeDeError(e));

/** La cabecera de Pedidos: la web abierta o pausada y el tiempo estimado (cajero, sin código). */
export function OnlineControls() {
  const { data: store } = useStore();
  const { pause, resume, estimate } = useOnlineOrders();
  const [pausing, setPausing] = useState(false);
  if (!store) return null;
  const open = store.acceptsOnlineOrders;
  const est = store.estimatedMinutes;

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium", open ? "bg-success-soft text-success" : "bg-destructive/10 text-destructive")}
        aria-live="polite"
      >
        <span className={cn("size-2 rounded-full", open ? "bg-success" : "bg-destructive")} />
        {open ? "Web abierta" : "Web pausada"}
      </span>
      {open ? (
        <Button variant="outline" className="h-10" onClick={() => setPausing(true)}>
          <PauseCircle /> Pausar
        </Button>
      ) : (
        <Button className="h-10" disabled={resume.isPending} onClick={() => resume.mutate(undefined, { onSuccess: () => toast.success("La web vuelve a recibir pedidos"), onError: fail })}>
          <PlayCircle /> Reanudar
        </Button>
      )}
      <div role="radiogroup" aria-label="Tiempo estimado" className="flex items-center gap-1 rounded-lg bg-muted p-1 text-sm">
        <Clock className="mx-1 size-4 text-muted-foreground" />
        {ESTIMATE_OPTIONS.map((o) => {
          const on = est?.min === o.min && est?.max === o.max;
          return (
            <button
              key={o.min}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={estimate.isPending}
              onClick={() => !on && estimate.mutate({ minMinutes: o.min, maxMinutes: o.max }, { onSuccess: () => toast.success(`Tiempo estimado: ${o.min}–${o.max} min`), onError: fail })}
              className={cn("h-8 rounded-md px-2 font-medium tabular-nums", on ? "bg-card shadow-sm" : "text-muted-foreground")}
            >
              {o.min}–{o.max}
            </button>
          );
        })}
      </div>
      <PauseDialog
        key={pausing ? "pause:open" : "pause:closed"}
        open={pausing}
        pending={pause.isPending}
        onClose={() => setPausing(false)}
        onConfirm={(reason) =>
          pause.mutate(reason, {
            onSuccess: () => {
              setPausing(false);
              toast.success("Web pausada");
            },
            onError: fail,
          })
        }
      />
    </div>
  );
}
