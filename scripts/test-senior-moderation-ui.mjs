// Painel Sênior › Suspensos e bloqueados: abas, "Ver perfil" para cada participante e "Remover todas as viagens"
// (somente Sênior, com confirmação forte). Renderiza o modal real (SSR) e confere a ligação entre telas, serviços e servidor.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const read = f => fs.readFileSync(f, "utf8");
const cache = path.resolve("node_modules/.cache"); fs.mkdirSync(cache, { recursive: true });
const dir = fs.mkdtempSync(path.join(cache, "nvu-senior-mod-"));
const stubs = [
  [/common\/CachedImage$/, `export const CachedImage = () => null;`],
  [/\/SeniorMemberActions$/, `export const SeniorMemberActions = () => null;`],
  [/services\/seniorAccountAdministrationService$/, `export const endSeniorOperationalSuspension = async () => {}; export const reverseSeniorSuspension = async () => {};
    export const SENIOR_TRIP_REMOVAL_CONFIRMATION = "REMOVER TODAS AS VIAGENS"; export const previewSeniorMemberTripRemoval = async () => ({ activeTrips: 0, byCompany: [] }); export const removeAllMemberTripsSenior = async () => ({});
    export const SENIOR_TRIP_RESTORE_CONFIRMATION = "RECUPERAR VIAGENS"; export const recoverSeniorBlockedAccount = async () => ({ success: true }); export const listSeniorTripRemovalAudits = async () => ({ audits: [] });
    export const previewSeniorTripRestore = async () => ({ trips: [], available: 0 }); export const restoreSeniorMemberTrips = async () => ({ success: true, restored: 0 }); export const restoreSeniorMemberAccess = async () => ({success:true});`],
  [/lib\/simulatorOptions$/, `export const formatSimulatorLabel = v => v || "";`],
  [/lib\/driverDisplayIdentity$/, `export const driverDisplayIdentity = u => ({ name: u.name || "Sem nome", profilePhotoURL: "" });`],
  [/^sonner$/, `export const toast = { error() {}, success() {} };`],
];
const out = path.join(dir, "bundle.mjs");
await build({
  entryPoints: ["src/components/admin/SuspendedMembersModal.tsx"], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "silent",
  jsx: "automatic", external: ["react", "react-dom", "react/jsx-runtime", "lucide-react"], loader: { ".css": "empty" }, define: { "import.meta.env": "{}" },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /.*/ }, a => { const hit = stubs.find(([re]) => re.test(a.path)); return hit ? { path: a.path, namespace: "stub", pluginData: hit[1] } : undefined; });
    b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "js" }));
  } }],
});
const { SuspendedMembersModal } = await import(pathToFileURL(out).href);
globalThis.document = {};
const records = [
  { userId: "u-susp", user: { name: "Suspenso Um", email: "s@x.test" }, companyId: "f1", companyName: "Frota 1", suspensionType: "account", suspension: { active: true, type: "account", reason: "Teste" } },
  { userId: "u-block", user: { name: "Bloqueado Dois", email: "b@x.test" }, companyId: "", companyName: "Sem empresa vinculada", suspensionType: "blocked", suspension: { active: true, type: "blocked", reason: "Trapaça" } },
];
const html = props => renderToStaticMarkup(React.createElement(SuspendedMembersModal, { open: true, records, loading: false, onClose() {}, onRefresh() {}, ...props }));

const first = html({ onViewProfile() {} });
assert.match(first, /Suspensos e bloqueados/, "título");
assert.match(first, /data-tab="suspended"[^>]*>Suspensos \(1\)/, "aba de suspensos com contagem");
assert.match(first, /data-tab="blocked"[^>]*>Contas bloqueadas \(1\)/, "aba de bloqueados com contagem");
assert.match(first, /data-tab="trips"[^>]*>Viagens excluídas/, "aba de viagens excluídas");
assert.match(first, /Suspenso Um/, "a aba inicial lista os suspensos");
assert.ok(!first.includes("Bloqueado Dois"), "bloqueados ficam na outra aba");
assert.match(first, /data-action="view-profile"/, "Ver perfil para cada participante");
assert.match(first, /data-action="remove-all-trips"/, "Remover todas as viagens para cada participante");
assert.match(first, /Encerrar suspensão/, "suspensos mantêm Encerrar suspensão");
assert.ok(!html({}).includes('data-action="view-profile"'), "sem a ação de abrir perfil, o botão não aparece");
assert.ok(!html({ open: false }).includes("Suspensos e bloqueados"), "fechado não renderiza");
assert.ok(!html({ records: [] }).includes('data-action="remove-all-trips"'), "sem registros, nada para remover");

// Ligações entre as camadas.
const modal = read("src/components/admin/SuspendedMembersModal.tsx");
assert.match(modal, /!blocked && <button/, "contas bloqueadas não têm 'Encerrar suspensão'");
assert.match(modal, /Nenhuma conta bloqueada ou perfil excluído foi encontrado\./);
const dialog = read("src/components/admin/RemoveMemberTripsDialog.tsx");
assert.match(dialog, /typed\.trim\(\) === SENIOR_TRIP_REMOVAL_CONFIRMATION/, "só habilita com a frase exata");
assert.match(dialog, /reason\.trim\(\)\.length >= 5/, "motivo obrigatório");
assert.match(dialog, /count > 0/, "exige viagens ativas");
assert.match(dialog, /removeAllMemberTripsSenior\(userId, reason\.trim\(\), count, typed\.trim\(\)\)/, "envia a contagem da prévia");
const panel = read("src/pages/admin/SeniorPanel.tsx");
assert.match(panel, /onViewProfile=\{\(userId\) =>/, "painel abre o perfil");
assert.match(panel, /openSuspendedMembers: true/, "voltar reabre a lista");
assert.match(panel, /profilePath\("admin", \{ kind: "driver", id: userId \}\)/, "mesma rota de perfil usada no resto do app");
const restorePanel = read("src/components/admin/RestoreMemberTripsPanel.tsx");
assert.ok(restorePanel.includes("SENIOR_TRIP_RESTORE_CONFIRMATION"));
assert.ok(restorePanel.includes("restoreSeniorMemberTrips"));
assert.ok(restorePanel.includes("Selecionar todas desta página"));
assert.ok(restorePanel.includes("<ModalSelect"), "recuperação usa seletor personalizado");
assert.ok(!restorePanel.includes("<select"), "não abre seletor genérico Android");
const memberActions = read("src/components/admin/SeniorMemberActions.tsx");
assert.ok(memberActions.includes("accountBlocked && !accountDeleted"));
assert.ok(memberActions.includes("Promover a administrador"), "opção de promover a administrador no Painel Sênior");
assert.match(memberActions, /manageFleetMembership\(\{\s*action:\s*"set-role"/, "a promoção usa o comando de papel da empresa");
assert.ok(memberActions.includes("membershipPatch"), "a tela atualiza o papel do vínculo, sem sobrescrever papéis globais");
assert.ok(memberActions.includes("user?.companyId === companyId"), "só sincroniza o papel global quando a empresa promovida é a empresa principal");
assert.match(memberActions, /action === "promote".*Confirmo que este funcionário receberá acesso administrativo/s, "confirmação explícita antes de promover");
assert.match(read("functions/src/fleetMembership.ts"), /if \(input\?\.action === "set-role"\)/, "o backend já possui o comando de papel");
assert.match(read("functions/src/companyAccess.ts"), /!hasSeniorClaim\(context\)/, "o comando aceita o Sênior autenticado");
assert.match(read("scripts/test-senior-trip-removal-emulator.mjs"), /action: "set-role".*role: "admin"/s, "o teste do emulador valida a promoção Sênior no servidor");
assert.ok(memberActions.includes("recoverSeniorBlockedAccount(member.userId"));
assert.ok(read("functions/src/seniorEmployeeActions.ts").includes("export const recoverSeniorBlockedAccount"));
assert.ok(read("src/pages/admin/fleet/DriversTab.tsx").includes("isSeniorAuthenticated && seniorCompanyId === activeCompanyId"));
assert.ok(read("functions/src/companyAccess.ts").includes("!hasSeniorClaim(context)"));

const server = read("functions/src/seniorTripRemoval.ts");
assert.match(server, /requireActiveSenior\(context\)/, "somente Sênior ativo");
assert.match(server, /TRIP_REMOVAL_CONFIRMATION = "REMOVER TODAS AS VIAGENS"/);
const code = server.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/walletsUntouched|notificationsSent/g, "");
assert.ok(!/wallet|saldo|balance|notification|prize|premio/i.test(code), "o servidor não mexe em carteiras/saldos/prêmios nem envia notificações");
assert.ok(read("functions/src/index.ts").includes("previewSeniorMemberTripRemoval, removeAllMemberTripsSenior, listSeniorTripRemovalAudits, previewSeniorTripRestore, restoreSeniorMemberTrips"));
assert.ok(server.includes("export const restoreSeniorMemberTrips"));
assert.ok(server.includes("restorationSlotPatch"));
assert.ok(read("functions/src/index.ts").includes("listSeniorTripRemovalAudits, previewSeniorTripRestore, restoreSeniorMemberTrips"));
assert.ok(read("functions/src/index.ts").includes("recoverSeniorBlockedAccount"));
fs.rmSync(dir, { recursive: true, force: true });
console.log("PASS: Painel Sênior — suspensos/bloqueados, ver perfil e remoção de viagens");
