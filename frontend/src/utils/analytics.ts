import type { GameMode, GameRevealPayload } from "../types/game";

export type TelemetryEventName =
  | "game_started"
  | "game_completed"
  | "share_triggered"
  | "return_visit";

export type TelemetryChannel =
  | "card_shared"
  | "card_downloaded"
  | "copy_summary"
  | "whatsapp_invite"
  | "copy_invite";

export interface TelemetryEventPayload {
  event: TelemetryEventName;
  mode?: GameMode;
  device_mode?: "local" | "live";
  won_by?: GameRevealPayload["won_by"];
  channel?: TelemetryChannel;
  duration_seconds?: number;
  compatibility_pct?: number | null;
}

const STORAGE_KEY_FIRST_WEEK = "sala.firstWeek.v1";
const STORAGE_KEY_LAST_RETURN_WEEK = "sala.lastReturnWeek.v1";

declare global {
  interface Window {
    plausible?: (eventName: string, options?: { props?: Record<string, string | number> }) => void;
    umami?: {
      track?: (eventName: string, data?: Record<string, string | number>) => void;
    };
  }
}

export function getIsoWeekKey(date: Date = new Date()): string {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function trackEvent(payload: TelemetryEventPayload): void {
  if (typeof window === "undefined") return;

  const clean: Record<string, string | number> = { event: payload.event };
  if (payload.mode) clean.mode = payload.mode;
  if (payload.device_mode) clean.device_mode = payload.device_mode;
  if (payload.won_by) clean.won_by = payload.won_by;
  if (payload.channel) clean.channel = payload.channel;
  if (typeof payload.duration_seconds === "number" && Number.isFinite(payload.duration_seconds)) {
    clean.duration_seconds = Math.max(0, Math.min(3600, Math.round(payload.duration_seconds)));
  }
  if (typeof payload.compatibility_pct === "number" && Number.isFinite(payload.compatibility_pct)) {
    clean.compatibility_pct = Math.max(0, Math.min(100, Math.round(payload.compatibility_pct)));
  }

  try {
    const props = { ...clean };
    delete props.event;
    if (typeof window.plausible === "function") {
      window.plausible(payload.event, Object.keys(props).length > 0 ? { props } : undefined);
    }
    if (typeof window.umami?.track === "function") {
      window.umami.track(payload.event, Object.keys(props).length > 0 ? props : undefined);
    }
  } catch {
    // Never block UX for optional third-party analytics
  }

  try {
    const body = JSON.stringify(clean);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/game/telemetry", blob)) {
        return;
      }
    }
    if (typeof fetch === "function") {
      void fetch("/api/game/telemetry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch {
    // Silent failure for privacy-first telemetry
  }
}

export function recordWeeklyReturnIfEligible(now: Date = new Date()): boolean {
  if (typeof window === "undefined") return false;
  try {
    const currentWeek = getIsoWeekKey(now);
    const firstWeek = window.localStorage.getItem(STORAGE_KEY_FIRST_WEEK);
    if (!firstWeek) {
      window.localStorage.setItem(STORAGE_KEY_FIRST_WEEK, currentWeek);
      return false;
    }
    if (firstWeek === currentWeek) return false;
    const lastReturn = window.localStorage.getItem(STORAGE_KEY_LAST_RETURN_WEEK);
    if (lastReturn === currentWeek) return false;
    window.localStorage.setItem(STORAGE_KEY_LAST_RETURN_WEEK, currentWeek);
    trackEvent({ event: "return_visit" });
    return true;
  } catch {
    return false;
  }
}
