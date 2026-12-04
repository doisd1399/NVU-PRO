import { createRequire } from "node:module";
import { IMG } from "./images.mjs";

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
export const PROJECT = "demo-nvu-v36-4-staging";
export const PASSWORD = "emulator-only-e2e";
/** Id da empresa DC. Padrão curto ("dc") para os testes de tela; a homologação funcional usa um id realista (>= 8 caracteres, como os ids reais do Firestore) via E2E_DC_ID. */
export const DC = process.env.E2E_DC_ID || "dc";

/** Cenário dos prints do usuário: DC Transportes (David dono e motorista, Murilo, Dudu), MATECOM (Thiago) e CTS. */
export const PEOPLE = {
  david: { name: "David Canto", photo: "/david.png", companyId: DC, role: "admin", roles: ["owner", "admin", "driver"] },
  murilo: { name: "Murilo Santos", photo: "/murilo.png", companyId: DC, role: "driver", roles: ["driver"], cover: "/murilo-cover.png" },
  dudu: { name: "Dudu TV", photo: "/dudu.png", companyId: DC, role: "driver", roles: ["driver"] },
  thiago: { name: "Thiago Caetano Da Silva", photo: "/thiago.png", companyId: "matecom", role: "driver", roles: ["driver"] },
  matowner: { name: "Marcos Mate", photo: "", companyId: "matecom", role: "admin", roles: ["owner", "admin", "driver"] },
  ctsowner: { name: "Carla CTS", photo: "", companyId: "cts", role: "admin", roles: ["owner", "admin", "driver"] },
  solo: { name: "Solo Autônomo", photo: "", companyId: "", role: "driver", roles: [] },
};
export const COMPANIES = {
  [DC]: { name: "DC Transportes", owner: "david", logo: "/dc-logo.png", cover: "/dc-cover.png", description: "Transportando o futuro por você." },
  matecom: { name: "MATECOM", owner: "matowner", logo: "/mat-logo.png", cover: "/mat-cover.png", description: "Fretes seguros em todo o Brasil." },
  cts: { name: "CTS", owner: "ctsowner", logo: "/cts-logo.png", cover: "", description: "" },
};
export const emailOf = uid => `${uid}@example.test`;


export async function seedScenario({ admin }) {
  const db = admin.firestore(), auth = admin.auth();
  const { periodsForDate } = require("./lib/rankingCalendar.js");
  const { refreshCompanyAccess } = require("./lib/companyAccess.js");
  const ts = admin.firestore.Timestamp.now();

  await db.doc("simulators/gto").set({ id: "gto", name: "GTO", active: true });
  for (const [id, person] of Object.entries(PEOPLE)) {
    try { await auth.deleteUser(id); } catch { /* ainda não existe */ }
    await auth.createUser({ uid: id, email: emailOf(id), password: PASSWORD, displayName: person.name, emailVerified: true });
    await db.doc(`users/${id}`).set({
      name: person.name, email: emailOf(id), role: person.role, roles: person.role === "admin" ? ["admin", "driver"] : ["driver"], status: "active",
      ...(person.companyId ? { companyId: person.companyId } : {}), profilePhotoURL: person.photo ? IMG(person.photo) : "", profilePhotoSource: "user_edit", profileNameSource: "user_edit",
      ...(person.cover ? { profileCoverURL: IMG(person.cover), profileCoverRevision: "r1" } : {}), whatsapp: "11999990000", isOnline: false, createdAt: ts,
    });
  }
  for (const [id, company] of Object.entries(COMPANIES)) {
    await db.doc(`frotas/${id}`).set({
      companyName: company.name, ownerId: company.owner, userId: company.owner, ownerName: PEOPLE[company.owner].name, simulatorId: "gto", simulatorName: "GTO", status: "active",
      logoUrl: IMG(company.logo), ...(company.cover ? { profileCoverURL: IMG(company.cover), profileCoverRevision: "c1" } : {}), ...(company.description ? { profileDescription: company.description } : {}), createdAt: ts,
    });
  }
  for (const [uid, person] of Object.entries(PEOPLE)) {
    if (!person.companyId) continue;
    await db.doc(`companyMembers/${uid}_${person.companyId}`).set({ userId: uid, companyId: person.companyId, roles: person.roles, role: person.roles.includes("admin") ? "admin" : "driver", status: "active", createdAt: ts });
  }
  for (const [uid, person] of Object.entries(PEOPLE)) if (person.companyId) await refreshCompanyAccess(db, uid, person.companyId);

  // Veículos e trabalhos atuais (card "Veículo atual").
  await db.doc("veiculos/v-murilo").set({ companyId: DC, name: "Iveco S Way", simulatorId: "gto" });
  await db.doc("trabalhos/j-murilo").set({ companyId: DC, driverId: "murilo", status: "active", vehicleId: "v-murilo", vehicleName: "Iveco S Way", simulatorId: "gto", assignedAt: new Date(), startedAt: new Date(), progress: 1, totalDeliveries: 6, contractName: "BLS - 30" });
  await db.doc("veiculos/v-thiago").set({ companyId: "matecom", name: "Scania R 540", simulatorId: "gto" });
  await db.doc("trabalhos/j-thiago").set({ companyId: "matecom", driverId: "thiago", status: "active", vehicleId: "v-thiago", vehicleName: "Scania R 540", simulatorId: "gto", assignedAt: new Date(), startedAt: new Date(), progress: 2, totalDeliveries: 8, contractName: "Frete 12" });
  await db.doc("rankingVehiclePhotos/murilo:gto:v-murilo").set({ userId: "murilo", simulatorId: "gto", vehicleId: "v-murilo", vehicleName: "Iveco S Way", url: IMG("/vehicle-murilo.png"), updatedAt: new Date() });
  await db.doc("rankingVehiclePhotos/thiago:gto:v-thiago").set({ userId: "thiago", simulatorId: "gto", vehicleId: "v-thiago", vehicleName: "Scania R 540", url: IMG("/vehicle-thiago.png"), updatedAt: new Date() });

  // Viagens concluídas e confirmadas pelo servidor (o servidor monta o agregado do ranking a partir delas, como em produção).
  // Murilo fica SEM viagens no período (estado vazio legítimo); Dudu e David (DC) e Thiago (MATECOM) têm viagens.
  const now = new Date(), trips = [];
  const mk = (id, driverId, driverName, companyId, companyName, cents, daysAgo) => {
    const when = new Date(now.getTime() - daysAgo * 3600_000 * 5);
    trips.push([id, { companyId, empresaId: companyId, driverId, motoristaId: driverId, userId: driverId, driverName, motoristaNome: driverName, companyName, empresaNome: companyName,
      status: "concluida", recordStatus: "concluida", origem: "Registro", destino: "Cruz do Oeste", origin: "Registro", destination: "Cruz do Oeste", valorCents: cents, currency: "BRL", moeda: "BRL", simulatorId: "gto",
      operationId: `op-${id}`, contractId: "ct-1", contractName: "BLS - 30", completedAt: admin.firestore.Timestamp.fromDate(when), dataFechamento: admin.firestore.Timestamp.fromDate(when), date: admin.firestore.Timestamp.fromDate(when),
      createdAt: admin.firestore.Timestamp.fromDate(when), serverValidatedAt: admin.firestore.Timestamp.fromDate(when), serverUpdatedAt: admin.firestore.Timestamp.fromDate(when), source: "gto_auto", uploadedAt: admin.firestore.Timestamp.fromDate(when) }]);
  };
  for (let i = 0; i < 8; i++) mk(`t-dudu-${i}`, "dudu", "Dudu TV", DC, "DC Transportes", 2_809_100, i);
  for (let i = 0; i < 4; i++) mk(`t-david-${i}`, "david", "David Canto", DC, "DC Transportes", 3_083_750, i);
  for (let i = 0; i < 9; i++) mk(`t-thiago-${i}`, "thiago", "Thiago Caetano Da Silva", "matecom", "MATECOM", 3_500_000, i);
  for (const [id, data] of trips) await db.doc(`historico_viagens/${id}`).set(data);
  const { ensureRankingAggregates } = require("./lib/rankingAggregates.js");
  // Os gatilhos do emulador somam cada viagem ao agregado em segundo plano; espera acalmar, zera e reconstrói do zero (sem contar em dobro).
  await waitTriggersDone(db, trips.length);
  for (const row of (await db.collection("ranking_aggregates").get()).docs) await row.ref.delete();
  for (const period of periodsForDate(new Date()).filter(p => p.type === "mes" || p.type === "semana"))
    await ensureRankingAggregates.run({ simulatorId: "gto", periodType: period.type, periodKey: period.key }, { auth: { uid: "david", token: {} } });
  return waitForPublicDocs(db);
}

/** Espera os gatilhos terem somado TODAS as viagens (mês), para depois zerar e reconstruir sem sobras em segundo plano. */
export async function waitTriggersDone(db, expected, timeoutMs = 120_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const rows = (await db.collection("ranking_aggregates").get()).docs.filter(row => row.get("periodType") === "mes");
    if (rows.some(row => Number(row.get("sourceTripCount")) >= expected)) break;
    await new Promise(resolve => setTimeout(resolve, 800));
  }
  await waitQuiet(db, 25_000, 90_000);
}

/** Espera os gatilhos do agregado acalmarem (mesma assinatura por 4 s seguidos). */
export async function waitQuiet(db, stableMs = 4000, timeoutMs = 60_000) {
  const signature = async () => (await db.collection("ranking_aggregates").get()).docs.map(row => `${row.id}:${row.get("sourceTripCount")}:${row.get("updatedAt")?.toMillis?.()}`).sort().join("|");
  const started = Date.now(); let last = await signature(), since = Date.now();
  while (Date.now() - started < timeoutMs) {
    await new Promise(resolve => setTimeout(resolve, 700));
    const now = await signature();
    if (now !== last) { last = now; since = Date.now(); } else if (Date.now() - since >= stableMs) return;
  }
}

/** Os perfis públicos são criados pelos gatilhos do servidor (emulados): espera até existirem. */
export async function waitForPublicDocs(db, timeoutMs = 45_000) {
  const started = Date.now();
  const need = [...Object.keys(PEOPLE).map(id => `public_users/${id}`), ...Object.keys(COMPANIES).map(id => `public_companies/${id}`)];
  for (;;) {
    const snaps = await Promise.all(need.map(path => db.doc(path).get()));
    const missing = need.filter((_, i) => !snaps[i].exists);
    if (!missing.length) return;
    if (Date.now() - started > timeoutMs) throw new Error(`Perfis públicos não criados pelos gatilhos: ${missing.join(", ")}`);
    await new Promise(resolve => setTimeout(resolve, 400));
  }
}
