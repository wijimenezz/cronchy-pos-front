"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { POS_CONFIG } from "@/config/pos";
import { ManagerAuthDialog, withManagerAuth } from "@/features/manager-auth/manager-auth";
import {
  addItemsVars,
  logout,
  useAddItems,
  useCurrentShift,
  useMenu,
  useOpenOrders,
  useOrder,
  useRemoveItem,
  useSendOrder,
  useStore,
  useUpdateItem,
  useVoidItem,
} from "@/features/pos/api";
import { StageGate } from "@/features/pos/guard";
import { usePosUi } from "@/features/pos/ui-store";
import { KitchenTicketDialog, ReceiptDialog, VoidDialog } from "@/features/sale/dialogs";
import { MenuPanel, SEARCH_INPUT_ID } from "@/features/sale/menu-panel";
import { OpenShiftPanel } from "@/features/sale/open-shift-panel";
import { OrderPanel } from "@/features/sale/order-panel";
import { PaymentDialog } from "@/features/sale/payment-dialog";
import { ProductDialog, type ProductChoice } from "@/features/sale/product-dialog";
import { OrdersDrawer, TopBar } from "@/features/sale/top-bar";
import { useIdleLock } from "@/features/sale/use-idle-lock";
import type { KitchenTicket, MenuProduct, OrderItem } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";

const showError = (e: unknown) => toast.error(mensajeDeError(e));

function Sale() {
  const user = useSessionStore((s) => s.session?.user);
  const { data: store } = useStore();
  const shift = useCurrentShift();
  const menu = useMenu();
  const openOrders = useOpenOrders();
  const activeId = usePosUi((s) => s.activeOrderId);
  const setActive = usePosUi((s) => s.setActiveOrder);
  const order = useOrder(activeId);

  const add = useAddItems();
  const update = useUpdateItem();
  const remove = useRemoveItem();
  const send = useSendOrder();
  const voidItem = useVoidItem();

  const [drawer, setDrawer] = useState(false);
  const [picking, setPicking] = useState<{ product: MenuProduct; item?: OrderItem } | null>(null);
  const [ticket, setTicket] = useState<KitchenTicket | null>(null);
  const [voiding, setVoiding] = useState<OrderItem | null>(null);
  const [paying, setPaying] = useState(false);
  const [receiptFor, setReceiptFor] = useState<string | null>(null);

  const lock = useCallback(() => void logout(), []);
  useIdleLock(POS_CONFIG.idleLockMinutes, lock);

  // Una cuenta que ya no está abierta (la cerró otro, o se canceló) deja de ser la activa.
  useEffect(() => {
    if (order.data && order.data.status !== "open") setActive(null);
    if (order.error instanceof ApiError && order.error.code === "ORDER_NOT_FOUND") setActive(null);
  }, [order.data, order.error, setActive]);

  const current = activeId ? order.data : undefined;
  const products = menu.data?.categories.flatMap((c) => c.products) ?? [];
  const findProduct = (id: string) => products.find((p) => p.id === id);
  const hasOtherItems = !!current?.items.some((i) => i.status !== "voided");

  const addProduct = (product: MenuProduct, choice?: ProductChoice) =>
    add.mutate(
      addItemsVars(activeId, [
        {
          productId: product.id,
          quantity: choice?.quantity ?? 1,
          selections: choice?.selections,
          notes: choice?.notes,
          isTakeaway: choice?.isTakeaway,
        },
      ]),
      { onSuccess: () => setPicking(null), onError: showError },
    );

  const pick = (product: MenuProduct) => {
    if (product.sections.some((s) => s.kind !== "upsell")) setPicking({ product });
    else addProduct(product);
  };

  const sendToKitchen = () =>
    current && send.mutate(current.id, { onSuccess: setTicket, onError: showError });

  const startVoid = async (vars: { quantity: number; reason: string }) => {
    if (!voiding) return;
    try {
      const result = await withManagerAuth(`Anular ${vars.quantity}× ${voiding.productName}`, (auth) =>
        voidItem.mutateAsync({ itemId: voiding.id, ...vars, managerAuthorization: auth }),
      );
      if (result) {
        setVoiding(null);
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
      if (e.key === "F2" && current && current.balance > 0) {
        e.preventDefault();
        setPaying(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current]);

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
        onOrders={() => setDrawer(true)}
        onNew={() => setActive(null)}
        onLock={lock}
      />

      {!shift.data ? (
        <OpenShiftPanel />
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[180px_1fr_minmax(360px,420px)]">
          <MenuPanel menu={menu.data} loading={menu.isLoading} hasOtherItems={hasOtherItems} onPick={pick} />
          <OrderPanel
            order={current}
            loading={!!activeId && order.isLoading}
            busyItemId={(update.isPending && update.variables?.itemId) || (remove.isPending && remove.variables) || null}
            sending={send.isPending}
            onEditItem={(item) => {
              const product = findProduct(item.productId);
              if (product) setPicking({ product, item });
            }}
            onQuantity={(item, q) => update.mutate({ itemId: item.id, patch: { quantity: q } }, { onError: showError })}
            onRemove={(item) => remove.mutate(item.id, { onError: showError })}
            onVoid={setVoiding}
            onSend={sendToKitchen}
            onCharge={() => setPaying(true)}
            onPreBill={() => current && setReceiptFor(current.id)}
          />
        </div>
      )}

      <OrdersDrawer
        open={drawer}
        onOpenChange={setDrawer}
        orders={openOrders.data ?? []}
        activeId={activeId}
        onSelect={(id) => {
          setActive(id);
          setDrawer(false);
        }}
        onNew={() => {
          setActive(null);
          setDrawer(false);
        }}
      />

      <ProductDialog
        key={picking ? `product:${picking.product.id}:${picking.item?.id ?? "new"}` : "product:none"}
        product={picking?.product ?? null}
        item={picking?.item}
        pending={add.isPending || update.isPending}
        onClose={() => setPicking(null)}
        onConfirm={(choice) => {
          if (!picking) return;
          if (picking.item) {
            update.mutate(
              { itemId: picking.item.id, patch: { quantity: choice.quantity, selections: choice.selections, notes: choice.notes ?? null, isTakeaway: choice.isTakeaway } },
              { onSuccess: () => setPicking(null), onError: showError },
            );
          } else addProduct(picking.product, choice);
        }}
      />

      <KitchenTicketDialog ticket={ticket} order={current} onClose={() => setTicket(null)} />
      <VoidDialog key={`void:${voiding?.id ?? "none"}`} item={voiding} pending={voidItem.isPending} onClose={() => setVoiding(null)} onConfirm={startVoid} />
      <ReceiptDialog orderId={receiptFor} onClose={() => setReceiptFor(null)} />
      <PaymentDialog
        key={paying ? `pay:${current?.id}` : "closed"}
        order={current}
        open={paying}
        onClose={() => setPaying(false)}
        onClosed={(o) => {
          setPaying(false);
          setActive(null);
          toast.success(`Cuenta #${o.displayNumber} cerrada`);
        }}
      />
      <ManagerAuthDialog />
    </div>
  );
}

export default function VentaPage() {
  return (
    <StageGate stage="sale">
      <Sale />
    </StageGate>
  );
}
