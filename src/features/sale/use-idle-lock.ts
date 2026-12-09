"use client";

import { useEffect } from "react";

/** Llama `onIdle` tras `minutes` sin toques ni teclas. Cualquier interacción reinicia la cuenta. */
export function useIdleLock(minutes: number, onIdle: () => void) {
  useEffect(() => {
    let timer = setTimeout(onIdle, minutes * 60_000);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(onIdle, minutes * 60_000);
    };
    const events = ["pointerdown", "keydown"] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [minutes, onIdle]);
}
