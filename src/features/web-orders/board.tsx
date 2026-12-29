"use client";

import { Bike, CalendarClock, ShoppingBag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { orderNo } from "@/lib/order-number";
import { duracionCorta, minutosDesde } from "@/lib/time";
import { cn } from "@/lib/utils";
import { useAcceptOrder, useDeliver, useDispatch, useHandOver, useNotifyCustomer, useRequestCourier, useTicketReady, type BoardCard } from "./api";
import { COLUMNS, nextStep, STEP_LABEL, type ColumnId } from "./board-model";
import { CourierDialog } from "./dialogs";
import { openWhatsApp } from "./order-detail";

const hour = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" });
const fail = (e: unknown) => toast.error(mensajeDeError(e));
const DONE_LABEL: Record<string, string> = { closed: "Entregado", rejected: "Rechazado", cancelled: "Cancelado" };

/** Una tarjeta del tablero (reciclada de `TarjetaPedido`): qué es, de quién, cuánto, y el siguiente paso. */
function OrderCard({ card, onOpen }: { card: BoardCard; onOpen: () => void }) {
  const accept = useAcceptOrder();
  const notify = useNotifyCustomer();
  const dispatch = useDispatch();
  const deliver = useDeliver();
  const ready = useTicketReady();
  const handOver = useHandOver();
  const step = nextStep(card);
  const delivery = card.channel === "delivery";
  const d = card.detail?.delivery;
  const tickets = card.detail?.kitchenTickets.filter((t) => t.type !== "void") ?? [];
  const requestCourier = useRequestCourier();
  const [courierOpen, setCourierOpen] = useState(false);
  const busy = accept.isPending || dispatch.isPending || deliver.isPending || ready.isPending || handOver.isPending || requestCourier.isPending;

  /** Los pasos de un toque se hacen aquí; los que piden algo más (comprobante, domiciliario, cobro) abren el detalle. */
  const run = () => {
    switch (step) {
      case "accept":
        return accept.mutate(card.id, {
          onSuccess: () =>
            notify.mutate(
              { orderId: card.id, milestone: "accepted" },
              { onSuccess: (r) => void openWhatsApp(r.waLink), onError: () => undefined },
            ),
          onError: fail,
        });
      case "request_courier":
        // Directo a la lista de domiciliarios, sin abrir el detalle.
        return setCourierOpen(true);
      case "dispatch":
        return d && dispatch.mutate({ orderId: card.id, deliveryId: d.id }, { onError: fail });
      case "deliver":
        return d && deliver.mutate({ orderId: card.id, deliveryId: d.id }, { onError: fail });
      case "ready":
        return tickets.at(-1) && ready.mutate({ orderId: card.id, ticketId: tickets.at(-1)!.id }, { onError: fail });
      case "hand_over":
        return card.balance > 0 ? onOpen() : handOver.mutate(card.id, { onError: fail });
      default:
        return onOpen();
    }
  };

  return (
    <li className={cn("rounded-xl border bg-card shadow-xs", card.column === "new" ? "border-warning/60" : "border-border", card.column === "done" && "opacity-70")}>
      <button type="button" onClick={onOpen} className="block w-full space-y-1 p-3 text-left" aria-label={`Pedido ${orderNo(card.displayNumber)}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-lg font-semibold tabular-nums">{orderNo(card.displayNumber)}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{duracionCorta(minutosDesde(card.createdAt))}</span>
        </div>
        <p className="flex items-center gap-1.5 text-sm font-medium">
          {delivery ? <Bike className="size-4 text-info" /> : <ShoppingBag className="size-4" />}
          {delivery ? `Domicilio${card.neighborhoodName ? ` · ${card.neighborhoodName}` : ""}` : "Para recoger"}
        </p>
        <p className="truncate text-sm text-muted-foreground">{card.customerName ?? "Sin nombre"}</p>
        {card.paymentKind && (
          <span
            className={cn(
              "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold",
              card.paymentKind === "transfer" ? (card.hasPendingTransfer ? "bg-warning-soft text-warning" : "bg-info-soft text-info") : "bg-success-soft text-success",
            )}
          >
            {card.paymentKind === "transfer" ? (card.hasPendingTransfer ? "Transferencia · por verificar" : "Transferencia ✓") : "Efectivo"}
          </span>
        )}
        <dl className="space-y-0.5 pt-1 text-sm tabular-nums">
          {delivery && card.deliveryFee > 0 && (
            <>
              <div className="flex justify-between text-muted-foreground">
                <dt>Pedido</dt>
                <dd>{formatCOP(card.total - card.deliveryFee)}</dd>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <dt>Domicilio</dt>
                <dd>{formatCOP(card.deliveryFee)}</dd>
              </div>
            </>
          )}
          <div className="flex justify-between font-semibold">
            <dt>Total</dt>
            <dd>{formatCOP(card.total)}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-1 pt-1">
          {card.scheduledFor && (
            <span className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-[11px] font-medium text-info">
              <CalendarClock className="size-3" /> {hour(card.scheduledFor)}
            </span>
          )}
          {card.deliveryStatus === "requested" && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">Domiciliario pedido</span>}
          {card.column === "done" && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium">{DONE_LABEL[card.status] ?? card.status}</span>}
        </div>
      </button>
      {step && (
        <div className="border-t border-border p-2">
          <Button className="h-10 w-full" variant={step === "verify" ? "outline" : "default"} disabled={busy} onClick={run}>
            {step === "hand_over" && card.balance > 0 ? `Cobrar y entregar` : STEP_LABEL[step]}
          </Button>
        </div>
      )}
      {d && (
        <CourierDialog
          open={courierOpen}
          pending={requestCourier.isPending}
          onClose={() => setCourierOpen(false)}
          onConfirm={(contactId) =>
            requestCourier.mutate(
              { orderId: card.id, deliveryId: d.id, deliveryContactId: contactId },
              {
                onSuccess: (r) => {
                  setCourierOpen(false);
                  openWhatsApp(r.waUrl);
                  toast.success("Domiciliario pedido");
                },
                onError: fail,
              },
            )
          }
        />
      )}
    </li>
  );
}

/**
 * El tablero del día (reciclado de `ListaPedidos` de cronchy-pedidos): cuatro columnas desde
 * pantalla ancha; en angosta, pestañas. «Terminados» vacía se encoge para darle ancho a las otras.
 */
export function Board({ cards, onOpen }: { cards: BoardCard[]; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<ColumnId>("new");
  const byColumn = (c: ColumnId) => cards.filter((x) => x.column === c);
  const doneEmpty = byColumn("done").length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="tablist" aria-label="Columnas" className="flex gap-1 border-b border-border bg-card px-2 lg:hidden">
        {COLUMNS.map((c) => (
          <button
            key={c.id}
            role="tab"
            aria-selected={tab === c.id}
            onClick={() => setTab(c.id)}
            className={cn("h-11 flex-1 border-b-2 px-2 text-sm font-medium", tab === c.id ? "border-primary" : "border-transparent text-muted-foreground")}
          >
            {c.title} <span className="tabular-nums">({byColumn(c.id).length})</span>
          </button>
        ))}
      </div>
      <div className={cn("grid min-h-0 flex-1 gap-3 p-3", doneEmpty ? "lg:grid-cols-[1fr_1fr_1fr_8rem]" : "lg:grid-cols-4")}>
        {COLUMNS.map((c) => {
          const list = byColumn(c.id);
          return (
            <section
              key={c.id}
              aria-label={c.title}
              className={cn("min-h-0 flex-col rounded-xl bg-muted/40 lg:flex", tab === c.id ? "flex" : "hidden")}
            >
              <h2 className="flex items-center justify-between px-3 pt-3 pb-2 text-sm font-semibold">
                {c.title}
                <span className={cn("rounded-full px-2 text-xs tabular-nums", c.id === "new" && list.length > 0 ? "bg-warning text-white" : "bg-muted text-muted-foreground")}>
                  {list.length}
                </span>
              </h2>
              <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-3 scrollbar-gutter-stable">
                {list.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">{c.empty}</li>}
                {list.map((card) => (
                  <OrderCard key={card.id} card={card} onOpen={() => onOpen(card.id)} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
