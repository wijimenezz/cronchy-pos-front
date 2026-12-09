import { setupWorker } from "msw/browser";
import { handlers } from "./handlers";

export async function startMocks(): Promise<void> {
  const worker = setupWorker(...handlers);
  // Solo se simula la API; el resto (Next, assets) pasa sin avisos.
  await worker.start({ quiet: true, onUnhandledFrame: "bypass" });
}
