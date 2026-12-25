/**
 * Deja la API local lista para probar el front: personal con PIN y tablets por vincular.
 *
 *   pnpm dev:setup                 # crea lo que falte y muestra los códigos de vinculación
 *   pnpm dev:setup --nuevos-codigos   # además, códigos nuevos para las tablets ya vinculadas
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

  // 4) Tablets: crear o reutilizar por nombre; código de vinculación si hace falta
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

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
