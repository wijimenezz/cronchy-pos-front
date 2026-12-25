"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useSessionStore } from "@/lib/auth/session-store";

/**
 * A qué pantalla pertenece la tablet según su estado:
 * sin vincular → /vincular · cocina → /cocina (sin PIN) · sin sesión → /entrar · con sesión → /venta
 */
export type Stage = "pair" | "kitchen" | "login" | "sale";

const ROUTE: Record<Stage, string> = { pair: "/vincular", kitchen: "/cocina", login: "/entrar", sale: "/venta" };

export function useStage(): Stage | null {
  const { hydrated, device, session } = useSessionStore();
  if (!hydrated) return null;
  if (!device) return "pair";
  if (device.kind === "kds") return "kitchen";
  if (!session) return "login";
  return "sale";
}

/** Muestra `children` solo si la tablet está en `stage`; si no, la lleva a donde corresponde. */
export function StageGate({ stage, children }: { stage: Stage; children: ReactNode }) {
  const current = useStage();
  const router = useRouter();

  useEffect(() => {
    if (current && current !== stage) router.replace(ROUTE[current]);
  }, [current, stage, router]);

  if (current !== stage) {
    return <div className="flex min-h-dvh items-center justify-center text-muted-foreground">Cargando…</div>;
  }
  return <>{children}</>;
}

export function StageRedirect() {
  const current = useStage();
  const router = useRouter();
  useEffect(() => {
    if (current) router.replace(ROUTE[current]);
  }, [current, router]);
  return <div className="flex min-h-dvh items-center justify-center text-muted-foreground">Cargando…</div>;
}
