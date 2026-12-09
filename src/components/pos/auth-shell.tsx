"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BRAND } from "@/brand/brand.config";
import { horaCorta } from "@/lib/time";

/** Marco de las pantallas sin sesión (vincular, PIN): identidad a la izquierda, tarea a la derecha. */
export function AuthShell({ aside, children }: { aside?: ReactNode; children: ReactNode }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    // La hora solo en el cliente (evita desajuste de hidratación con el servidor).
    const tick = () => setNow(new Date());
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, []);

  return (
    <div className="grid min-h-dvh grid-cols-[minmax(320px,2fr)_3fr] bg-background">
      <aside className="flex flex-col justify-between border-r border-border bg-muted/60 p-10">
        <div>
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-muted-foreground">Punto de venta</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight text-foreground">{BRAND.businessName}</h1>
        </div>
        <div className="space-y-6">
          {aside}
          <p className="text-5xl font-light tabular-nums text-foreground/80">{now ? horaCorta(now) : " "}</p>
        </div>
      </aside>
      <main className="flex items-center justify-center p-10">{children}</main>
    </div>
  );
}
