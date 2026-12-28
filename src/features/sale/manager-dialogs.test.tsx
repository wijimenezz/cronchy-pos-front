import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors/api-error";
import { CancelOrderDialog } from "./account-dialogs";
import { couponError, DiscountDialog } from "./discount-dialogs";

afterEach(cleanup);

const base = { open: true, displayNumber: "#014", pending: false, error: null, onClose: vi.fn() };

describe("cancelar con algo enviado", () => {
  it("avisa lo cobrado, pregunta si cocina lo preparó y manda notPrepared", () => {
    const onConfirm = vi.fn();
    render(<CancelOrderDialog {...base} needsCode paid={12000} canReturn onConfirm={onConfirm} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/12\.000 cobrados: quedarán en devoluciones pendientes/);
    expect(screen.getByText(/lo autoriza el encargado/i)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Pedido duplicado" }));
    const confirm = screen.getByRole("button", { name: "Cancelar cuenta" });
    expect(confirm).toBeDisabled(); // falta la pregunta de preparado
    fireEvent.click(screen.getByRole("radio", { name: /no se preparó/i }));
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith({ reason: "Pedido duplicado", notPrepared: true });
  });

  it("en Rappi pregunta si ya salió y no muestra el aviso de devolución", () => {
    const onConfirm = vi.fn();
    render(<CancelOrderDialog {...base} needsCode isRappi paid={0} onConfirm={onConfirm} />);
    expect(screen.queryByRole("radiogroup", { name: /cocina ya lo preparó/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pedido duplicado" }));
    fireEvent.click(screen.getByRole("radio", { name: /sí, ya salió/i }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar cuenta" }));
    expect(onConfirm).toHaveBeenCalledWith({ reason: "Pedido duplicado", leftStore: true });
  });
});

describe("descuento manual", () => {
  it("10 % con motivo rápido; «Otro» pide escribirlo", () => {
    const onConfirm = vi.fn();
    render(<DiscountDialog open total={30000} pending={false} error={null} onClose={vi.fn()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("radio", { name: "10 %" }));
    fireEvent.click(screen.getByRole("button", { name: "Otro" }));
    const apply = screen.getByRole("button", { name: /aplicar descuento/i });
    expect(apply).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Otro motivo"), { target: { value: "Amigo del dueño" } });
    fireEvent.click(apply);
    expect(onConfirm).toHaveBeenCalledWith({ kind: "percent", percent: 10 }, "Amigo del dueño");
  });

  it("el monto fijo no puede pasar el total", () => {
    render(<DiscountDialog open total={3000} pending={false} error={null} onClose={vi.fn()} onConfirm={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: "Monto fijo" }));
    for (const k of ["5", "000"]) fireEvent.click(screen.getByRole("button", { name: k }));
    expect(screen.getByText("No puede pasar el total.")).toBeVisible();
  });
});

describe("cupón rechazado", () => {
  it("explica el motivo que trae el problem", () => {
    const e = new ApiError({ status: 422, code: "COUPON_INVALID", reason: "below_minimum" });
    expect(couponError(e)).toBe("La cuenta no llega al mínimo de compra del cupón.");
    expect(couponError(new ApiError({ status: 422, code: "COUPON_INVALID" }))).toBe("Ese cupón no sirve.");
  });
});
