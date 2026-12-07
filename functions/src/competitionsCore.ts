/**
 * Competições — perfil competitivo, veículos favoritos e o ciclo do DESAFIO (convite → aceite → presença → início → encerramento).
 * Toda função recebe o banco e o ambiente (relógio, carimbo, portas), então roda igual no servidor e nos testes com banco simulado.
 * Regra de transação do Firestore: todas as leituras antes de qualquer escrita.
 */
import {
  COMPETITIONS, COMPETITION_INVITE_QUOTA, COMPETITION_PASSES, COMPETITION_PROFILES, LIMITS, allAccepted, allPresent, assertDistinct, assertModalitySize, changedAspects, digest, inviteLimitMessage, inviteQuota, memberList,
  normalizeFavoriteIds, normalizeTerms, preStartTransition, termsFingerprint, vehicleAllowed, PRE_START, emptyStats, isMaterialChange, proposalDeadline,
  isVehicleCategory, VEHICLE_CATEGORY_LABEL, type VehicleCategory,
  type CompetitionLike, type Member, type Modality, type Status, type Terms,
} from "./competitionPolicy";
import {
  loadDriver, loadManagedCompany, memberFrom, managersOf, notify, passRef, uidOf, writePassMove,
  type Context, type Data, type DB, type Env, type Loaded, type Tx,
} from "./competitionShared";
import { readCompanyAccess } from "./companyAccess";
import { pairCheck, pairKey, potEventTransition } from "./competitionMoney";
import { assertPaymentUsable, challengeMoneyDoc, moneyOf, pairRef, planChallengeMoney, readMoneySettings, readPaymentForHold, refundHolds, writeHold, type Hold, type MoneyDoc } from "./competitionMoneyOps";
import { fail, id, text } from "./operationalCommandPolicy";

const obj = (value: unknown): Data => value && typeof value === "object" && !Array.isArray(value) ? value as Data : {};
export const likeOf = (c: Data): CompetitionLike => ({ modality: c.modality, status: c.status, version: Number(c.version) || 1, members: c.members || {}, companyAuth: c.companyAuth || {}, terms: c.terms, ...(c.event?.capacity ? { capacity: Number(c.event.capacity) } : c.room?.capacity ? { capacity: Number(c.room.capacity) } : {}) });
const competitionRef = (db: DB, competitionId: string) => db.collection(COMPETITIONS).doc(competitionId);

// ───────────────────────── Perfil competitivo e favoritos ─────────────────────────
const profileDocId = (kind: "driver" | "company", subject: string) => `${kind}_${subject}`;

/** Categoria guardada na Garagem. Não há categoria padrão: quem não escolheu (Truck, Carreta ou Ônibus) fica sem categoria ("") até escolher. */
const categoryOf = (stored: unknown): VehicleCategory | "" => isVehicleCategory(stored) ? stored : "";
const CATEGORY_REQUIRED = "CATEGORY_REQUIRED: Escolha a categoria deste veículo (Truck, Carreta ou Ônibus) em Arena › Garagem.";

/**
 * Veículo da GARAGEM (favoritos do perfil) da pessoa: o único que vale em desafio com categoria. Confere que ele continua na frota da empresa
 * que a pessoa representa e não está em manutenção. Lê dentro da transação do chamador (leituras antes de qualquer escrita).
 */
async function garageVehicle(db: DB, tx: Tx, env: Env, uid: string, companyId: string, vehicleId: string): Promise<{ vehicleId: string; companyId: string; name: string; category: VehicleCategory; simulatorId: string; photoOwnerId: string }> {
  const [profile, vehicle, fleet] = await Promise.all([tx.get(db.collection(COMPETITION_PROFILES).doc(profileDocId("driver", uid))), tx.get(db.collection("veiculos").doc(vehicleId)), tx.get(db.collection("frotas").doc(companyId))]);
  const favorites: Data[] = Array.isArray(profile.get("favorites")) ? profile.get("favorites") : [];
  const entry = favorites.find(f => text(f.vehicleId) === vehicleId) ?? fail("failed-precondition", "Escolha um veículo da sua Garagem. Adicione veículos em Perfil competitivo > Garagem.");
  if (!vehicle.exists || text(vehicle.get("companyId")) !== companyId) fail("failed-precondition", "Este veículo não faz mais parte da frota da sua empresa.");
  if (text(vehicle.get("status")) === "maintenance" || vehicle.get("deleted") === true) fail("failed-precondition", "Este veículo está em manutenção ou foi removido da frota.");
  const simulatorId = await env.ports.simulatorOfCompany(fleet.data() || {}), category = categoryOf(entry.category) || fail("failed-precondition", CATEGORY_REQUIRED);
  return { vehicleId, companyId, name: text(vehicle.get("name")) || "Veículo", category, simulatorId, photoOwnerId: text(entry.ownerUid) || uid };
}
/** Veículo da Garagem guardado no participante: além do nome e da categoria, de quem é a foto e em qual simulador ela foi publicada,
 *  para o card do desafio ler a foto direto (sem consultar o perfil de cada participante). */
const preferredOf = (garage: Awaited<ReturnType<typeof garageVehicle>>): NonNullable<Member["preferredVehicle"]> =>
  ({ vehicleId: garage.vehicleId, name: garage.name, category: garage.category, ...(garage.photoOwnerId ? { photoOwnerId: garage.photoOwnerId } : {}), ...(garage.simulatorId ? { simulatorId: garage.simulatorId } : {}) });
const mismatch = (category: VehicleCategory): string => `Este desafio é de ${VEHICLE_CATEGORY_LABEL[category]}: escolha na sua Garagem um veículo dessa categoria.`;

/** Define (substitui) os até 3 veículos favoritos. Guarda só REFERÊNCIAS: o cadastro da frota não é duplicado. */
export async function setFavorites(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input);
  const kind = raw.kind === "company" ? "company" : raw.kind === "driver" ? "driver" : fail("invalid-argument", "Informe se o perfil é de motorista ou de empresa.");
  const vehicleIds = normalizeFavoriteIds(raw.vehicleIds);
  const companyId = kind === "company" ? id(raw.companyId, "Empresa") : "";
  return db.runTransaction(async tx => {
    const subject = kind === "company" ? companyId : uid;
    const ref = db.collection(COMPETITION_PROFILES).doc(profileDocId(kind, subject));
    const [profile, vehicles] = await Promise.all([tx.get(ref), Promise.all(vehicleIds.map(vehicleId => tx.get(db.collection("veiculos").doc(vehicleId))))]);
    let owningCompany = companyId;
    if (kind === "company") await loadManagedCompany(db, tx, context, companyId);
    else {
      const user = (await tx.get(db.collection("users").doc(uid))).data() || {};
      owningCompany = text(user.companyId);
      const access = owningCompany ? await readCompanyAccess(db, tx, uid, owningCompany) : null;
      if (!access || !access.active || !access.roles.includes("driver")) fail("failed-precondition", "Você precisa ter vínculo ativo com uma empresa para destacar veículos da frota.");
    }
    vehicles.forEach((snap, index) => {
      if (!snap.exists) fail("not-found", "Um dos veículos não foi encontrado na frota.");
      if (text(snap.get("companyId")) !== owningCompany) fail("permission-denied", "Só é possível destacar veículos da frota cadastrada da empresa.");
      if (text(snap.get("status")) === "maintenance" || snap.get("deleted") === true) fail("failed-precondition", `O veículo ${text(snap.get("name")) || vehicleIds[index]} não está disponível na frota.`);
    });
    const base = profile.exists ? profile.data() || {} : { kind, subjectId: subject, stats: emptyStats() };
    const chosen = obj(raw.categories), previous: Data[] = Array.isArray(base.favorites) ? base.favorites : [];
    const favorites = vehicleIds.map(vehicleId => {
      const before = previous.find((f: Data) => f.vehicleId === vehicleId), wanted = chosen[vehicleId];
      if (wanted !== undefined && wanted !== null && wanted !== "" && !isVehicleCategory(wanted)) fail("invalid-argument", "Categoria inválida: escolha Truck, Carreta ou Ônibus.");
      // Sem categoria padrão: veículo novo na Garagem precisa da escolha da pessoa; um que já estava guarda a categoria escolhida antes.
      const category = isVehicleCategory(wanted) ? wanted : categoryOf(before?.category) || fail("invalid-argument", "CATEGORY_REQUIRED: Escolha a categoria (Truck, Carreta ou Ônibus) de cada veículo da Garagem.");
      return { vehicleId, companyId: owningCompany, ownerUid: uid, addedAtMs: before?.addedAtMs || env.now, category };
    });
    tx.set(ref, { ...base, kind, subjectId: subject, favorites, updatedAtMs: env.now }, { merge: false });
    return { success: true, favorites: favorites.map(f => f.vehicleId), categories: Object.fromEntries(favorites.map(f => [f.vehicleId, f.category])) };
  });
}

/** Perfil competitivo lido por qualquer participante autenticado: identidade pública, estatísticas HOMOLOGADAS e favoritos resolvidos agora. */
export async function getCompetitiveProfile(db: DB, context: Context, input: unknown, env: Env) {
  uidOf(context);
  const raw = obj(input), kind = raw.kind === "company" ? "company" : raw.kind === "driver" ? "driver" : fail("invalid-argument", "Informe se o perfil é de motorista ou de empresa.");
  const subject = id(raw.id, "Perfil");
  const found = kind === "driver" ? (await db.collection("public_users").doc(subject).get()).data() : (await db.collection("public_companies").doc(subject).get()).data();
  const identity: Data = found && found.deleted !== true ? found : fail("not-found", "O perfil não foi encontrado.");
  const profile = (await db.collection(COMPETITION_PROFILES).doc(profileDocId(kind, subject)).get()).data() || {};
  const stats = profile.stats && typeof profile.stats === "object" ? profile.stats as Data : null;
  const companyId = kind === "company" ? subject : text(identity.companyId);
  const company = companyId ? (await db.collection("public_companies").doc(companyId).get()).data() || {} : {};
  const refs: Data[] = Array.isArray(profile.favorites) ? profile.favorites.slice(0, LIMITS.maxFavorites) : [];
  const favorites = await Promise.all(refs.map(async ref => {
    const vehicle = (await db.collection("veiculos").doc(text(ref.vehicleId)).get()).data();
    // Referência que deixou de valer (veículo removido ou de outra empresa): aparece como indisponível, nunca com dados antigos.
    if (!vehicle || text(vehicle.companyId) !== text(ref.companyId) || text(ref.companyId) !== companyId) return { vehicleId: text(ref.vehicleId), available: false };
    const fleet = (await db.collection("frotas").doc(text(ref.companyId)).get()).data() || {}, simulatorId = await env.ports.simulatorOfCompany(fleet);
    return {
      vehicleId: text(ref.vehicleId), available: true, name: text(vehicle.name), paintCode: text(vehicle.paintCode), status: text(vehicle.status), category: categoryOf(ref.category),
      companyId: text(ref.companyId), companyName: text(fleet.companyName) || text(fleet.name) || text(fleet.fleetName), simulatorId, photoOwnerId: text(ref.ownerUid),
    };
  }));
  const completed = Number(stats?.completed) || 0;
  return {
    success: true, kind, id: subject, name: text(kind === "driver" ? identity.name : identity.companyName || identity.name || identity.fleetName), photoURL: text(kind === "driver" ? identity.profilePhotoURL : identity.logoUrl || identity.logoURL || identity.companyLogoURL),
    description: kind === "company" ? text(identity.profileDescription) : "", companyId, companyName: text(company.companyName) || text(company.name) || text(company.fleetName),
    debut: completed === 0,
    stats: completed > 0 ? { completed, wins: Number(stats?.wins) || 0, losses: Number(stats?.losses) || 0, draws: Number(stats?.draws) || 0 } : null,
    recent: completed > 0 && Array.isArray(stats?.recent) ? (stats!.recent as Data[]).slice(0, LIMITS.recentResults) : [], favorites,
  };
}

// ───────────────────────── Desafio: criação ─────────────────────────
type Slot = { loaded: Loaded; team: "" | "A" | "B"; representative: boolean };

/** Cria o desafio e RESERVA o passe do criador na mesma transação. O pedido (requestId) é fixo: repetir devolve o mesmo desafio. */
export async function createChallenge(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input);
  const modality = text(raw.modality) as Modality;
  if (!["duel", "pairs", "companies"].includes(modality)) fail("invalid-argument", "Escolha a modalidade do desafio.");
  const requestId = id(raw.requestId, "Pedido");
  // Sala aberta: o desafio nasce só com quem criou e procura o adversário entre pessoas reais (só duelo). O veículo vem da Garagem.
  const openRoom = raw.open === true, wantedVehicle = text(raw.vehicleId);
  if (openRoom && modality !== "duel" && modality !== "pairs") fail("invalid-argument", "A sala que procura adversário existe para duelo e dupla. Em empresas, convide.");
  if (openRoom && Array.isArray(raw.opponentIds) && raw.opponentIds.length) fail("invalid-argument", "Sala aberta não leva adversário escolhido: ou procura, ou convida.");
  if (openRoom && !wantedVehicle) fail("invalid-argument", "Escolha o veículo da sua Garagem para abrir a sala.");
  const competitionId = `ch_${digest([uid, requestId]).slice(0, 40)}`;
  // Desafio com valor: nível e pagamento do criador (o valor retido sai deste pagamento). Sem `money` o desafio é como sempre foi (usa um passe).
  const moneyIn = raw.money && typeof raw.money === "object" && !Array.isArray(raw.money) ? obj(raw.money) : null;
  const plan = moneyIn ? await planChallengeMoney(db, uid, moneyIn, modality) : null;
  const outcome = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId);
    const existing = await tx.get(ref);
    // Fingerprint do que o criador pediu: o mesmo pedido com outros dados é recusado, o mesmo pedido repetido devolve o mesmo desafio.
    const fingerprint = digest([uid, modality, raw.opponentIds, raw.partnerId, raw.companies, raw.companyId, raw.representativeId, raw.terms, ...(plan ? [plan.tierId, plan.paymentId] : []), ...(openRoom || wantedVehicle ? ["room", openRoom, wantedVehicle] : [])]);
    if (existing.exists) { if (existing.get("createdBy") !== uid || existing.get("fingerprint") !== fingerprint) fail("failed-precondition", "Este pedido já foi utilizado com outros dados."); return { competitionId, replayed: true, notify: null }; }

    const slots: Slot[] = [];
    let companyAuth: Data = {}, garage: Awaited<ReturnType<typeof garageVehicle>> | null = null;
    if (modality === "companies") {
      const ownCompanyId = id(raw.companyId, "Sua empresa");
      await loadManagedCompany(db, tx, context, ownCompanyId);
      const others: Data[] = Array.isArray(raw.companies) ? raw.companies : [];
      const reps = [{ companyId: ownCompanyId, representativeId: text(raw.representativeId) || uid }, ...others.map(item => ({ companyId: id(obj(item).companyId, "Empresa"), representativeId: id(obj(item).representativeId, "Representante") }))];
      for (const item of reps) slots.push({ loaded: await loadDriver(db, tx, env, item.representativeId, item.companyId), team: "", representative: true });
      assertDistinct(slots.map(s => s.loaded.uid), slots.map(s => s.loaded.companyId), modality);
      companyAuth = { [ownCompanyId]: { status: "authorized", byUid: uid, atMs: env.now, version: 1 } };
    } else {
      const creator = await loadDriver(db, tx, env, uid);
      slots.push({ loaded: creator, team: modality === "pairs" ? "A" : "", representative: false });
      const opponents: string[] = (Array.isArray(raw.opponentIds) ? raw.opponentIds : []).map((x: unknown) => id(x, "Adversário"));
      const partner = modality === "pairs" ? id(raw.partnerId, "Parceiro de dupla") : "";
      // Garagem, parceiro e adversários são lidos AO MESMO TEMPO (antes eram um depois do outro): o pedido responde mais rápido.
      const [garageRead, ...others] = await Promise.all([
        wantedVehicle ? garageVehicle(db, tx, env, uid, creator.companyId, wantedVehicle) : Promise.resolve(null),
        ...(partner ? [loadDriver(db, tx, env, partner)] : []), ...opponents.map(opponent => loadDriver(db, tx, env, opponent)),
      ]);
      garage = garageRead;
      others.forEach((loaded, index) => slots.push({ loaded: loaded as Loaded, team: modality === "pairs" ? (partner && index === 0 ? "A" : "B") : "", representative: false }));
      assertDistinct(slots.map(s => s.loaded.uid), slots.map(s => s.loaded.companyId), modality);
    }
    if (!openRoom) assertModalitySize(modality, slots.length);
    // Sala em dupla: nasce com a dupla de quem abriu (você + parceiro, equipe A); a dupla adversária (equipe B) entra sozinha, uma pessoa por vez.
    else if (modality === "pairs" && slots.length !== 2) fail("invalid-argument", "Para abrir uma sala em dupla, escolha o seu parceiro.");
    const creatorSlot = slots.find(s => s.loaded.uid === uid) || slots[0];
    // A categoria dos termos vem do veículo da Garagem do criador (nunca do que o aparelho mandar).
    const terms = normalizeTerms({ ...obj(raw.terms), simulatorId: creatorSlot.loaded.simulatorId, vehicleCategory: garage?.category }, env.now, undefined, { minDurationMs: Math.min(LIMITS.challengeMinDurationMs, plan?.minDurationMs ?? Infinity) });
    if (plan && terms.mode === "revenue") fail("failed-precondition", "O dinheiro vale em Mais viagens e Corrida. Em Faturamento o desafio segue sem valor.");
    for (const slot of slots) if (slot.loaded.simulatorId !== terms.simulatorId) fail("failed-precondition", `${slot.loaded.name} compete em outro simulador (${slot.loaded.companyName}).`);

    // Passe do criador: o indicado ou o primeiro disponível. Reservar já grava o vínculo; o consumo só acontece no início.
    // Desafio com valor NÃO usa passe: a taxa já vem do valor retido.
    const wantedPass = text(raw.passId), quotaRef = db.collection(COMPETITION_INVITE_QUOTA).doc(uid);
    const opposing: [string, string][] = [];
    if (plan) for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) if (modality !== "pairs" || slots[i].team !== slots[j].team) opposing.push([slots[i].loaded.uid, slots[j].loaded.uid]);
    const [passSnap, open, quotaSnap, paySnap, pairSnaps] = await Promise.all([
      plan ? Promise.resolve(null) : wantedPass ? tx.get(passRef(db, wantedPass)) : tx.get(db.collection(COMPETITION_PASSES).where("ownerId", "==", uid).where("state", "==", "available").limit(1)),
      tx.get(db.collection(COMPETITIONS).where("createdBy", "==", uid).where("status", "in", ["invited", "confirmed"]).limit(6)),
      tx.get(quotaRef),
      plan ? readPaymentForHold(tx, db, plan.paymentId) : Promise.resolve(null),
      Promise.all(opposing.map(([a, b]) => tx.get(pairRef(db, pairKey(a, b))))),
    ]);
    const found = !passSnap ? undefined : "docs" in passSnap ? passSnap.docs[0] : passSnap.exists ? passSnap : undefined;
    const passDoc = plan ? null : found && found.exists && text(found.get("ownerId")) === uid ? found : fail("failed-precondition", "PASS_REQUIRED: Você precisa de um passe de organização disponível para criar o desafio.");
    if (plan) assertPaymentUsable(paySnap!, { uid, purpose: "stake", amountCents: plan.stakeCents, environment: plan.environment });
    const pairWrites = plan ? opposing.map(([a, b], index) => {
      const check = pairCheck(pairSnaps[index].get("entries"), env.now, competitionId, plan.limits);
      return check.ok ? { ref: pairRef(db, pairKey(a, b)), entries: check.entries } : fail("resource-exhausted", check.message);
    }) : [];
    if (open.size >= 5) fail("resource-exhausted", "Você já tem 5 desafios aguardando resposta ou início.");
    // Convites: no máximo 5 motoristas a cada 30 minutos. O pedido repetido (replay) já saiu acima e não gasta a cota.
    const quota = inviteQuota(quotaSnap.get("entries"), env.now, slots.filter(s => s.loaded.uid !== uid).length);
    const quotaEntries = quota.ok ? quota.entries : fail("resource-exhausted", inviteLimitMessage(quota.used, quota.retryAtMs, env.now));

    const members: Record<string, Member> = {};
    for (const slot of slots) {
      const own = slot.loaded.uid === uid;
      members[slot.loaded.uid] = memberFrom(slot.loaded, { team: slot.team, representative: slot.representative, response: own ? "accepted" : "pending", acceptedVersion: own ? 1 : 0, ...(own && garage ? { preferredVehicle: preferredOf(garage) } : {}) });
    }
    const participantIds = Object.keys(members);
    const title = openRoom ? (modality === "pairs" ? `${slots[0].loaded.name} + ${slots[1].loaded.name} · procurando dupla adversária` : `${slots[0].loaded.name} · procurando adversário`) : modality === "duel" ? `${slots[0].loaded.name} × ${slots[1].loaded.name}` : modality === "pairs" ? "Dupla × Dupla" : slots.map(s => s.loaded.companyName).join(" × ");
    const doc: Data = {
      schemaVersion: 1, kind: "challenge", modality, status: "invited", title, createdBy: uid, createdAtMs: env.now, updatedAtMs: env.now, fingerprint,
      version: 1, terms, startsAtMs: terms.startsAtMs, endsAtMs: terms.endsAtMs, simulatorId: terms.simulatorId,
      members, participantIds, invitedIds: [], companyIds: [...new Set(slots.map(s => s.loaded.companyId))], companyAuth,
      acceptedVersions: [], proposal: null, passes: passDoc ? { [uid]: passDoc.id } : {}, event: null, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null,
      // Sala aberta: `open` é o que a busca consulta; `room.capacity` impede o início enquanto o adversário não entrou.
      open: openRoom, ...(openRoom ? { room: { capacity: modality === "pairs" ? 4 : 2, openedAtMs: env.now } } : {}),
    };
    // O valor do criador fica RETIDO no ato do convite; o do convidado, quando ele aceitar.
    if (plan) doc.money = challengeMoneyDoc(plan, { [uid]: writeHold(tx, db, env, paySnap!, competitionId, uid, plan.environment) });
    tx.create(ref, doc);
    tx.set(quotaRef, { entries: quotaEntries, updatedAtMs: env.now });
    for (const w of pairWrites) tx.set(w.ref, { entries: w.entries, updatedAtMs: env.now });
    if (passDoc) writePassMove(tx, passDoc.ref, passDoc.data() || {}, "reserve", competitionId, env);
    return { competitionId, replayed: false, notify: { slots, creatorName: creatorSlot.loaded.name, uid, title, modality } };
  });
  if (outcome.notify) await notifyInvites(db, env, competitionId, outcome.notify);
  return { success: true, competitionId, replayed: outcome.replayed };
}

async function notifyInvites(db: DB, env: Env, competitionId: string, info: { slots: Slot[]; creatorName: string; uid: string; title: string; modality: Modality }) {
  // Os avisos saem todos juntos (antes um participante por vez).
  await Promise.all(info.slots.map(async slot => {
    if (slot.loaded.uid !== info.uid) await notify(db, env, [slot.loaded.uid], { type: "COMPETITION_INVITE", competitionId, title: "Convite para competição", message: `${info.creatorName} convidou você para ${info.title}. Veja as condições e responda.`, companyId: slot.loaded.companyId });
    if (info.modality === "companies") {
      const managers = (await managersOf(db, slot.loaded.companyId)).filter(m => m !== info.uid);
      await notify(db, env, managers, { type: "COMPETITION_AUTH", competitionId, title: "Autorize a representação", message: `${slot.loaded.name} foi indicado para representar ${slot.loaded.companyName} em ${info.title}. Autorize ou recuse.`, companyId: slot.loaded.companyId, target: "corporate" });
    }
  }));
}

// ───────────────────────── Passes e transição de estado antes do início ─────────────────────────
type PassSnaps = { uid: string; passId: string; snap: FirebaseFirestore.DocumentSnapshot }[];
async function readPasses(tx: Tx, db: DB, c: Data): Promise<PassSnaps> {
  const entries = Object.entries((c.passes || {}) as Record<string, string>);
  return Promise.all(entries.map(async ([uid, passId]) => ({ uid, passId, snap: await tx.get(passRef(db, passId)) })));
}

/**
 * Passe de quem ACEITA um desafio sem valor (1.0.678): o convidado também usa um passe, como o criador. Vale no duelo e na dupla; em empresas
 * quem responde é o representante e a gestão autoriza, e no desafio com valor o pagamento do nível já cobre a entrada. Sem passe disponível
 * a resposta é `PASS_REQUIRED` (o app leva a pessoa a obter o passe e voltar ao convite, que continua valendo até o prazo).
 */
const inviteeNeedsPass = (c: Data, money: unknown, uid: string): boolean => c.kind === "challenge" && !money && c.modality !== "companies" && !(c.passes || {})[uid];
async function readInviteePass(tx: Tx, db: DB, uid: string, wanted: unknown): Promise<FirebaseFirestore.DocumentSnapshot> {
  const chosen = text(wanted);
  const snap = chosen ? await tx.get(passRef(db, chosen)) : (await tx.get(db.collection(COMPETITION_PASSES).where("ownerId", "==", uid).where("state", "==", "available").limit(1))).docs[0];
  if (!snap || !snap.exists || text(snap.get("ownerId")) !== uid || snap.get("state") !== "available") fail("failed-precondition", "PASS_REQUIRED: Para aceitar este desafio você precisa de um passe disponível. Obtenha o passe e volte: o convite continua esperando.");
  return snap;
}
/** Reserva o passe de quem aceitou, depois que `settle` decidiu o estado: se o desafio já terminou (prazo vencido), o passe não é tocado. */
function reserveInviteePass(tx: Tx, env: Env, ref: FirebaseFirestore.DocumentReference, c: Data, uid: string, pass: FirebaseFirestore.DocumentSnapshot, status: Status): void {
  if (["cancelled", "declined", "expired", "live"].includes(status)) return;
  writePassMove(tx, pass.ref, pass.data() || {}, "reserve", ref.id, env);
  tx.update(ref, { passes: { ...(c.passes || {}), [uid]: pass.id } });
}

/** Aplica a transição natural do estado (aceites, presença, horário, expiração) e mexe nos passes: consome ao começar, libera ao encerrar sem começar. */
export function settle(tx: Tx, env: Env, ref: FirebaseFirestore.DocumentReference, c: Data, passes: PassSnaps, extra: Data = {}, db?: DB): { status: Status; changed: boolean; reason: string } {
  const merged = { ...c, ...extra }, money = (extra.money ?? c.money) as MoneyDoc | undefined;
  // Evento com pote acontece com qualquer número de inscritos entre o mínimo e as vagas (as regras de vagas fixas não valem).
  const pot = money?.kind === "event" && c.kind === "event" ? potEventTransition(likeOf(merged) as never, Number(money.minParticipants) || 1, env.now) : null;
  const next = pot ? { status: pot.status, reason: pot.reason } : preStartTransition(likeOf(merged), env.now, Number(c.createdAtMs) || env.now, { ignoreInviteTtl: c.kind === "event" });
  const patch: Data = { ...extra, updatedAtMs: env.now };
  if (next.status === "live") {
    for (const p of passes) if (p.snap.exists) writePassMove(tx, p.snap.ref, p.snap.data() || {}, "consume", ref.id, env);
    patch.status = "live"; patch.startedAtMs = env.now;
    // Quem não confirmou presença sai do evento com pote e o valor volta para a carteira (sem taxa).
    if (pot && pot.drop.length && money && db) {
      const members = { ...(merged.members as Record<string, Member>) }; for (const uid of pot.drop) delete members[uid];
      patch.members = members; patch.participantIds = Object.keys(members); patch.companyIds = [...new Set(Object.values(members).map(m => m.companyId))];
      patch.money = refundHolds(tx, db, env, ref.id, money, pot.drop);
    }
  } else if (["cancelled", "declined", "expired"].includes(next.status)) {
    for (const p of passes) if (p.snap.exists && (p.snap.get("state") === "reserved")) writePassMove(tx, p.snap.ref, p.snap.data() || {}, "release", ref.id, env);
    patch.status = next.status; patch.closedReason = next.reason; patch.endedAtMs = env.now;
    // Competição com valor que não aconteceu (recusa, prazo, presença, evento abaixo do mínimo): TODAS as retenções voltam para a carteira, sem taxa.
    if (money && db) patch.money = refundHolds(tx, db, env, ref.id, money);
  } else patch.status = next.status;
  tx.update(ref, patch);
  return { status: patch.status as Status, changed: patch.status !== c.status, reason: next.reason };
}

async function announce(db: DB, env: Env, competitionId: string, c: Data, status: Status, reason: string) {
  const everyone = Object.keys(c.members || {});
  if (status === "confirmed") await notify(db, env, everyone, { type: "COMPETITION_CONFIRMED", competitionId, refKey: `${competitionId}_v${c.version}`, title: "Desafio confirmado", message: `Todos aceitaram ${c.title}. Confirme sua presença e o veículo antes do início.` });
  else if (status === "live") await notify(db, env, everyone, { type: "COMPETITION_STARTED", competitionId, title: "Desafio começou", message: `${c.title} começou. Suas viagens válidas já contam.` });
  else if (["cancelled", "declined", "expired"].includes(status)) {
    const why = status === "declined" ? "Um participante recusou." : status === "expired" ? "O prazo para os aceites acabou." : reason === "presence_missing" ? "Nem todos confirmaram presença a tempo." : reason === "below_minimum" ? "O evento não atingiu o mínimo de inscritos." : "A competição foi cancelada.";
    const back = c.money ? "O valor pago voltou para a sua carteira da Arena." : "Os passes reservados foram liberados.";
    await notify(db, env, everyone, { type: "COMPETITION_CANCELLED", competitionId, title: c.kind === "event" ? "Evento cancelado" : "Desafio cancelado", message: `${c.title}: ${why} ${back}` });
  }
}

/** Proposta que passou do prazo (24 h ou 10 min antes do início): sai do desafio sem mudar nada; a versão vigente continua valendo. */
function expiredProposalPatch(c: Data, env: Env): Data | null {
  const proposal = c.proposal as Data | null;
  if (!proposal || env.now < proposalDeadline(proposal, c.terms)) return null;
  return { proposal: null, invitedIds: [], lastProposal: { id: text(proposal.id), status: "expired", by: "", atMs: env.now } };
}
async function announceExpiredProposal(db: DB, env: Env, competitionId: string, c: Data) {
  const proposal = (c.proposal || {}) as Data, incoming = ((proposal.replace || []) as Data[]).map(r => text(r.to));
  await notify(db, env, [...Object.keys(c.members || {}), ...incoming], { type: "COMPETITION_PROPOSAL_EXPIRED", competitionId, refKey: `${competitionId}_${text(proposal.id)}`,
    target: c.modality === "companies" ? "corporate" : "driver", title: "Proposta expirada", message: `A proposta de alteração de ${text(c.title) || "o desafio"} expirou sem o aceite de todos. As condições atuais continuam valendo.` });
}
/** Gestão das empresas que precisam autorizar de novo a representação (alteração material ou troca de representante). */
async function announceReauthorization(db: DB, env: Env, competitionId: string, c: Data, version: number, companyIds: string[]) {
  for (const companyId of companyIds) {
    const managers = await managersOf(db, companyId);
    await notify(db, env, managers, { type: "COMPETITION_AUTH", competitionId, refKey: `${competitionId}_v${version}_${companyId}`, companyId, target: "corporate",
      title: "Autorize a nova versão", message: `${text(c.title) || "O desafio"} mudou (versão ${version}). Confira as novas condições e autorize de novo a representação da sua empresa.` });
  }
}

// ───────────────────────── Responder, autorizar, propor, confirmar presença, cancelar ─────────────────────────
export async function respondToChallenge(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição"), decision = text(raw.decision);
  if (!["accept", "decline"].includes(decision)) fail("invalid-argument", "Resposta inválida (aceitar ou recusar).");
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {}, me = (c.members || {})[uid] as Member | undefined;
    if (!me) fail("permission-denied", "Você não participa desta competição.");
    if (c.kind !== "challenge") fail("failed-precondition", "Eventos usam a inscrição, não o convite de desafio.");
    if (!PRE_START.includes(c.status)) { if (c.status === "declined" && decision === "decline" && me!.response === "declined") return { c, status: c.status as Status, changed: false, reason: "", replayed: true }; fail("failed-precondition", "Esta competição não aceita mais respostas."); }
    if (c.proposal) fail("failed-precondition", "Há uma proposta de alteração aguardando: responda a ela primeiro.");
    const next = decision === "accept" ? "accepted" : "declined";
    // Desafio com categoria (Truck, Carreta ou Ônibus): quem aceita escolhe, na sua Garagem, um veículo DESSA categoria (pode ser outro modelo).
    const category = c.modality === "companies" ? undefined : (c.terms as Terms | undefined)?.vehicleCategory;
    const replay = me!.response === next && (decision === "decline" || me!.acceptedVersion === c.version);
    let garage: Awaited<ReturnType<typeof garageVehicle>> | null = null;
    if (category && decision === "accept" && !replay) {
      garage = await garageVehicle(db, tx, env, uid, me!.companyId, id(raw.vehicleId, "Veículo da Garagem"));
      if (garage.category !== category) fail("failed-precondition", mismatch(category));
    }
    const passes = await readPasses(tx, db, c);
    if (replay) return { c, status: c.status as Status, changed: false, reason: "", replayed: true };
    // Desafio com valor: aceitar É pagar. O valor do convidado é retido agora (pagamento confirmado, do valor do nível); recusar não pede nada.
    const money = moneyOf(c);
    let paySnap: FirebaseFirestore.DocumentSnapshot | null = null;
    if (money && decision === "accept" && money.holds[uid]?.state !== "held") {
      if (!text(raw.paymentId)) fail("failed-precondition", "PAYMENT_REQUIRED: Este desafio tem valor. Pague para aceitar.");
      paySnap = await readPaymentForHold(tx, db, text(raw.paymentId));
      assertPaymentUsable(paySnap, { uid, purpose: "stake", amountCents: Number(money.stakeCents), environment: money.environment });
    }
    // Sem valor, aceitar usa um passe do convidado (reservado agora, consumido só quando o desafio começa, liberado se ele não acontecer).
    const ownPass = decision === "accept" && inviteeNeedsPass(c, money, uid) ? await readInviteePass(tx, db, uid, raw.passId) : null;
    const members = { ...c.members, [uid]: { ...me, response: next, acceptedVersion: decision === "accept" ? c.version : me!.acceptedVersion, ...(garage ? { preferredVehicle: preferredOf(garage) } : {}) } };
    const holds: Record<string, Hold> | null = money && paySnap ? { ...money.holds, [uid]: writeHold(tx, db, env, paySnap, competitionId, uid, money.environment) } : null;
    const moved = settle(tx, env, ref, c, passes, { members, ...(money && holds ? { money: { ...money, holds } } : {}) }, db);
    if (ownPass) reserveInviteePass(tx, env, ref, c, uid, ownPass, moved.status);
    return { ...moved, c: { ...c, members }, replayed: false };
  });
  if (!result.replayed) {
    await notify(db, env, [text(result.c.createdBy)].filter(x => x !== uid), { type: "COMPETITION_RESPONSE", competitionId, refKey: `${competitionId}_${uid}_${decision}`, target: result.c.modality === "companies" ? "corporate" : "driver", title: decision === "accept" ? "Convite aceito" : "Convite recusado", message: `${(result.c.members || {})[uid]?.name || "Um participante"} ${decision === "accept" ? "aceitou" : "recusou"} ${result.c.title}.` });
    if (result.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
  }
  return { success: true, status: result.status, replayed: result.replayed };
}

/**
 * Entra numa SALA ABERTA (desafio de duelo que procura adversário). Quem entra aceita, de uma vez, as condições da sala: simulador igual,
 * veículo da sua Garagem da MESMA categoria (pode ser outro modelo) e, se a sala tem valor, o pagamento do nível. Preenchida a vaga a sala fecha
 * e o desafio segue o caminho de sempre (confirmar presença e veículo, começar no horário).
 */
export async function joinChallengeRoom(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Sala"), wanted = id(raw.vehicleId, "Veículo da Garagem");
  const settings = await readMoneySettings(db);
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A sala não existe mais.");
    const c = snap.data() || {}, mine = (c.members || {})[uid] as Member | undefined;
    if (c.kind === "challenge" && text(c.createdBy) === uid) fail("failed-precondition", "Esta sala é sua: aguarde um adversário entrar ou cancele para abrir outra.");
    if (mine && c.kind === "challenge") return { c, status: c.status as Status, changed: false, reason: "", replayed: true };
    if (c.kind !== "challenge" || c.open !== true || c.status !== "invited") fail("failed-precondition", "Esta sala já foi preenchida ou fechada.");
    const terms = c.terms as Terms;
    if (env.now >= terms.startsAtMs) fail("failed-precondition", "O horário desta sala já passou.");
    const loaded = await loadDriver(db, tx, env, uid);
    if (loaded.simulatorId !== terms.simulatorId) fail("failed-precondition", "Esta sala é de outro simulador (o da sua empresa é diferente).");
    const category = terms.vehicleCategory;
    const garage = await garageVehicle(db, tx, env, uid, loaded.companyId, wanted);
    if (category && garage.category !== category) fail("failed-precondition", mismatch(category));
    const money = moneyOf(c), creator = text(c.createdBy), duo = c.modality === "pairs";
    // Sala em dupla: quem entra vira adversário da dupla (equipe B); a sala aceita no máximo 2 adversários.
    const members0 = (c.members || {}) as Record<string, Member>, rivals = duo ? Object.keys(members0).filter(key => members0[key].team === "A") : [creator];
    if (duo && Object.values(members0).filter(m => m.team === "B").length >= 2) fail("failed-precondition", "Esta sala já foi preenchida ou fechada.");
    let paySnap: FirebaseFirestore.DocumentSnapshot | null = null, pairWrites: { ref: FirebaseFirestore.DocumentReference; entries: unknown }[] = [];
    if (money) {
      if (!text(raw.paymentId)) fail("failed-precondition", "PAYMENT_REQUIRED: Esta sala tem valor. Pague para entrar.");
      const [pay, ...pairSnaps] = await Promise.all([readPaymentForHold(tx, db, text(raw.paymentId)), ...rivals.map(rival => tx.get(pairRef(db, pairKey(rival, uid))))]);
      assertPaymentUsable(pay, { uid, purpose: "stake", amountCents: Number(money.stakeCents), environment: money.environment });
      pairWrites = rivals.map((rival, index) => {
        const check = pairCheck(pairSnaps[index].get("entries"), env.now, competitionId, settings.limites);
        return check.ok ? { ref: pairRef(db, pairKey(rival, uid)), entries: check.entries } : fail("resource-exhausted", check.message);
      });
      paySnap = pay;
    }
    const passes = await readPasses(tx, db, c);
    const ownPass = inviteeNeedsPass(c, money, uid) ? await readInviteePass(tx, db, uid, raw.passId) : null;
    const members: Record<string, Member> = { ...c.members, [uid]: memberFrom(loaded, { ...(duo ? { team: "B" as const } : {}), response: "accepted", acceptedVersion: Number(c.version) || 1, preferredVehicle: preferredOf(garage) }) };
    const participantIds = Object.keys(members), full = participantIds.length >= (Number(c.room?.capacity) || 2);
    const first = (c.members || {})[creator] as Member | undefined;
    const extra: Data = { members, participantIds, companyIds: [...new Set(Object.values(members).map(m => m.companyId))], open: !full, title: full ? (duo ? "Dupla × Dupla" : `${first?.name || "Motorista"} × ${loaded.name}`) : c.title };
    if (money && paySnap) extra.money = { ...money, holds: { ...money.holds, [uid]: writeHold(tx, db, env, paySnap, competitionId, uid, money.environment) } };
    for (const write of pairWrites) tx.set(write.ref, { entries: write.entries, updatedAtMs: env.now });
    const moved = settle(tx, env, ref, c, passes, extra, db);
    if (ownPass) reserveInviteePass(tx, env, ref, c, uid, ownPass, moved.status);
    return { ...moved, c: { ...c, members, title: extra.title }, replayed: false };
  });
  if (!result.replayed) {
    // Sala em dupla: quem abriu e o parceiro são avisados (a equipe A); no duelo, só quem abriu.
    const team = Object.entries((result.c.members || {}) as Record<string, Member>).filter(([, m]) => result.c.modality === "pairs" && m.team === "A").map(([key]) => key);
    await notify(db, env, [...new Set([text(result.c.createdBy), ...team])].filter(x => x !== uid), { type: "COMPETITION_RESPONSE", competitionId, refKey: `${competitionId}_${uid}_join`, title: "Adversário encontrado", message: `${(result.c.members || {})[uid]?.name || "Um motorista"} entrou na sua sala. Confirme a presença e o veículo antes do início.` });
    if (result.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
  }
  return { success: true, competitionId, status: result.status, replayed: result.replayed };
}

/** Salas abertas que a pessoa pode disputar: mesmo simulador, ainda sem adversário e com horário pela frente. `category` filtra pela categoria do veículo. */
export async function listChallengeRooms(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), category = isVehicleCategory(raw.category) ? raw.category : "";
  const me = await db.runTransaction(tx => loadDriver(db, tx, env, uid));
  const rows = await db.collection(COMPETITIONS).where("open", "==", true).where("status", "==", "invited").where("simulatorId", "==", me.simulatorId).limit(60).get();
  const rooms = rows.docs.map(doc => ({ id: doc.id, data: doc.data() })).filter(({ data }) => data.kind === "challenge" && data.createdBy !== uid && !(data.members || {})[uid]
    && Number(data.startsAtMs) > env.now && (!category || data.terms?.vehicleCategory === category)).sort((a, b) => Number(a.data.startsAtMs) - Number(b.data.startsAtMs)).slice(0, 30).map(({ id: roomId, data }) => {
    const owner = (data.members || {})[text(data.createdBy)] as Member | undefined, terms = data.terms as Terms, money = moneyOf(data), duo = data.modality === "pairs";
    const members = Object.entries((data.members || {}) as Record<string, Member>), capacity = Number(data.room?.capacity) || 2;
    return {
      competitionId: roomId, modality: duo ? "pairs" : "duel", creator: { uid: text(data.createdBy), name: owner?.name || "Motorista", photoURL: owner?.photoURL || "", companyName: owner?.companyName || "" },
      // Sala em dupla: o parceiro de quem abriu e quantas vagas de adversário ainda faltam.
      mates: duo ? members.filter(([key, m]) => key !== text(data.createdBy) && m.team === "A").map(([key, m]) => ({ uid: key, name: m.name || "Motorista", photoURL: m.photoURL || "" })) : [], spots: Math.max(0, capacity - members.length),
      vehicle: owner?.preferredVehicle ? { name: owner.preferredVehicle.name, category: owner.preferredVehicle.category, vehicleId: owner.preferredVehicle.vehicleId,
        ...(owner.preferredVehicle.photoOwnerId ? { photoOwnerId: owner.preferredVehicle.photoOwnerId } : {}), ...(owner.preferredVehicle.simulatorId ? { simulatorId: owner.preferredVehicle.simulatorId } : {}) } : null,
      terms: { simulatorId: terms.simulatorId, mode: terms.mode ?? "trips", tripGoal: terms.tripGoal, startsAtMs: terms.startsAtMs, endsAtMs: terms.endsAtMs, minValueCents: terms.minValueCents ?? null, cargoType: terms.transport?.cargoType || "", vehicleCategory: terms.vehicleCategory || "" },
      money: money ? { tierId: money.tierId || "", stakeCents: Number(money.stakeCents) || 0, environment: money.environment } : null,
    };
  });
  return { success: true, rooms };
}

/** Gestor da empresa autoriza (ou recusa) o motorista que a representa. O motorista ainda confirma pessoalmente. */
export async function authorizeRepresentation(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição"), companyId = id(raw.companyId, "Empresa"), decision = text(raw.decision);
  if (!["authorize", "deny"].includes(decision)) fail("invalid-argument", "Decisão inválida.");
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {};
    if (c.modality !== "companies" || !(c.companyIds || []).includes(companyId)) fail("failed-precondition", "Esta empresa não participa deste confronto.");
    if (!PRE_START.includes(c.status)) fail("failed-precondition", "Esta competição não aceita mais respostas.");
    await loadManagedCompany(db, tx, context, companyId);
    const passes = await readPasses(tx, db, c);
    const current = (c.companyAuth || {})[companyId];
    const wanted = decision === "authorize" ? "authorized" : "denied";
    if (current?.status === wanted && current.version === c.version) return { c, status: c.status as Status, changed: false, reason: "", replayed: true };
    const companyAuth = { ...c.companyAuth, [companyId]: { status: wanted, byUid: uid, atMs: env.now, version: c.version } };
    // Recusar a representação encerra o confronto (o passe volta ao criador).
    const members = decision === "deny" ? Object.fromEntries(Object.entries(c.members).map(([k, m]) => [k, (m as Member).companyId === companyId ? { ...(m as Member), response: "declined" } : m])) : c.members;
    const moved = settle(tx, env, ref, c, passes, { companyAuth, members }, db);
    return { ...moved, c: { ...c, companyAuth, members }, replayed: false };
  });
  if (!result.replayed && result.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
  return { success: true, status: result.status, replayed: result.replayed };
}

export type ProposalInput = { competitionId: string; terms?: unknown; replace?: { from: string; to: string }[] };
/**
 * Proposta de alteração (remarcação, condições ou participante). NADA muda até todos aceitarem a nova versão; o passe continua vinculado.
 * Quem propõe já conta como aceite da proposta.
 */
export async function proposeChange(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição");
  const replaceInput: Data[] = Array.isArray(raw.replace) ? raw.replace : [];
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {};
    if (c.kind !== "challenge" || !PRE_START.includes(c.status)) fail("failed-precondition", "Só dá para propor alterações antes do início.");
    if (!(c.members || {})[uid]) fail("permission-denied", "Você não participa desta competição.");
    if (c.open === true) fail("failed-precondition", "A sala ainda procura adversário. Para mudar as condições, cancele a sala e abra outra.");
    const expiredPrevious = expiredProposalPatch(c, env);
    if (c.proposal && !expiredPrevious) fail("failed-precondition", "Já existe uma proposta aguardando resposta.");
    const base = c.terms as Terms, money = moneyOf(c);
    if (money && replaceInput.length) fail("failed-precondition", "Em desafio com valor não dá para trocar participantes: cancele (o valor volta para a carteira) e crie outro.");
    // A categoria do veículo não muda numa proposta: ela vem do desafio.
    const terms = normalizeTerms({ ...obj(raw.terms), simulatorId: base.simulatorId, vehicleCategory: base.vehicleCategory }, env.now, base, { minDurationMs: Math.min(LIMITS.challengeMinDurationMs, money?.minDurationMs ?? Infinity) });
    if (money && terms.mode === "revenue") fail("failed-precondition", "O dinheiro vale em Mais viagens e Corrida. Em Faturamento o desafio segue sem valor.");
    const replace: { from: string; to: string; member: Member }[] = [];
    for (const item of replaceInput) {
      const from = id(obj(item).from, "Participante atual"), to = id(obj(item).to, "Novo participante");
      const old = (c.members || {})[from] as Member | undefined;
      if (!old) fail("invalid-argument", "O participante a substituir não está na competição.");
      if (from === to || (c.members || {})[to]) fail("invalid-argument", "O novo participante já está na competição.");
      // No confronto de empresas o novo representante precisa ser da MESMA empresa.
      const loaded = await loadDriver(db, tx, env, to, c.modality === "companies" ? old!.companyId : undefined);
      if (loaded.simulatorId !== terms.simulatorId) fail("failed-precondition", "O novo participante compete em outro simulador.");
      replace.push({ from, to, member: memberFrom(loaded, { team: old!.team, representative: old!.representative }) });
    }
    if (!changedAspects(base, terms).length && !replace.length) fail("invalid-argument", "Nada mudou em relação à versão atual.");
    // Substituir participante é convidar outro motorista: entra na mesma cota de 5 a cada 30 minutos.
    const quotaRef = db.collection(COMPETITION_INVITE_QUOTA).doc(uid);
    const quota = replace.length ? inviteQuota((await tx.get(quotaRef)).get("entries"), env.now, replace.length) : null;
    if (quota && !quota.ok) fail("resource-exhausted", inviteLimitMessage(quota.used, quota.retryAtMs, env.now));
    const proposal = { id: `pr_${digest([competitionId, c.version, uid, env.now]).slice(0, 16)}`, version: (Number(c.version) || 1) + 1, proposedBy: uid, atMs: env.now, terms, fingerprint: termsFingerprint(terms), aspects: [...changedAspects(base, terms), ...(replace.length ? ["participantes"] : [])], replace, acceptances: { [uid]: true }, expiresAtMs: 0 };
    proposal.expiresAtMs = proposalDeadline({ atMs: env.now, terms }, base);
    if (proposal.expiresAtMs <= env.now) fail("failed-precondition", "Faltam menos de 10 minutos para o início: não dá mais para propor alterações.");
    tx.update(ref, { proposal, invitedIds: replace.map(r => r.to), updatedAtMs: env.now, ...(expiredPrevious ? { lastProposal: expiredPrevious.lastProposal } : {}) });
    if (quota && quota.ok) tx.set(quotaRef, { entries: quota.entries, updatedAtMs: env.now });
    return { c, proposal };
  });
  const required = [...Object.keys(result.c.members), ...result.proposal.replace.map(r => r.to)].filter(x => x !== uid);
  await notify(db, env, required, { type: "COMPETITION_PROPOSAL", competitionId, refKey: result.proposal.id, title: "Proposta de alteração", message: `${(result.c.members[uid] as Member).name} propôs alterar ${result.proposal.aspects.join(", ")} em ${result.c.title}. É preciso o aceite de todos.` });
  return { success: true, proposalId: result.proposal.id, version: result.proposal.version };
}

export async function respondToProposal(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição"), decision = text(raw.decision);
  if (!["accept", "decline"].includes(decision)) fail("invalid-argument", "Resposta inválida (aceitar ou recusar).");
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {}, proposal = c.proposal as Data | null;
    if (!proposal) return { c, applied: false, declined: false, replayed: true, status: c.status as Status, changed: false, reason: "", expired: false, reauth: [] as string[] };
    if (!PRE_START.includes(c.status)) fail("failed-precondition", "A competição já começou: alterações não são mais aceitas.");
    const expiry = expiredProposalPatch(c, env);
    if (expiry) {
      // Vencida: sai sem mudar a versão; o estado segue a regra normal (aceites, prazo dos convites, presença, passes) na MESMA transação.
      const moved = settle(tx, env, ref, c, await readPasses(tx, db, c), expiry, db);
      return { ...moved, c, applied: false, declined: false, replayed: false, expired: true, reauth: [] as string[] };
    }
    const replaced = new Set((proposal.replace as Data[]).map(r => text(r.from))), incoming = (proposal.replace as Data[]).map(r => text(r.to));
    const required = [...Object.keys(c.members).filter(k => !replaced.has(k)), ...incoming];
    if (!required.includes(uid)) fail("permission-denied", "Você não precisa responder a esta proposta.");
    if (decision === "decline") { tx.update(ref, { proposal: null, invitedIds: [], lastProposal: { id: proposal.id, status: "declined", by: uid, atMs: env.now }, updatedAtMs: env.now }); return { c, applied: false, declined: true, replayed: false, status: c.status as Status, changed: false, reason: "", expired: false, reauth: [] as string[] }; }
    const acceptances = { ...(proposal.acceptances || {}), [uid]: true };
    if (!required.every(k => acceptances[k] === true)) { tx.update(ref, { proposal: { ...proposal, acceptances }, updatedAtMs: env.now }); return { c, applied: false, declined: false, replayed: false, status: c.status as Status, changed: false, reason: "", expired: false, reauth: [] as string[] }; }
    // Todos aceitaram: aplica a nova versão. Presença e veículo precisam ser confirmados de novo; o passe continua o mesmo.
    const version = Number(proposal.version), members: Record<string, Member> = {};
    for (const [k, m] of Object.entries(c.members as Record<string, Member>)) if (!replaced.has(k)) members[k] = { ...m, response: "accepted", acceptedVersion: version, presenceVersion: 0, presenceAtMs: 0, vehicle: null };
    for (const r of proposal.replace as Data[]) members[text(r.to)] = { ...(r.member as Member), response: "accepted", acceptedVersion: version, presenceVersion: 0, presenceAtMs: 0, vehicle: null };
    const touched = new Set((proposal.replace as Data[]).map(r => (r.member as Member).companyId));
    const terms = proposal.terms as Terms, participantIds = Object.keys(members);
    // Entre EMPRESAS, alteração material (horário, critério, condições) exige que a gestão de TODAS as empresas autorize a nova versão;
    // só a observação do transporte mantém as autorizações. Troca de representante exige a autorização da empresa dele (regra anterior).
    const material = c.modality === "companies" && isMaterialChange(c.terms as Terms, terms);
    const companyAuth: Data = {};
    for (const [companyId, auth] of Object.entries((c.companyAuth || {}) as Record<string, Data>)) if (c.modality !== "companies" || (!material && !touched.has(companyId))) companyAuth[companyId] = { ...auth, version };
    const newCompanyIds = [...new Set(Object.values(members).map(m => m.companyId))];
    const reauth = c.modality === "companies" ? newCompanyIds.filter(companyId => !companyAuth[companyId]) : [];
    const acceptedVersions = [...(c.acceptedVersions || []), { version, atMs: env.now, fingerprint: proposal.fingerprint, terms, acceptedBy: required }];
    // Quem sai da disputa pela troca de participante leva o passe de volta (reservado → disponível) e deixa de constar nos passes do desafio.
    const allPasses = await readPasses(tx, db, c), passes = allPasses.filter(p => !replaced.has(p.uid)), keptPasses: Record<string, string> = {};
    for (const p of allPasses) if (replaced.has(p.uid)) { if (p.snap.exists && p.snap.get("state") === "reserved") writePassMove(tx, p.snap.ref, p.snap.data() || {}, "release", competitionId, env); } else keptPasses[p.uid] = p.passId;
    const moved = settle(tx, env, ref, c, passes, { passes: keptPasses, version, terms, startsAtMs: terms.startsAtMs, endsAtMs: terms.endsAtMs, members, companyAuth, participantIds, invitedIds: [], proposal: null, acceptedVersions, companyIds: newCompanyIds, lastProposal: { id: proposal.id, status: "applied", by: uid, atMs: env.now } }, db);
    return { ...moved, c: { ...c, members, version }, applied: true, declined: false, replayed: false, expired: false, reauth };
  });
  if (result.expired) {
    await announceExpiredProposal(db, env, competitionId, result.c);
    if (result.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
    fail("failed-precondition", "Esta proposta expirou sem o aceite de todos. As condições atuais continuam valendo.");
  }
  if (result.declined) await notify(db, env, [text(result.c.proposal?.proposedBy)].filter(x => x && x !== uid), { type: "COMPETITION_PROPOSAL_DECLINED", competitionId, refKey: `${competitionId}_${result.c.proposal?.id}`, title: "Proposta recusada", message: `A proposta de alteração de ${result.c.title} foi recusada. As condições anteriores continuam valendo.` });
  if (result.applied) {
    await notify(db, env, Object.keys(result.c.members), { type: "COMPETITION_VERSION", competitionId, refKey: `${competitionId}_v${result.c.version}`, title: "Nova versão aceita", message: `Todos aceitaram a alteração de ${result.c.title}. Confirme novamente sua presença e o veículo.` });
    if (result.reauth.length) await announceReauthorization(db, env, competitionId, result.c, Number(result.c.version), result.reauth);
    if (result.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
  }
  return { success: true, applied: result.applied, declined: result.declined, replayed: result.replayed };
}

/** Confirma presença e REGISTRA o veículo da frota escolhido, conferindo o regulamento. */
export async function confirmPresence(db: DB, context: Context, input: unknown, env: Env) {
  const uid = uidOf(context), raw = obj(input), competitionId = id(raw.competitionId, "Competição"), vehicleId = id(raw.vehicleId, "Veículo");
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId);
    const [snap, vehicleSnap] = await Promise.all([tx.get(ref), tx.get(db.collection("veiculos").doc(vehicleId))]);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {}, me = (c.members || {})[uid] as Member | undefined;
    if (!me) fail("permission-denied", "Você não participa desta competição.");
    if (c.status !== "confirmed") fail("failed-precondition", c.status === "invited" ? "Aguarde todos aceitarem para confirmar a presença." : "A presença só pode ser confirmada antes do início.");
    if (me!.acceptedVersion !== c.version) fail("failed-precondition", "Aceite a versão atual da competição antes de confirmar a presença.");
    if (!vehicleSnap.exists || text(vehicleSnap.get("companyId")) !== me!.companyId) fail("permission-denied", "Escolha um veículo da frota da empresa que você representa.");
    if (text(vehicleSnap.get("status")) === "maintenance" || vehicleSnap.get("deleted") === true) fail("failed-precondition", "Este veículo está em manutenção ou foi removido da frota.");
    const simulatorId = await env.ports.simulatorOfCompany((await tx.get(db.collection("frotas").doc(me!.companyId))).data() || {});
    // Desafio com categoria: o veículo precisa estar na Garagem de quem confirma e ser da categoria exigida.
    const garage = (c.terms as Terms | undefined)?.vehicleCategory && c.modality !== "companies" ? await garageVehicle(db, tx, env, uid, me!.companyId, vehicleId) : null;
    const refusal = vehicleAllowed(c.terms, { vehicleId, simulatorId, name: text(vehicleSnap.get("name")), category: garage?.category }, simulatorId);
    if (refusal) fail("failed-precondition", refusal);
    if (me!.presenceVersion === c.version && me!.vehicle?.vehicleId === vehicleId) return { c, status: c.status as Status, changed: false, reason: "", replayed: true };
    const passes = await readPasses(tx, db, c);
    const members = { ...c.members, [uid]: { ...me, presenceVersion: c.version, presenceAtMs: env.now, vehicle: { vehicleId, companyId: me!.companyId, name: text(vehicleSnap.get("name")) || "Veículo", plate: "", simulatorId, registeredAtMs: env.now } } };
    const moved = settle(tx, env, ref, c, passes, { members }, db);
    return { ...moved, c: { ...c, members }, replayed: false };
  });
  if (!result.replayed && result.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
  return { success: true, status: result.status, replayed: result.replayed };
}

/** Cancelamento ANTES do início: o passe reservado volta a ficar disponível. */
export async function cancelCompetition(db: DB, context: Context, input: unknown, env: Env, opts: { organization?: boolean } = {}) {
  const uid = uidOf(context), competitionId = id(obj(input).competitionId, "Competição");
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "A competição não foi encontrada.");
    const c = snap.data() || {};
    if (c.status === "cancelled") return { c, replayed: true };
    if (!opts.organization && c.createdBy !== uid) fail("permission-denied", "Só quem criou pode cancelar.");
    if (![...PRE_START, "draft"].includes(c.status)) fail("failed-precondition", "Depois que a competição começa ela não pode ser cancelada.");
    const passes = await readPasses(tx, db, c);
    for (const p of passes) if (p.snap.exists && p.snap.get("state") === "reserved") writePassMove(tx, p.snap.ref, p.snap.data() || {}, "release", competitionId, env);
    const money = moneyOf(c);
    tx.update(ref, { status: "cancelled", closedReason: "cancelled_by_creator", endedAtMs: env.now, updatedAtMs: env.now, proposal: null, invitedIds: [], ...(money ? { money: refundHolds(tx, db, env, competitionId, money) } : {}) });
    return { c, replayed: false };
  });
  if (!result.replayed) await announce(db, env, competitionId, result.c, "cancelled", "cancelled");
  return { success: true, replayed: result.replayed };
}

/** Avança o relógio de UMA competição (expirar convites, cancelar por falta de presença, começar). Usado pela rotina agendada e após cada ação. */
export async function advanceCompetition(db: DB, competitionId: string, env: Env) {
  const result = await db.runTransaction(async tx => {
    const ref = competitionRef(db, competitionId), snap = await tx.get(ref);
    if (!snap.exists) return null;
    const c = snap.data() || {};
    if (!PRE_START.includes(c.status)) return null;
    // Proposta aberta segura o relógio só até o prazo dela; vencida, sai e o desafio segue a regra normal (começa, expira, libera o passe).
    const expiry = expiredProposalPatch(c, env);
    if (c.proposal && !expiry) return null;
    const passes = await readPasses(tx, db, c);
    const moved = settle(tx, env, ref, c, passes, expiry || {}, db);
    return moved.changed || expiry ? { ...moved, c, expired: Boolean(expiry) } : null;
  });
  if (result?.expired) await announceExpiredProposal(db, env, competitionId, result.c);
  if (result?.changed) await announce(db, env, competitionId, result.c, result.status, result.reason);
  return result ? result.status : null;
}

export { allAccepted, allPresent, memberList };
