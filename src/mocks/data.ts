/**
 * Datos de la maqueta. Forma exacta del OpenAPI del backend; contenido tomado de los seeds
 * (`database/seeds/020_catalog.sql`): nombres y precios de mostrador reales de Cronchy.
 *
 * Credenciales de la maqueta:
 *  - Código de vinculación: cualquiera de 8 caracteres (p. ej. K7QM-3XPA).
 *  - PIN de cualquier persona: 2580.
 *  - Código TOTP del encargado: 123456.
 */
import type { Menu, MenuProduct, MenuSection, PaymentMethod, Store } from "@/lib/api/types";

export const STORE_ID = "019a0000-0000-7000-8000-000000000001";
export const DEVICE_ID = "019a0000-0000-7000-8000-0000000000d1";

export const MOCK_PIN = "2580";
export const MOCK_TOTP = "123456";

export const store: Store = {
  id: STORE_ID,
  slug: "cronchy",
  name: "Cronchy Centro",
  phone: "300 000 0000",
  address: "Cra. 10 # 20-30",
  city: "Bogotá",
  location: { lat: 4.6, lng: -74.08 },
  timezone: "America/Bogota",
  acceptsOnlineOrders: true,
  closedMessage: null,
  estimatedMinutes: { min: 30, max: 45 },
  scheduledTicketPrint: "on_fire",
  scheduledPrepMinutes: 20,
  defaultCashFloat: 150000,
  socialLinks: {},
  telegramChatId: null,
  isActive: true,
  createdAt: "2026-10-01T12:00:00.000Z",
} as Store;

export const staff = [
  { id: "019a0000-0000-7000-8000-0000000000a1", name: "Laura Gómez", role: "cashier" },
  { id: "019a0000-0000-7000-8000-0000000000a2", name: "Andrés Ruiz", role: "manager" },
  { id: "019a0000-0000-7000-8000-0000000000a3", name: "Camila Torres", role: "cashier" },
  { id: "019a0000-0000-7000-8000-0000000000a4", name: "Mateo Díaz", role: "cashier" },
] as const;

// Como en la API local: cada método dice en qué canales sirve (Nequi solo en mesa, Rappi solo en rappi).
export const paymentMethods: PaymentMethod[] = [
  { code: "cash", label: "Efectivo", kind: "cash", requiresProof: false, channels: ["counter", "table", "delivery", "pickup"] },
  { code: "nequi", label: "Nequi / Bre-B", kind: "transfer", requiresProof: false, channels: ["table", "delivery", "pickup"] },
  { code: "bold", label: "Transferencia (Bold)", kind: "transfer", requiresProof: false, channels: ["counter", "table"] },
  { code: "rappi", label: "Rappi por cobrar", kind: "aggregator", requiresProof: false, channels: ["rappi"] },
].map((m, i) => ({
  id: `019a0000-0000-7000-8000-0000000000b${i + 1}`,
  storeId: STORE_ID,
  isEnabled: true,
  paymentKey: null,
  accountHolder: null,
  accountNumber: null,
  qrImageUrl: null,
  sort: i,
  createdAt: "2026-10-01T12:00:00.000Z",
  ...m,
})) as PaymentMethod[];

// ---------------- Carta ----------------
let seq = 0;
const id = (p: string) => `019a0000-0000-7000-8${p}-${String(++seq).padStart(12, "0")}`;

type Opt = { name: string; price?: number; isAvailable?: boolean };

function section(
  kind: MenuSection["kind"],
  title: string,
  opts: Opt[],
  { min = 0, max = 1, qty = false, help = null as string | null } = {},
): MenuSection {
  return {
    kind,
    groupId: id("1"),
    title,
    helpText: help,
    minSelect: min,
    maxSelect: max,
    allowsQuantity: qty,
    maxPerOption: null,
    options: opts.map((o) => ({
      id: id("2"),
      name: o.name,
      price: o.price ?? 0,
      isAvailable: o.isAvailable ?? true,
      isRecommended: false,
    })),
  } as MenuSection;
}

const SALSAS: Opt[] = ["Chocolate", "Arequipe", "Leche condensada", "Nutella", "Frutos rojos"].map((name) => ({ name }));
const TOPPINGS: Opt[] = ["Oreo", "M&M", "Maní", "Choco Chips", "Fresas", "Crumble Cookies"].map((name) => ({ name }));
const SABORES: Opt[] = ["Vainilla", "Fresa", "Arequipe", { name: "Pistacho", isAvailable: false } as Opt].map((o) =>
  typeof o === "string" ? { name: o } : o,
);

function product(
  name: string,
  price: number,
  sections: MenuSection[] = [],
  extra: Partial<MenuProduct> = {},
): MenuProduct {
  return {
    id: id("3"),
    slug: name.toLowerCase().replace(/\s+/g, "-"),
    name,
    image: null,
    price,
    priceFrom: price,
    hasRange: false,
    isRecommended: false,
    isAvailable: true,
    isCombo: false,
    description: null,
    images: [],
    components: [],
    sections,
    subcategoryId: null,
    isVisible: true,
    soldAlone: true,
    ...extra,
  } as unknown as MenuProduct;
}

const azucar = () =>
  section("included", "Azúcar y canela", [{ name: "Sin azúcar" }, { name: "Sin canela" }], {
    min: 0,
    max: 2,
    help: "Solo si el cliente quiere quitar algo",
  });

const toppingsExtra = () =>
  section("extra", "Topping adicional", TOPPINGS.map((t) => ({ ...t, price: 2000 })), { min: 0, max: 3 });

export const menu: Menu = {
  categories: [
    {
      id: id("4"),
      name: "Churros",
      subtitle: "Crujientes por fuera, suaves por dentro",
      subcategories: [],
      products: [
        product("Cronchy Churros", 11000, [
          section("included", "Salsa", SALSAS, { min: 1, max: 1 }),
          azucar(),
        ], { description: "5 churros con una salsa" }),
        product("Cronchy Amigos", 18000, [
          section("included", "Salsas", SALSAS, { min: 2, max: 2, qty: true }),
          azucar(),
        ], { description: "10 churros con dos salsas" }),
        product("Cronchy Familiar", 35000, [
          section("included", "Salsas", SALSAS, { min: 4, max: 4, qty: true }),
          azucar(),
        ], { description: "20 churros con cuatro salsas" }),
      ],
    },
    {
      id: id("4"),
      name: "Churros con Helado",
      subtitle: "Helado artesanal y churros recién hechos",
      subcategories: [],
      products: [
        product("Cronchy Clásico", 14000, [
          section("included", "Sabor de helado", SABORES, { min: 1, max: 1 }),
          section("included", "Topping", TOPPINGS, { min: 1, max: 1 }),
          section("included", "Salsa", SALSAS, { min: 1, max: 1 }),
          toppingsExtra(),
        ]),
        product("Cronchy Frutilla", 16000, [
          section("included", "Sabor de helado", SABORES, { min: 1, max: 1 }),
          section("included", "Topping", TOPPINGS, { min: 1, max: 1 }),
          section("included", "Salsa", SALSAS, { min: 1, max: 1 }),
          toppingsExtra(),
        ]),
        product("Cronchy Mega", 17000, [
          section("variant", "Tamaño helado", [{ name: "Normal" }, { name: "Doble", price: 4000 }], { min: 1, max: 1 }),
          section("included", "Sabor de helado", SABORES, { min: 1, max: 1 }),
          section("included", "Salsa", SALSAS, { min: 1, max: 1 }),
          toppingsExtra(),
        ]),
      ],
    },
    {
      id: id("4"),
      name: "Bebidas",
      subtitle: null,
      subcategories: [],
      products: [
        product("Tinto", 4000),
        product("Americano", 4000),
        product("Espresso", 4000),
        product("Capuccino", 5000, [
          section("variant", "Leche", [{ name: "Entera" }, { name: "Deslactosada" }, { name: "Almendras", price: 1500 }], { min: 1, max: 1 }),
        ]),
        product("Frappé de café", 9000, [], { isAvailable: false }),
        product("Agua", 3000, [section("variant", "Tipo", [{ name: "Con gas" }, { name: "Sin gas" }], { min: 1, max: 1 })]),
      ],
    },
    {
      id: id("4"),
      name: "Adicionales",
      subtitle: null,
      subcategories: [],
      products: [
        product("Churro Adicional", 2000),
        product("Mini Churros x6", 3000, [], { soldAlone: false }),
        product("Churro Loop", 3000, [], { soldAlone: false }),
        product("Porción de Helado", 4000, [section("included", "Sabor", SABORES, { min: 1, max: 1 })], {
          soldAlone: false,
        }),
      ],
    },
  ],
} as Menu;

export function findProduct(productId: string) {
  for (const c of menu.categories) {
    const p = c.products.find((x) => x.id === productId);
    if (p) return { product: p, category: c };
  }
  return null;
}

// ---------------- Mesas (3.6a) ----------------
export type MockTable = { id: string; name: string; area: string | null; sort: number };
const tableId = (n: number) => `019a0000-0000-7000-8000-0000000007${String(n).padStart(2, "0")}`;
export const tables: MockTable[] = [
  ...[1, 2, 3, 4].map((n) => ({ id: tableId(n), name: `Mesa ${n}`, area: "Interior", sort: n })),
  ...[5, 6].map((n) => ({ id: tableId(n), name: `Mesa ${n}`, area: "Terraza", sort: n })),
  { id: tableId(9), name: "Barra", area: null, sort: 9 },
];
export const findTable = (id: string | null | undefined) => tables.find((t) => t.id === id) ?? null;
