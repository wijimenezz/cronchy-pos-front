"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatCOP } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useDeliveryContacts } from "./api";

function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: readonly T[]; value: T | ""; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid grid-cols-2 gap-2">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn("min-h-12 rounded-lg border px-3 py-2 text-left text-sm", value === o ? "border-primary bg-primary-soft font-medium" : "border-border bg-card")}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

/** El motivo: rápidos y «Otro» para escribirlo. */
function useReason() {
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const reason = choice === "Otro" ? other.trim() : choice;
  return { choice, setChoice, other, setOther, reason };
}

const REJECT_REASONS = ["Fuera de cobertura", "Se acabó el producto", "No contestó", "Pedido duplicado", "Otro"] as const;

/** Rechazar (último recurso, BR-ORDER): ¿se habló con el cliente? y el motivo. Sin código. */
export function RejectDialog({
  open,
  displayNumber,
  paidVerified,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  displayNumber: string;
  paidVerified: number;
  pending: boolean;
  onClose: () => void;
  onConfirm: (v: { reason: string; contactAttempt: "reached" | "unreachable" }) => void;
}) {
  const [contact, setContact] = useState<"" | "Sí, hablamos" | "No contestó">("");
  const r = useReason();
  if (!open) return null;
  const ready = !!contact && r.reason.length > 0;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Rechazar el pedido {displayNumber}</DialogTitle>
          <DialogDescription>Es el último recurso: lo normal es llamar al cliente y corregir el pedido.</DialogDescription>
        </DialogHeader>
        <p className="text-sm font-medium">¿Pudiste hablar con el cliente?</p>
        <Chips label="¿Pudiste hablar con el cliente?" options={["Sí, hablamos", "No contestó"] as const} value={contact} onChange={setContact} />
        <p className="text-sm font-medium">Motivo</p>
        <Chips label="Motivo del rechazo" options={REJECT_REASONS} value={r.choice as (typeof REJECT_REASONS)[number] | ""} onChange={r.setChoice} />
        {r.choice === "Otro" && <Input aria-label="Otro motivo" autoFocus value={r.other} onChange={(e) => r.setOther(e.target.value)} className="h-11" maxLength={200} />}
        {paidVerified > 0 && (
          <p role="alert" className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
            Ya pagó {formatCOP(paidVerified)}: quedará en devoluciones pendientes.
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Volver
          </Button>
          <Button
            variant="destructive"
            className="h-11"
            disabled={!ready || pending}
            onClick={() => onConfirm({ reason: r.reason, contactAttempt: contact === "Sí, hablamos" ? "reached" : "unreachable" })}
          >
            {pending && <Loader2 className="animate-spin" />} Rechazar pedido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** «Pedir domiciliario»: siempre se elige de la lista (como en cronchy-pedidos); abre WhatsApp con el mensaje armado. */
export function CourierDialog({
  open,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  pending: boolean;
  onClose: () => void;
  onConfirm: (contactId: string) => void;
}) {
  const contacts = useDeliveryContacts();
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿A quién le pedimos el domicilio?</DialogTitle>
          <DialogDescription>Se abre WhatsApp con el pedido, la dirección y cuánto cobrar.</DialogDescription>
        </DialogHeader>
        {contacts.isLoading && <Loader2 className="mx-auto size-5 animate-spin" />}
        {contacts.data?.length === 0 && <p className="text-sm text-muted-foreground">No hay domiciliarios. Se agregan en el admin.</p>}
        <ul className="space-y-2" aria-label="Domiciliarios">
          {contacts.data?.map((c) => (
            <li key={c.id}>
              <Button variant="outline" className="h-auto min-h-14 w-full justify-start py-2 text-left" disabled={pending} onClick={() => onConfirm(c.id)}>
                <span>
                  <span className="block font-medium">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">{c.phone}</span>
                </span>
              </Button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Volver
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const FAIL_REASONS = ["No contestó", "Dirección equivocada", "Rechazó el pedido", "Otro"] as const;

/** Entrega fallida: con motivo; la cuenta va a la cola de revisión (Fase 7). */
export function FailDialog({ open, pending, onClose, onConfirm }: { open: boolean; pending: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const r = useReason();
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Entrega fallida</DialogTitle>
          <DialogDescription>El pedido pasa a la cola de revisión del encargado.</DialogDescription>
        </DialogHeader>
        <Chips label="Motivo de la falla" options={FAIL_REASONS} value={r.choice as (typeof FAIL_REASONS)[number] | ""} onChange={r.setChoice} />
        {r.choice === "Otro" && <Input aria-label="Otro motivo" autoFocus value={r.other} onChange={(e) => r.setOther(e.target.value)} className="h-11" maxLength={200} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Volver
          </Button>
          <Button variant="destructive" className="h-11" disabled={!r.reason || pending} onClick={() => onConfirm(r.reason)}>
            {pending && <Loader2 className="animate-spin" />} Marcar fallida
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const PAUSE_REASONS = ["Cocina llena", "Sin domiciliarios", "Se acabó el producto", "Otro"] as const;

/** Pausar la web: el cliente ve la tienda cerrada con el mensaje de la sede. */
export function PauseDialog({ open, pending, onClose, onConfirm }: { open: boolean; pending: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const r = useReason();
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pausar los pedidos web</DialogTitle>
          <DialogDescription>Nadie podrá pedir por la web ni por QR hasta que la reanudes.</DialogDescription>
        </DialogHeader>
        <Chips label="Motivo de la pausa" options={PAUSE_REASONS} value={r.choice as (typeof PAUSE_REASONS)[number] | ""} onChange={r.setChoice} />
        {r.choice === "Otro" && <Input aria-label="Otro motivo" autoFocus value={r.other} onChange={(e) => r.setOther(e.target.value)} className="h-11" maxLength={200} />}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Volver
          </Button>
          <Button variant="destructive" className="h-11" disabled={!r.reason || pending} onClick={() => onConfirm(r.reason)}>
            {pending && <Loader2 className="animate-spin" />} Pausar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
