/**
 * Corre solo en el navegador, antes de hidratar la app (convención de Next).
 * En modo maqueta arranca MSW, que responde la API dentro del navegador.
 */
declare global {
  interface Window {
    __mocksReady?: Promise<void>;
  }
}

if (process.env.NEXT_PUBLIC_API_MOCKING === "enabled") {
  window.__mocksReady = import("./mocks/browser").then((m) => m.startMocks());
}

export {};
