"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { usePrintPreview } from "@/lib/printing/printer-port";

/**
 * Vista previa del papel (80 mm, 48 columnas). Aparece en lugar de la impresora cuando
 * `NEXT_PUBLIC_PRINTER=preview`: así la maqueta se revisa sin APK ni impresora.
 */
export function PrintPreviewDialog() {
  const job = usePrintPreview((s) => s.job);
  const close = usePrintPreview((s) => s.close);

  return (
    <Dialog open={!!job} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{job?.label}</DialogTitle>
          <DialogDescription>Vista previa · así saldría en la impresora térmica</DialogDescription>
        </DialogHeader>
        <div className="max-h-[65vh] overflow-auto rounded-md bg-muted p-3">
          <pre className="mx-auto w-fit bg-white px-3 py-4 font-mono text-[11px] leading-[1.35] text-neutral-900 shadow-sm">
            {job?.text}
          </pre>
        </div>
      </DialogContent>
    </Dialog>
  );
}
