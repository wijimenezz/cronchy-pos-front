"use client";

import { Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { Numpad } from "@/components/pos/numpad";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { t } from "@/i18n/es";
import { ApiError, mensajeDeError } from "@/lib/errors/api-error";
import { useConfirmTotp, useStartTotp } from "./api";

/** El secreto en grupos de 4 para escribirlo a mano sin perderse. */
export const groupSecret = (s: string) => s.replace(/(.{4})/g, "$1 ").trim();

/**
 * Vincular Authy (ADR-010): QR → primer código → los 10 códigos de recuperación, una sola vez.
 * El secreto solo lo ve su dueño. Si ya tiene Authy activo, el admin debe resetearlo antes.
 */
export function TotpDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const start = useStartTotp();
  const confirm = useConfirmTotp();
  const [qr, setQr] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [code, setCode] = useState("");
  const [savedCodes, setSavedCodes] = useState(false);
  const [copied, setCopied] = useState(false);

  const uri = start.data?.otpauthUri;
  useEffect(() => {
    if (!uri) return;
    let alive = true;
    QRCode.toDataURL(uri, { margin: 1, width: 240 }).then((d) => alive && setQr(d));
    return () => {
      alive = false;
    };
  }, [uri]);

  if (!open) return null;
  const alreadyLinked = start.error instanceof ApiError && start.error.code === "TOTP_ALREADY_ENABLED";
  const codes = confirm.data?.recoveryCodes;

  const close = () => {
    // Con los códigos en pantalla solo se cierra tras marcar «Ya los guardé».
    if (codes && !savedCodes) return;
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-muted-foreground" /> {codes ? t.authy.codesTitle : t.authy.title}
          </DialogTitle>
          <DialogDescription>{codes ? t.authy.codesHint : t.authy.intro}</DialogDescription>
        </DialogHeader>

        {codes ? (
          <div className="space-y-4">
            <ol aria-label="Códigos de recuperación" className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3 font-mono text-base tabular-nums">
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
            <Button
              variant="outline"
              className="h-11 w-full"
              onClick={() => {
                void navigator.clipboard?.writeText(codes.join("\n"));
                setCopied(true);
              }}
            >
              {copied ? <Check /> : <Copy />} {copied ? t.authy.copied : t.authy.copy}
            </Button>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input type="checkbox" className="size-5" checked={savedCodes} onChange={(e) => setSavedCodes(e.target.checked)} />
              {t.authy.saved}
            </label>
            <Button className="h-12 w-full text-base" disabled={!savedCodes} onClick={onClose}>
              {t.authy.done}
            </Button>
          </div>
        ) : alreadyLinked ? (
          <div className="space-y-2 rounded-lg bg-success-soft p-4 text-success">
            <p className="font-medium">{t.authy.linked}</p>
            <p className="text-sm">{t.authy.linkedHint}</p>
          </div>
        ) : !start.data ? (
          <div className="space-y-3">
            {start.isError && <p className="text-sm text-destructive">{mensajeDeError(start.error)}</p>}
            <Button className="h-12 w-full text-base" disabled={start.isPending} onClick={() => start.mutate()}>
              {start.isPending && <Loader2 className="animate-spin" />} {t.authy.start}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <p className="text-sm">{t.authy.scan}</p>
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr} alt="Código QR para Authy" className="mx-auto size-48 rounded-lg border border-border bg-white p-1" />
              ) : (
                <div className="mx-auto flex size-48 items-center justify-center">
                  <Loader2 className="animate-spin text-muted-foreground" />
                </div>
              )}
              <button type="button" className="text-sm text-primary underline" onClick={() => setShowSecret((v) => !v)}>
                {t.authy.cantScan}
              </button>
              {showSecret && (
                <div className="space-y-1">
                  <p className="text-xs text-muted-foreground">{t.authy.secret}</p>
                  <p data-testid="totp-secret" className="font-mono text-sm break-all">
                    {groupSecret(start.data.secret)}
                  </p>
                </div>
              )}
            </div>
            <div className="space-y-3">
              <p className="text-sm font-medium">{t.authy.code}</p>
              <div className="flex h-12 items-center justify-center rounded-lg border border-border bg-muted/40 font-mono text-2xl tracking-[0.4em] tabular-nums">
                {code.padEnd(6, "·")}
              </div>
              {confirm.isError && <p className="text-sm text-destructive">{mensajeDeError(confirm.error)}</p>}
              <Numpad onKey={(d) => setCode((c) => (c.length < 6 ? c + d : c))} onDelete={() => setCode((c) => c.slice(0, -1))} />
              <Button
                className="h-12 w-full text-base"
                disabled={code.length !== 6 || confirm.isPending}
                onClick={() => confirm.mutate(code, { onError: () => setCode("") })}
              >
                {confirm.isPending && <Loader2 className="animate-spin" />} {t.authy.confirm}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
