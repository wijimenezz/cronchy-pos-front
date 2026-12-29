"use client";

import { ChevronDown, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { POS_CONFIG } from "@/config/pos";
import { ManagerAuthDialog, withManagerAuth } from "@/features/manager-auth/manager-auth";
import {
  addItemsVars,
  logout,
  useAddItems,
  useApplyCoupon,
  useApplyDiscount,
  useCancelOrder,
  useCanCharge,
  useRemoveCoupon,
  useRemoveDiscount,
  useCloseOrder,
  useCurrentShift,
  useMenu,
  useOpenOrders,
  useOrder,
  useRemoveItem,
  useSendOrder,
  useStore,
  useTableNames,
  useUpdateItem,
  useUpdateOrder,
  useVoidItem,
} from "@/features/pos/api";
import { useStoreEvents } from "@/features/pos/realtime";
import {
  canAuthorizeHere,
  isAuthyReminderSnoozed,
  needsAuthyReminder,
  snoozeAuthyReminder,
  useMe,
} from "@/features/account/api";
import { TotpDialog } from "@/features/account/totp-dialog";
import { StageGate } from "@/features/pos/guard";
import { usePosUi } from "@/features/pos/ui-store";
import { KitchenTicketDialog, ReceiptDialog, VoidDialog } from "@/features/sale/dialogs";
import { FloorDialog, type FloorMode } from "@/features/sale/floor-dialog";
import { MenuPanel, SEARCH_INPUT_ID } from "@/features/sale/menu-panel";
import { OpenShiftPanel } from "@/features/sale/open-shift-panel";
import { ShiftBlocker, StaleOrdersDialog } from "@/features/cash/shift-panels";
import { shiftView } from "@/features/cash/shift-state";
import { useShiftHistory } from "@/features/cash/api";
import { DeliveryPayoutDialog, needsDeliveryPayout } from "@/features/cash/delivery-payout";
import { MovementSheet } from "@/features/cash/movement-sheet";
import { OrderPanel } from "@/features/sale/order-panel";
import { PaymentDialog } from "@/features/sale/payment-dialog";
import { hasOptions, type ProductChoice } from "@/features/sale/product-dialog";
import { choiceChanged, choiceFromItem, OptionsPanel } from "@/features/sale/options-panel";
import { OrdersDrawer, TopBar } from "@/features/sale/top-bar";
import { useIdleLock } from "@/features/sale/use-idle-lock";
import { AccountBar } from "@/features/sale/account-bar";
import { CouponDialog, couponError, DiscountDialog } from "@/features/sale/discount-dialogs";
import { cancelNeedsCode, discountBody, notPreparedCandidates, ticketNotStarted, type DiscountChoice } from "@/features/sale/order-model";
import { AvailabilitySheet, QuickSoldOutDialog, StaleSoldOutDialog } from "@/features/availability/availability-sheet";
import { WebOrderAlert } from "@/features/web-orders/alert";
import { usePendingWebCount } from "@/features/web-orders/api";
import {
  CancelOrderDialog,
  type CancelChoice,
  DeliveryDialog,
  deliveryFeeSection,
  deliveryLabel,
  deliveryName,
  type DeliveryPay,
} from "@/features/sale/account-dialogs";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useIsPhone } from "@/lib/use-media-query";
import { draftChannel, type FloorTable, type KitchenTicket, type MenuProduct, type Order, type OrderItem, type PosChannel } from "@/lib/api/types";
import { t } from "@/i18n/es";
import { useSessionStore } from "@/lib/auth/session-store";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";
import { orderNo } from "@/lib/order-number";

const showError = (e: unknown) => toast.error(mensajeDeError(e));

function Sale() {
  const user = useSessionStore((s) => s.session?.user);
  const { data: store } = useStore();
  const shift = useCurrentShift();
  const openOrders = useOpenOrders();
  const activeId = usePosUi((s) => s.activeOrderId);
  const setActive = usePosUi((s) => s.setActiveOrder);
  const draft = usePosUi((s) => s.draft);
  const setDraft = usePosUi((s) => s.setDraft);
  const startDraft = usePosUi((s) => s.startDraft);
  const serviceMode = usePosUi((s) => s.serviceMode);
  const setServiceMode = usePosUi((s) => s.setServiceMode);
  const order = useOrder(activeId);
  const tableNames = useTableNames();
  // El canal manda: carta y métodos de pago salen del canal de la cuenta (o del borrador).
  const channel: PosChannel = activeId && order.data ? (order.data.channel as PosChannel) : draftChannel(draft);
  const menu = useMenu(channel);

  const add = useAddItems();
  const update = useUpdateItem();
  const remove = useRemoveItem();
  const send = useSendOrder();
  const voidItem = useVoidItem();
  const updateOrder = useUpdateOrder();
  const cancelOrder = useCancelOrder();
  const closeOrder = useCloseOrder();
  const applyDiscount = useApplyDiscount();
  const removeDiscount = useRemoveDiscount();
  const applyCoupon = useApplyCoupon();
  const removeCoupon = useRemoveCoupon();

  // El ancho decide el diseño (teléfono o tablet); el perfil del aparato decide si cobra.
  const phone = useIsPhone();
  const canCharge = useCanCharge();
  const webPending = usePendingWebCount(canCharge);
  // Corregir un pedido web antes de aceptarlo (/venta?corregir=<id>): la cuenta se abre aquí, sin enviar ni cobrar.
  const params = useSearchParams();
  const correctId = params.get("corregir");
  const correcting = !!correctId && activeId === correctId;
  useEffect(() => {
    if (correctId) setActive(correctId);
  }, [correctId, setActive]);
  const [drawer, setDrawer] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [floorMode, setFloorMode] = useState<FloorMode | null>(null);
  // Toma rápida: la línea cuyas opciones se están eligiendo en el panel (sin bloquear la carta).
  const [editing, setEditing] = useState<{ itemId: string; productId: string } | null>(null);
  // Lo último elegido en el panel; se guarda al pasar a otro producto, al tocar «Listo» o al cerrar.
  const editDraft = useRef<{ itemId: string; choice: ProductChoice; original: ProductChoice } | null>(null);
  // Los toques se encadenan: dos productos seguidos no crean dos cuentas.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [ticket, setTicket] = useState<KitchenTicket | null>(null);
  // La cuenta de la comanda a imprimir: al cancelar ya no es la activa.
  const [ticketOrder, setTicketOrder] = useState<Order | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountError, setDiscountError] = useState<string | null>(null);
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponErr, setCouponErr] = useState<string | null>(null);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [quickProduct, setQuickProduct] = useState<MenuProduct | null>(null);
  const [voiding, setVoiding] = useState<OrderItem | null>(null);
  const [paying, setPaying] = useState(false);
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [authyOpen, setAuthyOpen] = useState(false);
  const [movementOpen, setMovementOpen] = useState(false);
  // Al cerrar un domicilio por WhatsApp pagado por transferencia: pagarle la tarifa al domiciliario.
  const [payoutFor, setPayoutFor] = useState<Order | null>(null);
  const [authySnoozed, setAuthySnoozed] = useState(false);
  const [delivering, setDelivering] = useState(false);
  // Sube en cada apertura: el diálogo arranca limpio sin reiniciarse si la cuenta termina de cargar.
  const [deliveryOpenCount, setDeliveryOpenCount] = useState(0);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  useStoreEvents();

  // Authy: el encargado o admin lo vincula desde aquí; si no lo tiene, se le avisa al entrar.
  const me = useMe();
  const storeIdHere = useSessionStore((s) => s.device?.storeId);
  const isAuthorizer = canAuthorizeHere(me.data, storeIdHere);

  const router = useRouter();
  // La hora de cierre solo viene en el historial (el turno actual no la trae).
  const closedShiftId = shift.data?.status === "closed" ? shift.data.id : undefined;
  const history = useShiftHistory(!!closedShiftId);
  const closedAt = history.data?.data.find((s) => s.id === closedShiftId)?.closedAt ?? null;
  const showAuthyReminder =
    !!user && needsAuthyReminder(me.data, storeIdHere) && !authySnoozed && !isAuthyReminderSnoozed(user.id);

  const lock = useCallback(() => void logout(), []);
  useIdleLock(POS_CONFIG.idleLockMinutes, lock);

  // Una cuenta que ya no está abierta (la cerró otro, o se canceló) deja de ser la activa.
  useEffect(() => {
    const correctable = correctId === order.data?.id && order.data?.status === "pending_acceptance";
    if (order.data && order.data.status !== "open" && !correctable) setActive(null);
    if (order.error instanceof ApiError && order.error.code === "ORDER_NOT_FOUND") setActive(null);
  }, [order.data, order.error, setActive, correctId]);

  const current = activeId ? order.data : undefined;
  const products = menu.data?.categories.flatMap((c) => c.products) ?? [];
  const findProduct = (id: string) => products.find((p) => p.id === id);
  const hasOtherItems = !!current?.items.some((i) => i.status !== "voided");

  /** Guarda lo elegido en el panel si cambió algo (`PATCH /order-items/{id}`). */
  const saveDraft = async () => {
    const d = editDraft.current;
    editDraft.current = null;
    if (!d || !choiceChanged(d.choice, d.original)) return;
    const { quantity, selections, notes, isTakeaway } = d.choice;
    await update.mutateAsync({ itemId: d.itemId, patch: { quantity, selections, notes: notes ?? null, isTakeaway } });
  };

  const enqueue = (job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch((e: unknown) => {
      showError(e);
    });
  };

  /**
   * Tocar un producto lo anota de una vez (toma rápida). Si tiene opciones, el panel pasa a esa
   * línea; lo elegido en la anterior se guarda antes. Lee la cuenta activa y el borrador al
   * momento de correr (no al tocar), por eso el segundo toque cae en la cuenta del primero.
   */
  const pick = (product: MenuProduct) =>
    enqueue(async () => {
      await saveDraft();
      const ui = usePosUi.getState();
      const vars = addItemsVars(
        ui.activeOrderId,
        [{ productId: product.id, quantity: 1, isTakeaway: ui.serviceMode === "takeaway" }],
        ui.draft,
      );
      await add.mutateAsync(vars);
      setEditing(hasOptions(product) ? { itemId: vars.items[0].id, productId: product.id } : null);
    });

  /** Abrir el panel sobre una línea pendiente (completarla o cambiarla). */
  const editLine = (item: OrderItem) =>
    enqueue(async () => {
      await saveDraft();
      setEditing({ itemId: item.id, productId: item.productId });
    });

  const closePanel = (choice?: ProductChoice) =>
    enqueue(async () => {
      if (choice && editDraft.current) editDraft.current.choice = choice;
      await saveDraft();
      setEditing(null);
    });

  // Si la línea ya no es un borrador (se envió, se quitó o cambió de cuenta), el panel no se muestra.
  const editingItem = editing
    ? current?.items.find((i) => i.id === editing.itemId && i.status === "pending")
    : undefined;
  const editingProduct = editing ? findProduct(editing.productId) : undefined;

  const onPanelChange = useCallback(
    (choice: ProductChoice) => {
      if (!editingItem || !editingProduct) return;
      const original = choiceFromItem(editingProduct, editingItem);
      editDraft.current = { itemId: editingItem.id, choice, original };
    },
    [editingItem, editingProduct],
  );

  // Mesa y nombre: sobre la cuenta si ya existe; si no, quedan en el borrador hasta el primer producto.
  const tableId = current ? current.tableId : (draft.tableId ?? null);
  const header = {
    key: current?.id ?? "draft",
    displayNumber: current?.displayNumber ?? null,
    createdAt: current?.createdAt ?? null,
    tableName: tableId ? (tableNames.get(tableId) ?? "Mesa") : null,
    referenceLabel: (current ? current.referenceLabel : draft.referenceLabel) ?? "",
    channel,
    externalRef: (current ? current.externalRef : draft.externalRef) ?? "",
    staleFrom: (current && openOrders.data?.find((o) => o.id === current.id)?.staleFromBusinessDate) || null,
  };

  const chooseChannel = (c: "counter" | "rappi") =>
    setDraft(c === "rappi" ? { channel: "rappi", tableId: undefined, referenceLabel: undefined } : { channel: undefined, externalRef: undefined });

  const setExternalRef = (code: string) => {
    if (current) updateOrder.mutate({ orderId: current.id, patch: { externalRef: code || null } }, { onError: showError });
    else setDraft({ externalRef: code || undefined });
  };

  // Cerrar una cuenta que ya quedó en $0 (pagada antes, o regalo); luego se ofrece el recibo.
  const closeCurrent = () =>
    current &&
    closeOrder.mutate(current.id, {
      onSuccess: (o) => {
        setActive(null);
        toast.success(`Cuenta ${orderNo(o.displayNumber)} cerrada`);
        if (needsDeliveryPayout(o)) setPayoutFor(o);
        else if (o.channel !== "rappi") setReceiptFor(o.id);
      },
      onError: showError,
    });

  const deliveryProduct = products.find((p) => p.name === "Domicilio" && deliveryFeeSection(p));

  /**
   * Domicilio por WhatsApp (BR-DELIVERY-017): nombre «DOMICILIO – x», todo para llevar y la
   * línea «Domicilio» con la tarifa elegida. Si la cuenta no existe, la crea con esa línea.
   */
  const addDelivery = async ({ name, pay, optionId }: { name: string; pay: DeliveryPay; optionId: string | null }) => {
    const section = deliveryFeeSection(deliveryProduct);
    // Transferencia: la tarifa va en la cuenta. Efectivo contra entrega: no (la cobra el domiciliario).
    const line =
      pay === "transfer" && deliveryProduct && section && optionId
        ? {
            productId: deliveryProduct.id,
            quantity: 1,
            isTakeaway: true,
            selections: [{ groupId: section.groupId, kind: "variant" as const, options: [{ optionId, quantity: 1 }] }],
          }
        : null;
    if (pay === "transfer" && !line) return;
    setDeliveryBusy(true);
    setDeliveryError(null);
    const label = deliveryLabel(name, pay);
    try {
      if (current) {
        await updateOrder.mutateAsync({ orderId: current.id, patch: { referenceLabel: label } });
        for (const item of current.items.filter((i) => i.status === "pending" && !i.isTakeaway)) {
          await update.mutateAsync({ itemId: item.id, patch: { isTakeaway: true } });
        }
        if (line) await add.mutateAsync(addItemsVars(current.id, [line]));
      } else if (line) {
        await add.mutateAsync(addItemsVars(null, [line], { ...draft, channel: undefined, referenceLabel: label }));
      } else {
        // Cuenta aún sin productos y en efectivo: queda el nombre en el borrador hasta el primer producto.
        setDraft({ channel: undefined, referenceLabel: label });
      }
      setServiceMode("takeaway");
      setDelivering(false);
    } catch (e) {
      setDeliveryError(mensajeDeError(e));
    } finally {
      setDeliveryBusy(false);
    }
  };

  const rename = (label: string) => {
    if (current) updateOrder.mutate({ orderId: current.id, patch: { referenceLabel: label || null } }, { onError: showError });
    else setDraft({ referenceLabel: label || undefined });
  };

  const assignTable = (table: FloorTable | null) => {
    setFloorMode(null);
    if (!current) return setDraft({ tableId: table?.id });
    if (table && table.id !== current.tableId)
      updateOrder.mutate({ orderId: current.id, patch: { tableId: table.id } }, { onError: showError });
  };

  const sendToKitchen = () =>
    current && send.mutate(current.id, { onSuccess: setTicket, onError: showError });

  /** Cancelar la cuenta: sin código si nunca salió nada ni hay pagos; si no, lo autoriza el encargado. */
  const startCancel = async (choice: CancelChoice) => {
    if (!current) return;
    setCancelError(null);
    const order0 = current;
    try {
      const r = await withManagerAuth(`Cancelar la cuenta ${orderNo(order0.displayNumber)}`, (auth) =>
        cancelOrder.mutateAsync({
          orderId: order0.id,
          reason: choice.reason,
          notPrepared: choice.notPrepared ? notPreparedCandidates(order0) : undefined,
          leftStore: choice.leftStore,
          managerAuthorization: auth,
        }),
      );
      if (!r) return;
      toast.success(t.account.cancelled(orderNo(order0.displayNumber)));
      setCancelling(false);
      setActive(null);
      if (r.voidTicket) {
        setTicketOrder(r as unknown as Order);
        setTicket(r.voidTicket as KitchenTicket);
      }
    } catch (e) {
      setCancelError(mensajeDeError(e));
    }
  };

  const startDiscount = async (choice: DiscountChoice, reason: string) => {
    if (!current) return;
    setDiscountError(null);
    const id = current.id;
    try {
      const r = await withManagerAuth("Descuento", (auth) =>
        applyDiscount.mutateAsync({ orderId: id, body: discountBody(choice, reason), managerAuthorization: auth }),
      );
      if (r) {
        setDiscountOpen(false);
        toast.success("Descuento aplicado");
      }
    } catch (e) {
      setDiscountError(mensajeDeError(e));
    }
  };

  const startRemoveDiscount = async (discountId: string) => {
    if (!current) return;
    const id = current.id;
    try {
      const r = await withManagerAuth("Quitar el descuento", (auth) =>
        removeDiscount.mutateAsync({ orderId: id, discountId, managerAuthorization: auth }),
      );
      if (r) toast.success("Descuento retirado");
    } catch (e) {
      showError(e);
    }
  };

  const startCoupon = async (code: string) => {
    if (!current) return;
    setCouponErr(null);
    const id = current.id;
    try {
      // Reemplazar un regalo ya enviado lo anula: ahí la API pide el código.
      const r = await withManagerAuth("Cambiar el cupón", (auth) => applyCoupon.mutateAsync({ orderId: id, code, managerAuthorization: auth }));
      if (r) {
        setCouponOpen(false);
        toast.success("Cupón aplicado");
      }
    } catch (e) {
      setCouponErr(couponError(e));
    }
  };

  const startVoid = async (vars: { quantity: number; reason: string; notPrepared?: boolean }) => {
    if (!voiding) return;
    try {
      const result = await withManagerAuth(`Anular ${vars.quantity}× ${voiding.productName}`, (auth) =>
        voidItem.mutateAsync({ itemId: voiding.id, ...vars, managerAuthorization: auth }),
      );
      if (result) {
        setVoiding(null);
        setTicketOrder(null);
        setTicket(result);
      }
    } catch (e) {
      showError(e);
    }
  };

  // Atajos de PC: "/" busca, F2 cobra.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.tagName === "INPUT";
      if (e.key === "/" && !typing) {
        e.preventDefault();
        document.getElementById(SEARCH_INPUT_ID)?.focus();
      }
      if (e.key === "F2" && canCharge && current && current.balance > 0) {
        e.preventDefault();
        setPaying(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, canCharge]);

  const label = [header.tableName, header.displayNumber ? `${orderNo(header.displayNumber)}` : t.sale.newAccount].filter(Boolean).join(" · ");

  const orderPanel = (className?: string) => (
    <OrderPanel
      className={className}
      canCharge={canCharge && !correcting}
      correcting={correcting}
      order={current}
      header={header}
      mode={serviceMode}
      onMode={setServiceMode}
      savingHeader={updateOrder.isPending}
      onPickTable={() =>
        setFloorMode({ kind: "assign", currentTableId: tableId, currentOrderId: current?.id ?? null, allowNone: !current })
      }
      onRename={rename}
      onToggleTakeaway={(item) =>
        update.mutate({ itemId: item.id, patch: { isTakeaway: !item.isTakeaway } }, { onError: showError })
      }
      loading={!!activeId && order.isLoading}
      busyItemId={(update.isPending && update.variables?.itemId) || (remove.isPending && remove.variables) || null}
      sending={send.isPending}
      onEditItem={(item) => {
        const product = findProduct(item.productId);
        if (product) editLine(item);
      }}
      onQuantity={(item, q) => update.mutate({ itemId: item.id, patch: { quantity: q } }, { onError: showError })}
      onRemove={(item) => remove.mutate(item.id, { onError: showError })}
      onVoid={setVoiding}
      onSend={sendToKitchen}
      onCharge={() => setPaying(true)}
      onPreBill={() => current && setReceiptFor(current.id)}
      onChannel={chooseChannel}
      onExternalRef={setExternalRef}
      onCancel={() => {
        setCancelError(null);
        setCancelling(true);
      }}
      onDiscount={() => {
        setDiscountError(null);
        setDiscountOpen(true);
      }}
      onCoupon={() => {
        setCouponErr(null);
        setCouponOpen(true);
      }}
      onRemoveDiscount={startRemoveDiscount}
      onRemoveCoupon={() => current && removeCoupon.mutate({ orderId: current.id }, { onError: showError })}
      onDelivery={() => {
        setDeliveryError(null);
        setDeliveryOpenCount((n) => n + 1);
        setDelivering(true);
      }}
      onCloseOrder={closeCurrent}
    />
  );

  // El panel de opciones: en tablet y PC ocupa la columna de la cuenta; en el teléfono, la mitad de abajo.
  const optionsPanel = (className: string) =>
    editing && editingItem && editingProduct ? (
      <OptionsPanel
        key={editingItem.id}
        className={className}
        product={editingProduct}
        item={editingItem}
        saving={update.isPending || remove.isPending}
        onChange={onPanelChange}
        onDone={(choice) => closePanel(choice)}
        onClose={() => closePanel()}
        onRemove={() => {
          editDraft.current = null;
          setEditing(null);
          remove.mutate(editingItem.id, { onError: showError });
        }}
      />
    ) : null;

  // Qué deja hacer el turno: vender, abrirlo, o una pantalla que explica por qué no (BR-CASH-001).
  const view = shiftView(shift.data);
  const selling = view.kind === "open";

  if (shift.isLoading) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col">
      <TopBar
        storeName={store?.name}
        shiftOpenedAt={shift.data?.openedAt ?? null}
        userName={user?.name}
        openCount={openOrders.data?.length ?? 0}
        hasShift={selling}
        onCash={canCharge ? () => router.push("/caja") : undefined}
        onMovement={canCharge && selling ? () => setMovementOpen(true) : undefined}
        onAvailability={selling ? () => setAvailabilityOpen(true) : undefined}
        onWebOrders={canCharge ? () => router.push("/pedidos") : undefined}
        webPending={webPending.length}
        webPaused={store ? !store.acceptsOnlineOrders : false}
        currentLabel={label}
        onOrders={() => setDrawer(true)}
        onFloor={() => setFloorMode({ kind: "open" })}
        onNew={() => setActive(null)}
        onLock={lock}
        onAccount={isAuthorizer ? () => setAuthyOpen(true) : undefined}
      />

      {canCharge && <WebOrderAlert />}
      {correcting && current && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-border bg-info-soft px-4 py-2 text-sm text-info">
          <span className="flex-1 font-medium">Corrigiendo pedido web {orderNo(current.displayNumber)}: agrega, quita o cambia productos.</span>
          <Button
            size="sm"
            onClick={() => {
              setActive(null);
              router.push(`/pedidos?pedido=${current.id}`);
            }}
          >
            Volver al pedido
          </Button>
        </div>
      )}
      {showAuthyReminder && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-border bg-info-soft px-4 py-2 text-sm text-info">
          <span className="flex-1">{t.authy.reminder}</span>
          <Button size="sm" onClick={() => setAuthyOpen(true)}>
            {t.authy.reminderAction}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (user) snoozeAuthyReminder(user.id);
              setAuthySnoozed(true);
            }}
          >
            {t.authy.later}
          </Button>
        </div>
      )}

      {view.kind === "none" ? (
        <OpenShiftPanel />
      ) : !selling ? (
        <ShiftBlocker view={view} canCharge={canCharge} closedAt={closedAt} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[1fr_minmax(320px,360px)] lg:grid-cols-[1fr_minmax(360px,420px)]">
          <MenuPanel menu={menu.data} loading={menu.isLoading} hasOtherItems={hasOtherItems} onPick={pick} onLongPress={setQuickProduct} />
          {phone ? (
            <AccountBar order={current} label={label} onOpen={() => setAccountOpen(true)} />
          ) : (
            (optionsPanel("min-h-0 md:border-l md:border-border") ?? orderPanel())
          )}
        </div>
      )}

      {phone && editing && optionsPanel("fixed inset-x-0 bottom-0 z-40 h-[58dvh] rounded-t-2xl border-t border-border shadow-2xl")}

      {phone && (
        <Sheet open={accountOpen} onOpenChange={setAccountOpen}>
          <SheetContent
            side="bottom"
            showCloseButton={false}
            className="gap-0 rounded-t-2xl p-0 data-[side=bottom]:h-[94dvh]"
          >
            <SheetTitle className="sr-only">{label}</SheetTitle>
            <Button variant="ghost" className="h-10 shrink-0 rounded-none text-muted-foreground" onClick={() => setAccountOpen(false)}>
              <ChevronDown /> {t.sale.keepOrdering}
            </Button>
            {orderPanel("min-h-0 flex-1")}
          </SheetContent>
        </Sheet>
      )}

      <OrdersDrawer
        open={drawer}
        onOpenChange={setDrawer}
        orders={openOrders.data ?? []}
        activeId={activeId}
        tableNames={tableNames}
        onSelect={(id) => {
          setActive(id);
          setDrawer(false);
        }}
        onNew={() => {
          setActive(null);
          setDrawer(false);
        }}
      />

      <FloorDialog
        mode={floorMode}
        onClose={() => setFloorMode(null)}
        onOpenOrder={(id) => {
          setActive(id);
          setFloorMode(null);
        }}
        onStartTable={(table) => {
          startDraft({ tableId: table.id });
          setFloorMode(null);
        }}
        onAssign={assignTable}
      />

      <KitchenTicketDialog
        ticket={ticket}
        order={ticketOrder ?? current}
        onClose={() => {
          setTicket(null);
          setTicketOrder(null);
        }}
      />
      <VoidDialog
        key={`void:${voiding?.id ?? "none"}`}
        item={voiding}
        pending={voidItem.isPending}
        canReturn={!!voiding && !!current && current.channel !== "rappi" && ticketNotStarted(current, voiding)}
        onClose={() => setVoiding(null)}
        onConfirm={startVoid}
      />
      <ReceiptDialog orderId={receiptFor} onClose={() => setReceiptFor(null)} />
      {canCharge && (
        <PaymentDialog
          key={paying ? `pay:${current?.id}` : "closed"}
          order={current}
          open={paying}
          onClose={() => setPaying(false)}
          onClosed={(o) => {
            setPaying(false);
            setActive(null);
            if (needsDeliveryPayout(o)) setPayoutFor(o);
            toast.success(`Cuenta ${orderNo(o.displayNumber)} cerrada`);
          }}
        />
      )}
      <CancelOrderDialog
        key={cancelling ? `cancel:${current?.id}` : "cancel:none"}
        open={cancelling && !!current}
        displayNumber={current?.displayNumber ?? ""}
        pending={cancelOrder.isPending}
        error={cancelError}
        needsCode={!!current && cancelNeedsCode(current)}
        paid={current?.paid ?? 0}
        canReturn={!!current && notPreparedCandidates(current).length > 0}
        isRappi={current?.channel === "rappi"}
        onClose={() => setCancelling(false)}
        onConfirm={startCancel}
      />
      <DiscountDialog
        key={discountOpen ? `discount:${current?.id}` : "discount:none"}
        open={discountOpen && !!current}
        total={current?.total ?? 0}
        pending={applyDiscount.isPending}
        error={discountError}
        onClose={() => setDiscountOpen(false)}
        onConfirm={startDiscount}
      />
      <CouponDialog
        key={couponOpen ? `coupon:${current?.id}` : "coupon:none"}
        open={couponOpen && !!current}
        pending={applyCoupon.isPending}
        error={couponErr}
        onClose={() => setCouponOpen(false)}
        onConfirm={startCoupon}
      />
      <AvailabilitySheet open={availabilityOpen} onClose={() => setAvailabilityOpen(false)} />
      <QuickSoldOutDialog key={quickProduct?.id ?? "quick:none"} product={quickProduct} onClose={() => setQuickProduct(null)} />
      <StaleSoldOutDialog />
      <DeliveryDialog
        key={`delivery:${deliveryOpenCount}`}
        open={delivering}
        product={deliveryProduct}
        initialName={deliveryName(header.referenceLabel || "")}
        pending={deliveryBusy}
        error={deliveryError}
        onClose={() => setDelivering(false)}
        onConfirm={addDelivery}
      />
      <TotpDialog key={authyOpen ? "authy:open" : "authy:closed"} open={authyOpen} onClose={() => setAuthyOpen(false)} />
      <StaleOrdersDialog onOpenOrder={(id) => setActive(id)} />
      <MovementSheet key={movementOpen ? "mv:open" : "mv:closed"} open={movementOpen} shiftId={shift.data?.id} onClose={() => setMovementOpen(false)} />
      <DeliveryPayoutDialog order={payoutFor} shiftId={shift.data?.id} onClose={() => setPayoutFor(null)} />
      <ManagerAuthDialog />
    </div>
  );
}

export default function VentaPage() {
  return (
    <StageGate stage="sale">
      <Suspense>
        <Sale />
      </Suspense>
    </StageGate>
  );
}
