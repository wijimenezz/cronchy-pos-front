"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "@/lib/api/client";
import type { ApiResponse } from "@/lib/api/types";
import { useSessionStore } from "@/lib/auth/session-store";

export type Me = ApiResponse<"/api/v1/auth/me", "get", 200>;

export const meKey = (userId: string | undefined) => ["me", userId ?? "none"] as const;

/** Quién está logueado: su rol en cada sede y si ya tiene Authy (TOTP). */
export function useMe() {
  const userId = useSessionStore((s) => s.session?.user.id);
  return useQuery({
    queryKey: meKey(userId),
    queryFn: () => unwrap(api.GET("/api/v1/auth/me")),
    enabled: !!userId,
    staleTime: 5 * 60_000,
  });
}

/** ¿Puede autorizar en esta sede? Encargado de la sede, o admin (BR-AUTH-005). */
export function canAuthorizeHere(me: Pick<Me, "isAdmin" | "stores"> | undefined, storeId: string | undefined): boolean {
  if (!me || !storeId) return false;
  if (me.isAdmin) return true;
  const role = me.stores.find((s) => s.id === storeId)?.role;
  return role === "manager" || role === "admin";
}

/** Empieza (o reemplaza, si no se confirmó) la vinculación: secreto y `otpauth://` para el QR. */
export function useStartTotp() {
  return useMutation({ mutationFn: () => unwrap(api.POST("/api/v1/auth/me/totp")) });
}

/** Confirma con el primer código y devuelve los 10 códigos de recuperación (una sola vez). */
export function useConfirmTotp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => unwrap(api.POST("/api/v1/auth/me/totp/confirm", { body: { code } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

// ---- Aviso «Vincula Authy» al entrar: «Después» se recuerda en este aparato hasta mañana ----

const snoozeKey = (userId: string) => `authy-snooze:${userId}`;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" });

export function isAuthyReminderSnoozed(userId: string): boolean {
  return typeof localStorage !== "undefined" && localStorage.getItem(snoozeKey(userId)) === today();
}

export function snoozeAuthyReminder(userId: string): void {
  localStorage.setItem(snoozeKey(userId), today());
}

/** El aviso sale a quien puede autorizar aquí y todavía no tiene Authy. */
export function needsAuthyReminder(
  me: Pick<Me, "isAdmin" | "stores" | "authorizationMethods"> | undefined,
  storeId: string | undefined,
): boolean {
  return canAuthorizeHere(me, storeId) && !me?.authorizationMethods.totp;
}
