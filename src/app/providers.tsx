"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { PrintPreviewDialog } from "@/features/printing/print-preview-dialog";
import { isRetryable } from "@/lib/mutations/command";

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: (count, error) => count < 2 && isRetryable(error),
            refetchOnWindowFocus: false,
          },
          // Las mutaciones reintentan dentro de `runCommand`, con la misma Idempotency-Key.
          mutations: { retry: false },
        },
      }),
  );

  return (
    <QueryClientProvider client={client}>
      {children}
      <PrintPreviewDialog />
      <Toaster position="top-center" richColors closeButton />
    </QueryClientProvider>
  );
}
