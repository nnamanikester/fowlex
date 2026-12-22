"use client";

// This phone's notifications (Phase 12): whether it can have them, and turning them on or off.

import { authRequest } from "@/lib/auth/client";

/** Whether this browser can show Fowlex's notifications at all. */
export const canNotify = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** The server's public key (base64url) as the bytes PushManager wants. */
export function keyBytes(base64url: string) {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** This phone's subscription, if it has one. */
export async function currentSubscription() {
  if (!canNotify()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * Asks to allow notifications, subscribes this phone and tells the server. Returns what happened:
 * "on", or why not ("denied": the person or the phone said no; "unsupported").
 */
export async function turnOn(publicKey: string): Promise<"on" | "denied" | "unsupported"> {
  if (!canNotify()) return "unsupported";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const subscription =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  await authRequest("/api/account/notifications/devices", "POST", { subscription: subscription.toJSON() });
  return "on";
}

/** Turns them off on this phone only. */
export async function turnOff() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await authRequest("/api/account/notifications/devices", "DELETE", { endpoint: subscription.endpoint });
  await subscription.unsubscribe().catch(() => undefined);
}
