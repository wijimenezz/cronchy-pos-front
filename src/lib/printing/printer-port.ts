import { create } from "zustand";
import { dispararImpresion, enlaceImpresion } from "./link";
import { textoDelTicket } from "./pruebas/decodificar";

/**
 * A qué impresora va un documento. Hoy las dos son la misma (una sola impresora, como en
 * cronchy-pedidos); el destino ya viaja para separarlas sin tocar las pantallas.
 */
export type PrintTarget = "cocina" | "caja";

export type PrintJob = {
  bytes: Uint8Array;
  target: PrintTarget;
  /** Para la vista previa y los registros: "Comanda #014". */
  label: string;
};

/**
 * La única puerta a la impresora. Las pantallas no saben si detrás hay un deep link, Web
 * Bluetooth o Capacitor.
 */
export interface PrinterPort {
  /** Síncrono a propósito: debe ejecutarse dentro del toque del usuario. */
  print(job: PrintJob): void;
}

/** Producción: el deep link `cronchyprinter://` (APK Android / handler de Windows). */
export const linkPrinter: PrinterPort = {
  print({ bytes }) {
    dispararImpresion(enlaceImpresion(bytes));
  },
};

type PreviewState = {
  job: { label: string; text: string } | null;
  show(label: string, text: string): void;
  close(): void;
};

export const usePrintPreview = create<PreviewState>((set) => ({
  job: null,
  show: (label, text) => set({ job: { label, text } }),
  close: () => set({ job: null }),
}));

/** Desarrollo y maqueta: muestra el ticket tal como saldría en el papel de 80 mm. */
export const previewPrinter: PrinterPort = {
  print({ bytes, label }) {
    usePrintPreview.getState().show(label, textoDelTicket(bytes));
  },
};

export function getPrinter(): PrinterPort {
  return process.env.NEXT_PUBLIC_PRINTER === "link" ? linkPrinter : previewPrinter;
}
