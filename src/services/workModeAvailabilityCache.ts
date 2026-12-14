import { normalizeWorkModeAvailability, type WorkModeAvailability } from "../lib/workModeAvailability";

// Last server-confirmed "Controle de envio de viagens" snapshot kept on the device, plus the
// listeners that re-render the driver chooser when a fresh snapshot arrives. No network here:
// workModeAvailabilityService owns the reads and writes and stores every confirmed value.
const OFFLINE_AVAILABILITY_KEY = "nvu.work-mode-availability.v1";
const listeners = new Set<(value: WorkModeAvailability) => void>();

export function readCachedWorkModeAvailability(): WorkModeAvailability | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_AVAILABILITY_KEY);
    return raw ? normalizeWorkModeAvailability(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function storeWorkModeAvailability(value: WorkModeAvailability): void {
  listeners.forEach(listener => {
    try { listener(value); } catch { /* a listener never breaks the cache */ }
  });
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OFFLINE_AVAILABILITY_KEY, JSON.stringify(value));
  } catch {
    // Best effort: availability remains in the service's short-lived in-memory cache.
  }
}

export function onWorkModeAvailabilityChange(listener: (value: WorkModeAvailability) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
