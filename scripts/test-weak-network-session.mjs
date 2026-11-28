// Internet fraca não pode virar "Não foi possível confirmar seu vínculo" nem "Nenhuma pendência" falsos (v112).
// Verificação estrutural dos pontos que causavam o travamento (o comportamento visual está em test-personal-area-ui.mts).
import fs from "node:fs";
const read = file => fs.readFileSync(file, "utf8");
const app = read("src/context/AppContext.tsx"), hook = read("src/hooks/useCurrentUserPendingApplications.ts"), pending = read("src/pages/PendingApplications.tsx");
const select = read("src/pages/SelectProfile.tsx"), identity = read("src/services/userIdentityService.ts");
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
check(app.includes("identitySettled") && app.includes("failIdentity") && !app.includes('reject(new Error("identity-reconciliation-timeout"))'),
  "A reconciliação de identidade voltou a descartar o resultado tardio depois do limite de espera.");
check(/identitySettled = true;[\s\S]{0,200}setIdentityReconciliationStatus\("complete"\)/.test(app),
  "Uma reconciliação que termina depois do limite não volta o estado para 'complete'.");
check(hook.includes("includeMetadataChanges: true") && hook.includes("snapshot.metadata.fromCache") && hook.includes("serverConfirmed"),
  "A consulta de pendências voltou a tratar resultado vazio do cache local como confirmação do servidor.");
check(pending.includes("linkUnconfirmed") && pending.includes("pending-link-unconfirmed"),
  "PendingApplications afirma 'nenhuma pendência' sem confirmação do servidor.");
check(pending.indexOf("const pendingApplicationCompanies = useMemo") < pending.indexOf('profileIndex.status === "ready" &&'),
  "PendingApplications chama hook depois de um retorno antecipado (quebra a ordem dos hooks quando os vínculos chegam).");
check(select.includes("identityFailed") && select.includes('refreshSession("manual")') && select.includes('addEventListener("online"'),
  "SelectProfile perdeu a nova tentativa automática da confirmação de vínculo.");
check(identity.includes("Promise.all") && !/for \(const emailCandidate of emailCandidates\)/.test(identity) && !/for \(const migration of REFERENCE_MIGRATIONS\)/.test(identity),
  "A reconciliação de identidade voltou a fazer as leituras de login em fila (estoura o limite em rede móvel).");
if (failures.length) { console.error("WEAK_NETWORK_SESSION_FAIL"); failures.forEach(f => console.error("- " + f)); process.exit(1); }
console.log("WEAK_NETWORK_SESSION_PASS 7");
