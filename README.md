# Cronchy POS (front)

POS de mostrador en Next.js para la API de `Backend-cronchy`. Funciona en una tablet horizontal y en el PC.

## Correr la maqueta (sin backend)

```bash
pnpm install
cp .env.example .env.local   # NEXT_PUBLIC_API_MOCKING=enabled
pnpm dev                     # http://localhost:3001
```

En este modo la API la responde MSW (`src/mocks/`) y no hace falta el backend. Datos de prueba:

| Paso | Qué escribir |
|---|---|
| Código de vinculación | cualquiera de 8 caracteres (`K7QM-3XPA`) |
| PIN de cualquier persona | `2580` |
| Código del encargado (Andrés Ruiz) | `123456` |

## Contra el backend real

1. En el backend: `npm run db:up`, `npm run db:reset`, `CORS_ORIGINS=http://localhost:3001` en `.env` y `npm run dev`.
2. Aquí: `NEXT_PUBLIC_API_MOCKING=disabled` en `.env.local`.
3. Prepara la tablet y el cajero con `docs/frontend-guide.md` §1.

Cuando cambie la API, regenera el contrato:

```bash
# desde Backend-cronchy
npm run openapi:export -- C:/dev/Fronted-cronchy/src/lib/api/openapi.json
# desde aquí
pnpm api:types
```

## Impresión

`NEXT_PUBLIC_PRINTER` elige cómo se imprime:

- `preview` muestra el ticket en pantalla. Sirve para revisar sin impresora.
- `link` imprime con `cronchyprinter://raw?v=1&d=…`, el mismo contrato de cronchy-pedidos. Lo atienden el APK `com.pos.bluetoothprinter` en Android y el script de Windows.

## Cambiar el aspecto (otro negocio)

Edita solo `src/brand/brand.config.ts`: nombre, colores, radio, tipografía y densidad. Ningún componente tiene colores escritos a mano. Los textos están en `src/i18n/es.ts`.

## Scripts

`pnpm dev` · `pnpm test` · `pnpm typecheck` · `pnpm lint` · `pnpm api:types`

## Reglas de la casa

- El POS no calcula precios, impuestos ni cambio: muestra lo que manda el servidor.
- Los errores se deciden por `code` (problem+json), nunca por el texto.
- Toda mutación pasa por `src/lib/mutations/command.ts`: UUIDv7 propios y la misma `Idempotency-Key` al reintentar (ADR-019, listo para el offline).
- Se imprime con un toque del usuario: Chrome bloquea en silencio un protocolo externo sin gesto.
