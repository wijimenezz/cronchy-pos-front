/**
 * Deja la API local lista para probar el front: personal con PIN y tablets por vincular.
 *
 *   pnpm dev:setup                 # crea lo que falte y muestra los códigos de vinculación
 *   pnpm dev:setup --nuevos-codigos   # además, códigos nuevos para las tablets ya vinculadas
 *   pnpm dev:reset-authy              # borra el Authy de «Encargado Prueba» para volver a vincularlo
 *   node --env-file-if-exists=.env.local scripts/dev-setup.mts --reset-authy "Otro Nombre"
 *   (con pnpm en Windows un nombre con espacios se parte; por eso el atajo usa el de prueba)
 *
 * Se corre después de cada `npm run db:reset` del backend (los seeds no traen credenciales).
 * Es repetible: reutiliza lo que ya existe por nombre, sin duplicar.
 *
 * Lee de `.env.local` (no se sube a git):
 *   DEV_ADMIN_EMAIL, DEV_ADMIN_PASSWORD   el admin creado con `npm run admin:create`
 *   DEV_ADMIN_NEW_PASSWORD                solo la primera vez: la contraseña temporal se cambia por esta
 *   DEV_STORE_SLUG                        opcional; por defecto, la primera sede activa
 *   NEXT_PUBLIC_API_URL                   por defecto http://localhost:3000
 */
import createClient from "openapi-fetch";
import type { paths } from "../src/lib/api/schema";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";
const NEW_CODES = process.argv.includes("--nuevos-codigos");
const RESET_AUTHY = (() => {
  const i = process.argv.indexOf("--reset-authy");
  return i >= 0 ? (process.argv[i + 1] ?? "Encargado Prueba") : null;
})();

type Role = "cashier" | "manager";
const STAFF: { name: string; role: Role; pin: string }[] = [
  { name: "Cajero Prueba", role: "cashier", pin: "4826" },
  { name: "Encargado Prueba", role: "manager", pin: "7391" },
];

type DeviceSpec =
  | { kind: "pos"; name: string; numberPrefix: string; profile: "principal" | "mesero" }
  | { kind: "kds"; name: string };
const DEVICES: DeviceSpec[] = [
  { kind: "pos", name: "Caja principal", numberPrefix: "T1", profile: "principal" },
  { kind: "pos", name: "Teléfono mesero", numberPrefix: "T2", profile: "mesero" },
  { kind: "kds", name: "Cocina" },
];

/** Domicilio por WhatsApp (BR-DELIVERY-017): la tarifa dicha al cliente se cobra con este producto. */
const DELIVERY = {
  category: "Domicilios",
  product: "Domicilio",
  group: "Tarifa",
  fees: [5000, 6000, 7000, 8000],
};

/**
 * Frappes individuales (pedido 2026-12-25): cada sabor es un producto, y todos abren el modal
 * con «Nivel de dulce», «Leche» y el acompañante de helado. El «Frappe» con sabores se archiva.
 */
const FRAPPES = {
  template: "Frappe",
  flavorGroup: "Sabor del frappe",
  create: ["Frappe de Café", "Frappe de Fresa", "Frappe de Mocca"],
  alsoConfigure: ["Frappe de Maracumango", "Frappe de Sandia Limon"],
};

function fail(msg: string): never {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

function need(name: string): string {
  const v = process.env[name];
  if (!v) fail(`Falta ${name} en .env.local (ver scripts/dev-setup.mts).`);
  return v;
}

/** Corta con el `code` y el `detail` del problem+json si la API respondió con error. */
function ok<T>(res: { data?: T; error?: unknown; response: Response }, what: string): T {
  if (res.error !== undefined || !res.response.ok) {
    const e = (res.error ?? {}) as { code?: string; detail?: string };
    fail(`${what}: ${res.response.status} ${e.code ?? ""} ${e.detail ?? ""}`.trim());
  }
  return res.data as T;
}

let token = "";
const api = createClient<paths>({
  baseUrl: API_URL,
  fetch: (req) => {
    if (token) req.headers.set("Authorization", `Bearer ${token}`);
    return fetch(req);
  },
});

async function login(email: string, password: string) {
  const res = await api.POST("/api/v1/auth/login", { body: { email, password } });
  const data = ok(res, "Entrar como admin");
  token = data.accessToken;
  return data.user;
}

async function main() {
  try {
    await fetch(`${API_URL}/api/docs`);
  } catch {
    fail(`La API no responde en ${API_URL}. En Backend-cronchy: npm run db:up y npm run dev.`);
  }

  // 1) Admin (la primera vez cambia la contraseña temporal)
  const email = need("DEV_ADMIN_EMAIL");
  let password = need("DEV_ADMIN_PASSWORD");
  const user = await login(email, password);
  if (user.mustChangePassword) {
    const next = need("DEV_ADMIN_NEW_PASSWORD");
    ok(
      await api.POST("/api/v1/auth/me/password", {
        body: { currentPassword: password, newPassword: next },
      }),
      "Cambiar la contraseña temporal",
    );
    password = next;
    await login(email, password);
    console.log("• Contraseña temporal cambiada. Pon DEV_ADMIN_PASSWORD = DEV_ADMIN_NEW_PASSWORD en .env.local.");
  }

  // 1b) Solo resetear el Authy de una persona (el admin lo hace cuando cambió de celular).
  if (RESET_AUTHY !== null) {
    if (!RESET_AUTHY) fail('Falta el nombre: pnpm dev:setup --reset-authy "Encargado Prueba"');
    const all = ok(await api.GET("/api/v1/users", { params: { query: { limit: 100 } } }), "Listar personal").data;
    const person = all.find((u) => u.name === RESET_AUTHY);
    if (!person) fail(`No existe «${RESET_AUTHY}».`);
    ok(await api.DELETE("/api/v1/users/{id}/totp", { params: { path: { id: person.id } } }), "Resetear Authy");
    console.log(`\nAuthy de «${RESET_AUTHY}» reseteado: puede volver a vincularlo desde el POS.\n`);
    return;
  }

  // 2) Sede
  const stores = ok(await api.GET("/api/v1/stores"), "Listar sedes").data;
  const slug = process.env.DEV_STORE_SLUG;
  const store = slug ? stores.find((s) => s.slug === slug) : stores.find((s) => s.isActive);
  if (!store) fail(slug ? `No existe la sede «${slug}».` : "No hay sedes activas (¿corriste db:reset?).");
  console.log(`\nSede: ${store.name} (${store.slug})`);

  // 3) Personal: crear o reutilizar por nombre, rol en la sede y PIN
  type UserPage = paths["/api/v1/users"]["get"]["responses"][200]["content"]["application/json"];
  const users: UserPage["data"] = [];
  let cursor: string | null = null;
  do {
    const page: UserPage = ok(
      await api.GET("/api/v1/users", { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } }),
      "Listar personal",
    );
    users.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);

  console.log("\nPersonal:");
  for (const s of STAFF) {
    let id = users.find((u) => u.name === s.name)?.id;
    if (!id) {
      id = ok(await api.POST("/api/v1/users", { body: { name: s.name, isAdmin: false } }), `Crear ${s.name}`).user.id;
    }
    ok(
      await api.PUT("/api/v1/users/{id}/store-roles/{storeId}", {
        params: { path: { id, storeId: store.id } },
        body: { role: s.role },
      }),
      `Rol de ${s.name}`,
    );
    ok(await api.POST("/api/v1/users/{id}/pin", { params: { path: { id } }, body: { pin: s.pin } }), `PIN de ${s.name}`);
    console.log(`  ${s.name.padEnd(18)} ${s.role.padEnd(8)} PIN ${s.pin}`);
  }

  // 4) Producto «Domicilio»: categoría, grupo «Tarifa» (variant: se elige exactamente una) y
  //    precio $0 solo en mostrador, en todas las sedes. Repetible: reutiliza por nombre.
  await ensureDeliveryProduct(stores.map((s) => s.id));

  // 4b) Categoría de GASTO «Domicilios»: con ella se le paga la tarifa al domiciliario (BR-DELIVERY-017).
  const expenseCats = ok(await api.GET("/api/v1/expense-categories"), "Listar categorías de gasto").data;
  if (!expenseCats.some((c) => c.name === "Domicilios")) {
    ok(await api.POST("/api/v1/expense-categories", { body: { name: "Domicilios" } }), "Crear categoría de gasto Domicilios");
    console.log("Categoría de gasto «Domicilios» creada.");
  }

  // 5) Frappes individuales, con la ficha del «Frappe» menos el sabor.
  await ensureFrappes();

  // 5b) Cupones de prueba (Fase 4). En producción se crean en el admin.
  await ensureCoupons();

  // 5c) Solo desarrollo: el domiciliario de prueba con TU número (DEV_TEST_PHONE en .env.local), para ver
  //     en WhatsApp el mensaje que le llega. En producción los domiciliarios se manejan desde el admin.
  await ensureTestCourierPhone();

  // 6) Tablets: crear o reutilizar por nombre; código de vinculación si hace falta
  const devices = ok(
    await api.GET("/api/v1/stores/{storeId}/devices", { params: { path: { storeId: store.id } } }),
    "Listar tablets",
  ).data;

  console.log("\nTablets:");
  for (const d of DEVICES) {
    const label = d.kind === "pos" ? `${d.numberPrefix} · perfil ${d.profile}` : `${d.name} (cocina)`;
    // El POS se reconoce por su prefijo (único en la sede, aunque tenga otro nombre); la cocina, por nombre.
    const existing = devices.find(
      (x) =>
        x.kind === d.kind &&
        x.status !== "revoked" &&
        (d.kind === "pos" ? x.numberPrefix === d.numberPrefix : x.name === d.name),
    );
    if (!existing && d.kind === "pos" && devices.some((x) => x.numberPrefix === d.numberPrefix)) {
      fail(`El prefijo ${d.numberPrefix} es de una tablet revocada. Cambia el prefijo en DEVICES (scripts/dev-setup.mts).`);
    }
    let code: string | null = null;
    if (!existing) {
      const body =
        d.kind === "pos"
          ? { kind: "pos" as const, name: d.name, numberPrefix: d.numberPrefix }
          : { kind: "kds" as const, name: d.name };
      code = ok(
        await api.POST("/api/v1/stores/{storeId}/devices", { params: { path: { storeId: store.id } }, body }),
        `Crear ${d.name}`,
      ).pairingCode;
    } else if (existing.status !== "paired" || NEW_CODES) {
      code = ok(
        await api.POST("/api/v1/devices/{id}/pairing-code", { params: { path: { id: existing.id } } }),
        `Código de ${d.name}`,
      ).pairingCode;
    }
    const name = existing?.name ?? d.name;
    console.log(`  ${label.padEnd(26)} ${name.padEnd(18)} ${code ? `código ${code} (vence en 10 min)` : "ya vinculada"}`);
  }

  console.log(`\nListo. Abre http://localhost:3001/vincular y usa el código de cada aparato.\n`);
}

async function ensureDeliveryProduct(storeIds: string[]) {
  const categories = ok(await api.GET("/api/v1/categories"), "Listar categorías").data;
  const categoryId =
    categories.find((c) => c.name === DELIVERY.category)?.id ??
    ok(await api.POST("/api/v1/categories", { body: { name: DELIVERY.category } }), "Crear categoría").id;

  const groups = ok(await api.GET("/api/v1/modifier-groups"), "Listar grupos").data;
  let group = groups.find((g) => g.name === DELIVERY.group);
  if (!group) {
    group = ok(
      await api.POST("/api/v1/modifier-groups", { body: { name: DELIVERY.group, type: "selection" } }),
      "Crear grupo Tarifa",
    );
  }
  const existing = new Set((group.options ?? []).map((o) => o.name));
  for (const fee of DELIVERY.fees) {
    const name = `${fee.toLocaleString("es-CO")}`;
    if (existing.has(name)) continue;
    ok(
      await api.POST("/api/v1/modifier-groups/{id}/options", {
        params: { path: { id: group.id } },
        body: { name, priceDelta: fee },
      }),
      `Crear tarifa ${name}`,
    );
  }

  const products = ok(await api.GET("/api/v1/products", { params: { query: { categoryId } } }), "Listar productos").data;
  let productId = products.find((p) => p.name === DELIVERY.product)?.id;
  if (!productId) {
    productId = ok(
      await api.POST("/api/v1/products", { body: { categoryId, name: DELIVERY.product } }),
      "Crear producto Domicilio",
    ).id;
  }
  ok(
    await api.PUT("/api/v1/products/{id}/modifiers", {
      params: { path: { id: productId } },
      body: { sections: [{ kind: "variant", groupId: group.id, label: null }] },
    }),
    "Ficha de Domicilio",
  );
  ok(
    await api.PUT("/api/v1/products/{id}/prices", {
      params: { path: { id: productId } },
      body: { prices: storeIds.map((storeId) => ({ storeId, channel: "counter" as const, price: 0, isEnabled: true })) },
    }),
    "Precio de Domicilio",
  );
  console.log(`\nProducto «${DELIVERY.product}» listo (tarifas ${DELIVERY.fees.map((f) => f / 1000 + " mil").join(", ")}).`);
}

type Section = NonNullable<paths["/api/v1/products/{id}/modifiers"]["put"]["requestBody"]>["content"]["application/json"]["sections"][number];

/**
 * Cupones de prueba, repetibles (se reconocen por el código):
 * PRUEBA10 (10 %), PRUEBA5000 ($5.000 con mínimo $20.000) y CHURROGRATIS (un acompañante gratis).
 */
async function ensureCoupons() {
  const existing = ok(await api.GET("/api/v1/coupons"), "Listar cupones").data;
  const has = (code: string) => existing.some((c) => c.code.toLowerCase() === code.toLowerCase());
  const products = ok(await api.GET("/api/v1/products"), "Listar productos").data.filter((p) => !p.archivedAt);
  const side =
    products.find((p) => !p.soldAlone && /churro/i.test(p.name)) ?? products.find((p) => !p.soldAlone);
  const coupons = [
    { code: "PRUEBA10", discountType: "percent" as const, percentBps: 1000, productScope: "all" as const },
    { code: "PRUEBA5000", discountType: "fixed" as const, fixedAmount: 5000, minSubtotal: 20000 },
    ...(side ? [{ code: "CHURROGRATIS", discountType: "free_product" as const, freeProductId: side.id, freeQuantity: 1 }] : []),
  ];
  for (const c of coupons) {
    if (has(c.code)) continue;
    ok(await api.POST("/api/v1/coupons", { body: c as never }), `Crear cupón ${c.code}`);
    console.log(`Cupón ${c.code} creado.`);
  }
  if (!side) console.log("Sin acompañantes en la carta: no se creó CHURROGRATIS.");
}

async function ensureTestCourierPhone() {
  const phone = process.env.DEV_TEST_PHONE?.trim();
  if (!phone) return;
  const contacts = ok(await api.GET("/api/v1/delivery-contacts"), "Listar domiciliarios").data;
  const test = contacts.find((c) => c.name === "Domicilios de prueba");
  if (!test) return console.log("No existe el domiciliario «Domicilios de prueba»: no se cambió ningún teléfono.");
  if (test.phone.replace(/\D/g, "").endsWith(phone.replace(/\D/g, ""))) return;
  ok(await api.PATCH("/api/v1/delivery-contacts/{id}", { params: { path: { id: test.id } }, body: { phone } }), "Teléfono del domiciliario de prueba");
  console.log("Domiciliario «Domicilios de prueba» con tu número (DEV_TEST_PHONE).");
}

async function productDetail(id: string) {
  return ok(await api.GET("/api/v1/products/{id}", { params: { path: { id } } }), "Detalle de producto");
}

async function ensureFrappes() {
  const active = ok(await api.GET("/api/v1/products"), "Listar productos").data;
  // La plantilla: el «Frappe» con sabores mientras exista; si ya se archivó, el primero creado.
  const template =
    active.find((p) => p.name === FRAPPES.template) ?? active.find((p) => p.name === FRAPPES.create[0]);
  if (!template) {
    console.log("\nFrappes: no encontré el «Frappe» ni los individuales; nada que hacer.");
    return;
  }
  const detail = await productDetail(template.id);
  const prices = detail.prices.map(({ storeId, channel, price, isEnabled }) => ({ storeId, channel, price, isEnabled }));
  // La ficha común: todo menos el grupo de sabor, en el formato de PUT /modifiers.
  const sections = detail.modifiers.sections
    .filter((s) => s.groupName !== FRAPPES.flavorGroup)
    .map((s): Section => {
      if (s.kind === "included") return { kind: "included", groupId: s.groupId, quantity: s.quantity ?? 1, label: s.label };
      if (s.kind === "variant") return { kind: "variant", groupId: s.groupId, label: s.label };
      if (s.kind === "extra") return { kind: "extra", groupId: s.groupId, upTo: s.upTo ?? 1, price: s.price ?? null, label: s.label };
      return { kind: "upsell", groupId: s.groupId, upTo: s.upTo ?? 1, label: s.label };
    });

  for (const name of [...FRAPPES.create, ...FRAPPES.alsoConfigure]) {
    let id = active.find((p) => p.name === name)?.id;
    if (!id) {
      if (!FRAPPES.create.includes(name)) continue; // los de fruta deben existir ya
      id = ok(
        await api.POST("/api/v1/products", { body: { categoryId: template.categoryId, name } }),
        `Crear ${name}`,
      ).id;
      ok(await api.PUT("/api/v1/products/{id}/prices", { params: { path: { id } }, body: { prices } }), `Precios de ${name}`);
    }
    ok(
      await api.PUT("/api/v1/products/{id}/modifiers", { params: { path: { id } }, body: { sections } }),
      `Ficha de ${name}`,
    );
  }

  if (template.name === FRAPPES.template) {
    ok(await api.POST("/api/v1/products/{id}/archive", { params: { path: { id: template.id } } }), "Archivar «Frappe»");
  }
  console.log(`\nFrappes listos: ${[...FRAPPES.create, ...FRAPPES.alsoConfigure].join(", ")}.`);
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
