import * as functions from "firebase-functions/v1";
import * as admin from "./firebaseAdmin";
import { CALLABLE_REGIONS, isWarmPing } from "./callableRegions";
import { accountUsable, companyUsable, memberRoles, readCompanyAccess } from "./companyAccess";
import { hasSeniorClaim } from "./authorization";
import { fail, id, text } from "./operationalCommandPolicy";
import { CHAT_MAX_RECIPIENTS, CHAT_MAX_TEXT, cleanChatText, newThreadDecision, previewOf, rateDecision, shortName, threadIdCompanyCompany, threadIdCompanyDriver, threadIdDriverDriver } from "./chatPolicy";

type Data = FirebaseFirestore.DocumentData;
const FieldValue = admin.firestore.FieldValue;
const photoOf = (data: Data) => text(data.profilePhotoURL) || text(data.photoURL) || text(data.authPhotoURL) || text(data.logoUrl) || text(data.logoURL) || text(data.companyLogoURL) || "";
const companyName = (data: Data) => text(data.companyName) || text(data.name) || text(data.fleetName) || "Empresa";

/** Gestores ativos de uma empresa (dono + membros admin/owner), no máximo 20. */
async function managersOf(db: FirebaseFirestore.Firestore, companyId: string, company: Data): Promise<string[]> {
  const rows = await db.collection("companyMembers").where("companyId", "==", companyId).where("status", "==", "active").limit(200).get();
  const ids = new Set<string>([text(company.ownerId), text(company.userId)]);
  rows.docs.forEach(row => { if (memberRoles(row.data()).some(role => role === "admin" || role === "owner")) ids.add(text(row.get("userId"))); });
  ids.delete("");
  return [...ids].slice(0, CHAT_MAX_RECIPIENTS);
}

type Party = { uid: string; name: string; photoURL: string };
type InboxView = { title: string; subtitle: string; photoURL: string; companyId: string; peer: { kind: "driver" | "company"; id: string } };

type Access = Awaited<ReturnType<typeof readCompanyAccess>>;
const isManager = (access: Access) => access.active && (access.owner || access.roles.includes("admin") || access.roles.includes("owner"));
const UNAVAILABLE_COMPANY = ["deleted", "archived", "disabled", "blocked", "inactive", "suspended", "rejected", "pending"];
const companyAvailable = (exists: boolean, company: Data) => exists && company.deleted !== true && company.isDeleted !== true && companyUsable(company) && !UNAVAILABLE_COMPANY.includes(text(company.status));

/**
 * Envia UMA mensagem do chat. O cliente nunca grava conversas: tudo passa por aqui. Todos falam com todos; a identidade
 * é a do perfil ativo de quem envia: a EMPRESA (gestor) ou a PESSOA (motorista).
 * - company_driver: gestor da empresa → qualquer pessoa ativa (não gestora da própria empresa); ou pessoa → qualquer empresa ativa
 *   (todos os gestores recebem). Sem exigir vínculo.
 * - company_company: gestor de uma empresa → gestores de outra empresa ativa.
 * - driver_driver: pessoa → outra pessoa.
 * - Opcional `jobId` (só company_driver feito pela empresa): trabalho da empresa e do motorista ("mensagem sobre o trabalho").
 * - Limites: 20 mensagens por minuto por pessoa, 15 conversas novas por hora, texto até 1000 caracteres, até 20 destinatários.
 */
export const sendChatMessage = functions.region(...CALLABLE_REGIONS).https.onCall(async (raw, context) => {
  if (isWarmPing(raw)) return { success: true, warm: true };
  const uid = context.auth?.uid;
  if (!uid) fail("unauthenticated", "Faça login para continuar.");
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const kind = input.kind === "company_company" ? "company_company" : input.kind === "company_driver" ? "company_driver" : input.kind === "driver_driver" ? "driver_driver" : "";
  if (!kind) fail("invalid-argument", "Tipo de conversa inválido.");
  const body = cleanChatText(input.text);
  if (!body) fail("invalid-argument", `Escreva uma mensagem de até ${CHAT_MAX_TEXT} caracteres.`);
  const db = admin.firestore(), now = Date.now();

  // 1) Limite de frequência (janela de 60 s por pessoa).
  const limitRef = db.collection("chat_limits").doc(uid!);
  // Limite e leitura de contexto são independentes: correm juntos (uma ida ao banco em vez de duas em fila).
  const rateCheck = db.runTransaction(async tx => {
    const snap = await tx.get(limitRef), decision = rateDecision(snap.exists ? snap.data() : undefined, now);
    if (!decision.allowed) fail("resource-exhausted", "Você enviou muitas mensagens em pouco tempo. Aguarde um instante.", { retryAfterMs: decision.retryAfterMs });
    tx.set(limitRef, { ...(snap.data() || {}), ...decision.next, updatedAt: FieldValue.serverTimestamp() });
  });

  // 2) Quem é quem e se pode falar com quem (lido em uma transação de leitura).
  type Ctx = { mode: "dd" | "company" | "person" | "cc"; mine: Access | null; myUser: Data; companyId: string; driverId: string; otherId: string; driverUser: Data; otherUser: Data; otherCompany: Data; job: { id: string; name: string } | null };
  const contextRead: Promise<Ctx> = db.runTransaction(async tx => {
    const blank = { mine: null, myUser: {}, companyId: "", driverId: "", otherId: "", driverUser: {}, otherUser: {}, otherCompany: {}, job: null };
    if (kind === "driver_driver") {
      const target = id(input.targetUserId, "Destinatário");
      if (target === uid) fail("invalid-argument", "Escolha outra pessoa.");
      const [me, other] = await Promise.all([tx.get(db.collection("users").doc(uid!)), tx.get(db.collection("users").doc(target))]);
      if (!me.exists || !accountUsable(me.data() || {})) fail("permission-denied", "Sua conta não pode enviar mensagens agora.");
      if (!other.exists || !accountUsable(other.data() || {})) fail("failed-precondition", "Este usuário não está disponível.");
      return { ...blank, mode: "dd" as const, myUser: me.data() || {}, otherId: target, otherUser: other.data() || {} };
    }
    const companyId = id(input.companyId, "Empresa");
    const mine = await readCompanyAccess(db, tx, uid!, companyId);
    // Painel Sênior: quem inspeciona a empresa age como a empresa (cobrar motorista, mensagens) mesmo sem vínculo próprio com ela.
    const asManager = isManager(mine) || (hasSeniorClaim(context) && mine.userSnap.exists && accountUsable(mine.user) && mine.companySnap.exists);
    if (kind === "company_company") {
      if (!asManager) fail("permission-denied", "Só gestores podem falar como empresa.");
      const otherCompanyId = id(input.otherCompanyId, "Empresa de destino");
      if (otherCompanyId === companyId) fail("invalid-argument", "Escolha outra empresa.");
      const otherSnap = await tx.get(db.collection("frotas").doc(otherCompanyId)), other = otherSnap.data() || {};
      if (!companyAvailable(otherSnap.exists, other)) fail("failed-precondition", "A empresa de destino não está disponível.");
      return { ...blank, mode: "cc" as const, mine, myUser: mine.user, companyId, otherId: otherCompanyId, otherCompany: other };
    }
    if (asManager) {
      // Como EMPRESA → pessoa. Sem vínculo exigido; só não vale falar com um gestor da própria empresa (use o perfil de motorista).
      if (input.driverId === undefined) fail("failed-precondition", "Você administra esta empresa: escolha com quem falar.");
      const driverId = id(input.driverId, "Destinatário");
      if (driverId === uid) fail("invalid-argument", "Escolha outra pessoa.");
      const [driverUser, driverAccess] = await Promise.all([tx.get(db.collection("users").doc(driverId)), readCompanyAccess(db, tx, driverId, companyId)]);
      if (!driverUser.exists || !accountUsable(driverUser.data() || {})) fail("failed-precondition", "Este usuário não está disponível.");
      if (isManager(driverAccess)) fail("failed-precondition", "Este usuário é gestor da sua empresa. Para falar com ele, use o perfil de motorista.");
      let job: Ctx["job"] = null;
      const jobId = text(input.jobId);
      if (jobId) {
        const jobSnap = await tx.get(db.collection("trabalhos").doc(jobId)), data = jobSnap.data() || {};
        if (!jobSnap.exists || (text(data.companyId) !== companyId && text(data.empresaId) !== companyId) || text(data.driverId) !== driverId) fail("failed-precondition", "O trabalho não pertence a este motorista nesta empresa.");
        job = { id: jobId, name: text(data.contractSnapshot?.name) || text(data.contractName) || text(data.contractNameSnapshot) || "Trabalho" };
      }
      return { ...blank, mode: "company" as const, mine, myUser: mine.user, companyId, driverId, driverUser: driverUser.data() || {}, job };
    }
    // Como PESSOA → empresa (qualquer empresa ativa em que a pessoa não seja gestora).
    if (text(input.driverId) && text(input.driverId) !== uid) fail("permission-denied", "Você só pode falar como você mesmo.");
    if (text(input.jobId)) fail("permission-denied", "Só a empresa pode anexar um trabalho à mensagem.");
    if (!mine.userSnap.exists || !accountUsable(mine.user)) fail("permission-denied", "Sua conta não pode enviar mensagens agora.");
    if (!companyAvailable(mine.companySnap.exists, mine.company)) fail("failed-precondition", "A empresa não está disponível.");
    if (mine.owner || mine.roles.includes("admin") || mine.roles.includes("owner")) fail("failed-precondition", "Você administra esta empresa.");
    return { ...blank, mode: "person" as const, mine, myUser: mine.user, companyId, driverId: uid!, driverUser: mine.user, otherCompany: mine.company };
  });

  rateCheck.catch(() => undefined); contextRead.catch(() => undefined);
  const [, ctx] = await Promise.all([rateCheck, contextRead]);
  const myUser = ctx.myUser;
  const sender: Party = { uid: uid!, name: shortName(myUser.name || context.auth?.token?.name), photoURL: photoOf(myUser) };
  const threadId = ctx.mode === "dd" ? threadIdDriverDriver(uid!, ctx.otherId) : ctx.mode === "cc" ? threadIdCompanyCompany(ctx.companyId, ctx.otherId) : threadIdCompanyDriver(ctx.companyId, ctx.driverId);
  const text_ = body as string, preview = previewOf(text_);
  const threadRef = db.collection("chat_threads").doc(threadId);
  // A conversa existe? A leitura sai junto com a consulta de gestores abaixo (em paralelo).
  const threadExists = threadRef.get().then(row => row.exists);
  threadExists.catch(() => undefined);

  // 3) Participantes e como cada um vê a conversa.
  const views = new Map<string, InboxView>();
  let companyIds: string[] = [], driverId = "";
  if (ctx.mode === "dd") {
    views.set(uid!, { title: shortName(ctx.otherUser.name, "Motorista"), subtitle: "Motorista", photoURL: photoOf(ctx.otherUser), companyId: "", peer: { kind: "driver", id: ctx.otherId } });
    views.set(ctx.otherId, { title: sender.name, subtitle: "Motorista", photoURL: sender.photoURL, companyId: "", peer: { kind: "driver", id: uid! } });
  } else if (ctx.mode === "cc") {
    companyIds = [ctx.companyId, ctx.otherId].sort();
    const myCompany = ctx.mine!.company, otherCompany = ctx.otherCompany;
    const [mineManagers, theirManagers] = await Promise.all([managersOf(db, ctx.companyId, myCompany), managersOf(db, ctx.otherId, otherCompany)]);
    for (const m of mineManagers) views.set(m, { title: companyName(otherCompany), subtitle: "Empresa", photoURL: photoOf(otherCompany), companyId: ctx.companyId, peer: { kind: "company", id: ctx.otherId } });
    for (const m of theirManagers) if (!views.has(m)) views.set(m, { title: companyName(myCompany), subtitle: "Empresa", photoURL: photoOf(myCompany), companyId: ctx.otherId, peer: { kind: "company", id: ctx.companyId } });
    if (!views.has(uid!)) views.set(uid!, { title: companyName(otherCompany), subtitle: "Empresa", photoURL: photoOf(otherCompany), companyId: ctx.companyId, peer: { kind: "company", id: ctx.otherId } });
  } else {
    // company ↔ pessoa (a empresa é a de `ctx.companyId`, a pessoa é `ctx.driverId`).
    companyIds = [ctx.companyId]; driverId = ctx.driverId;
    const company = ctx.mode === "company" ? ctx.mine!.company : ctx.otherCompany;
    const person: Party = ctx.mode === "company" ? { uid: driverId, name: shortName(ctx.driverUser.name, "Motorista"), photoURL: photoOf(ctx.driverUser) } : sender;
    const managers = await managersOf(db, ctx.companyId, company);
    views.set(driverId, { title: companyName(company), subtitle: "Empresa", photoURL: photoOf(company), companyId: ctx.companyId, peer: { kind: "company", id: ctx.companyId } });
    for (const m of managers) if (m !== driverId) views.set(m, { title: person.name, subtitle: `Motorista · ${companyName(company)}`, photoURL: person.photoURL, companyId: ctx.companyId, peer: { kind: "driver", id: driverId } });
    if (!views.has(uid!)) {
      if (ctx.mode !== "company") fail("internal", "Participante inválido.");
      // Painel Sênior: quem age como a empresa sem ser gestor dela também vê a conversa na própria caixa (sem aviso para si mesmo).
      views.set(uid!, { title: person.name, subtitle: `Motorista · ${companyName(company)}`, photoURL: person.photoURL, companyId: ctx.companyId, peer: { kind: "driver", id: driverId } });
    }
  }
  // Conversa NOVA: no máximo 15 por hora por pessoa (a mensagem dentro de uma conversa que já existe não conta).
  if (!(await threadExists)) {
    await db.runTransaction(async tx => {
      const snap = await tx.get(limitRef), decision = newThreadDecision(snap.exists ? snap.data() : undefined, now);
      if (!decision.allowed) fail("resource-exhausted", "Você iniciou muitas conversas novas em pouco tempo. Tente de novo mais tarde.", { retryAfterMs: decision.retryAfterMs });
      tx.set(limitRef, { ...(snap.data() || {}), ...decision.next, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    });
  }
  const participantIds = [...views.keys()].slice(0, CHAT_MAX_RECIPIENTS + 1);
  const senderRole = ctx.mode === "company" || ctx.mode === "cc" ? "manager" : "driver";

  // 4) Grava tudo de uma vez: mensagem, conversa, caixa de cada participante e UM aviso por conversa para cada destinatário
  // (renovado a cada mensagem: volta a ser "não lido" e a aparecer na tela). O push de cada mensagem sai pelo gatilho da mensagem.
  const messageRef = threadRef.collection("messages").doc();
  const notify = participantIds.filter(participant => participant !== sender.uid).map(participant => {
    const view = views.get(participant)!;
    return { uid: participant, companyId: view.companyId, targetProfile: ctx.mode === "dd" || participant === driverId ? "driver" : "corporate" };
  });
  const batch = db.batch();
  batch.set(messageRef, { senderId: sender.uid, senderName: sender.name, senderCompanyId: ctx.companyId, senderRole, text: text_, kind: ctx.job ? "work" : "text",
    ...(ctx.job ? { jobId: ctx.job.id, workName: ctx.job.name } : {}), notify, createdAt: FieldValue.serverTimestamp() });
  batch.set(threadRef, { kind, companyIds, driverId: driverId || null, participantIds: FieldValue.arrayUnion(...participantIds), lastMessage: { text: preview, senderId: sender.uid, senderName: sender.name }, lastMessageAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() }, { merge: true });
  for (const [participant, view] of views) {
    const mineView = participant === sender.uid;
    batch.set(db.collection("chat_inbox").doc(participant).collection("threads").doc(threadId), { threadId, kind, ...view, lastMessage: { text: preview, senderId: sender.uid, senderName: sender.name }, lastMessageAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      unread: mineView ? 0 : FieldValue.increment(1) }, { merge: true });
    if (!mineView) {
      const target = notify.find(item => item.uid === participant)!;
      const title = `Mensagem de ${sender.name}`;
      batch.set(db.collection("notifications").doc(`CHAT_${threadId}_${participant}`), { userId: participant, companyId: view.companyId || null, actorUserId: sender.uid, targetProfile: target.targetProfile, type: "CHAT_MESSAGE",
        title, message: preview, titulo: title, mensagem: preview, tipo: "CHAT_MESSAGE", metadata: { threadId, jobId: ctx.job?.id ?? null }, dedupeKey: `CHAT_${threadId}_${participant}`, pushManaged: true,
        schemaVersion: 3, read: false, lida: false, createdAt: FieldValue.serverTimestamp(), createdAtIso: new Date(now).toISOString(),
        popupShownAt: FieldValue.delete(), popupShownAtIso: FieldValue.delete(), resolvedAt: FieldValue.delete(), resolvedAtIso: FieldValue.delete() }, { merge: true });
    }
  }
  await batch.commit();
  return { success: true, threadId, messageId: messageRef.id };
});
