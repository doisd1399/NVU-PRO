import { createHash } from "node:crypto";
import {
  canonicalTripField,
  isCanonicalConfirmedTrip,
} from "./isCanonicalConfirmedTrip";
import { type TripReward, rewardRate } from "./intelligenceModel";
import { REWARD_OFFERS } from "./rewardPolicy";
import { weekKeyBRT } from "./competitionPolicy";

type Data = FirebaseFirestore.DocumentData;
type Version = { time: number; pay?: TripReward };
type Trip = { id: string; data: Data; time: number };
type Credit = {
  cents: number;
  trips: number;
  releaseMs: number;
  freq: TripReward["freq"];
  first: number;
  last: number;
  /** viagens pagas em cada semana (segunda-feira, horário de Brasília) */
  weeks: Record<string, number>;
};
const validId = (s: unknown): s is string =>
  typeof s === "string" && !!s && !s.includes("/") && s !== "." && s !== "..";
/** Trabalho iniciado por uma missão ou fila: nasce com a regra combinada (missionReward), gravada pelo servidor. */
const queueJob = (job: Data) =>
  job.operationSource === "operational-queue-v1" &&
  job.operationalCommandVersion === 1 &&
  validId(job.queueId);
/** Parceria tem pagamento próprio entre as empresas. O avulso só recebe por versões gravadas para ele. */
const payable = (job: Data) =>
  job.partnership !== true &&
  !job.partnershipId &&
  [job.contractId, job.driverId, job.companyId].every(validId);

// A monthly amount is available to the first payroll after month-end in Brasília.
// Weekly amounts join the company's regular payroll, including manual runs.
export function releaseTime(time: number, freq: TripReward["freq"]) {
  if (freq === "Semanal") return 0;
  const local = new Date(time - 10800000);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1, 3);
}

// The count is capped per execution (including unpaid trips), never per contract across cycles.
export function projectMissionCredits(
  jobId: string,
  job: Data,
  history: Trip[],
  versions: Version[],
) {
  const credits = new Map<string, Credit>();
  const limit = job.contractSnapshot?.totalDeliveries ?? job.totalDeliveries;
  if (
    !payable(job) ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 9999
  )
    return credits;
  const scope = {
    operationId: jobId,
    driverId: job.driverId,
    companyId: job.companyId,
    contractId: job.contractId,
  };
  const timeline = versions.slice().sort((a, b) => a.time - b.time);
  let rule: TripReward | undefined = queueJob(job)
      ? job.missionReward
      : undefined,
    next = 0;
  const seen = new Set<string>(),
    slots = new Set<number>();
  for (const row of history
    .slice()
    .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id))) {
    if (seen.size >= limit) break;
    if (
      !Number.isFinite(row.time) ||
      row.time <= 0 ||
      !isCanonicalConfirmedTrip(row.data, scope)
    )
      continue;
    const key =
      canonicalTripField(
        row.data,
        "canonicalTripId",
        "tripId",
        "deterministicTripId",
        "idempotencyKey",
        "id",
      ) || row.id;
    const slot = row.data.operationSlot;
    if (seen.has(key) || slots.has(slot)) continue;
    if (Number.isSafeInteger(slot) && slot > 0) slots.add(slot);
    seen.add(key);
    while (next < timeline.length && timeline[next].time <= row.time)
      rule = timeline[next++].pay;
    const cents = rewardRate(rule);
    if (
      !rule ||
      !["Semanal", "Mensal"].includes(rule.freq) ||
      !Number.isSafeInteger(cents) ||
      cents <= 0 ||
      cents > 1_000_000
    )
      continue;
    const releaseMs = releaseTime(row.time, rule.freq);
    const id =
      "ni_" +
      createHash("sha256")
        .update(
          JSON.stringify([
            job.companyId,
            job.driverId,
            jobId,
            cents,
            rule.freq,
            releaseMs,
          ]),
        )
        .digest("hex");
    const group = credits.get(id) || {
      cents,
      trips: 0,
      releaseMs,
      freq: rule.freq,
      first: row.time,
      last: row.time,
      weeks: {},
    };
    group.trips++;
    group.last = row.time;
    const week = weekKeyBRT(row.time);
    group.weeks[week] = (group.weeks[week] || 0) + 1;
    credits.set(id, group);
  }
  return credits;
}

const sameWeeks = (saved: unknown, weeks: Record<string, number>) => {
  const before = (saved || {}) as Record<string, number>, keys = Object.keys(weeks);
  return keys.length === Object.keys(before).length && keys.every((key) => before[key] === weeks[key]);
};

// Rebuild from canonical history in a transaction. Never overwrite the payroll reservation.
// Job creation freezes initial terms. Edits are timestamped by Firestore, not by the device.
export async function syncMissionCredits(
  db: FirebaseFirestore.Firestore,
  jobId: string,
) {
  if (!validId(jobId)) return;
  await db.runTransaction(async (tx) => {
    const jobDoc = await tx.get(db.collection("trabalhos").doc(jobId));
    const job = jobDoc.data();
    if (!job || !payable(job)) return;
    const changes = await tx.get(
      db.collection(
        `operationalQueueSettings/${job.companyId}/missionRates/${job.contractId}/versions`,
      ),
    );
    const versions = changes.docs
      .filter(
        (d) =>
          (d.get("jobId")
            ? d.get("jobId") === jobId
            : queueJob(job) && d.get("queueId") === job.queueId) &&
          d.createTime.toMillis() >= (jobDoc.createTime?.toMillis() || 0),
      )
      .map((d) => ({
        time: d.createTime.toMillis(),
        pay: d.get("pay") as TripReward,
      }));
    if (!(queueJob(job) && job.missionReward?.on) && !versions.some((v) => v.pay.on)) return;
    const [trips, prior] = await Promise.all([
      tx.get(db.collection("historico_viagens").where("jobId", "==", jobId)),
      tx.get(db.collection(REWARD_OFFERS).where("missionJobId", "==", jobId)),
    ]);
    const credits = projectMissionCredits(
      jobId,
      job,
      trips.docs.map((d) => ({
        id: d.id,
        data: d.data(),
        time:
          d.get("serverValidatedAt")?.toMillis?.() || d.createTime.toMillis(),
      })),
      versions,
    );
    const before = new Map(prior.docs.map((d) => [d.id, d]));
    if (!before.size && !credits.size) return;
    const [user, company, settings] = await Promise.all([
      tx.get(db.doc("users/" + job.driverId)),
      tx.get(db.doc("frotas/" + job.companyId)),
      tx.get(db.doc("rewardSettings/" + job.companyId)),
    ]);
    // Reversals reduce only the calculated amount. Existing payments retain their audit trail.
    for (const [id, doc] of before) {
      if (!credits.has(id) && doc.get("totalCents") > 0)
        tx.update(doc.ref, {
          trips: 0,
          weekTrips: {},
          totalCents: 0,
          tripCents: 0,
          status: "cancelled",
          updatedAt: new Date(),
        });
    }
    for (const [id, line] of credits) {
      const prev = before.get(id);
      const totalCents = line.cents * line.trips;
      if (
        prev?.get("totalCents") === totalCents &&
        prev.get("status") === "accepted" &&
        sameWeeks(prev.get("weekTrips"), line.weeks)
      )
        continue;
      const name = [
        job.missionName || (job.intelligenceKind ? "Missão" : ""),
        job.contractName,
        line.freq,
      ]
        .filter(Boolean)
        .join(" · ");
      const data = {
        trips: line.trips,
        tripCents: totalCents,
        totalCents,
        status: "accepted",
        completedAtMs: line.last,
        weekTrips: line.weeks,
        updatedAt: new Date(),
      };
      if (prev) tx.update(prev.ref, data);
      else
        tx.create(db.collection(REWARD_OFFERS).doc(id), {
          ...data,
          schemaVersion: 1,
          payDay: settings.get("payDay") ?? null,
          missionJobId: jobId,
          missionReleaseMs: line.releaseMs,
          missionFrequency: line.freq,
          missionId: job.queueId || jobId,
          campaignId: id,
          jobId,
          companyId: job.companyId,
          contractId: job.contractId,
          driverId: job.driverId,
          companyName:
            company.get("companyName") || company.get("name") || "Empresa",
          driverName:
            user.get("name") || user.get("displayName") || "Motorista",
          name,
          contractName: job.contractName || name,
          vehicleName: job.vehicleName || "",
          vehicleId: job.vehicleId || "",
          startMs: line.first,
          acceptedAtMs: line.first,
          openEnded: true,
          createdAt: new Date(line.first),
          maxTripsPerDriver: 0,
          perTripCents: line.cents,
          settledCents: 0,
          goalCents: 0,
          bonusCents: 0,
          goalReached: true,
        });
    }
  });
}
