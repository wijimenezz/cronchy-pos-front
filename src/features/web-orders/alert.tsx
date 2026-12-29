"use client";

import { BellRing } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useCanCharge } from "@/features/pos/api";
import { orderNo } from "@/lib/order-number";
import { usePendingWebCount } from "./api";
import { ALERT_REPEAT_MS, unseenOrders } from "./board-model";

/*
 * La alarma de pedido nuevo, reciclada de cronchy-pedidos (`pedidos/sonido.ts`): 4 pulsos
 * cuadrados a 3100 Hz, que se oyen en una cocina ruidosa. El navegador solo deja sonar después
 * de que alguien toca la pantalla: el primer toque desbloquea el audio.
 */
const HZ = 3100;
const PULSES = 4;
const PULSE = 0.09;
const GAP = 0.07;
const PEAK = 0.9;

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  ctx ??= new C();
  return ctx;
}

export function playAlarm(): void {
  const c = audio();
  if (!c || c.state !== "running") return;
  const t0 = c.currentTime + 0.02;
  for (let i = 0; i < PULSES; i++) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "square";
    osc.frequency.value = HZ;
    const start = t0 + i * (PULSE + GAP);
    const end = start + PULSE;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(PEAK, start + 0.002);
    gain.gain.setValueAtTime(PEAK, end - 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(end);
  }
}

// Los pedidos ya abiertos en esta tablet (no vuelven a sonar), guardados en la sesión del navegador.
const SEEN_KEY = "cronchy_pedidos_vistos";
function loadSeen(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
export function markSeen(orderId: string): void {
  const s = loadSeen();
  s.add(orderId);
  sessionStorage.setItem(SEEN_KEY, JSON.stringify([...s].slice(-200)));
  window.dispatchEvent(new Event("cronchy-pedido-visto"));
}

/**
 * El aviso de pedido web nuevo, en cualquier pantalla del POS (solo la caja principal): suena
 * y repite cada 20 s mientras haya pedidos por aceptar que nadie ha abierto.
 */
export function WebOrderAlert({ onOpen }: { onOpen?: (orderId: string) => void }) {
  const canCharge = useCanCharge();
  const pending = usePendingWebCount(canCharge);
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [audioReady, setAudioReady] = useState(false);
  const unseen = unseenOrders(
    pending.map((p) => p.id),
    seen,
  );
  const first = pending.find((p) => unseen.includes(p.id));
  const hasUnseen = unseen.length > 0;
  const lastCount = useRef(0);

  // Lo visto vive en sessionStorage: se lee al montar y cuando otra parte marca uno.
  useEffect(() => {
    const read = () => setSeen(loadSeen());
    read();
    window.addEventListener("cronchy-pedido-visto", read);
    return () => window.removeEventListener("cronchy-pedido-visto", read);
  }, []);

  // El primer toque en la pantalla desbloquea el audio.
  useEffect(() => {
    const unlock = () => {
      const c = audio();
      void c?.resume().then(() => setAudioReady(c.state === "running"));
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);

  // Suena al llegar uno nuevo y repite mientras haya sin abrir.
  useEffect(() => {
    if (!hasUnseen) {
      lastCount.current = 0;
      return;
    }
    if (unseen.length > lastCount.current) playAlarm();
    lastCount.current = unseen.length;
    const t = setInterval(playAlarm, ALERT_REPEAT_MS);
    return () => clearInterval(t);
  }, [hasUnseen, unseen.length, audioReady]);

  if (!canCharge || !first) return null;
  const kind = first.channel === "delivery" ? "Domicilio" : "Para recoger";
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-warning/30 bg-warning-soft px-4 py-2 text-sm text-warning">
      <BellRing className="size-5 shrink-0 animate-pulse" />
      <span className="flex-1 font-medium">
        {unseen.length > 1 ? `${unseen.length} pedidos web nuevos` : `Nuevo pedido web ${orderNo(first.displayNumber)} · ${kind}`}
        {!audioReady && <span className="ml-2 font-normal opacity-80">(toca la pantalla para activar el sonido)</span>}
      </span>
      {onOpen ? (
        <Button size="sm" onClick={() => onOpen(first.id)}>
          Ver
        </Button>
      ) : (
        <Button size="sm" asChild>
          <Link href={`/pedidos?pedido=${first.id}`}>Ver</Link>
        </Button>
      )}
    </div>
  );
}
