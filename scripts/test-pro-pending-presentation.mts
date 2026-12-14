import assert from "node:assert/strict";
import { presentProPendingTrip, pendingRetryFeedback, canShowProPendingRetry } from "../src/lib/proPendingPresentation";

const rejected = {
  queueStatus: "FAILED", retryAllowed: false,
  lastQueueError: "Registro rejeitado por uma condição permanente. A viagem foi preservada para revisão.",
  lastQueueErrorCode: "GTO_PRO_REGISTRATION_FAILED:INVALID_ARGUMENT:Recibo ou contexto GTO inválido.",
};
assert.equal(presentProPendingTrip(rejected).blocked, true);
assert.equal(presentProPendingTrip(rejected).failureMessage, "Recibo ou contexto GTO inválido.");
assert.equal(presentProPendingTrip({ ...rejected, queueStatus: "WAITING" }).blocked, true,
  "a stale visual status cannot override the native terminal verdict");
assert.equal(presentProPendingTrip({ queueStatus: "FAILED" }).blocked, true, "old native bridges fail closed");
assert.equal(presentProPendingTrip({ queueStatus: "FAILED", retryAllowed: true }).blocked, false,
  "an explicitly recoverable old transport rejection retains the retry action");
assert.match(presentProPendingTrip({ ...rejected, reasonCode: "GTO_SERVER_CONTRACT_MISMATCH" }).failureMessage, /compatibilidade/);
const safe = presentProPendingTrip({ ...rejected, serverReason: "Falha uid=Abc123456789123456789 token=secret https://example.com/proof" });
assert.ok(!safe.failureMessage.includes("Abc123456789123456789") && !safe.failureMessage.includes("secret") && !safe.failureMessage.includes("https://"));
assert.equal(pendingRetryFeedback("pending-retry-requested").kind, "info");
assert.equal(pendingRetryFeedback("retry-blocked").kind, "warning");
assert.equal(pendingRetryFeedback("pending-operation-completed").kind, "info");
assert.equal(pendingRetryFeedback("unknown-success").kind, "error");
assert.equal(pendingRetryFeedback(undefined).kind, "error");
assert.ok(!pendingRetryFeedback("retry-blocked").message.includes("solicitado"));
const integrity = { ...rejected, driverId:"owner", reasonCode:"PRO_CONSECUTIVE_VALUE" };
assert.equal(presentProPendingTrip(integrity).integrityReview,true);
const integrityView = presentProPendingTrip({ ...integrity, lastQueueErrorCode:"GTO_PRO_REGISTRATION_FAILED:FAILED_PRECONDITION:PRO_CONSECUTIVE_VALUE: Captura com possível duplicidade" });
assert.ok(!integrityView.failureMessage.includes("PRO_CONSECUTIVE_VALUE"), "internal integrity code is not shown to the driver");
assert.match(integrityView.hint, /automaticamente/);
assert.equal(integrityView.label, "Em nova avaliação; recibo preservado");
assert.equal(presentProPendingTrip(rejected).label, "Envio bloqueado; recibo preservado");
assert.equal(canShowProPendingRetry(integrity,"owner",true),true);
assert.equal(canShowProPendingRetry(integrity,"other",true),false);
assert.equal(canShowProPendingRetry(integrity,"owner",false),false);
assert.equal(canShowProPendingRetry({...integrity,queueStatus:"CONFLICT"},"owner",true),false);
console.log("pro-pending-presentation: PASS rejected receipt, recoverable old state, safe cause, explicit retry outcomes");
