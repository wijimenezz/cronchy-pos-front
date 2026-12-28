"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { PrintPreviewDialog } from "@/features/printing/print-preview-dialog";
import { ApiError } from "@/lib/errors/api-error";
import { isRetryable } from "@/lib/mutations/command";

/** Si la API dice que el turno no sirve (viejo o cerrado), se recarga: la venta cambia de pantalla sola. */
const SHIFT_CODES = new Set(["CASH_SHIFT_STALE", "CASH_SHIFT_NOT_OPEN", "CASH_SHIFT_CLOSING"]);

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const qc: QueryClient = new QueryClient({
        mutationCache: new MutationCache({
          onError: (error) => {
            if (error instanceof ApiError && SHIFT_CODES.has(error.code)) void qc.invalidateQueries({ queryKey: ["shift"] });
          },
        }),
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: (count, error) => count < 2 && isRetryable(error),
            refetchOnWindowFocus: false,
          },
          // Las mutaciones reintentan dentro de `runCommand`, con la misma Idempotency-Key.
          mutations: { retry: false },
        },
      });
    return qc;
  });

  return (
    <QueryClientProvider client={client}>
      {children}
      <PrintPreviewDialog />
      <Toaster position="top-center" richColors closeButton />
    </QueryClientProvider>
  );
}
