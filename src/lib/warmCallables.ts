import { auth, functions } from "./firebase";
import { isAuthTeardownActive } from "./authLifecycle";
import { INTENT_WARMABLE_CALLABLES, WARMABLE_CALLABLES } from "./callableRegions";
import { httpsCallable } from "./regionalCallable";
import { shouldWarm } from "./warmPolicy";

/**
 * Wakes the idle server instances behind the hottest actions (start, finish, trip registration) while the app is
 * being opened, so the first real tap does not also pay the instance start-up (module loading + first connection).
 *
 * Cost control: one tiny request per function, at most once every 10 minutes, only while the app is visible, online
 * and signed in. There is no timer — an app left open in the background sends nothing. The server answers the
 * `{ __warm: true }` ping before any authorization or database work, so it reads and writes nothing.
 */
let lastWarmAt = 0;

/** Fire-and-forget. Never throws and never blocks the caller. Returns whether a warm-up round was started. */
export function warmHotCallables(now = Date.now()): boolean {
  try {
    if (!shouldWarm({
      now, lastWarmAt,
      online: typeof navigator === "undefined" || navigator.onLine !== false,
      hidden: typeof document !== "undefined" && document.hidden,
      signedIn: !!auth.currentUser?.uid,
      tearingDown: isAuthTeardownActive(),
    })) return false;
    lastWarmAt = now;
    for (const name of WARMABLE_CALLABLES) {
      void httpsCallable(functions, name, { timeout: 15_000 })({ __warm: true }).catch(() => undefined);
    }
    return true;
  } catch { return false; }
}

const intentWarmAt = new Map<string, number>();
/**
 * Wakes one callable when the person opens the screen that will call it (e.g. the chat composer), so the first tap on
 * "Enviar" does not also pay an instance start. At most once per function every 10 minutes; same visibility/online/
 * signed-in rules as above. Names outside the allowlist are ignored. Fire-and-forget, never throws.
 */
export function warmCallableOnIntent(name: string, now = Date.now()): boolean {
  try {
    if (!INTENT_WARMABLE_CALLABLES.includes(name)) return false;
    if (!shouldWarm({
      now, lastWarmAt: intentWarmAt.get(name) ?? 0,
      online: typeof navigator === "undefined" || navigator.onLine !== false,
      hidden: typeof document !== "undefined" && document.hidden,
      signedIn: !!auth.currentUser?.uid,
      tearingDown: isAuthTeardownActive(),
    })) return false;
    intentWarmAt.set(name, now);
    void httpsCallable(functions, name, { timeout: 15_000 })({ __warm: true }).catch(() => undefined);
    return true;
  } catch { return false; }
}
