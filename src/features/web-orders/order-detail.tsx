"use client";

import { AlertTriangle, Bike, CalendarClock, ChefHat, Clock, MessageCircle, MoreHorizontal, Pencil, Phone, Printer, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useOrder } from "@/features/pos/api";
import { KitchenTicketDialog } from "@/features/sale/dialogs";
import { PaymentDialog } from "@/features/sale/payment-dialog";
import { api, unwrap } from "@/lib/api/client";
import type { KitchenTicket, Order } from "@/lib/api/types";
import { mensajeDeError } from "@/lib/errors/api-error";
import { formatCOP } from "@/lib/money";
import { orderNo } from "@/lib/order-number";
import { cn } from "@/lib/utils";
import {
  useAcceptOrder,
  useDeliver,
  useDispatch,
  useFailDelivery,
  useFireNow,
  useHandOver,
  useMovePromisedTime,
  useNotifyCustomer,
  useRejectOrder,
  useRequestCourier,
  useTicketReady,
  type Milestone,
} from "./api";
import { pendingTransfers, ticketsReady, waitingTicket } from "./board-model";
import { CourierDialog, FailDialog, RejectDialog } from "./dialogs";
import { MapPanel } from "./map-panel";
import { ProofViewer } from "./proof-viewer";

const fail = (e: unknown) => toast.error(mensajeDeError(e));
const hour = (iso: string) => new Date(iso).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "numeric", minute: "2-digit" });

export const MILESTONE_LABEL: Record<Milestone, string> = {
  accepted: "Pedido aceptado",
  on_the_way: "En camino",
  ready_for_pickup: "Listo para recoger",
  time_changed: "Cambio de hora",
  rejected: "Pedido rechazado",
  cancelled: "Pedido cancelado",
};

const STATUS_LABEL: Record<string, string> = {
  pending_acceptance: "Por aceptar",
  open: "Aceptado",
  closed: "Terminado",
  rejected: "Rechazado",
  cancelled: "Cancelado",
};
const DELIVERY_LABEL: Record<string, string> = {
  pending: "Falta pedir domiciliario",
  requested: "Domiciliario pedido",
  picked_up: "En camino",
  delivered: "Entregado",
  failed: "Entrega fallida",
};

/** Abre WhatsApp. Si el navegador lo bloquea (no viene de un toque), queda el botón para hacerlo a mano. */
export function openWhatsApp(link: string): boolean {
  const w = window.open(link, "_blank", "noopener");
  return !!w;
}

type Flags = { pinFarFromNeighborhood: { meters: number } | null; neighborhoodDiffersFromHistory: { previousNeighborhood: string } | null };

/** Las señales del domicilio que piden llamar al cliente antes de despachar. */
export function deliveryFlags(f: Flags | null | undefined): string[] {
  if (!f) return [];
  const out: string[] = [];
  if (f.pinFarFromNeighborhood) out.push(`la ubicación queda a ${Math.round(f.pinFarFromNeighborhood.meters).toLocaleString("es-CO")} m del barrio`);
  if (f.neighborhoodDiffersFromHistory) out.push(`antes pedía en ${f.neighborhoodDiffersFromHistory.previousNeighborhood}`);
  return out;
}

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("space-y-2 rounded-xl border border-border bg-card p-4", className)}>
      <h3 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between", strong ? "text-base font-semibold" : "text-sm text-muted-foreground")}>
      <span>{label}</span>
      <span className="tabular-nums">{formatCOP(value)}</span>
    </div>
  );
}

/** «Qué preparar»: lo que va a cocina, con opciones y notas (como `ItemPreparar` de cronchy-pedidos). */
function ItemsToPrepare({ order }: { order: Order }) {
  const items = order.items.filter((i) => i.status !== "voided");
  return (
    <ul className="divide-y divide-border">
      {items.map((i) => (
        <li key={i.id} className={cn("py-2", i.parentItemId && "pl-6")}>
          <div className="flex justify-between gap-3">
            <span className="font-medium">
              <span className="tabular-nums">{i.quantity}×</span> {i.productName}
            </span>
            <span className="text-sm tabular-nums text-muted-foreground">{formatCOP(i.lineTotal)}</span>
          </div>
          {i.modifiers.length > 0 && <p className="text-sm text-muted-foreground">{i.modifiers.map((m) => m.optionName + (m.quantity > 1 ? ` x${m.quantity}` : "")).join(" · ")}</p>}
          {i.notes && <p className="text-sm text-warning">Nota: {i.notes}</p>}
        </li>
      ))}
    </ul>
  );
}

/**
 * El detalle de un pedido web (reciclado de `pedidos/[numero]` de cronchy-pedidos): quién es,
 * qué preparar, el pago (y su comprobante), el domicilio con el mapa, los avisos y el paso siguiente.
 */
export function OrderDetail({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { data: order } = useOrder(orderId);
  const accept = useAcceptOrder();
  const reject = useRejectOrder();
  const notify = useNotifyCustomer();
  const move = useMovePromisedTime();
  const handOver = useHandOver();
  const ready = useTicketReady();
  const fireNow = useFireNow();
  const requestCourier = useRequestCourier();
  const dispatch = useDispatch();
  const deliver = useDeliver();
  const failDelivery = useFailDelivery();
  const [suggest, setSuggest] = useState<Milestone | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [courierOpen, setCourierOpen] = useState(false);
  const [failing, setFailing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [ticket, setTicket] = useState<KitchenTicket | null>(null);
  const [printing, setPrinting] = useState(false);

  if (!orderId) return null;
  const o = order;
  const d = o?.delivery ?? null;
  const pending = o ? pendingTransfers(o.payments) : [];
  const waiting = o ? waitingTicket(o.kitchenTickets) : undefined;
  const normalTickets = o?.kitchenTickets.filter((t) => t.type !== "void") ?? [];
  const isDelivery = o?.channel === "delivery";
  const verifiedPaid = o?.payments.filter((p) => p.status === "verified").reduce((a, p) => a + p.amount, 0) ?? 0;

  /** Pide el aviso y abre WhatsApp; si no abre, queda sugerido. */
  const sendNotice = (milestone: Milestone) =>
    o &&
    notify.mutate(
      { orderId: o.id, milestone },
      {
        onSuccess: (r) => {
          if (openWhatsApp(r.waLink)) setSuggest(null);
          else setSuggest(milestone);
        },
        onError: (e) => {
          setSuggest(null);
          fail(e);
        },
      },
    );

  const doAccept = () =>
    o &&
    accept.mutate(o.id, {
      onSuccess: () => {
        toast.success(`Pedido ${orderNo(o.displayNumber)} aceptado`);
        // Aceptar abre WhatsApp con el aviso; la comanda se imprime aparte (en cronchy-pedidos, juntos daban problemas).
        setSuggest("accepted");
        sendNotice("accepted");
      },
      onError: fail,
    });

  const printTicket = async () => {
    const last = normalTickets.at(-1);
    if (!last) return;
    setPrinting(true);
    try {
      setTicket((await unwrap(api.GET("/api/v1/kitchen-tickets/{id}/print", { params: { path: { id: last.id } } }))) as KitchenTicket);
    } catch (e) {
      fail(e);
    } finally {
      setPrinting(false);
    }
  };

  const moveTime = (minutes: number) =>
    o &&
    move.mutate(
      { orderId: o.id, minutes },
      {
        onSuccess: (r) => {
          toast.success(`Hora prometida +${minutes} min`);
          if (r?.kitchenTicketAlreadyFired) toast.warning("La comanda ya salió: dile a cocina del nuevo tiempo.");
          setSuggest("time_changed");
        },
        onError: fail,
      },
    );

  const available = (o?.notices ?? []).filter((n) => n.available);

  return (
    <Sheet open onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-muted/30 sm:max-w-2xl">
        <SheetHeader className="border-b border-border bg-card text-left">
          <SheetTitle className="flex flex-wrap items-center gap-2">
            Pedido {o ? orderNo(o.displayNumber) : ""}
            {o && (
              <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", isDelivery ? "bg-info-soft text-info" : "bg-muted text-foreground")}>
                {isDelivery ? <Bike className="size-3.5" /> : <ShoppingBag className="size-3.5" />} {isDelivery ? "Domicilio" : "Para recoger"}
              </span>
            )}
            {o && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{STATUS_LABEL[o.status] ?? o.status}</span>}
          </SheetTitle>
          {o && (
            <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
              <span>Entró {hour(o.createdAt)}</span>
              {o.scheduledFor && (
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <CalendarClock className="size-4" /> Programado {hour(o.scheduledFor)}
                </span>
              )}
              {o.promisedAt && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="size-4" /> Prometido {hour(o.promisedAt)}
                </span>
              )}
            </p>
          )}
        </SheetHeader>

        {!o ? (
          <p className="p-6 text-muted-foreground">Cargando…</p>
        ) : (
          <div className="space-y-3 p-4">
            {suggest && (
              <div role="status" className="flex flex-wrap items-center gap-2 rounded-xl border border-success/40 bg-success-soft px-4 py-3 text-sm text-success">
                <MessageCircle className="size-5" />
                <span className="flex-1">Avísale al cliente: «{MILESTONE_LABEL[suggest]}».</span>
                <Button size="sm" disabled={notify.isPending} onClick={() => sendNotice(suggest)}>
                  Avisar al cliente
                </Button>
              </div>
            )}

            {/* ---- Acciones del paso ---- */}
            <div className="flex flex-wrap gap-2">
              {o.status === "pending_acceptance" && (
                <>
                  <Button className="h-12 flex-1 text-base" disabled={pending.length > 0 || accept.isPending} onClick={doAccept}>
                    Aceptar pedido
                  </Button>
                  <Button asChild variant="outline" className="h-12">
                    <Link href={`/venta?corregir=${o.id}`}>
                      <Pencil /> Corregir
                    </Link>
                  </Button>
                </>
              )}
              {o.status === "open" && isDelivery && d?.status === "pending" && (
                <Button className="h-12 flex-1 text-base" onClick={() => setCourierOpen(true)}>
                  <Bike /> Pedir domiciliario
                </Button>
              )}
              {o.status === "open" && isDelivery && d?.status === "requested" && (
                <>
                  <Button
                    className="h-12 flex-1 text-base"
                    disabled={dispatch.isPending}
                    onClick={() =>
                      dispatch.mutate(
                        { orderId: o.id, deliveryId: d.id },
                        {
                          onSuccess: () => {
                            toast.success("Salió el domiciliario");
                            setSuggest("on_the_way");
                          },
                          onError: fail,
                        },
                      )
                    }
                  >
                    Despachar
                  </Button>
                  <Button variant="outline" className="h-12" onClick={() => setCourierOpen(true)}>
                    Pedir otra vez
                  </Button>
                </>
              )}
              {o.status === "open" && isDelivery && d?.status === "picked_up" && (
                <>
                  <Button
                    className="h-12 flex-1 text-base"
                    disabled={deliver.isPending}
                    onClick={() => deliver.mutate({ orderId: o.id, deliveryId: d.id }, { onSuccess: () => toast.success("Domicilio entregado"), onError: fail })}
                  >
                    Entregado
                  </Button>
                  <Button variant="outline" className="h-12 text-destructive" onClick={() => setFailing(true)}>
                    Entrega fallida
                  </Button>
                </>
              )}
              {o.status === "open" && !isDelivery && !ticketsReady(o.kitchenTickets) && !waiting && normalTickets.length > 0 && (
                <Button
                  className="h-12 flex-1 text-base"
                  disabled={ready.isPending}
                  onClick={() =>
                    ready.mutate(
                      { orderId: o.id, ticketId: normalTickets.at(-1)!.id },
                      {
                        onSuccess: () => {
                          toast.success("Listo para recoger");
                          setSuggest("ready_for_pickup");
                        },
                        onError: fail,
                      },
                    )
                  }
                >
                  <ChefHat /> Listo
                </Button>
              )}
              {o.status === "open" && !isDelivery && ticketsReady(o.kitchenTickets) && (
                <Button
                  className="h-12 flex-1 text-base"
                  disabled={handOver.isPending}
                  onClick={() =>
                    o.balance > 0
                      ? setPaying(true)
                      : handOver.mutate(o.id, { onSuccess: () => toast.success(`Pedido ${orderNo(o.displayNumber)} entregado`), onError: fail })
                  }
                >
                  {o.balance > 0 ? `Cobrar ${formatCOP(o.balance)} y entregar` : "Entregar"}
                </Button>
              )}
              {o.status === "open" && waiting && (
                <Button
                  variant="outline"
                  className="h-12"
                  disabled={fireNow.isPending}
                  onClick={() => fireNow.mutate({ orderId: o.id, ticketId: waiting.id }, { onSuccess: () => toast.success("Enviado a cocina"), onError: fail })}
                >
                  <ChefHat /> A cocina ya
                </Button>
              )}
              {normalTickets.length > 0 && (
                <Button variant="outline" className="h-12" disabled={printing} onClick={printTicket}>
                  <Printer /> Imprimir comanda
                </Button>
              )}
              {o.status === "pending_acceptance" && (
                <Button variant="ghost" className="h-12" aria-label="Más opciones del pedido" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                  <MoreHorizontal />
                </Button>
              )}
            </div>
            {moreOpen && o.status === "pending_acceptance" && (
              <Button variant="outline" className="h-11 w-full text-destructive" onClick={() => setRejecting(true)}>
                Rechazar pedido
              </Button>
            )}
            {o.status === "pending_acceptance" && pending.length > 0 && (
              <p className="flex items-center gap-2 text-sm text-warning">
                <AlertTriangle className="size-4" /> Verifica el comprobante para poder aceptar.
              </p>
            )}
            {waiting?.fireAt && <p className="text-sm text-muted-foreground">La comanda sale sola a cocina a las {hour(waiting.fireAt)}.</p>}

            {pending.map((p) => (
              <ProofViewer key={p.id} orderId={o.id} payment={p} />
            ))}

            <Section title="Cliente">
              <p className="text-lg font-semibold">{o.customerName ?? "Sin nombre"}</p>
              {o.customerPhone && (
                <a href={`tel:${o.customerPhone}`} className="inline-flex items-center gap-1 text-sm text-primary underline">
                  <Phone className="size-4" /> {o.customerPhone}
                </a>
              )}
              {o.notes && <p className="text-sm">Nota: {o.notes}</p>}
            </Section>

            {d && (
              <Section title="Domicilio">
                <p className="font-medium">
                  {d.neighborhoodName}
                  {d.zoneName && <span className="font-normal text-muted-foreground"> · {d.zoneName}</span>}
                </p>
                <p>{d.address}</p>
                {d.directions && <p className="text-sm text-muted-foreground">{d.directions}</p>}
                {d.recipientName && (
                  <p className="text-sm">
                    Recibe: {d.recipientName} {d.recipientPhone && `· ${d.recipientPhone}`}
                  </p>
                )}
                {deliveryFlags(d.flags).length > 0 && (
                  <p className="flex items-center gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
                    <AlertTriangle className="size-4 shrink-0" /> Conviene llamar: {deliveryFlags(d.flags).join(" · ")}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">{DELIVERY_LABEL[d.status] ?? d.status}</p>
                <MapPanel point={d.location ? { lat: d.location.lat, lng: d.location.lng } : null} address={`${d.address}, ${d.neighborhoodName}`} />
              </Section>
            )}

            <Section title="Qué preparar">
              <ItemsToPrepare order={o} />
              <div className="space-y-1 border-t border-border pt-2">
                <Row label="Subtotal" value={o.subtotal} />
                {o.deliveryFee > 0 && <Row label="Domicilio" value={o.deliveryFee} />}
                {o.discountTotal > 0 && <Row label="Descuentos" value={-o.discountTotal} />}
                <Row label="Total" value={o.total} strong />
                {o.paid > 0 && <Row label="Pagado" value={o.paid} />}
                {o.balance > 0 && o.status !== "pending_acceptance" && <Row label={isDelivery ? "Cobra el domiciliario" : "Falta cobrar"} value={o.balance} strong />}
                {o.cashTendered ? <p className="text-sm text-muted-foreground">Paga con {formatCOP(o.cashTendered)}</p> : null}
              </div>
            </Section>

            {o.status === "open" && (
              <Section title="Hora prometida">
                <div className="flex flex-wrap gap-2">
                  {[10, 15, 20].map((m) => (
                    <Button key={m} variant="outline" className="h-11" disabled={move.isPending} onClick={() => moveTime(m)}>
                      +{m} min
                    </Button>
                  ))}
                </div>
              </Section>
            )}

            {available.length > 0 && (
              <Section title="Avisos al cliente">
                <ul className="space-y-1">
                  {available.map((n) => (
                    <li key={n.milestone} className="flex items-center gap-2 text-sm">
                      <span className="flex-1">
                        {MILESTONE_LABEL[n.milestone as Milestone] ?? n.milestone}
                        {n.sentAt && <span className="text-muted-foreground"> · enviado {hour(n.sentAt)}</span>}
                      </span>
                      <Button size="sm" variant="outline" disabled={notify.isPending} onClick={() => sendNotice(n.milestone as Milestone)}>
                        <MessageCircle /> {n.sentAt ? "Reenviar" : "Avisar"}
                      </Button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
          </div>
        )}

        {o && (
          <>
            <RejectDialog
              key={rejecting ? "reject:open" : "reject:closed"}
              open={rejecting}
              displayNumber={orderNo(o.displayNumber)}
              paidVerified={verifiedPaid}
              pending={reject.isPending}
              onClose={() => setRejecting(false)}
              onConfirm={(v) =>
                reject.mutate(
                  { orderId: o.id, ...v },
                  {
                    onSuccess: () => {
                      setRejecting(false);
                      toast.success(`Pedido ${orderNo(o.displayNumber)} rechazado`);
                      setSuggest("rejected");
                      sendNotice("rejected");
                    },
                    onError: fail,
                  },
                )
              }
            />
            <CourierDialog
              open={courierOpen}
              pending={requestCourier.isPending}
              onClose={() => setCourierOpen(false)}
              onConfirm={(contactId) =>
                d &&
                requestCourier.mutate(
                  { orderId: o.id, deliveryId: d.id, deliveryContactId: contactId },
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
            <FailDialog
              key={failing ? "fail:open" : "fail:closed"}
              open={failing}
              pending={failDelivery.isPending}
              onClose={() => setFailing(false)}
              onConfirm={(reason) =>
                d &&
                failDelivery.mutate(
                  { orderId: o.id, deliveryId: d.id, reason },
                  {
                    onSuccess: () => {
                      setFailing(false);
                      toast.success("Entrega marcada como fallida");
                    },
                    onError: fail,
                  },
                )
              }
            />
            <PaymentDialog
              key={paying ? `pay:${o.id}` : "pay:closed"}
              order={o}
              open={paying}
              onClose={() => setPaying(false)}
              closeWith={(id) => handOver.mutateAsync(id)}
              finishLabel="Entregar"
              onClosed={() => {
                setPaying(false);
                toast.success(`Pedido ${orderNo(o.displayNumber)} entregado`);
              }}
            />
            <KitchenTicketDialog ticket={ticket} order={o} onClose={() => setTicket(null)} />
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
