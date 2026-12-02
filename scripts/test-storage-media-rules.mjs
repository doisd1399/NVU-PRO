// Regras REAIS do Storage (storage.rules) para todas as imagens personalizáveis, com o Firestore do emulador alimentando as checagens
// entre serviços (conta ativa, vínculo com a empresa, Sênior): foto de perfil, capa, logo da empresa, foto de veículo, comprovante de
// viagem e cartaz da Arena. Cada recurso tem o caso permitido e os negados (outro usuário, outra empresa, vínculo revogado, conta
// suspensa, sem login, tipo/tamanho). Rodar: npm run test:storage-media-rules (sobe os emuladores sem o proxy do ambiente).
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc } from "firebase/firestore";
import { ref, uploadBytes, getBytes } from "firebase/storage";

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) throw new Error("Emuladores de Firestore e Storage são necessários");
const env = await initializeTestEnvironment({ projectId: "demo-nvu-v36-4-staging",
  firestore: { rules: await fs.readFile("firestore.rules", "utf8") }, storage: { rules: await fs.readFile("storage.rules", "utf8") } });
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64"));
const as = (uid, claims) => env.authenticatedContext(uid, claims).storage();
const put = (storage, path, bytes = png, contentType = "image/webp") => uploadBytes(ref(storage, path), bytes, { contentType });
let checks = 0;
const check = async (name, run) => { await run(); checks++; console.log("PASS", name); };
try {
  await env.withSecurityRulesDisabled(async c => {
    const db = c.firestore();
    for (const [uid, extra] of [["ana", {}], ["bia", {}], ["gestor", {}], ["revogado", {}], ["suspenso", { accountStatus: "suspended" }], ["senior", {}]]) await setDoc(doc(db, "users", uid), { name: uid, status: "active", ...extra });
    await setDoc(doc(db, "company_access", "empA", "members", "ana"), { userId: "ana", companyId: "empA", status: "active", roles: ["driver"] });
    await setDoc(doc(db, "company_access", "empA", "members", "gestor"), { userId: "gestor", companyId: "empA", status: "active", roles: ["admin"] });
    await setDoc(doc(db, "company_access", "empA", "members", "revogado"), { userId: "revogado", companyId: "empA", status: "active", roles: ["driver"], revokedAt: 1 });
    await setDoc(doc(db, "company_access", "empA", "members", "suspenso"), { userId: "suspenso", companyId: "empA", status: "active", roles: ["driver"] });
    await setDoc(doc(db, "company_access", "empB", "members", "bia"), { userId: "bia", companyId: "empB", status: "active", roles: ["driver"] });
  });
  await check("foto de perfil: dono envia e substitui (arquivo novo); qualquer um lê; outro UID, sem login, conta suspensa, tipo e tamanho são negados", async () => {
    await assertSucceeds(put(as("ana"), "profile-photos/ana/1_foto.webp")); await assertSucceeds(put(as("ana"), "profile-photos/ana/2_foto.webp"));
    await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), "profile-photos/ana/1_foto.webp")));
    await assertFails(put(as("ana"), "profile-photos/ana/1_foto.webp")); // sobrescrever é negado (cada envio usa nome novo)
    await assertFails(put(as("bia"), "profile-photos/ana/3_foto.webp")); await assertFails(put(env.unauthenticatedContext().storage(), "profile-photos/ana/4_foto.webp"));
    await assertFails(put(as("suspenso"), "profile-photos/suspenso/1.webp")); await assertFails(put(as("ana"), "profile-photos/ana/5.txt", png, "text/plain"));
    await assertFails(put(as("ana"), "profile-photos/ana/6.webp", new Uint8Array(2_000_001)));
  });
  await check("capa: motorista na própria capa; gestor na capa da empresa; motorista não altera a capa da empresa nem a de outro", async () => {
    await assertSucceeds(put(as("ana"), "profile-covers/driver/ana/ana/1_capa.webp"));
    await assertSucceeds(put(as("gestor"), "profile-covers/company/empA/gestor/1_capa.webp"));
    await assertFails(put(as("ana"), "profile-covers/company/empA/ana/1_capa.webp")); await assertFails(put(as("bia"), "profile-covers/driver/ana/bia/1_capa.webp"));
  });
  await check("foto de veículo / logo / imagens da empresa: membro ativo envia na própria pasta; outra empresa, vínculo revogado e conta suspensa são negados", async () => {
    await assertSucceeds(put(as("ana"), "empresas/empA/vehicle-photos-sim1-v1/ana/1_veiculo.webp"));
    await assertSucceeds(put(as("gestor"), "empresas/empA/company-logos/gestor/1_logo.webp"));
    await assertSucceeds(put(as("gestor"), "empresas/empA/company-logos/gestor/2_logo.webp")); // trocar o logo = arquivo novo
    await assertFails(put(as("ana"), "empresas/empA/company-logos/ana/1_logo.webp")); // motorista membro não prepara logo da empresa
    await assertFails(put(as("bia"), "empresas/empA/company-logos/bia/1_logo.webp")); // gestão de outra empresa também não
    await assertSucceeds(put(as("senior", { senior: true }), "empresas/empA/company-logos/senior/1_logo.webp")); // Sênior (suporte)
    await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), "empresas/empA/vehicle-photos-sim1-v1/ana/1_veiculo.webp")));
    await assertFails(put(as("bia"), "empresas/empA/vehicle-photos-sim1-v1/bia/1.webp")); await assertFails(put(as("revogado"), "empresas/empA/vehicle-photos-sim1-v1/revogado/1.webp"));
    await assertFails(put(as("suspenso"), "empresas/empA/vehicle-photos-sim1-v1/suspenso/1.webp")); await assertFails(put(as("ana"), "empresas/empA/vehicle-photos-sim1-v1/gestor/1.webp"));
  });
  await check("rascunho de logo: dono envia na própria pasta; outro não", async () => {
    await assertSucceeds(put(as("gestor"), "company-logo-drafts/gestor/1_logo.webp")); await assertFails(put(as("ana"), "company-logo-drafts/gestor/2_logo.webp"));
  });
  await check("comprovante de viagem: membro envia; leitura só do motorista e da gestão; outra empresa não lê nem envia", async () => {
    await assertSucceeds(put(as("ana"), "trip-receipts/empA/ana/1_print.webp"));
    await assertSucceeds(getBytes(ref(as("gestor"), "trip-receipts/empA/ana/1_print.webp"))); await assertFails(getBytes(ref(as("bia"), "trip-receipts/empA/ana/1_print.webp")));
    await assertFails(put(as("bia"), "trip-receipts/empA/bia/1.webp"));
  });
  await check("cartaz da Arena: só o Sênior envia, na própria pasta; leitura pública", async () => {
    await assertSucceeds(put(as("senior", { senior: true }), "arena-posters/senior/1_cartaz.webp"));
    await assertSucceeds(getBytes(ref(env.unauthenticatedContext().storage(), "arena-posters/senior/1_cartaz.webp")));
    await assertFails(put(as("ana"), "arena-posters/ana/1_cartaz.webp")); await assertFails(put(as("senior", { senior: true }), "arena-posters/outro/1.webp"));
  });
  console.log(`\n${checks} verificações das regras do Storage passaram (regras reais + checagens no Firestore do emulador).`);
} finally { await env.cleanup(); }
