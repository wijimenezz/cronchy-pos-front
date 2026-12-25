"use client";

import { Loader2, Smartphone, Tablet } from "lucide-react";
import { useState } from "react";
import { AuthShell } from "@/components/pos/auth-shell";
import { Button } from "@/components/ui/button";
import { saveDevice, usePairDevice } from "@/features/pos/api";
import { StageGate } from "@/features/pos/guard";
import { t } from "@/i18n/es";
import type { PairResult } from "@/lib/api/types";
import type { DeviceProfile } from "@/lib/auth/session-store";
import { mensajeDeError } from "@/lib/errors/api-error";

/** `k7qm3xpa` → `K7QM-3XPA` mientras se escribe. */
function formatCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

const PROFILES: { value: DeviceProfile; icon: typeof Tablet; title: string; hint: string }[] = [
  { value: "principal", icon: Tablet, title: t.pair.principal, hint: t.pair.principalHint },
  { value: "mesero", icon: Smartphone, title: t.pair.mesero, hint: t.pair.meseroHint },
];

/** Segundo paso, solo en un POS: qué puede hacer este aparato. Se guarda en él. */
function ProfileStep({ paired }: { paired: PairResult }) {
  return (
    <div className="w-full max-w-md space-y-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-semibold tracking-tight">{t.pair.profileTitle}</h2>
        <p className="text-muted-foreground">
          {paired.name}
          {paired.numberPrefix ? ` · ${paired.numberPrefix}` : ""}. {t.pair.profileSubtitle}
        </p>
      </div>
      <div className="grid gap-3">
        {PROFILES.map(({ value, icon: Icon, title, hint }) => (
          <button
            key={value}
            type="button"
            onClick={() => saveDevice(paired, value)}
            className="flex items-start gap-4 rounded-xl border border-border bg-card p-5 text-left transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Icon className="size-5" />
            </span>
            <span className="space-y-1">
              <span className="block text-lg font-medium">{title}</span>
              <span className="block text-sm text-muted-foreground">{hint}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function PairForm() {
  const [code, setCode] = useState("");
  const [paired, setPaired] = useState<PairResult | null>(null);
  const pair = usePairDevice();
  const ready = code.replace("-", "").length === 8;

  if (paired) return <ProfileStep paired={paired} />;

  return (
    <form
      className="w-full max-w-md space-y-8"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        pair.mutate(code, {
          // La cocina no tiene perfil: se guarda y va directo a /cocina.
          onSuccess: (r) => (r.kind === "kds" ? saveDevice(r, null) : setPaired(r)),
        });
      }}
    >
      <div className="space-y-2">
        <div className="mb-6 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
          <Tablet className="size-6" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">{t.pair.title}</h2>
        <p className="text-muted-foreground">{t.pair.subtitle}</p>
      </div>

      <label className="block space-y-2">
        <span className="text-sm font-medium">{t.pair.code}</span>
        <input
          autoFocus
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(formatCode(e.target.value))}
          placeholder="XXXX-XXXX"
          aria-invalid={pair.isError}
          className="h-16 w-full rounded-lg border border-input bg-card px-4 text-center font-mono text-3xl tracking-[0.3em] uppercase outline-none placeholder:text-muted-foreground/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 aria-invalid:border-destructive"
        />
        {pair.isError && <p className="text-sm text-destructive">{mensajeDeError(pair.error)}</p>}
      </label>

      <Button type="submit" disabled={!ready || pair.isPending} className="h-14 w-full text-base">
        {pair.isPending && <Loader2 className="animate-spin" />}
        {t.pair.submit}
      </Button>
    </form>
  );
}

export default function VincularPage() {
  return (
    <StageGate stage="pair">
      <AuthShell
        aside={
          <p className="max-w-xs text-sm text-muted-foreground">
            Esta tablet aún no está vinculada a una sede. Solo se hace una vez.
          </p>
        }
      >
        <PairForm />
      </AuthShell>
    </StageGate>
  );
}
