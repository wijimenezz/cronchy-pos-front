"use client";

import { Delete } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Teclado numérico táctil (PIN, montos, códigos). Teclas grandes, sin hover, con
 * `onPointerDown` para que responda al instante en la tablet.
 */
export function Numpad({
  onKey,
  onDelete,
  extraKey,
  className,
}: {
  onKey: (digit: string) => void;
  onDelete: () => void;
  /** La tecla de abajo a la izquierda (p. ej. "000" en montos). Vacía si no se pasa. */
  extraKey?: string;
  className?: string;
}) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", extraKey ?? "", "0", "del"];
  return (
    <div className={cn("grid grid-cols-3 gap-2", className)}>
      {keys.map((k, i) =>
        k === "" ? (
          <span key={i} />
        ) : (
          <button
            key={i}
            type="button"
            aria-label={k === "del" ? "Borrar" : k}
            onClick={() => (k === "del" ? onDelete() : onKey(k))}
            className="flex h-16 items-center justify-center rounded-lg border border-border bg-card text-2xl font-medium tabular-nums text-foreground shadow-xs transition-colors active:bg-muted"
          >
            {k === "del" ? <Delete className="size-6 text-muted-foreground" /> : k}
          </button>
        ),
      )}
    </div>
  );
}
