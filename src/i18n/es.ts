/**
 * Textos del POS. Todo lo que lee el cajero vive aquí, para poder cambiar el vocabulario
 * ("comanda", "cuenta") sin buscar en los componentes.
 */
export const t = {
  app: {
    lock: "Bloquear",
    switchUser: "Cambiar usuario",
    offline: "Sin conexión",
    online: "En línea",
  },
  pair: {
    title: "Vincular esta tablet",
    subtitle: "Escribe el código de vinculación que te dio el administrador. Se usa una sola vez.",
    code: "Código de vinculación",
    submit: "Vincular",
  },
  login: {
    who: "¿Quién atiende?",
    pin: "Escribe tu PIN",
    enter: "Entrar",
    back: "Cambiar persona",
  },
  shift: {
    closedTitle: "No hay turno abierto",
    closedBody: "Abre el turno para empezar a vender. La base de caja la define la sede.",
    base: "Base de caja",
    open: "Abrir turno",
    openSince: (hora: string) => `Turno desde ${hora}`,
  },
  sale: {
    search: "Buscar producto",
    newOrder: "Nueva cuenta",
    openOrders: "Cuentas abiertas",
    emptyOrder: "Toca un producto para empezar una cuenta.",
    send: "Enviar a cocina",
    charge: "Cobrar",
    preBill: "Precuenta",
    subtotal: "Subtotal",
    discounts: "Descuentos",
    total: "Total",
    paid: "Pagado",
    balance: "Por cobrar",
    inKitchen: "En cocina",
    pending: "Sin enviar",
    voided: "Anulado",
    missing: (que: string) => `Falta: ${que}`,
    onlyWithOther: "Solo con otra compra",
    soldOut: "Agotado",
    takeaway: "Para llevar",
    notes: "Notas para cocina",
  },
  options: {
    required: "Obligatorio",
    optional: "Opcional",
    choose: (n: number) => (n === 1 ? "Elige 1" : `Elige ${n}`),
    upTo: (n: number) => `Hasta ${n}`,
    add: "Agregar",
    addIncomplete: "Agregar y completar después",
    save: "Guardar cambios",
  },
  kitchen: {
    sent: (n: string) => `Comanda #${n} enviada`,
    print: "Imprimir comanda",
    printVoid: "Imprimir anulación",
    later: "Ahora no",
  },
  pay: {
    title: "Cobrar",
    method: "Método de pago",
    amount: "Monto a cobrar",
    received: "Recibido",
    exact: "Exacto",
    confirm: (monto: string) => `Cobrar ${monto}`,
    change: "Cambio",
    done: "Pago registrado",
    printReceipt: "Imprimir recibo",
    finish: "Cerrar cuenta",
    remaining: "Queda por cobrar",
  },
  manager: {
    title: "Autorización del encargado",
    who: "Encargado",
    code: "Código de la app autenticadora",
    nfc: "o acerca su tarjeta",
    authorize: "Autorizar",
  },
  void: {
    title: "Anular producto enviado",
    reason: "Motivo",
    reasons: ["El cliente cambió de opinión", "Error al tomar el pedido", "Producto dañado", "Demora en cocina"],
    quantity: "Cantidad a anular",
    confirm: "Anular",
  },
} as const;

/** Estados del backend (inglés snake_case) → lo que ve el cajero. */
export const ORDER_STATUS: Record<string, string> = {
  pending_acceptance: "Por aceptar",
  open: "Abierta",
  closed: "Cerrada",
  cancelled: "Cancelada",
  rejected: "Rechazada",
};
