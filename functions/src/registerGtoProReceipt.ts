import { assertCompanyDriver, readCompanyAccess } from "./companyAccess";
import { operationContractName, operationTrailerId, managedOperationRevisionPatch, operationTarget } from "./operationSnapshotFields";
import * as admin from "./firebaseAdmin";
import { FieldValue } from "firebase-admin/firestore";
import * as functions from "firebase-functions/v1";
import { createHash } from "node:crypto";
import { buildCanonicalOperationProjection, active, field } from "./canonicalOperationProjection";
import { isCanonicalConfirmedTrip } from "./isCanonicalConfirmedTrip";
import { readGtoReceiptAmountCents } from "./gtoReceiptValidation";
import { allocateOperationSlot } from "./operationSlotAllocator";
import { operationAwaitingCompletionPatch } from "./operationCompletion";
import { reconcileOperationTripsCore } from "./reconcileOperationTrips";
import { isOperationallySuspended, isSupportedReceiptCurrency, proReceiptEventKey, proReceiptEventFingerprints, readSimpleReceiptCurrency } from "./tripReceiptPolicy";
import { proSubmissionReasonCode } from "./proSubmissionFailure";
import { CALLABLE_REGIONS } from "./callableRegions";
import { partnershipTripFields } from "./partnershipPolicy";
import { readProCycle, validProCapture, proTimingAudit } from "./proTimingAudit";
import { checkProConsecutiveValue, PRO_CONSECUTIVE_MESSAGE } from "./proConsecutiveGuard";

type Data = FirebaseFirestore.DocumentData;

const fail = (code: functions.https.FunctionsErrorCode, message: string, reasonCode = proSubmissionReasonCode(message)): never => {
  throw new functions.https.HttpsError(code, message, {
    reasonCode, stage: "CALLABLE_REGISTRATION", callable: "registerGtoProReceipt", validationVersion: 2,
  });
};
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const slotId = (jobId: string, slot: number): string => {
  const normalized = jobId.replace(/[^A-Za-z0-9_-]+/g, "_").slice(0, 96) || "job";
  let value = 2166136261;
  for (let i = 0; i < jobId.length; i++) value = Math.imul(value ^ jobId.charCodeAt(i), 16777619) >>> 0;
  return `nvu_${normalized}_${value.toString(36)}_${slot}`;
};
const activeRow = (row: Data): boolean => active(row);

/** The operation as a replay answer, from the job and the confirmed history of that physical job. */
function replayFromSnapshots(jobId: string, jobDoc: FirebaseFirestore.DocumentSnapshot,
  byJob: FirebaseFirestore.QuerySnapshot) {
  const job = jobDoc.data() || {};
  const rows = new Map<string, Data>();
  byJob.docs.forEach((doc) => rows.set(doc.id, doc.data()));
  const projection = buildCanonicalOperationProjection({ physicalJobId: jobId, operation: { ...job, id: jobId },
    confirmedHistory: [...rows].map(([id, data]) => ({ id, data })) });
  return { progress: projection.confirmedTripCount, total: projection.totalDeliveries, jobStatus: field(job, "status") };
}

// Confirm the GTO amount on the saved result screen, independently of the
// Android OCR snapshot. Do not persist raw OCR text in Firestore.
const receiptAmount = readGtoReceiptAmountCents;

// Reuse the canonical server confirmation rule, including trusted GTO legacy
// records created atomically by the old server writer.
const confirmedRow = (row: Data, jobId: string, uid: string, companyId: string, contractId: string): boolean =>
  isCanonicalConfirmedTrip(row, { operationId: jobId, driverId: uid, companyId, contractId });

const matches = (row: Data, expectedId: string, uid: string, jobId: string,
  companyId: string, contractId: string, attemptId: string, amountCents: number): boolean =>
  field(row, "driverId", "motoristaId") === uid &&
  field(row, "companyId", "empresaId") === companyId &&
  field(row, "contractId", "contratoId") === contractId &&
  field(row, "jobId") === jobId &&
  row.simpleReceiptCaptureAttemptId === attemptId && row.valorCents === amountCents &&
  row.origem && row.destino && row.simulatorKey === "global-truck" &&
  row.operationSlotKey === expectedId && confirmedRow(row, jobId, uid, companyId, contractId);

/** One authenticated, atomic registration for the immutable GTO Pro receipt.
 * The confirmed history is read in the transaction and owns both the limit and
 * the next slot. Legacy expectedProgress is accepted only for compatibility
 * and diagnostics; it is never an authority.
 */
export const registerGtoProReceipt = functions.region(...CALLABLE_REGIONS).https.onCall(
  async (raw: unknown, context) => {
    const uid = context.auth?.uid;
    if (!uid) return fail("unauthenticated", "Faça login para enviar a viagem.");
    const input = (raw || {}) as Data;
    // Authenticated capability negotiation is read-only; it never creates a trip ACK.
    if (Object.prototype.hasOwnProperty.call(input, "compatibilityProbe")) {
      if (input.compatibilityProbe !== "gto-contract-v2")
        return fail("invalid-argument", "Protocolo de registro GTO incompatível.", "GTO_PROTOCOL_UNSUPPORTED");
      return { compatible: true, callable: "registerGtoProReceipt", contractVersion: "gto-contract-v2",
        allowsUnknownCurrency: true, validationVersion: 2 };
    }
    const jobId = input.jobId, companyId = input.companyId, contractId = input.contractId;
    const attemptId = input.attemptId, epoch = input.contextEpoch;
    const origin = input.origin, destination = input.destination;
    const text = input.receiptText;
    const expectedProgress = input.expectedProgress;
    const amountCents = input.amountCents;
    const previousTripId = input.previousTripId || "";
    const suppliedCurrency = typeof input.currency === "string" ? input.currency.trim().toUpperCase() : "";
    const receiptCurrency = readSimpleReceiptCurrency("global-truck", typeof text === "string" ? text : "");
    const currencyConflict = receiptCurrency.status === "conflict" ||
      (receiptCurrency.status === "known" && Boolean(suppliedCurrency) && suppliedCurrency !== receiptCurrency.currency);
    const currencyEvidenceStatus = currencyConflict ? "conflict" : receiptCurrency.status;
    const canonicalCurrency = currencyEvidenceStatus === "known" ? receiptCurrency.currency || "" : "";
    const currencyEvidenceSource = currencyConflict ? "server_receipt_or_client_alias_conflict" : receiptCurrency.source;
    const id = /^[A-Za-z0-9_-]{8,180}$/;
    // Keep the acceptance contract intact, but identify each rejected field.
    const invalid = (reason: string, detail: string): never => fail("invalid-argument",
      `Recibo ou contexto GTO inválido: ${detail}.`, reason);
    if (![jobId, companyId, contractId, attemptId].every((v) => typeof v === "string" && id.test(v)) ||
        typeof epoch !== "string" || !/^[A-Za-z0-9_:-]{8,180}$/.test(epoch))
      return invalid("GTO_CONTEXT_INVALID", "identificadores da captura ausentes ou fora do formato esperado");
    if (typeof origin !== "string" || typeof destination !== "string" || !origin.trim() || !destination.trim() ||
        origin.trim().toLowerCase() === destination.trim().toLowerCase() || origin.length > 180 || destination.length > 180)
      return invalid("GTO_ROUTE_INVALID", "origem e destino ausentes, iguais ou excessivamente longos");
    if (typeof text !== "string" || !text || text.length > 5000)
      return invalid("GTO_RECEIPT_INVALID", "texto do comprovante ausente ou excessivamente longo");
    if (expectedProgress !== undefined && (!Number.isInteger(expectedProgress) || expectedProgress < 0 || expectedProgress > 9999))
      return invalid("GTO_CONTEXT_INVALID", "progresso legado fora do formato esperado");
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 1_000_000_000 || receiptAmount(text) !== amountCents)
      return invalid("GTO_AMOUNT_INVALID", "valor salvo não corresponde ao valor a receber do comprovante");
    if (input.driverId !== uid)
      return invalid("DRIVER_SCOPE_MISMATCH", "motorista da captura não corresponde à sessão autenticada");
    if (input.simulatorKey !== "global-truck" || input.simulatorCode !== "GTO" || input.packageId !== "com.stargamesapps.gto")
      return invalid("GTO_SIMULATOR_INVALID", "simulador ou pacote da captura incompatível com GTO");
    if (input.currency !== undefined && (typeof input.currency !== "string" ||
        (suppliedCurrency !== "" && !isSupportedReceiptCurrency(suppliedCurrency))))
      return invalid("GTO_CURRENCY_INVALID", "campo de moeda fora do formato esperado");
    if (currencyConflict)
      return invalid("GTO_CURRENCY_CONFLICT", "evidências explícitas de moeda contraditórias");
    if (!["NONE", "ZERO_LABEL", "OFFER_ONLY"].includes(input.bonusEvidence))
      return invalid("GTO_BONUS_INVALID", "evidência de bônus incompatível com o registro");
    if (previousTripId !== "" && (typeof previousTripId !== "string" || previousTripId.length > 180 ||
        !/^[A-Za-z0-9_-]+$/.test(previousTripId) || (!previousTripId.startsWith(`nvu_${jobId}_`) && !previousTripId.startsWith("simple_"))))
      return invalid("GTO_PREVIOUS_TRIP_INVALID", "referência anterior não pertence ao formato desta operação");
    const db = admin.firestore();
    const jobRef = db.collection("trabalhos").doc(jobId);
    const contractRef = db.collection("contratos").doc(contractId);
    const attemptRef = db.collection("pro_trip_attempts").doc(hash(`${uid}|${attemptId}`));
    const oldRef = previousTripId ? db.collection("historico_viagens").doc(previousTripId) : null;
    const userRef = db.collection("users").doc(uid);
    const companyRef = db.collection("frotas").doc(companyId);
    const fingerprint = hash(JSON.stringify([uid, jobId, companyId, contractId, attemptId,
      epoch, origin.trim(), destination.trim(), amountCents, hash(text)]));
    const eventKey = proReceiptEventKey([uid, companyId, contractId, jobId, "global-truck", epoch], input.capturedAt);
    const eventRef = eventKey ? db.collection("pro_receipt_events").doc(eventKey) : null;
    const eventFingerprints = proReceiptEventFingerprints({ uid, jobId, companyId, contractId,
      simulator: "global-truck", epoch, origin, destination, amountCents,
      currencyStatus: currencyEvidenceStatus, currency: canonicalCurrency, suppliedCurrency: suppliedCurrency || String(input.currency).toUpperCase() });
    const eventFingerprint = eventFingerprints[0];
    const auditNow = Date.now();
    const capturedAt = validProCapture(input.capturedAt, auditNow);
    let cycle: ReturnType<typeof readProCycle> = null;
    try { cycle = readProCycle(input, capturedAt, auditNow); } catch { /* Manual start is advisory only. */ }
    const time = FieldValue.serverTimestamp();
    const storedCurrencyMatches = (row: Data): boolean => {
      if (row.currencyEvidenceVersion === 1) {
        return row.currencyEvidenceStatus === currencyEvidenceStatus &&
          [row.currency, row.simpleReceiptCurrency].every((value) => canonicalCurrency
            ? value === canonicalCurrency : value == null || value === "");
      }
      // The old writer stored only the explicit client alias. Preserve its
      // original replay guard without retroactively inventing receipt evidence.
      if (row.currencyEvidenceVersion !== undefined) return false;
      return isSupportedReceiptCurrency(row.simpleReceiptCurrency) &&
        row.simpleReceiptCurrency === suppliedCurrency &&
        (row.currency == null || row.currency === row.simpleReceiptCurrency);
    };

    // Old operations are migrated (reconciled) before a genuinely new Pro receipt, so users never hit a manual reconciliation error
    // just because their operation was created by a previous release. The transaction itself tells when that is needed (after the
    // exact-replay checks, which never reconcile), so the common path no longer pays an extra database round trip up front.
    const reconcileFirst = async () => {
      const reconciliation = await reconcileOperationTripsCore(db, uid, jobId);
      if (reconciliation.status === "conflict") {
        return fail("failed-precondition", `OPERATION_RECONCILIATION_REQUIRED:${reconciliation.reason}`);
      }
    };
    let capacityReconciled = false;
    const registerOnce = () => db.runTransaction(async (tx) => {
      // One round trip for everything the transaction may need: the three replay lookups and the whole operational context (they are
      // independent reads; the checks below keep their order). Live authorization is scoped strictly by the physical jobId: legacy
      // aliases (operationId/trabalhoId) belong to audit/migration paths only, because they let historical rows veto a valid receipt
      // for a new execution. The company-access checks share the user and company reads.
      const userRead = tx.get(userRef), companyRead = tx.get(companyRef);
      const [attempt, event, old, jobDoc, contractDoc, userDoc, companyDoc, sameJob, claimsByJob, access] = await Promise.all([
        tx.get(attemptRef),
        eventRef ? tx.get(eventRef) : Promise.resolve(null),
        oldRef ? tx.get(oldRef) : Promise.resolve(null),
        tx.get(jobRef), tx.get(contractRef), userRead, companyRead,
        tx.get(db.collection("historico_viagens").where("jobId", "==", jobRef.id)),
        tx.get(db.collection("trip_operation_slots").where("jobId", "==", jobId)),
        readCompanyAccess(db, tx, uid, companyId, companyRead, userRead),
      ]);
      if (attempt.exists) {
        const saved = attempt.data() || {};
        if (saved.fingerprint !== fingerprint || typeof saved.tripId !== "string")
          return fail("failed-precondition", "A tentativa salva diverge do registro anterior.");
        const acknowledged = await tx.get(db.collection("historico_viagens").doc(saved.tripId));
        const replay = replayFromSnapshots(jobId, jobDoc, sameJob);
        if (!acknowledged.exists || !matches(acknowledged.data() || {}, saved.tripId, uid, jobId,
          companyId, contractId, saved.originalAttemptId || attemptId, amountCents) ||
          !storedCurrencyMatches(acknowledged.data() || {}))
          return fail("failed-precondition", "Viagem anterior alterada ou excluída; revisão necessária.");
        return { registered: true, duplicate: true, tripId: saved.tripId,
          ...replay };
      }

      if (event?.exists) {
        const saved = event.data() || {};
        if (!eventFingerprints.includes(saved.fingerprint) || typeof saved.tripId !== "string")
          return fail("failed-precondition", "A captura salva diverge da viagem registrada.");
        const acknowledged = await tx.get(db.collection("historico_viagens").doc(saved.tripId));
        const replay = replayFromSnapshots(jobId, jobDoc, sameJob);
        const originalAttemptId = saved.attemptId || acknowledged.get("simpleReceiptCaptureAttemptId");
        if (!acknowledged.exists || !matches(acknowledged.data() || {}, saved.tripId, uid, jobId,
          companyId, contractId, originalAttemptId, amountCents) ||
          !storedCurrencyMatches(acknowledged.data() || {}))
          return fail("failed-precondition", "Viagem anterior alterada ou excluída; revisão necessária.");
        tx.create(attemptRef, { fingerprint, tripId: saved.tripId, jobId, driverId: uid,
          originalAttemptId, createdAt: time });
        return { registered: true, duplicate: true, receiptEventDuplicate: true, tripId: saved.tripId, ...replay };
      }

      // Old Android builds may have committed the same receipt at another slot
      // and lost their ACK. Adopt only the exact same immutable attempt.
      if (oldRef && old) {
        if (old.exists) {
          const oldData = old.data() || {};
          if (!matches(oldData, oldRef.id, uid, jobId, companyId, contractId, attemptId, amountCents) ||
              !storedCurrencyMatches(oldData))
            return fail("failed-precondition", "Slot anterior não pertence a esta tentativa.");
          if (oldData.origem !== origin.trim() || oldData.destino !== destination.trim() ||
              oldData.simpleReceiptCaptureContextEpoch !== epoch || oldData.simpleReceiptHash !== hash(text))
            return fail("failed-precondition", "Comprovante anterior não corresponde à tentativa salva.");
          const replay = replayFromSnapshots(jobId, jobDoc, sameJob);
          tx.create(attemptRef, { fingerprint, tripId: oldRef.id, jobId, driverId: uid,
            progress: replay.progress, createdAt: time });
          return { registered: true, duplicate: true, tripId: oldRef.id,
            ...replay };
        }
      }

      assertCompanyDriver(access);
      if (!jobDoc.exists || !contractDoc.exists || !companyDoc.exists)
        return fail("failed-precondition", "Operação, contrato ou empresa não disponíveis.");
      const job = jobDoc.data() || {}, contract = contractDoc.data() || {}, company = companyDoc.data() || {};
      if (field(job, "driverId", "motoristaId", "userId") !== uid ||
          field(job, "companyId", "empresaId") !== companyId ||
          field(job, "contractId", "contratoId") !== contractId ||
          field(contract, "companyId", "empresaId") !== companyId)
        return fail("permission-denied", "Os vínculos da operação não pertencem ao motorista.");
      const simulatorAlias = [company.simulatorId, company.simuladorId, company.simulatorName,
        company.simuladorNome, company.simulator].filter((v) => typeof v === "string")
        .map((v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
      const isGto = (v: string) => ["gto", "global-truck", "global-truck-online"].includes(v);
      const catalogId = field(company, "simulatorId", "simuladorId");
      // The catalog only ever ADDS aliases, so when the company already identifies GTO the extra read cannot change the answer.
      if (!simulatorAlias.some(isGto) && catalogId) {
        const catalog = await tx.get(db.collection("simulators").doc(catalogId));
        simulatorAlias.push(...[catalog.get("name"), catalog.get("simulatorName"), catalog.get("nome")]
          .filter((v) => typeof v === "string")
          .map((v) => String(v).toLowerCase().replace(/[^a-z0-9]+/g, "-")));
      }
      if (!simulatorAlias.some(isGto))
        return fail("failed-precondition", "Empresa não vinculada ao GTO.");
      if (isOperationallySuspended(userDoc.data() || {}))
        return fail("permission-denied", "Atividades operacionais suspensas.");

      const sameSlot = sameJob.docs;
      const operationClaims = claimsByJob.docs;
      // Only canonical confirmed history and claims backed by that history may
      // consume live operation capacity. Same-job pending/failed historical
      // debris is preserved for audit but cannot reserve a slot forever.
      const canonicalRows = sameSlot.filter((doc) => confirmedRow(doc.data(), jobId, uid, companyId, contractId));
      const canonicalIds = new Set(canonicalRows.map((doc) => doc.id));
      const canonicalClaims = operationClaims.filter((claim) => {
        const data = claim.data();
        return activeRow(data) &&
          field(data, "driverId", "motoristaId", "userId") === uid &&
          field(data, "companyId", "empresaId") === companyId &&
          field(data, "contractId", "contratoId") === contractId &&
          canonicalIds.has(field(data, "tripId", "canonicalTripId"));
      });
      // Legacy operations created before canonical binding must be audited
      // before accepting another receipt. This prevents a previously corrupted
      // 3/12 projection from creating duplicate trips while 9 old server rows
      // are still unbound to the operation.
      if (Number(job.operationReconciliationVersion || 0) < 4 && Number(job.progress || 0) > 0) {
        return fail("failed-precondition", "OPERATION_RECONCILIATION_REQUIRED");
      }
      const projection = buildCanonicalOperationProjection({
        physicalJobId: jobId,
        operation: { ...job, id: jobId },
        confirmedHistory: sameSlot.map((doc) => ({ id: doc.id, data: doc.data() })),
      });
      // A previous Print is an independent trip. Price and entry mode do not
      // reject a new receipt or authorize deletion of confirmed history.
      // Same target as the GTO Print path (registerGtoTrip): the frozen contract snapshot wins over the
      // live contract, so editing a contract never makes the two entry modes disagree about capacity.
      const total = operationTarget(job, contract);
      const jobStatus = String(job.status ?? "").trim().toLowerCase();
      const storedProgress = Number(job.progress);
      const running = ["active", "delayed", "awaiting_completion"].includes(jobStatus);
      // The canonical history says the operation is full but the stored counter still has room: the two
      // drifted (the Print path trusts the counter). Converge them through the reconciler first and decide
      // again, instead of refusing a valid receipt the Print path would accept.
      if (running && Number.isInteger(total) && total >= 1 && projection.confirmedTripCount >= total &&
          Number.isFinite(storedProgress) && storedProgress < total && !capacityReconciled)
        return fail("failed-precondition", "OPERATION_RECONCILIATION_REQUIRED");
      if (!Number.isInteger(total) || total < 1 || projection.confirmedTripCount >= total || !running) {
        // Evidence for the driver's diagnostic and the logs: which rule refused, with the numbers it used.
        const evidence = { confirmedTripCount: projection.confirmedTripCount, storedProgress: Number.isFinite(storedProgress) ? storedProgress : null,
          total: Number.isFinite(total) ? total : null, jobStatus: jobStatus.slice(0, 40),
          rule: !running ? "OPERATION_NOT_RUNNING" : !Number.isInteger(total) || total < 1 ? "OPERATION_TARGET_INVALID" : "OPERATION_FULL" };
        functions.logger.warn("gto_pro_registration_rejected", { jobId, ...evidence });
        throw new functions.https.HttpsError("failed-precondition", "Operação encerrada ou sem entregas disponíveis.", {
          reasonCode: "OPERATION_LIMIT_REACHED", stage: "CALLABLE_REGISTRATION", callable: "registerGtoProReceipt",
          validationVersion: 2, ...evidence,
        });
      }

      const operationSlot = allocateOperationSlot([
        ...canonicalRows.map((doc) => doc.data()), ...canonicalClaims.map((doc) => doc.data()),
      ], total);
      if (!Number.isInteger(operationSlot) || operationSlot < 1 || operationSlot > total || operationSlot > 10_000)
        return fail("failed-precondition", "Numeração da operação inválida; revisão necessária.");
      const tripId = `${slotId(jobId, operationSlot)}_${hash(attemptId).slice(0, 12)}`;
      const tripRef = db.collection("historico_viagens").doc(tripId);
      const slotRef = db.collection("trip_operation_slots").doc(tripId);
      const [claimDoc, tripDoc] = await Promise.all([tx.get(slotRef), tx.get(tripRef)]);
      if (tripDoc.exists) {
        if (!matches(tripDoc.data() || {}, tripId, uid, jobId, companyId, contractId, attemptId, amountCents) ||
            !storedCurrencyMatches(tripDoc.data() || {}))
          return fail("failed-precondition", "Slot ocupado por outra viagem.");
        const confirmedProgress = projection.confirmedTripIds.includes(tripId)
          ? projection.confirmedTripCount : projection.confirmedTripCount + 1;
        tx.create(attemptRef, { fingerprint, tripId, jobId, driverId: uid,
          progress: confirmedProgress, createdAt: time });
        return { registered: true, duplicate: true, tripId,
          progress: confirmedProgress, total, jobStatus: field(job, "status") };
      }
      if (claimDoc.exists) return fail("failed-precondition", "Slot reservado por outra viagem.");

      if (sameSlot.some((doc) => activeRow(doc.data()) &&
          (field(doc.data(), "driverId", "motoristaId", "userId", "criadoPor") !== uid ||
           (field(doc.data(), "companyId", "empresaId") && field(doc.data(), "companyId", "empresaId") !== companyId) ||
           (field(doc.data(), "contractId", "contratoId") && field(doc.data(), "contractId", "contratoId") !== contractId))))
        return fail("failed-precondition", "SCOPE_MISMATCH: registro vinculado ao job físico possui identidade divergente.");
      const unresolvedClaims = operationClaims.filter((claim) => {
        const data = claim.data();
        if (!activeRow(data) || field(data, "driverId", "motoristaId") !== uid) return false;
        const claimTripId = field(data, "tripId", "canonicalTripId");
        return !sameSlot.some((row) => row.id === claimTripId && activeRow(row.data()));
      });
      if (unresolvedClaims.length > 0)
        return fail("failed-precondition", "Há uma reserva operacional sem histórico confirmado; reconcilie a operação antes do envio.");

      // Only canonically confirmed rows own live capacity. A same-job stale or
      // validation_failed row remains preserved for audit but cannot collide
      // with the newly allocated slot after its derived claim is reclaimed.
      const other = canonicalRows.filter((doc) => doc.id !== tripId &&
        doc.get("operationSlot") === operationSlot && activeRow(doc.data()));
      if (other.length) return fail("failed-precondition", "Outra viagem ocupa o mesmo slot.");
      // A second capture of the same result screen is answered with the trip that
      // already counts it, so the driver's queue clears without a second delivery.
      const mergeable = new Map(canonicalRows.filter((doc) => {
        const data = doc.data();
        const originalAttemptId = data.simpleReceiptCaptureAttemptId;
        return (doc.id.startsWith("nvu_") || doc.id.startsWith("simple_")) && typeof originalAttemptId === "string" &&
          originalAttemptId !== attemptId && matches(data, doc.id, uid, jobId, companyId, contractId, originalAttemptId, amountCents) &&
          storedCurrencyMatches(data);
      }).map((doc) => [doc.id, String(doc.get("simpleReceiptCaptureAttemptId"))]));
      const guard = await checkProConsecutiveValue(db, tx, {uid,companyId,jobId,contractId,simulator:"global-truck",
        currency:canonicalCurrency,tripId,attemptKey:attemptId,capturedAt,receivedAt:auditNow,cents:amountCents,origin,destination,receiptHash:hash(text.trim()),contextEpoch:epoch,cycle,diagnostic:input.proCaptureDiagnostic,
        isMergeableDuplicate:(id) => mergeable.has(id)});
      if (guard?.blocked) return { blockedConsecutive:true as const };
      if (guard && "duplicateOf" in guard && guard.duplicateOf && mergeable.has(guard.duplicateOf)) {
        const originalTripId = guard.duplicateOf;
        tx.create(attemptRef, { fingerprint, tripId: originalTripId, jobId, driverId: uid,
          originalAttemptId: mergeable.get(originalTripId), duplicateCapture: true,
          progress: projection.confirmedTripCount, createdAt: time });
        return { registered: true, duplicate: true, duplicateCapture: true, tripId: originalTripId,
          progress: projection.confirmedTripCount, total, jobStatus: field(job, "status") };
      }
      const timing = proTimingAudit({ capturedAt, now:auditNow, cycle, origin, destination, amountCents,
        receiptHash:hash(text), prior:canonicalRows.map(doc=>doc.data()), diagnostic:input.proCaptureDiagnostic,
        legacyIncomplete:guard?.legacyIncomplete });
      const confirmedProgress = projection.confirmedTripCount + 1;
      const vehicleId = field(job, "vehicleId", "veiculoId");
      const trailerId = operationTrailerId(job, contract);
      const driverName = field(userDoc.data() || {}, "displayName", "name", "nome") || "Motorista";
      const trip = {
        tripId, canonicalTripId: tripId, empresaId: companyId, companyId,
        // Partnership trips belong to the executor's job, but the company ranking credits the contractor.
        ...partnershipTripFields(job),
        empresaNome: field(company, "companyName", "name", "nome") || "Empresa", motoristaId: uid, driverId: uid,
        motoristaNome: driverName, contratoId: contractId, contractId,
        contratoNumero: operationContractName(job, contract), contratoDescricao: operationContractName(job, contract),
        jobId, operationId: jobId, trabalhoId: jobId, origem: origin.trim(), destino: destination.trim(),
        valor: amountCents / 100, valorCents: amountCents,
        valorDeteccaoMetodo: "simple_native_ocr", valorDetectadoAutomaticamente: true,
        valorBloqueadoPorDeteccao: true, status: "concluida", recordStatus: "concluida",
        source: "gto_auto", registroAutomatico: true, automationSource: "simple-native-v1",
        criadoPor: uid, dataLancamento: time, completedAt: time, createdAt: time,
        ...(capturedAt ? { createdAtLocal: new Date(capturedAt).toISOString(), completedAtLocal: new Date(capturedAt).toISOString() } : {}),
        proTimingAudit: timing,
        serverValidatedAt: time, serverUpdatedAt: time, uploadedAt: time,
        syncStatus: "synced", offlineSyncStatus: "synced", operationProjectionVersion: 4,
        simulatorKey: "global-truck", simulatorId: "global-truck", simulatorCode: "GTO",
        simulatorName: "GTO", simuladorNome: "GTO", simuladorCodigo: "GTO",
        veiculoId: vehicleId, veiculoNome: field(job, "vehicleName", "veiculoNome") || String(input.vehicleName || "").slice(0, 120),
        reboqueId: trailerId, reboqueNome: field(job, "trailerName", "reboqueNome") || String(input.trailerName || "").slice(0, 120),
        simpleAutomation: true, simpleAutomationVersion: "v3-native-immediate",
        ...(canonicalCurrency ? { currency: canonicalCurrency, simpleReceiptCurrency: canonicalCurrency } : {}),
        currencyEvidenceVersion: 1, currencyEvidenceStatus, currencyEvidenceSource,
        simpleReceiptResultScreenConfirmed: true,
        simpleReceiptBonusEvidence: input.bonusEvidence, simpleReceiptConfidence: 1,
        simpleReceiptCapturedAt: capturedAt || 0,
        simpleReceiptCaptureAttemptId: attemptId, simpleReceiptCaptureContextEpoch: epoch,
        simpleReceiptHash: hash(text), idempotencyKey: `simple:${jobId}:${uid}:${attemptId}`,
        ...(eventKey ? { receiptEventKey: eventKey } : {}),
        simpleDuplicateGuardKey: `simple-value:${jobId}:${uid}:${amountCents}`,
        operationSlot, operationSlotKey: tripId, deterministicTripId: tripId,
        syncVersion: 1, clientUpdatedAt: Date.now(), nativeSubmission: true, nativeSubmissionVersion: 3,
      };
      tx.create(tripRef, trip);
      tx.create(slotRef, { jobId, operationId: jobId, trabalhoId: jobId, driverId: uid, companyId, contractId, operationSlot, tripId, schemaVersion: 4, createdAt: time });
      tx.update(jobRef, {
        ...managedOperationRevisionPatch(job),
        ...operationAwaitingCompletionPatch(job, contract, confirmedProgress, total),
        progress: confirmedProgress, lastValidatedTripId: tripId, progressUpdatedAt: time,
        operationReconciliationVersion: 4,
        operationProgressReconciled: true, operationProgressReconciledAt: time,
      });
      tx.create(attemptRef, { fingerprint, tripId, jobId, driverId: uid,
        progress: confirmedProgress, createdAt: time });
      if (eventRef) tx.create(eventRef, { fingerprint: eventFingerprint, tripId, attemptId,
        jobId, driverId: uid, companyId, createdAt: time });
      return { registered: true, duplicate: false, tripId, progress: confirmedProgress,
        total, jobStatus: confirmedProgress >= total ? "awaiting_completion" : field(job, "status"), reconciledLegacyPrint: false };
    });
    let result;
    try { result = await registerOnce(); }
    catch (error: any) {
      // Only the bare marker asks for a migration; the transaction has already ruled out every replay at that point.
      if (!(error instanceof functions.https.HttpsError) || error.message !== "OPERATION_RECONCILIATION_REQUIRED") throw error;
      await reconcileFirst();
      capacityReconciled = true;
      result = await registerOnce();
    }
    if ("blockedConsecutive" in result) return fail("failed-precondition", PRO_CONSECUTIVE_MESSAGE, "PRO_CONSECUTIVE_VALUE");
    functions.logger.info("gto_pro_registration", { decision: "duplicateCapture" in result ? "DUPLICATE_CAPTURE_MERGED" : result.duplicate ? "REPLAY" : "CREATED",
      reconciledLegacyPrint: Boolean(result.reconciledLegacyPrint) });
    return result;
  },
);
