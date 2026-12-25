// Corrige un detalle del contrato exportado por el backend antes de generar los tipos.
//
// El backend describe un objeto que puede ser null así:
//   { allOf: [ { $ref: X }, { type: ["object", "null"], description } ] }
// openapi-typescript lo traduce a `X & (Record<string, never> | null)`, que no sirve.
// Aquí se reescribe a `{ anyOf: [ { $ref: X }, { type: "null" } ], description }` → `X | null`.
//
// Lo ideal es corregirlo en el backend; mientras tanto, este paso es inofensivo si ya viene bien.
import { readFileSync, writeFileSync } from "node:fs";

const file = process.argv[2] ?? "src/lib/api/openapi.json";
const spec = JSON.parse(readFileSync(file, "utf8"));
let fixed = 0;

function isNullableObjectMarker(s) {
  return (
    s &&
    !s.$ref &&
    Array.isArray(s.type) &&
    s.type.length === 2 &&
    s.type.includes("object") &&
    s.type.includes("null") &&
    !s.properties
  );
}

function walk(node) {
  if (Array.isArray(node)) return node.map(walk);
  if (!node || typeof node !== "object") return node;
  for (const k of Object.keys(node)) node[k] = walk(node[k]);
  const all = node.allOf;
  if (Array.isArray(all) && all.length === 2) {
    const ref = all.find((s) => s.$ref);
    const marker = all.find(isNullableObjectMarker);
    if (ref && marker) {
      const rest = { ...node };
      delete rest.allOf;
      fixed++;
      return {
        ...rest,
        ...(marker.description ? { description: marker.description } : {}),
        anyOf: [ref, { type: "null" }],
      };
    }
  }
  return node;
}

writeFileSync(file, JSON.stringify(walk(spec), null, 2) + "\n");
console.log(`fix-openapi: ${fixed} campo(s) nullable corregido(s) en ${file}`);
