package com.nvu.operacional;

import android.content.Context;

import com.google.android.gms.tasks.Task;
import com.google.firebase.functions.FirebaseFunctions;
import com.google.firebase.functions.FirebaseFunctionsException;
import com.google.firebase.functions.HttpsCallableResult;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Native twin of src/lib/regionalCallable.ts for the trip registration callables.
 *
 * Firestore lives in southamerica-east1. A registration served from us-central1 pays a
 * cross-continent round trip for every read of its transaction (about ten), which the driver
 * feels as a delay between finishing a trip and seeing it confirmed. The São Paulo copy is
 * called first; us-central1 is used only when the São Paulo copy is evidently absent (HTTP 404
 * without a JSON error body: nothing ran), and then skipped for ten minutes. A real server answer
 * (failed-precondition, permission-denied, internal, ...) is never retried in another region.
 * Every registration is idempotent by attemptId, so a fallback can never create a second trip.
 */
final class NativeRegionalCallable {
    static final String PRIMARY_REGION = "southamerica-east1";
    static final String FALLBACK_REGION = "us-central1";
    private static final long UNAVAILABLE_MS = 10L * 60_000L;
    private static final Map<String, Long> unavailableUntil = new ConcurrentHashMap<>();

    private NativeRegionalCallable() {}

    /** HTTP 404 from the Google front end: the SDK could not parse an error body, so the
     * message is the bare status name and there are no details. */
    static boolean isMissingFunction(Exception error) {
        if (!(error instanceof FirebaseFunctionsException)) return false;
        FirebaseFunctionsException e = (FirebaseFunctionsException) error;
        String message = e.getMessage() == null ? "" : e.getMessage().trim();
        return e.getCode() == FirebaseFunctionsException.Code.NOT_FOUND
            && e.getDetails() == null
            && "NOT_FOUND".equalsIgnoreCase(message);
    }

    static boolean primarySkipped(String name, long now) {
        Long until = unavailableUntil.get(name);
        return until != null && until > now;
    }

    /** Returns null only when Firebase is not configured (same contract as GtoFirebaseRuntime). */
    static Task<HttpsCallableResult> call(Context context, String name, Object data) {
        FirebaseFunctions fallback = GtoFirebaseRuntime.functions(context, FALLBACK_REGION);
        FirebaseFunctions primary = primarySkipped(name, System.currentTimeMillis())
            ? null : GtoFirebaseRuntime.functions(context, PRIMARY_REGION);
        if (primary == null) return fallback == null ? null : fallback.getHttpsCallable(name).call(data);
        return primary.getHttpsCallable(name).call(data).continueWithTask(task -> {
            if (task.isSuccessful() || fallback == null || !isMissingFunction(task.getException())) return task;
            unavailableUntil.put(name, System.currentTimeMillis() + UNAVAILABLE_MS);
            return fallback.getHttpsCallable(name).call(data);
        });
    }
}
