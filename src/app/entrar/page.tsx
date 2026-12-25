"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthShell } from "@/components/pos/auth-shell";
import { Numpad } from "@/components/pos/numpad";
import { Skeleton } from "@/components/ui/skeleton";
import { usePinLogin, useStaff } from "@/features/pos/api";
import { StageGate } from "@/features/pos/guard";
import { t } from "@/i18n/es";
import type { StaffMember } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";
import { cn } from "@/lib/utils";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

function StaffGrid({ onPick }: { onPick: (m: StaffMember) => void }) {
  const { data, isLoading, error } = useStaff();
  if (error) return <p className="text-destructive">{mensajeDeError(error)}</p>;
  return (
    <div className="w-full max-w-2xl space-y-6">
      <h2 className="text-2xl font-semibold tracking-tight">{t.login.who}</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {isLoading
          ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)
          : data?.map((m) => (
              <button
                key={m.id}
                onClick={() => onPick(m)}
                className="flex h-28 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-card shadow-xs transition-colors active:bg-muted"
              >
                <span className="flex size-11 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground">
                  {initials(m.name)}
                </span>
                <span className="font-medium">{m.name}</span>
              </button>
            ))}
      </div>
    </div>
  );
}

function PinForm({ member, onBack }: { member: StaffMember; onBack: () => void }) {
  const [pin, setPin] = useState("");
  const login = usePinLogin();

  const submit = (value: string) => {
    if (value.length >= 4) login.mutate({ userId: member.id, pin: value }, { onError: () => setPin("") });
  };

  // Teclado físico en PC: dígitos, Backspace y Enter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 6 ? p + e.key : p));
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Enter") submit(pin);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const locked = login.error instanceof ApiError && login.error.code === "AUTH_LOCKED";

  return (
    <div className="w-full max-w-sm space-y-6">
      <button onClick={onBack} className="flex items-center gap-2 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" /> {t.login.back}
      </button>
      <div>
        <p className="text-sm text-muted-foreground">{t.login.pin}</p>
        <h2 className="text-2xl font-semibold tracking-tight">{member.name}</h2>
      </div>

      <div className="flex h-10 items-center justify-center gap-3" aria-live="polite">
        {login.isPending ? (
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        ) : (
          Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <span
              key={i}
              className={cn(
                "size-4 rounded-full border-2 transition-colors",
                i < pin.length ? "border-foreground bg-foreground" : "border-border",
              )}
            />
          ))
        )}
      </div>
      <p className={cn("min-h-5 text-center text-sm", locked ? "text-warning" : "text-destructive")}>
        {login.isError ? mensajeDeError(login.error) : ""}
      </p>

      <Numpad
        onKey={(d) =>
          setPin((p) => {
            const next = p.length < 6 ? p + d : p;
            return next;
          })
        }
        onDelete={() => setPin((p) => p.slice(0, -1))}
      />
      <button
        disabled={pin.length < 4 || login.isPending || locked}
        onClick={() => submit(pin)}
        className="h-14 w-full rounded-lg bg-primary text-base font-medium text-primary-foreground disabled:opacity-40"
      >
        {t.login.enter}
      </button>
    </div>
  );
}

export default function EntrarPage() {
  const [member, setMember] = useState<StaffMember | null>(null);
  const device = useSessionStore((s) => s.device);
  return (
    <StageGate stage="login">
      <AuthShell aside={<p className="text-sm text-muted-foreground">{device?.name}</p>}>
        {member ? <PinForm member={member} onBack={() => setMember(null)} /> : <StaffGrid onPick={setMember} />}
      </AuthShell>
    </StageGate>
  );
}
