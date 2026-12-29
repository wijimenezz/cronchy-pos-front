import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@/lib/api/types";
import { OrderPanel, type OrderHeaderView } from "./order-panel";

const line = (status: string) => ({
  id: `i-${status}`,
  status,
  productId: "p1",
  productName: "Cronchy Churros",
  quantity: 1,
  unitPrice: 12000,
  lineTotal: 12000,
  paidQuantity: 0,
  pendingQuantity: 1,
  isTakeaway: false,
  notes: null,
  missing: [],
  modifiers: [],
});

const order = (channel: string, statuses: string[]) =>
  ({
    id: "o1",
    channel,
    displayNumber: "014",
    items: statuses.map(line),
    subtotal: 12000,
    discountTotal: 0,
    total: 12000,
    paid: 0,
    balance: 12000,
    discounts: [],
    kitchenTickets: [],
  }) as unknown as Order;

const header = (channel: OrderHeaderView["channel"]): OrderHeaderView => ({
  key: "o1",
  displayNumber: "014",
  createdAt: null,
  tableName: null,
  referenceLabel: "",
  channel,
  externalRef: "",
  staleFrom: null,
});

function renderPanel(o: Order, h: OrderHeaderView, canCharge = true) {
  const noop = vi.fn();
  return render(
    <OrderPanel
      canCharge={canCharge}
      onDiscount={noop}
      onCoupon={noop}
      onRemoveDiscount={noop}
      onRemoveCoupon={noop}
      order={o}
      header={h}
      mode="here"
      loading={false}
      busyItemId={null}
      sending={false}
      savingHeader={false}
      onMode={noop}
      onPickTable={noop}
      onRename={noop}
      onEditItem={noop}
      onQuantity={noop}
      onRemove={noop}
      onVoid={noop}
      onToggleTakeaway={noop}
      onSend={noop}
      onCharge={noop}
      onPreBill={noop}
      onChannel={noop}
      onExternalRef={noop}
      onCancel={noop}
      onDelivery={noop}
      onCloseOrder={noop}
    />,
  );
}

afterEach(cleanup);

describe("OrderPanel", () => {
  it("una cuenta Rappi no muestra «Enviar» ni «Domicilio WhatsApp»", () => {
    renderPanel(order("rappi", ["pending"]), header("rappi"));
    expect(screen.queryByRole("button", { name: /enviar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /domicilio whatsapp/i })).toBeNull();
  });

  it("«⋯ Más» trae Descuento, Cupón y Cancelar cuenta, también con algo enviado", () => {
    renderPanel(order("counter", ["pending", "sent"]), header("counter"));
    expect(screen.queryByRole("button", { name: /cancelar cuenta/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Más opciones de la cuenta" }));
    for (const n of [/descuento/i, /cupón/i, /cancelar cuenta/i]) expect(screen.getByRole("button", { name: n })).toBeVisible();
  });

  it("el mesero no ve «Descuento»; Rappi no ve «Cupón»", () => {
    renderPanel(order("table", ["sent"]), header("table"), false);
    fireEvent.click(screen.getByRole("button", { name: "Más opciones de la cuenta" }));
    expect(screen.queryByRole("button", { name: /descuento/i })).toBeNull();
    expect(screen.getByRole("button", { name: /cupón/i })).toBeVisible();
    cleanup();
    renderPanel(order("rappi", ["pending"]), header("rappi"));
    fireEvent.click(screen.getByRole("button", { name: "Más opciones de la cuenta" }));
    expect(screen.queryByRole("button", { name: /cupón/i })).toBeNull();
    expect(screen.getByRole("button", { name: /cancelar cuenta/i })).toBeVisible();
  });
});

describe("lo pagado por ítems", () => {
  it("«Pagado» con todo pagado y «1 de 2 pagado» si es parcial", async () => {
    const { paidLabel } = await import("./order-panel");
    expect(paidLabel({ status: "sent", quantity: 2, paidQuantity: 2, pendingQuantity: 0 })).toBe("Pagado");
    expect(paidLabel({ status: "sent", quantity: 2, paidQuantity: 1, pendingQuantity: 1 })).toBe("1 de 2 pagado");
    expect(paidLabel({ status: "sent", quantity: 2, paidQuantity: 0, pendingQuantity: 2 })).toBeNull();
    expect(paidLabel({ status: "voided", quantity: 1, paidQuantity: 1, pendingQuantity: 0 })).toBeNull();
  });
});

describe("toma rápida: qué se guarda al cambiar de producto", () => {
  it("solo hay cambios si algo difiere de la línea", async () => {
    const { choiceChanged } = await import("./options-panel");
    const base = { quantity: 1, selections: [], notes: undefined, isTakeaway: false };
    expect(choiceChanged(base, { ...base })).toBe(false);
    expect(choiceChanged(base, { ...base, notes: "" })).toBe(false);
    expect(choiceChanged(base, { ...base, isTakeaway: true })).toBe(true);
    expect(
      choiceChanged(base, { ...base, selections: [{ groupId: "g", kind: "included", options: [{ optionId: "o", quantity: 1 }] }] }),
    ).toBe(true);
  });
});
