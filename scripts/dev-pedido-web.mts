/**
 * Crea un pedido web de prueba, como si viniera de cronchy-pedidos:
 *   pnpm dev:pedido-web                         → domicilio en efectivo
 *   pnpm dev:pedido-web recoger transferencia   → recoger con comprobante
 *   pnpm dev:pedido-web domicilio programado
 * Palabras: domicilio | recoger · efectivo | transferencia · programado.
 */
import { createWebOrder } from "./lib/web-order.mts";

const args = process.argv.slice(2).map((a) => a.toLowerCase());
const order = await createWebOrder({
  channel: args.includes("recoger") ? "pickup" : "delivery",
  payment: args.includes("transferencia") ? "transfer" : "cash",
  scheduled: args.includes("programado"),
  // Tu número (solo desarrollo, en .env.local): WhatsApp abre el chat contigo y ves el mensaje que recibiría el cliente.
  phone: process.env.DEV_TEST_PHONE || undefined,
});
console.log(
  `Pedido web ${order.displayNumber} creado · $${order.total.toLocaleString("es-CO")}` +
    (order.scheduledFor ? ` · programado ${new Date(order.scheduledFor).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" })}` : "") +
    ". Míralo en el POS → Pedidos.",
);
