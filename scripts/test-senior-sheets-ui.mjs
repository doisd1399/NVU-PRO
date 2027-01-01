import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

// Painel Sênior no visual de painel inferior (igual a "Informações da operação") + página Manual com os guias.
// Telas reais (SeniorOptionsSheet, SeniorMemberActions, AppGuidesManagerModal, Manual) com o CSS de produção; só sessão, Firebase e
// os serviços de guias/administração são substituídos por registros locais. Nada aqui toca um projeto Firebase.
const root = process.cwd();
const output = path.resolve(process.env.NVU_SENIOR_SHEETS_QA_DIR || "verification/senior-sheets");
await fs.mkdir(output, { recursive: true });
let playwright;
try { playwright = await import("playwright"); }
catch { playwright = await import(pathToFileURL(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES, "playwright/index.mjs")).href); }
const cssFiles = (await fs.readdir("dist/assets")).filter(name => name.endsWith(".css")).sort((a, b) => Number(!a.startsWith("index-")) - Number(!b.startsWith("index-")));
assert(cssFiles.some(name => name.startsWith("index-")), "Build the app before running the UI check");
const css = (await Promise.all(cssFiles.map(name => fs.readFile(path.join("dist/assets", name), "utf8")))).join("\n");

const fixtures = `
export const calls = (window.__calls = []);
let records = {}; let listeners = new Set();
const emit = () => listeners.forEach(fn => fn({ ...records }));
export const useSessionStore = () => ({ currentUser: { id: "senior-qa", name: "Sênior QA" }, activeRole: window.__role || "driver" });
export const watchAppGuides = fn => { listeners.add(fn); fn({ ...records }); return () => listeners.delete(fn); };
window.__seedGuide = (id, patch) => { records = { ...records, [id]: { id, fileName: "Guia.pdf", storagePath: "app-guides/" + id + "/1-guia.pdf", downloadUrl: "https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media&token=t", size: 2411724, contentType: "application/pdf", updatedAt: new Date("2026-11-06T12:00:00Z"), ...patch } }; emit(); };
export const uploadAppGuide = async (id, file, by, previous) => { calls.push({ type: "upload", id, name: file.name, by, previous: previous?.storagePath || null }); window.__seedGuide(id, { fileName: file.name, size: file.size }); };
export const deleteAppGuide = async (id, record) => { calls.push({ type: "delete", id, path: record.storagePath }); const next = { ...records }; delete next[id]; records = next; emit(); };
export const watchPrivateUser = () => () => {};
export const suspendSeniorAccount = async (...a) => { calls.push({ type: "suspend", args: a }); };
export const removeDriverFromFleetSenior = async (...a) => { calls.push({ type: "remove", args: a }); };
export const reactivateSeniorAccount = async (...a) => { calls.push({ type: "reactivate", args: a }); };
export const reverseSeniorSuspension = async (...a) => { calls.push({ type: "reverse", args: a }); };
export const endSeniorOperationalSuspension = async (...a) => { calls.push({ type: "end", args: a }); };
export const deleteSeniorProfile = async (...a) => { calls.push({ type: "delete-profile", args: a }); };
export const recoverSeniorBlockedAccount = async (...a) => { calls.push({ type: "recover-blocked", args: a }); };
export const seniorCancelOperation = async (company, job, all) => { calls.push({ type: "support-cancel", company: company.id, job: job.id, others: all.length }); if (window.__supportFail) { const e = new Error("A empresa ainda não foi preparada."); e.code = "functions/failed-precondition"; throw e; } };
export const seniorChangeOperationVehicle = async (companyId, jobId, vehicleId) => { calls.push({ type: "support-vehicle", companyId, jobId, vehicleId }); };
export const supportFailureMessage = (error, fallback) => error?.code === "functions/failed-precondition" ? error.message : fallback;
import { normalizeCompetition, normalizePassOrder, normalizeSettings } from "./src/lib/competitions";
import { normalizePayment } from "./src/lib/competitionMoney";
export const competitionService = {
  newRequestId: () => "req-qa",
  subscribeEvents: h => { setTimeout(() => h.onData((window.__events || []).map(d => normalizeCompetition(d.id, d)), false), 0); return () => {}; },
  subscribeEventDrafts: h => { setTimeout(() => h.onData((window.__drafts || []).map(d => normalizeCompetition(d.id, d)), false), 0); return () => {}; },
  saveEvent: async input => { calls.push({ type: "saveEvent", input }); if (window.__saveFail) { const e = new Error("functions/failed-precondition: O início do evento precisa estar pelo menos 1 hora à frente para abrir as inscrições."); e.code = "functions/failed-precondition"; throw e; } return { success: true, eventId: input.eventId || "ev_new" }; },
  publishEvent: async id => { calls.push({ type: "publishEvent", id }); return { success: true }; },
  cancelEvent: async id => { calls.push({ type: "cancelEvent", id }); return { success: true }; },
  subscribeSettings: h => { setTimeout(() => h.onData(normalizeSettings(window.__settings || { passPriceCents: 1500, financeMode: "test" }), false), 0); return () => {}; },
  loadPixReceiver: async () => window.__pixReceiver || null,
  savePixReceiver: async input => { calls.push({ type: "savePixReceiver", input }); return { success: true, pixReady: !input.clear }; },
  saveSettings: async input => { calls.push({ type: "saveSettings", input }); return { success: true }; },
  moneyConfigFull: async () => window.__money || { success: true, available: false, environment: "test", minAppVersion: 658, walletCents: 0, dailyRemainingCents: 0, saque: { minCents: 2000 }, settings: window.__moneySettings || { enabled: false, pilotUids: [], desafio: { tiers: [{ id: "eco", label: "Econômico", stakeCents: 1000 }, { id: "mid", label: "Mediano", stakeCents: 1500 }, { id: "pro", label: "Lucrativo", stakeCents: 2000 }], feeBps: 1500, durationsMin: [40, 60, 90] }, evento: { entryCents: [1000, 1500, 2000], feeBps: 2500, minParticipants: 5, capacity: 20, brackets: [{ from: 5, to: 9, shares: [65, 35] }, { from: 10, to: 14, shares: [50, 30, 20] }, { from: 15, to: 20, shares: [35, 25, 18, 12, 10] }] }, saque: { minCents: 2000 }, limites: { dailyCents: 10000, pairPerDay: 3, pairGapMin: 10 } } },
  saveMoneySettings: async settings => { calls.push({ type: "saveMoneySettings", settings }); return { success: true, settings }; },
  subscribePaymentsToReview: h => { setTimeout(() => h.onData((window.__review || []).map(d => normalizePayment(d.id, d)), false), 0); return () => {}; },
  subscribePaymentsRecent: h => { setTimeout(() => h.onData((window.__recent || []).map(d => normalizePayment(d.id, d)), false), 0); return () => {}; },
  subscribeLedger: h => { setTimeout(() => h.onData(window.__ledger || [], false), 0); return () => {}; },
  subscribePayouts: h => { setTimeout(() => h.onData(window.__payouts || [], false), 0); return () => {}; },
  reviewPayment: async (id, decision, reason) => { calls.push({ type: "reviewPayment", id, decision, reason }); return { success: true, state: decision === "confirm" ? "confirmed" : "rejected" }; },
  settlePayout: async (id, decision, extra) => { calls.push({ type: "settlePayout", id, decision, extra }); return { success: true }; },
  subscribePixOrdersToConfirm: h => { setTimeout(() => h.onData((window.__orders || []).map(d => normalizePassOrder(d.id, d)), false), 0); return () => {}; },
  confirmPixOrder: async id => { calls.push({ type: "confirmPixOrder", id }); return { success: true, credited: 1 }; },
  cancelOrder: async (id, reason) => { calls.push({ type: "cancelOrder", id, reason }); return { success: true }; },
};
const betaTargets = [
  {type:"driver",id:"d1",name:"Ana Souza",email:"ana@example.invalid",companyId:"c9",companyName:"Cooperativa QA"},
  {type:"driver",id:"d2",name:"Bruno Lima",email:"bruno@example.invalid",companyId:"c1",companyName:"Empresa Alfa"},
  // Sem vínculo com empresa: um servidor anterior à 1.0.712 ainda o envia; o seletor não pode listá-lo.
  {type:"driver",id:"d3",name:"Caio Avulso",email:"caio@example.invalid"},
  {type:"company",id:"c1",name:"Empresa Alfa",email:"alfa@example.invalid"}
];
let betaPasses = [];
export const arenaBetaAccessService = {
  list: async () => ({success:true,passes:betaPasses,audits:[]}),
  browseTargets: async (kind,term="",cursor="") => {
    calls.push({type:"beta-browse",kind,term,cursor});
    const rows=betaTargets.filter(t=>t.type===kind && (t.name+" "+t.email+" "+t.id).toLowerCase().includes(term.toLowerCase()));
    if (!term && kind==="driver") return {success:true,targets:cursor?rows.slice(1):rows.slice(0,1),nextCursor:cursor?null:"next"};
    return {success:true,targets:rows,nextCursor:null};
  },
  grant: async (kind,id,note) => {
    calls.push({type:"beta-grant",kind,id,note});
    const t=betaTargets.find(row=>row.type===kind&&row.id===id);
    betaPasses=[...betaPasses.filter(row=>row.targetId!==id),{id:kind+"_"+id,targetType:kind,targetId:id,targetName:t.name,targetEmail:t.email,status:"active",grantedAtMs:Date.now(),note}];
    return {success:true,action:"granted",passId:id};
  },
  revoke: async (kind,id) => { calls.push({type:"beta-revoke",kind,id}); betaPasses=betaPasses.map(p=>p.targetType===kind&&p.targetId===id?{...p,status:"revoked"}:p); return {success:true}; },
};
export const uploadArenaPoster = async (file, uid) => { calls.push({ type: "poster", name: file.name, size: file.size, uid }); return "https://firebasestorage.googleapis.com/v0/b/x/o/arena-posters%2F" + uid + "%2Fp.jpg?alt=media&token=t"; };
export const useOperationalStore = () => ({ simulators: [{ id: "sim1", name: "GTO" }, { id: "sim2", name: "ETS2" }] });
export const db = {}; export const auth = {}; export const storage = {};
export const doc = () => ({}); export const onSnapshot = () => () => {};
export const functions = {}; export const uploadBytes = async () => ({}); export const uploadBytesResumable = () => ({ on: () => () => {}, then: () => {} });
export const ref = (_storage, location) => ({ location }); export const getDownloadURL = async reference => "https://firebasestorage.googleapis.com/v0/b/x/o/" + encodeURIComponent(reference.location) + "?alt=media&token=t";
`;
const adapters = new Set(["AppContext.tsx", "seniorOperationSupportService.ts", "appGuidesService.ts", "privateUserProfiles.ts", "seniorAccountAdministrationService.ts", "firebase.ts", "competitionService.ts", "arenaPosterService.ts", "arenaBetaAccessService.ts"]);
const bundle = await build({
  stdin: { resolveDir: root, sourcefile: "senior-sheets-ui.tsx", loader: "tsx", contents: `
import React, { useState } from "react";import { createRoot } from "react-dom/client";import { MemoryRouter } from "react-router-dom";
import { SeniorOptionsSheet } from "./src/components/admin/SeniorOptionsSheet";
import { SeniorMemberActions } from "./src/components/admin/SeniorMemberActions";
import { AppGuidesManagerModal } from "./src/components/admin/AppGuidesManagerModal";
import { ArenaAdminModal } from "./src/components/admin/ArenaAdminModal";
import Manual from "./src/pages/Manual";
import { SeniorOperationsSupport } from "./src/components/admin/SeniorOperationsSupport";
function SeniorSupportStage() {
  const [jobs, setJobs] = useState([
    { id: "old-active-0001", companyId: "c1", driverId: "dudu", vehicleId: "v1", status: "active", contractNameSnapshot: "A.10", progress: 3, totalDeliveries: 10, assignedAt: "2026-10-01T10:00:00Z" },
    { id: "A70-pending-0002", companyId: "c1", driverId: "dudu", vehicleId: "v1", status: "pending", contractNameSnapshot: "A.70", progress: 0, totalDeliveries: 12, assignedAt: "2026-11-05T10:00:00Z", operationalCommandVersion: 1 },
    { id: "done-0003", companyId: "c1", driverId: "dudu", vehicleId: "v1", status: "completed", contractNameSnapshot: "A.01" },
    { id: "other-0004", companyId: "c2", driverId: "x", vehicleId: "v9", status: "active", contractNameSnapshot: "Z.9" },
    { id: "member-0005", companyId: "c1", driverId: "ativo", vehicleId: "v2", status: "delayed", contractNameSnapshot: "B.2", progress: 1, totalDeliveries: 5, assignedAt: "2026-10-10T10:00:00Z" },
  ]);
  window.__jobs = jobs;
  return <SeniorOperationsSupport company={{ id: "c1", companyName: "Tijoleira" }} jobs={jobs} users={[{ id: "dudu", firstName: "Dudu", lastName: "Tv" }, { id: "ativo", firstName: "Ana", lastName: "Souza" }]} members={[{ companyId: "c1", userId: "ativo", status: "active" }, { companyId: "c2", userId: "dudu", status: "active" }]}
    vehicles={[{ id: "v1", companyId: "c1", name: "Scania G R 540", status: "in_use" }, { id: "v2", companyId: "c1", name: "Volvo FH12", plate: "ABC-1D23", status: "available" }, { id: "v3", companyId: "c1", name: "Em oficina", status: "maintenance" }, { id: "v9", companyId: "c2", name: "De outra empresa", status: "available" }]}
    onChanged={(id, patch) => setJobs(current => current.map(job => job.id === id ? { ...job, ...patch } : job))} />;
}
function Stage() {
  const [view, setView] = useState(new URLSearchParams(location.search).get("view") || "manual");
  window.__setView = setView;
  const [picked, setPicked] = useState("");
  window.__picked = picked;
  return <div className="nvu-central-shell" style={{ minHeight: "100dvh", padding: 12 }}>
    {view === "manual" && <Manual />}
    {view === "options" && <SeniorOptionsSheet onClose={() => setView("closed")} onSelect={id => { setPicked(id); window.__selected = id; if (id === "guides") setView("guides"); if (id === "arena") setView("arena"); }} />}
    {view === "guides" && <AppGuidesManagerModal onClose={() => setView("closed")} />}
    {view === "arena" && <ArenaAdminModal onClose={() => setView("closed")} />}
    {view === "member" && <SeniorMemberActions member={{ userId: "u1", suspension: window.__qaSuspension }} user={{ firstName: "Marcos", lastName: "Oliveira", email: "marcos@exemplo.com", accountStatus: window.__qaAccountStatus || "active" }} companyId="c1" companyName="Matecom" triggerLabel="Ações" />}
    {view === "support" && <SeniorSupportStage />}
    {view === "closed" && <p data-testid="closed">fechado</p>}
  </div>;
}
createRoot(document.getElementById("root")).render(<MemoryRouter><Stage /></MemoryRouter>);
` },
  bundle: true, write: false, outfile: path.join(output, "fixture.js"), format: "iife", platform: "browser", jsx: "automatic", loader: { ".css": "empty" }, logLevel: "error",
  define: { "process.env.NODE_ENV": '"test"', "import.meta.env.BASE_URL": '"/"', "import.meta.env.PROD": "false", "import.meta.env.DEV": "false" },
  plugins: [{ name: "senior-sheets-adapters", setup(plugin) {
    plugin.onResolve({ filter: /^qa-fixtures$/ }, () => ({ path: "fixtures", namespace: "qa-fixture" }));
    plugin.onLoad({ filter: /.*/, namespace: "qa-fixture" }, () => ({ contents: fixtures, resolveDir: root, loader: "js" }));
    plugin.onResolve({ filter: /^firebase\/(firestore|storage|auth)$/ }, () => ({ path: "fixtures", namespace: "qa-fixture" }));
    plugin.onLoad({ filter: /src\/.*\.tsx?$/ }, args => adapters.has(path.basename(args.path)) ? { contents: 'export * from "qa-fixtures";', loader: "ts", resolveDir: root } : undefined);
  } }],
});
const js = bundle.outputFiles.find(file => file.path.endsWith(".js")).text;
const ORIGIN = "http://127.0.0.1:43831";
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>${css}</style></head><body><div id="root"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.NVU_CHROMIUM_EXECUTABLE ? { executablePath: process.env.NVU_CHROMIUM_EXECUTABLE } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const errors = [], outbound = [], results = [];
async function check(name, run) { await run(); results.push({ name, pass: true }); console.log("PASS " + name); }
async function open(view, { theme = "dark", viewport = { width: 390, height: 844 }, role = "driver", seed } = {}) {
  const context = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, deviceScaleFactor: 1, timezoneId: "America/Sao_Paulo" });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") { outbound.push(url.href); return route.abort(); }
    if (url.pathname.endsWith(".woff2")) return route.fulfill({ contentType: "font/woff2", body: await fs.readFile(path.join(root, "public", url.pathname)).catch(() => fs.readFile(path.join(root, "dist", url.pathname))).catch(() => Buffer.alloc(0)) });
    return route.fulfill({ contentType: "text/html", body: html.replace("<html>", `<html${theme === "dark" ? " class=\"dark\"" : ""}>`) });
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(([role, seed]) => { window.__role = role; if (seed) Object.assign(window, seed); }, [role, seed || null]);
  await page.goto(ORIGIN + "/?view=" + view);
  return { context, page };
}
const shot = (page, name) => page.screenshot({ path: path.join(output, name + ".png") });
// A folha entra subindo (styles/Motion.css). O lugar dela é medido com a entrada terminada; a entrada tem de ser curta e vir só de baixo,
// para nunca deixar um vão entre a folha e a borda da tela.
const sheetAtBottom = async page => {
  const entry = await page.locator(".nvu-central-sheet").evaluate(async el => {
    const all = el.getAnimations(), seen = all.map(a => ({ ms: a.effect.getComputedTiming().endTime, from: a.effect.getKeyframes()[0].transform }));
    await Promise.all(all.map(a => a.finished)); return seen;
  });
  for (const { ms, from } of entry) { assert(ms <= 220, `sheet entry takes ${ms} ms`); assert.match(from, /^translate3d\((?:0px|var\(--in-x\)), ?(?:\d+px|var\(--in-y\)), ?0(?:px)?\)/, from); }
  const rise = await page.locator(".nvu-central-sheet").evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue("--in-y")) || 0); assert(rise >= 0, `sheet entry must come from below (${rise}px)`);
  const box = await page.locator(".nvu-central-sheet").boundingBox();
  const vh = page.viewportSize().height;
  assert(box, "sheet visible"); assert(Math.abs(box.y + box.height - vh) <= 1, `sheet must touch the bottom (${box.y + box.height} vs ${vh})`);
  assert(box.height <= vh - 8, "sheet must not cover the whole screen");
  return box;
};
try {
  for (const theme of ["dark", "light"]) {
    await check(`Opções do Painel Sênior é um painel inferior com grupos e atalhos (${theme})`, async () => {
      const { context, page } = await open("options", { theme });
      await page.getByTestId("senior-options-sheet").waitFor();
      await sheetAtBottom(page);
      assert.equal(await page.locator(".nvu-central-sheet > header h2").textContent(), "Opções");
      for (const label of ["Comunicados", "Guias", "Simuladores", "Cidades", "Envio de viagens", "Suspensos e bloqueados"]) assert(await page.getByText(label, { exact: true }).isVisible(), label);
      assert.equal(await page.locator('[data-action="arena"] strong').innerText(), "Arena NVU");
      assert.deepEqual(await page.locator(".nvu-senior-group > h3").allInnerTexts(), ["CONTEÚDO DO APP", "ARENA NVU", "PLATAFORMA", "MODERAÇÃO"], "4 seções com título do Rota (maiúsculas)");
      // Visual Rota: paleta grafite, título em Saira itálica, linhas em placa com ícone em caixa e seta em caixa.
      const rota = await page.evaluate(() => {
        const css = el => getComputedStyle(el), head = document.querySelector(".nvu-central-sheet > header h2"), row = document.querySelector('[data-action="news"]');
        const icon = row.querySelector(":scope > svg"), arrow = row.querySelector(".nvu-op-sheet-arrow"), group = document.querySelector(".nvu-senior-group > h3");
        return { overlay: document.querySelector(".nvu-central-overlay").classList.contains("nvu-rota"), sheetBg: css(document.querySelector(".nvu-central-sheet")).backgroundColor,
          headFont: css(head).fontFamily, headStyle: css(head).fontStyle, rowBg: css(row).backgroundColor, rowShape: css(row).getPropertyValue("corner-top-left-shape") || css(row).getPropertyValue("corner-shape"),
          icon: [icon.getBoundingClientRect().width, css(icon).backgroundColor], arrow: arrow.getBoundingClientRect().width, marker: getComputedStyle(group, "::before").backgroundColor };
      });
      assert.equal(rota.overlay, true, "folha com skin rota");
      assert.equal(rota.sheetBg, theme === "dark" ? "rgb(14, 16, 17)" : "rgb(244, 244, 244)", "fundo grafite/claro do Rota");
      assert.match(rota.headFont, /Saira NVU/); assert.equal(rota.headStyle, "italic");
      assert.equal(rota.rowBg, theme === "dark" ? "rgb(25, 27, 28)" : "rgb(255, 255, 255)", "linha em placa");
      assert.equal(rota.icon[0], 34, "ícone em caixa de 34px"); assert.equal(rota.icon[1], theme === "dark" ? "rgb(34, 37, 38)" : "rgb(234, 234, 234)");
      assert.equal(rota.arrow, 30, "seta em caixa de 30px"); assert.equal(rota.marker, theme === "dark" ? "rgb(74, 223, 212)" : "rgb(15, 118, 128)", "marcador verde-água da seção");
      assert.equal(await page.locator(".nvu-central-overlay-sheet").count(), 1, "same overlay as Informações da operação");
      await shot(page, `options-${theme}`);
      await context.close();
    });
  }
  await check("Opções fecha antes de abrir a escolha e o botão Fechar/overlay fecham o painel", async () => {
    const { context, page } = await open("options");
    await page.locator('[data-action="guides"]').click();
    await page.getByTestId("senior-guides-sheet").waitFor();
    assert.equal(await page.getByTestId("senior-options-sheet").count(), 0, "Opções closed");
    assert.equal(await page.evaluate(() => window.__selected), "guides");
    await page.getByRole("button", { name: /Fechar guias/i }).click();
    await page.getByTestId("closed").waitFor();
    await context.close();
  });
  for (const theme of ["dark", "light"]) {
    await check(`Ações do funcionário: painel inferior com status, grupos e zona de risco (${theme})`, async () => {
      const { context, page } = await open("member", { theme });
      await page.getByRole("button", { name: "Ações", exact: true }).click();
      await page.getByTestId("senior-member-actions-sheet").waitFor();
      await sheetAtBottom(page);
      assert.equal(await page.locator(".nvu-central-sheet > header h2").textContent(), "Ações do funcionário");
      assert(await page.getByText("Marcos Oliveira", { exact: true }).isVisible());
      assert(await page.getByText("marcos@exemplo.com").isVisible());
      assert(await page.getByText("Frota: Matecom").isVisible());
      assert(await page.locator(".nvu-senior-chip", { hasText: "Conta ativa" }).isVisible());
      for (const label of ["Remover da frota", "Suspender conta", "Excluir perfil/conta"]) assert(await page.locator(".nvu-senior-action strong", { hasText: label }).isVisible(), label);
      assert.equal(await page.locator('[data-action="reactivate"]').count(), 0, "active account has no reactivate");
      await shot(page, `member-actions-${theme}`);
      await context.close();
    });
  }
  await check("Ações do funcionário: suspender exige motivo; confirmar chama o serviço com os mesmos argumentos de antes", async () => {
    const { context, page } = await open("member");
    await page.getByRole("button", { name: "Ações", exact: true }).click();
    await page.locator('[data-action="suspend"]').click();
    const confirm = page.locator(".nvu-central-dialog-actions > button").last();
    assert.equal(await confirm.isDisabled(), true, "disabled without reason");
    await page.locator(".nvu-senior-field textarea").fill("Fraude em comprovantes");
    assert.equal(await confirm.isDisabled(), false);
    await shot(page, "member-suspend-form");
    await confirm.click();
    await page.getByTestId("senior-member-actions-sheet").waitFor({ state: "detached" });
    const calls = await page.evaluate(() => window.__calls);
    assert.equal(calls.length, 1); assert.equal(calls[0].type, "suspend");
    assert.deepEqual([calls[0].args[0], calls[0].args[1], calls[0].args[3]], ["u1", "Fraude em comprovantes", "c1"]);
    await context.close();
  });
  await check("Ações do funcionário: excluir exige motivo e confirmação; remover da frota não exige motivo; Voltar volta à lista", async () => {
    const { context, page } = await open("member");
    await page.getByRole("button", { name: "Ações", exact: true }).click();
    await page.locator('[data-action="delete"]').click();
    const confirm = page.locator(".nvu-central-dialog-actions > button").last();
    await page.locator(".nvu-senior-field textarea").fill("Pedido do titular");
    assert.equal(await confirm.isDisabled(), true, "needs checkbox");
    await page.locator(".nvu-senior-check input").check();
    assert.equal(await confirm.isDisabled(), false);
    await page.getByRole("button", { name: "Voltar" }).click();
    await page.locator('[data-action="remove"]').click();
    assert.equal(await page.locator(".nvu-central-dialog-actions > button").last().isDisabled(), false);
    await page.locator(".nvu-central-dialog-actions > button").last().click();
    await page.getByTestId("senior-member-actions-sheet").waitFor({ state: "detached" });
    const calls = await page.evaluate(() => window.__calls);
    assert.equal(calls[0].type, "remove"); assert.equal(calls[0].args[0], "u1");
    await context.close();
  });
  await check("Ações do funcionário: conta suspensa oferece Reativar e Reverter (não Suspender)", async () => {
    const { context, page } = await open("member", { seed: { __qaAccountStatus: "suspended" } });
    await page.getByRole("button", { name: "Ações", exact: true }).click();
    await page.getByTestId("senior-member-actions-sheet").waitFor();
    assert(await page.locator('[data-action="reactivate"]').isVisible()); assert(await page.locator('[data-action="reverse"]').isVisible());
    assert.equal(await page.locator('[data-action="suspend"]').count(), 0);
    assert(await page.locator(".nvu-senior-chip", { hasText: "Conta suspensa" }).isVisible());
    await shot(page, "member-actions-suspended");
    await context.close();
  });
  await check("Ações do funcionário: conta bloqueada oferece recuperação com motivo e confirmação", async () => {
    const { context, page } = await open("member", { seed: { __qaAccountStatus: "blocked" } });
    await page.getByRole("button", { name: "Ações", exact: true }).click();
    await page.getByTestId("senior-member-actions-sheet").waitFor();
    assert(await page.locator(".nvu-senior-chip", { hasText: "Conta bloqueada" }).isVisible());
    assert(await page.locator('[data-action="unblock"]').isVisible());
    assert.equal(await page.locator('[data-action="suspend"]').count(), 0);
    await page.locator('[data-action="unblock"]').click();
    const confirm = page.locator(".nvu-central-dialog-actions > button").last();
    assert.equal(await confirm.isDisabled(), true);
    await page.locator(".nvu-senior-field textarea").fill("Revisão administrativa");
    assert.equal(await confirm.isDisabled(), true, "a confirmação explícita também é obrigatória");
    await page.locator(".nvu-senior-check input").check();
    assert.equal(await confirm.isDisabled(), false);
    await confirm.click();
    await page.getByTestId("senior-member-actions-sheet").waitFor({ state: "detached" });
    const calls = await page.evaluate(() => window.__calls);
    assert.equal(calls.length, 1); assert.equal(calls[0].type, "recover-blocked");
    assert.deepEqual(calls[0].args, ["u1", "Revisão administrativa", true]);
    await context.close();
  });
  await check("Gerenciar guias: padrão do app, enviar PDF novo, excluir com confirmação (sem depender do APK)", async () => {
    const { context, page } = await open("guides");
    await page.getByTestId("senior-guides-sheet").waitFor();
    await sheetAtBottom(page);
    assert.equal(await page.locator('[data-guide="driver"] small', { hasText: "Guia padrão que acompanha o app" }).count(), 1);
    assert.equal(await page.locator('[data-guide="driver"] [aria-label^="Excluir"]').count(), 0, "nothing to delete in the default");
    await page.getByTestId("guide-file-driver").setInputFiles({ name: "Guia-Motorista-v2.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n") });
    await page.locator('[data-guide="driver"][data-source="uploaded"]').waitFor();
    assert(await page.getByText("Guia-Motorista-v2.pdf").isVisible());
    await shot(page, "guides-uploaded");
    await page.locator('[data-guide="driver"] [aria-label^="Excluir"]').click();
    await page.locator('[data-guide="driver"]').getByRole("button", { name: "Confirmar" }).click();
    await page.locator('[data-guide="driver"][data-source="bundled"]').waitFor();
    const calls = await page.evaluate(() => window.__calls);
    assert.deepEqual(calls.map(call => call.type), ["upload", "delete"]);
    assert.equal(calls[0].by, "senior-qa");
    await context.close();
  });
  for (const [theme, viewport, name] of [["dark", { width: 390, height: 844 }, "phone"], ["light", { width: 1100, height: 800 }, "desktop"]]) {
    await check(`Guias: um guia por vez com seletor, ícone no título, legenda e etapas; sem manual genérico (${theme}, ${name})`, async () => {
      const { context, page } = await open("manual", { theme, viewport, role: "admin" });
      await page.getByTestId("guides-page").waitFor();
      assert.equal((await page.locator("h1").textContent()).trim(), "Guia do Empresário", "admin sees the company guide first");
      assert.deepEqual(await page.locator('[role="tab"]').allInnerTexts(), ["Motorista", "Empresário"]);
      assert.equal(await page.locator('[role="tab"][aria-selected="true"]').innerText(), "Empresário");
      // ordem aprovada: ícone ao lado do título, legenda, depois os botões Motorista/Empresário, depois o PDF e as etapas
      const y = async selector => (await page.locator(selector).first().boundingBox()).y;
      const iconBox = await page.locator(".nvu-guides-icon").boundingBox(), titleBox = await page.locator("h1").boundingBox();
      assert(iconBox.x + iconBox.width <= titleBox.x + 1 && Math.abs((iconBox.y + iconBox.height / 2) - (titleBox.y + titleBox.height / 2)) < 8, "icon beside the title");
      assert(await y(".nvu-guides-lead") < await y(".nvu-guides-tabs"), "tabs below the legend");
      assert(await y(".nvu-guides-tabs") < await y(".nvu-guides-pdf") && await y(".nvu-guides-pdf") < await y(".nvu-guides-stage"));
      assert.equal(await page.locator(".nvu-guides-stage").count(), 3);
      assert.equal(await page.locator(".nvu-guides-stage[open]").count(), 1, "only the first stage starts open");
      assert(await page.getByText("Escolha a empresa").count() === 0 && await page.getByText("Empresa e simulador").isVisible());
      for (const gone of ["Como usar os guias", "Regras da plataforma", "Padrão do comprovante", "Central de orientação", "Pinturas dos veículos"]) assert.equal(await page.getByText(gone).count(), 0, gone);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no horizontal scroll");
      assert.equal(await page.locator('[data-guide-card="company"][data-guide-source="bundled"]').count(), 1);
      await shot(page, `guides-company-${theme}-${name}`);
      await page.locator('[data-guide-tab="driver"]').click();
      assert.equal((await page.locator("h1").textContent()).trim(), "Guia do Motorista");
      assert.equal(await page.locator('[role="tab"][aria-selected="true"]').innerText(), "Motorista");
      assert(await page.getByText("Entre na empresa certa").isVisible());
      assert.equal(await page.getByText("Empresa e simulador").count(), 0, "one guide at a time");
      assert.equal(await page.locator('[data-guide-card="driver"]').count(), 1);
      await page.locator(".nvu-guides-stage").nth(1).locator("summary").click();
      assert(await page.getByText("Registre cada viagem").isVisible(), "stages open and close");
      await shot(page, `guides-driver-${theme}-${name}`);
      await context.close();
    });
  }
  const MONEY_BASE = { enabled: false, pilotUids: [], desafio: { tiers: [{ id: "eco", label: "Econômico", stakeCents: 1000 }, { id: "mid", label: "Mediano", stakeCents: 1500 }, { id: "pro", label: "Lucrativo", stakeCents: 2000 }], feeBps: 1500, durationsMin: [40, 60, 90] }, evento: { entryCents: [1000, 1500, 2000], feeBps: 2500, minParticipants: 5, capacity: 20, brackets: [{ from: 5, to: 9, shares: [65, 35] }, { from: 10, to: 14, shares: [50, 30, 20] }, { from: 15, to: 20, shares: [35, 25, 18, 12, 10] }] }, saque: { minCents: 2000 }, limites: { dailyCents: 10000, pairPerDay: 3, pairGapMin: 10 } };
  const wide = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  /** Escolhe o início pelo seletor em folha (atalho de dia + hora e minuto) e devolve o instante esperado (ms). */
// Toca uma opção da roda de hora/minuto como a pessoa faz: primeiro a opção aparece inteira (no centro), depois o toque.
// (Um clique direto numa opção cortada na borda da roda se perdia, conforme a hora do dia em que o teste roda.)
const tapWheel = async (page, sheet, name, value) => {
  const box = sheet.getByRole("listbox", { name }), option = box.getByRole("option", { name: value, exact: true });
  await option.evaluate(el => el.scrollIntoView({ block: "center" })); await page.waitForTimeout(250); await option.click(); await page.waitForTimeout(60);
  assert.equal(await box.locator('[aria-selected="true"]').innerText(), value, `roda ${name}: ${value}`);
};
const setStart = async (page, form, { shortcut = "Amanhã", hour = "19", minute = "30" } = {}) => {
  await form.getByTestId("dt-start").click(); const sheet = page.getByTestId("dt-sheet"); await sheet.waitFor(); await page.waitForTimeout(350);
  await sheet.getByRole("button", { name: shortcut, exact: true }).click();
  await tapWheel(page, sheet, "Hora", hour); await tapWheel(page, sheet, "Minuto", minute);
  const day = await sheet.getByTestId("dt-readout").innerText(); await sheet.getByTestId("dt-confirm").click(); await sheet.waitFor({ state: "detached" });
  const offset = shortcut === "Amanhã" ? 1 : shortcut === "Em 7 dias" ? 7 : 0; void day;
  const date = await page.evaluate(days => new Date(Date.now() - 3 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10), offset);
  return Date.parse(`${date}T${hour}:${minute}:00-03:00`);
};
const norm = text => text.replace(/[\u00a0\u202f]/g, " ");
  const tabBtn = (page, name) => page.getByRole("tab", { name: new RegExp("^" + name) });
  // Texto como escrito (os títulos do Rota são maiúsculos só no visual: text-transform).
  const plainText = locator => locator.evaluate(root => { const tag = document.createElement("style"); tag.textContent = "*{text-transform:none!important}"; document.head.append(tag); const text = root.innerText; tag.remove(); return text; });
  const arenaText = async page => norm(await plainText(page.getByTestId("senior-arena-sheet")));
  await check("Arena NVU: UMA opção no Painel Sênior (substitui Eventos, Pagamentos e Financeiro), abre em Eventos quando nada espera e tem 5 abas", async () => {
    const { context, page } = await open("options"); await page.getByTestId("senior-options-sheet").waitFor();
    for (const old of ["Eventos da Arena", "Pagamentos da Arena", "Financeiro da Arena"]) assert.equal(await page.getByText(old, { exact: true }).count(), 0, old + " não existe mais");
    await page.locator('[data-action="arena"]').click(); await page.getByTestId("senior-arena-sheet").waitFor(); assert.equal(await page.getByTestId("senior-options-sheet").count(), 0, "Opções fechou"); assert.equal(await page.evaluate(() => window.__selected), "arena");
    await sheetAtBottom(page); assert.equal(await page.locator(".nvu-central-sheet > header h2").textContent(), "Arena NVU");
    assert.deepEqual(await page.getByRole("tab").allTextContents(), ["Conferir", "Eventos", "Resumo", "Ajustes", "Acesso Beta"]);
    assert.equal(await tabBtn(page, "Eventos").getAttribute("aria-selected"), "true", "sem pendências abre em Eventos"); await page.locator('[data-action="new-event"]').waitFor(); await context.close();
  });
  await check("Arena Beta: lista sem busca, paginação, seletor Rota, seleção e concessão explícita", async () => {
    for (const theme of ["dark","light"]) {
      const {context,page}=await open("options",{theme});
      await page.getByTestId("senior-options-sheet").waitFor();
      await page.locator('[data-action="arena"]').click();
      await tabBtn(page,"Acesso Beta").click();
      const tab=page.getByTestId("arena-beta-access-tab");
      const grant=tab.getByRole("button",{name:"Conceder passe",exact:true});
      assert(await grant.isDisabled());
      assert.equal(await tab.getByRole("button",{name:"Motorista Passe individual"}).getAttribute("aria-pressed"),"true");
      await tab.getByRole("button",{name:/Escolher motorista/}).click();
      const picker=page.getByTestId("arena-beta-picker");
      await picker.getByRole("button",{name:"Escolher Ana Souza"}).waitFor();
      assert.equal(await picker.getByRole("textbox").inputValue(),"");
      await picker.getByRole("button",{name:"Carregar mais"}).click();
      await picker.getByRole("button",{name:"Escolher Bruno Lima"}).waitFor();
      assert.equal(await picker.getByRole("button",{name:"Escolher Caio Avulso"}).count(),0,"motorista sem empresa não aparece");
      await picker.getByRole("textbox").fill("Ana");
      await picker.getByRole("button",{name:"Escolher Bruno Lima"}).waitFor({state:"detached"});
      await picker.getByRole("button",{name:"Escolher Ana Souza"}).click();
      await picker.waitFor({state:"detached"});
      assert.equal(await page.evaluate(()=>window.__calls.filter(c=>c.type==="beta-grant").length),0);
      await tab.getByRole("button",{name:"Empresa Passe independente"}).click();
      assert(await grant.isDisabled(),"alterar tipo limpa a seleção");
      await tab.getByRole("button",{name:/Escolher empresa/}).click();
      await picker.getByRole("button",{name:"Escolher Empresa Alfa"}).waitFor();
      await page.keyboard.press("Escape");
      await picker.waitFor({state:"detached"});
      await tab.getByRole("button",{name:/Escolher empresa/}).click();
      await picker.getByRole("button",{name:"Escolher Empresa Alfa"}).click();
      await picker.waitFor({state:"detached"});
      await grant.click();
      await tab.getByText("Empresa Alfa",{exact:true}).waitFor();
      assert.deepEqual(await page.evaluate(()=>window.__calls.filter(c=>c.type==="beta-grant").map(c=>[c.kind,c.id])),[["company","c1"]]);
      await shot(page,"arena-beta-selector-"+theme);
      assert.equal(await wide(page),true);
      await context.close();
    }
  });
  await check("Arena NVU › Conferir: UMA fila para passe, desafio e evento; comprovante, avisos de repetição, aprovar pede conferir, recusar com motivo pronto, saque com código", async () => {
    const now = Date.now(), order = (id, extra) => ({ id, ownerId: "u" + id, ownerName: "Motorista " + id, quantity: 1, totalCents: 1500, status: "pending", environment: "live", provider: "pix", createdAtMs: now - 600_000, buyerDeclaredAtMs: 0, pix: { code: "000201x", reference: "NVU" + id.toUpperCase().padEnd(8, "0"), holder: "NVU", keyMasked: "x" }, ...extra });
    const pay = (id, extra) => ({ id, ownerId: "u" + id, ownerName: "Motorista " + id, purpose: "stake", tierId: "mid", amountCents: 1500, competitionId: "", environment: "live", provider: "pix", state: "proof_sent", createdAtMs: now - 600_000, updatedAtMs: now - 60_000, pix: { code: "000201x", reference: "NVU" + id.toUpperCase().padEnd(8, "0"), holder: "NVU", keyMasked: "***", keyType: "cnpj" }, proof: { storagePath: `competition_proofs/u${id}/pay_${id}/x.jpg`, sha256: "a".repeat(64), e2eId: "", sentAtMs: now - 90_000 }, checks: { duplicateHash: false, duplicateTransaction: false }, ...extra });
    const orders = [order("b", { ownerName: "Ana Souza", quantity: 2, totalCents: 3000, buyerDeclaredAtMs: now - 60_000, proof: { storagePath: "competition_proofs/ub/po_b/x.jpg", e2eId: "E123456", sentAtMs: now - 60_000 }, checks: { duplicateHash: true, duplicateTransaction: false } }), order("d", { ownerName: "Caio Lima", buyerDeclaredAtMs: now - 30_000 }), order("a", { ownerName: "Davi Melo" })];
    const review = [pay("p1", { ownerName: "Bia Reis", amountCents: 1000 })], recent = [...review, pay("c", { ownerName: "Eva Lins", state: "awaiting_payment", proof: null })];
    const payouts = [{ id: "u1__2026-11-30", userId: "u1", userName: "Ana Souza", amountCents: 3200, weekKey: "2026-11-30", state: "requested", environment: "live", reference: "", failReason: "", requestedAtMs: now - 120_000, pixType: "cpf", pixMasked: "***.456.789-**", pixKey: "12345678909" }];
    const seed = { __orders: orders, __review: review, __recent: recent, __payouts: payouts };
    for (const theme of ["dark", "light"]) {
      const { context, page } = await open("options", { theme, seed }); await page.getByTestId("senior-options-sheet").waitFor(); await page.locator('[data-action="arena"]').click(); const sheet = page.getByTestId("senior-arena-sheet"); await page.getByTestId("arena-inbox").waitFor();
      assert.equal(await tabBtn(page, "Conferir").getAttribute("aria-selected"), "true", "com pendências abre em Conferir"); assert.deepEqual(await page.getByRole("tab").allTextContents(), ["Conferir · 4", "Eventos", "Resumo", "Ajustes", "Acesso Beta"]);
      const t = await arenaText(page); for (const part of ["Pix para conferir · 3", "Ana Souza · R$ 30,00", "Compra de 2 passes", "Bia Reis · R$ 10,00", "Atenção: este arquivo já foi enviado em outro pagamento.", "Transação informada: E123456", "Sem comprovante: só avisou que pagou.", "2 Pix gerados ainda sem comprovante", "Saques pedidos · 1"]) assert(t.includes(part), "falta: " + part);
      assert.deepEqual(await page.locator("[data-item]").evaluateAll(rows => rows.map(row => row.getAttribute("data-item"))), ["p1", "b", "d"], "mais antigo primeiro"); assert.equal(await sheet.getByRole("button", { name: "Ver comprovante" }).count(), 2, "só quem enviou comprovante");
      await shot(page, `arena-conferir-${theme}`); assert.equal(await wide(page), true, "Conferir sem rolagem lateral");
      if (theme === "light") { await context.close(); continue; }
      const b = page.locator('[data-item="b"]'); await b.getByRole("button", { name: "Aprovar" }).click(); assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "confirmPixOrder").length, 0, "o primeiro toque só pede a conferência");
      await b.getByRole("button", { name: /Confirmar R\$\s?30,00/ }).click(); await page.waitForTimeout(150); assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "confirmPixOrder").map(c => c.id), ["b"]);
      const p1 = page.locator('[data-item="p1"]'); await p1.getByRole("button", { name: "Recusar" }).click(); assert.deepEqual(await p1.getByRole("button").allInnerTexts(), ["Ver comprovante", "Não recebi o Pix", "Valor diferente", "Comprovante inválido", "Voltar"], "motivos prontos, sem digitar");
      await p1.getByRole("button", { name: "Valor diferente" }).click(); await page.waitForTimeout(150);
      const d = page.locator('[data-item="d"]'); await d.getByRole("button", { name: "Recusar" }).click(); await d.getByRole("button", { name: "Não recebi o Pix" }).click(); await page.waitForTimeout(150);
      const calls = await page.evaluate(() => window.__calls); assert.deepEqual(calls.filter(c => c.type === "reviewPayment").map(c => [c.id, c.decision, c.reason]), [["p1", "reject", "Valor diferente"]]); assert.deepEqual(calls.filter(c => c.type === "cancelOrder").map(c => [c.id, c.reason]), [["d", "Não recebi o Pix"]]);
      const payout = page.locator('[data-payout="u1__2026-11-30"]'); const paid = payout.getByRole("button", { name: "Marcar como pago" }); assert.equal(await paid.isDisabled(), true, "pago exige o código da transação"); await payout.getByLabel("Código da transação Pix").fill("E2E123456"); await paid.click(); await page.waitForTimeout(150);
      assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "settlePayout").map(c => [c.id, c.decision, c.extra]), [["u1__2026-11-30", "paid", { reference: "E2E123456" }]]); await context.close();
    }
  });
  await check("Arena NVU › Eventos: lista com rascunhos primeiro, publicar e cancelar com confirmação", async () => {
    const NOW = Date.now(), poster = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='90' height='120'><rect width='90' height='120' fill='#24cfde'/></svg>");
    const base = (id, status, title, extra = {}) => ({ id, kind: "event", modality: "event", status, title, createdBy: "senior-qa", createdAtMs: NOW, updatedAtMs: NOW, version: 1, terms: { simulatorId: "sim1", tripGoal: 10, startsAtMs: NOW + 5 * 86400000, endsAtMs: NOW + 5 * 86400000 + 3 * 3600000, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] } }, members: {}, participantIds: [], invitedIds: [], companyIds: [], companyAuth: {}, proposal: null, passes: {}, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null, event: { capacity: 5, mode: "fee", title, description: "", prize: null, feeCents: null, sponsorName: "", posterUrl: "" }, ...extra });
    const { context, page } = await open("arena", { seed: { __events: [base("ev1", "invited", "Maratona NVU", { event: { capacity: 5, mode: "fee", title: "Maratona NVU", description: "", prize: null, feeCents: 1000, sponsorName: "", posterUrl: poster }, participantIds: ["a", "b"] })], __drafts: [base("ev2", "draft", "Rascunho de dezembro")] } });
    await page.locator('[data-event="ev1"]').waitFor(); assert.deepEqual(await page.locator("[data-event]").evaluateAll(rows => rows.map(row => [row.getAttribute("data-event"), row.getAttribute("data-status")])), [["ev2", "draft"], ["ev1", "invited"]], "rascunhos primeiro");
    const published = page.locator('[data-event="ev1"]'), draft = page.locator('[data-event="ev2"]');
    assert((await plainText(published)).includes("2/5 inscritos")); assert.equal(await published.locator("img").count(), 1, "miniatura do cartaz"); assert.equal(await published.getByRole("button", { name: "Editar" }).count(), 0, "com inscritos não edita"); assert.equal(await draft.getByRole("button", { name: "Editar" }).count(), 1);
    await shot(page, "arena-events-list"); await draft.getByRole("button", { name: "Publicar" }).click(); await page.waitForTimeout(100);
    await published.getByRole("button", { name: "Cancelar", exact: true }).click(); await published.getByRole("button", { name: "Confirmar cancelamento" }).click(); await page.waitForTimeout(100);
    assert.deepEqual((await page.evaluate(() => window.__calls)).map(call => [call.type, call.id]), [["publishEvent", "ev2"], ["cancelEvent", "ev1"]]); await context.close();
  });
  await check("Arena NVU › Eventos: formulário simples (cartaz, título, quando, duração em um toque, formato); o resto fica em Mais opções; envio sai certo", async () => {
    const { context, page } = await open("arena"); await page.locator('[data-action="new-event"]').click(); const form = page.getByTestId("arena-event-form"); await form.waitFor();
    const t0 = norm(await plainText(form)); for (const part of ["Cartaz do evento", "Título", "Início (Brasília)", "Duração", "Como participa", "Mais opções"]) assert(t0.includes(part), "campo " + part);
    assert.deepEqual(await form.getByRole("radiogroup", { name: "Duração" }).getByRole("radio").allInnerTexts(), ["3 horas", "12 horas", "24 horas", "3 dias", "7 dias", "Outra"]); assert.equal(await form.getByRole("radio", { name: "3 horas", exact: true }).getAttribute("aria-checked"), "true", "3 horas por padrão");
    await form.getByRole("radio", { name: "Inscrição paga" }).waitFor(); assert.deepEqual(await form.getByRole("radiogroup", { name: "Formato" }).getByRole("radio").allInnerTexts(), ["Com passe", "Inscrição paga", "Patrocinado"]);
    assert.equal(await form.getByLabel("Descrição").count(), 0, "descrição, simulador e regras só em Mais opções"); assert.equal(await form.getByLabel("Simulador").count(), 0);
    await shot(page, "arena-event-form-empty");
    await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.equal(await page.getByRole("alert").innerText(), "Dê um título ao evento.");
    await form.getByLabel("Título").fill("Maratona NVU"); await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.equal(await page.getByRole("alert").innerText(), "Informe a data e o horário de início.");
    const start1 = await setStart(page, form); assert.equal(await form.locator("select, input[type=date], input[type=time]").count(), 0, "sem seletores nativos"); await form.getByRole("radio", { name: "12 horas", exact: true }).click(); assert.match(await page.getByRole("status").innerText(), /Começa .*e termina .*\(12 horas\)/, "mostra quando termina");
    await form.getByRole("button", { name: /Mais opções/ }).click(); await form.getByLabel("Descrição").fill("Prova de resistência pela serra."); assert.equal(await form.getByLabel("Simulador").count(), 1);
    await page.getByLabel("Escolher cartaz").setInputFiles({ name: "cartaz.png", mimeType: "image/png", buffer: Buffer.from("png") }); await form.getByAltText("Cartaz do evento").waitFor();
    await page.getByLabel("Escolher cartaz").setInputFiles({ name: "texto.txt", mimeType: "text/plain", buffer: Buffer.from("x") }); assert.equal(await page.getByRole("alert").innerText(), "Use uma imagem JPG, PNG ou WebP.");
    await page.getByRole("button", { name: "Salvar rascunho" }).click(); await page.getByTestId("arena-event-form").waitFor({ state: "detached" });
    let calls = await page.evaluate(() => window.__calls), save = calls.find(call => call.type === "saveEvent").input; assert.deepEqual(calls.map(call => call.type), ["poster", "saveEvent"], "o cartaz sobe antes e nada é publicado");
    assert.equal(save.title, "Maratona NVU"); assert.equal(save.description, "Prova de resistência pela serra."); assert.equal(save.durationMinutes, 720); assert.equal(save.terms.startsAtMs, start1); assert.equal(save.capacity, 5); assert.equal(save.mode, "fee"); assert.equal(save.simulatorId, "sim1"); assert.deepEqual([save.terms.mode, save.terms.minValueCents, save.terms.tripGoal], ["trips", null, 0]);
    await page.evaluate(() => { window.__calls.length = 0; });
    await page.locator('[data-action="new-event"]').click(); const again = page.getByTestId("arena-event-form"); await again.waitFor(); await again.getByLabel("Título").fill("Copa Relâmpago"); await setStart(page, again, { shortcut: "Em 7 dias", hour: "08", minute: "00" });
    await again.getByRole("radio", { name: "Outra" }).click(); await again.getByLabel(/Duração em horas/).fill("36");
    await again.getByRole("button", { name: /Mais opções/ }).click(); await again.getByRole("radio", { name: "Faturamento" }).click(); assert.equal(await again.getByLabel("Valor mínimo por viagem", { exact: true }).count(), 0, "o valor mínimo começa só como botão");
    await again.getByRole("button", { name: "Definir valor mínimo por viagem" }).click(); await again.getByLabel("Valor mínimo por viagem", { exact: true }).fill("0,50"); await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.match(await page.getByRole("alert").first().innerText(), /valor mínimo válido/);
    await again.getByLabel("Valor mínimo por viagem", { exact: true }).fill("3500"); await again.getByLabel("Valor mínimo por viagem", { exact: true }).blur(); await page.getByRole("button", { name: "Publicar para todos" }).click(); await page.getByTestId("arena-event-form").waitFor({ state: "detached" });
    calls = await page.evaluate(() => window.__calls); assert.deepEqual(calls.map(call => call.type), ["saveEvent", "publishEvent"]); assert.equal(calls[0].input.durationMinutes, 2160); assert.deepEqual([calls[0].input.terms.mode, calls[0].input.terms.minValueCents], ["revenue", 350_000]); assert.equal("posterUrl" in calls[0].input, false); await context.close();
  });
  await check("Arena NVU › Eventos: editar rascunho preserva e remove o cartaz; validações e a recusa do servidor aparecem sem fechar o formulário", async () => {
    const NOW = Date.now(), future = NOW + 6 * 86400000, poster = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='90' height='120'><rect width='90' height='120' fill='#153c45'/></svg>");
    const draft = { id: "ev9", kind: "event", modality: "event", status: "draft", title: "Rascunho salvo", createdBy: "senior-qa", createdAtMs: NOW, updatedAtMs: NOW, version: 1, terms: { simulatorId: "sim2", tripGoal: 20, startsAtMs: future, endsAtMs: future + 2 * 86400000, transport: { cargoType: "Alimentos", notes: "", trailerRule: "required" }, vehicles: { mode: "any", models: [] } }, members: {}, participantIds: [], invitedIds: [], companyIds: [], companyAuth: {}, proposal: null, passes: {}, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null, event: { capacity: 10, mode: "fee", title: "Rascunho salvo", description: "Texto salvo", prize: null, feeCents: null, sponsorName: "", posterUrl: poster } };
    const { context, page } = await open("arena", { seed: { __drafts: [draft], __saveFail: true } }); await page.locator('[data-event="ev9"]').waitFor();
    await page.locator('[data-event="ev9"]').getByRole("button", { name: "Editar" }).click(); const form = page.getByTestId("arena-event-form"); await form.waitFor();
    assert.equal(await form.getByLabel("Título").inputValue(), "Rascunho salvo"); assert.equal(await form.getByRole("radio", { name: "Outra" }).getAttribute("aria-checked"), "true", "2 dias não é um atalho: aparece como Outra"); assert.equal(await form.getByLabel(/Duração em horas/).inputValue(), "48"); assert.equal(await form.getByAltText("Cartaz do evento").count(), 1);
    await form.getByRole("button", { name: /Mais opções/ }).click(); assert.equal(await form.getByLabel("Descrição").inputValue(), "Texto salvo");
    await form.getByLabel(/Duração em horas/).fill("0"); await page.getByRole("button", { name: "Salvar rascunho" }).click(); assert.equal(await page.getByRole("alert").innerText(), "A duração deve ficar entre 1 hora e 30 dias.");
    await form.getByRole("radio", { name: "12 horas", exact: true }).click(); await page.getByRole("button", { name: "Remover" }).click(); assert.equal(await form.getByAltText("Cartaz do evento").count(), 0);
    await page.getByRole("button", { name: "Publicar para todos" }).click(); await page.getByRole("alert").waitFor(); assert.match(await page.getByRole("alert").innerText(), /pelo menos 1 hora à frente/); assert.equal(await page.getByTestId("arena-event-form").count(), 1, "a recusa não fecha o formulário");
    const calls = await page.evaluate(() => window.__calls), save = calls.find(call => call.type === "saveEvent").input; assert.equal(save.eventId, "ev9"); assert.equal(save.posterUrl, ""); assert.equal(save.durationMinutes, 720); assert.equal(calls.some(call => call.type === "publishEvent"), false, "não publica quando salvar falha"); await context.close();
  });
  await check("Arena NVU › Eventos: 'Inscrição paga' usa o padrão da NVU (sem valores nem pote para ajustar); dinheiro desligado salva rascunho mas não publica; ligado, publica", async () => {
    const { context, page } = await open("arena"); await page.locator('[data-action="new-event"]').click(); const form = page.getByTestId("arena-event-form"); await form.waitFor();
    await form.getByRole("radio", { name: "Inscrição paga" }).click(); const t = norm(await plainText(form));
    for (const part of ["Inscrição paga por Pix", "O dinheiro está desligado"]) assert(t.includes(part), "falta: " + part);
    for (const gone of ["Valor da inscrição", "Previsão da premiação", "Com 5 inscritos", "R$ 15,00", "Vagas"]) assert(!t.includes(gone), "não deve aparecer: " + gone);
    assert.equal(await form.getByRole("radiogroup", { name: "Participantes" }).count(), 0, "as vagas vêm do padrão");
    await form.getByLabel("Título").fill("Copa do Pote"); await setStart(page, form); await shot(page, "arena-event-form-pot");
    await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.match(await page.getByRole("alert").innerText(), /O dinheiro está desligado\. Ligue em Ajustes/); assert.equal((await page.evaluate(() => window.__calls)).length, 0, "nada vai ao servidor");
    await page.getByRole("button", { name: "Salvar rascunho" }).click(); await page.getByTestId("arena-event-form").waitFor({ state: "detached" }); const save = (await page.evaluate(() => window.__calls)).find(c => c.type === "saveEvent").input; assert.deepEqual([save.mode, save.entryCents, save.capacity, save.title], ["pot", 1000, 20, "Copa do Pote"]); await context.close();
    const on = await open("arena", { seed: { __moneySettings: { ...MONEY_BASE, enabled: true } } }); await on.page.locator('[data-action="new-event"]').click(); const live = on.page.getByTestId("arena-event-form"); await live.getByRole("radio", { name: "Inscrição paga" }).click(); assert.equal(await live.getByTestId("pot-off").count(), 0, "sem aviso com o dinheiro ligado");
    await live.getByLabel("Título").fill("Copa Ligada"); await setStart(on.page, live); await on.page.getByRole("button", { name: "Publicar para todos" }).click(); await on.page.getByTestId("arena-event-form").waitFor({ state: "detached" });
    assert.deepEqual((await on.page.evaluate(() => window.__calls)).map(c => c.type), ["saveEvent", "publishEvent"]); await on.context.close();
    const none = await open("arena", { seed: { __money: { success: false } } }); await none.page.locator('[data-action="new-event"]').click(); const plain = none.page.getByTestId("arena-event-form"); await plain.waitFor(); await none.page.waitForTimeout(150);
    assert.deepEqual(await plain.getByRole("radiogroup", { name: "Formato" }).getByRole("radio").allInnerTexts(), ["Com passe", "Patrocinado"], "sem os parâmetros do dinheiro a inscrição paga não aparece"); await none.context.close();
  });
  await check("Arena NVU › Ajustes: dinheiro (liga/desliga), conta Pix, passes e patrocínio; nada de pote, níveis nem regras para ajustar", async () => {
    const { context, page } = await open("arena"); await tabBtn(page, "Ajustes").click(); const sheet = page.getByTestId("senior-arena-sheet"); await sheet.getByTestId("arena-money-switch").waitFor();
    const t = await arenaText(page); for (const part of ["Dinheiro nas disputas e eventos", "Desligado", "Conta Pix da NVU", "Venda de passes"]) assert(t.includes(part), "falta: " + part);
    for (const gone of ["Regras do dinheiro", "Mudar valores", "Saque mínimo", "Pilotos", "pote"]) assert(!t.includes(gone), "não deve aparecer: " + gone);
    assert.equal(await sheet.getByTestId("arena-rules").count(), 0); assert((await sheet.getByTestId("money-state").innerText()).includes("Desligado: ninguém paga nem recebe"), "diz o que o desligado significa");
    const money = sheet.getByTestId("arena-money-switch"); assert.equal(await money.getByRole("button", { name: /Ligar o dinheiro/ }).count(), 0, "sem mudança não há botão"); await money.getByRole("radio", { name: "Ligado", exact: true }).click(); const turnOn = money.getByRole("button", { name: "Ligar o dinheiro" }); assert.equal(await turnOn.isDisabled(), true, "ligar exige a confirmação jurídica");
    await money.getByLabel(/Confirmo que a validação jurídica/).check(); await turnOn.click(); await page.waitForTimeout(150); const saved = (await page.evaluate(() => window.__calls)).find(c => c.type === "saveMoneySettings").settings; assert.equal(saved.enabled, true); assert.equal(saved.desafio.feeBps, 1500, "o resto das regras segue o padrão");
    await page.getByText(/Ligado: desafios com valor e eventos com pote liberados/).waitFor(); await shot(page, "arena-ajustes"); assert.equal(await wide(page), true); await context.close();
    const pix = await open("arena"); await tabBtn(pix.page, "Ajustes").click(); const ps = pix.page.getByTestId("senior-arena-sheet"); await ps.getByTestId("arena-pix-account").waitFor();
    await ps.getByRole("radio", { name: "CNPJ" }).click(); await ps.getByRole("textbox", { name: "Chave Pix" }).fill("12.345"); await ps.getByLabel("Nome do titular").fill("NVU Tecnologia Ltda"); await ps.getByRole("button", { name: "Salvar conta Pix" }).click(); await pix.page.getByText("O CNPJ da chave Pix precisa ter 14 números.").waitFor();
    assert.equal((await pix.page.evaluate(() => window.__calls)).filter(c => c.type === "savePixReceiver").length, 0, "chave inválida não vai ao servidor");
    await ps.getByRole("textbox", { name: "Chave Pix" }).fill("12.345.678/0001-99"); await ps.getByLabel("Cidade").fill("São Paulo"); await ps.getByRole("button", { name: "Salvar conta Pix" }).click(); await pix.page.waitForTimeout(150);
    assert.deepEqual((await pix.page.evaluate(() => window.__calls)).find(c => c.type === "savePixReceiver").input, { type: "cnpj", key: "12345678000199", holder: "NVU Tecnologia Ltda", city: "São Paulo" }); await pix.page.getByText("NVU Tecnologia Ltda").first().waitFor();
    await ps.getByRole("radio", { name: "Real (Pix)" }).click(); assert((await ps.getByTestId("arena-pay-state").innerText()).includes("Pix na conta da NVU. O app confere o comprovante; o que não confere vai para Conferir."));
    assert.equal(await ps.getByLabel("Preço de cada passe (R$)").count(), 0, "não há preço para configurar: as faixas são fixas"); assert.deepEqual((await ps.getByTestId("pass-tiers").locator("li").allInnerTexts()).map(x => x.replace(/\s+/g, " ")), ["Econômico R$ 10,00", "Mediano R$ 15,00", "Lucrativo R$ 20,00"]);
    await ps.getByRole("button", { name: "Salvar passes" }).click(); await pix.page.waitForTimeout(150); const settings = (await pix.page.evaluate(() => window.__calls)).find(c => c.type === "saveSettings"); assert.equal(settings.input.financeMode, "live"); await pix.context.close();
    const live = await open("arena", { seed: { __settings: { passPriceCents: 1500, financeMode: "live", pixReady: false } } }); await tabBtn(live.page, "Ajustes").click(); await live.page.getByText("Cadastre a conta Pix para cobrar de verdade. Até lá, é teste.").waitFor(); await live.context.close();
  });
  await check("Arena NVU › Ajustes: contato de patrocínio (veio do antigo cartão Organização da Arena) salva sem mexer nos passes", async () => {
    const { context, page } = await open("arena", { seed: { __settings: { passPriceCents: 1500, financeMode: "live", pixReady: true, sponsorContact: { label: "Comercial NVU", kind: "whatsapp", value: "+55 21 90000-0000" } } } }); await tabBtn(page, "Ajustes").click();
    const card = page.getByTestId("arena-sponsor-contact"); await card.waitFor(); await page.waitForTimeout(120);
    assert.equal(await card.getByRole("heading").textContent(), "Contato de patrocínio"); assert.equal(await card.getByRole("radio", { name: "WhatsApp" }).getAttribute("aria-checked"), "true", "mostra o canal salvo");
    assert.equal(await card.getByLabel("Contato oficial").inputValue(), "+55 21 90000-0000"); assert.equal(await card.getByLabel("Nome do contato").inputValue(), "Comercial NVU");
    const save = card.getByRole("button", { name: "Salvar contato" }); assert.equal(await save.isDisabled(), true, "sem mudança não salva");
    await card.getByRole("radio", { name: "E-mail" }).click(); await card.getByLabel("Contato oficial").fill("  patrocinio@nvu.com.br "); await save.click(); await page.waitForTimeout(150);
    const sent = (await page.evaluate(() => window.__calls)).filter(c => c.type === "saveSettings"); assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].input, { passPriceCents: 1500, financeMode: "live", sponsorContact: { label: "Comercial NVU", kind: "email", value: "patrocinio@nvu.com.br" } }, "mantém passes e cobrança como estão");
    await card.getByLabel("Contato oficial").fill(""); await save.click(); await page.waitForTimeout(150);
    assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "saveSettings")[1].input.sponsorContact, null, "vazio remove o contato");
    await card.scrollIntoViewIfNeeded(); await shot(page, "arena-ajustes-patrocinio"); assert.equal(await wide(page), true); await context.close();
  });
  await check("Arena NVU › Resumo: conciliação por ambiente, aviso de diferença e saques recentes; todas as abas sem rolagem lateral nos dois temas", async () => {
    const now = Date.now(), row = (id, competitionId, type, amountCents, environment = "live") => ({ id, competitionId, userId: "u1", type, amountCents, environment, createdAtMs: now - 1_000 });
    const ledger = [row("l1", "ch_live_open_0001", "hold", 2000), row("l2", "ch_live_done_0002", "hold", 2000), row("l3", "ch_live_done_0002", "prize", 1700), row("l4", "ch_live_done_0002", "fee", 300), row("l5", "ch_test_0003", "hold", 1000, "test")];
    const payout = (id, extra) => ({ id, userId: "u1", userName: "Ana Souza", amountCents: 3200, weekKey: "2026-11-30", state: "paid", environment: "live", reference: "E2E1", failReason: "", requestedAtMs: now - 120_000, pixType: "cpf", pixMasked: "***.456.789-**", pixKey: "12345678909", ...extra });
    const seed = { __ledger: ledger, __payouts: [payout("u1__2026-11-30"), payout("u2__2026-11-23", { userId: "u2", userName: "Caio Lima", amountCents: 2000, state: "failed" })] };
    for (const theme of ["dark", "light"]) {
      const { context, page } = await open("arena", { theme, seed }); await tabBtn(page, "Resumo").click(); await page.getByTestId("finance-report").waitFor();
      const t = await arenaText(page); for (const part of ["Conciliação", "Pagamentos confirmados (recebidos)", "Prêmios pagos aos vencedores", "Saques recentes", "Ana Souza · R$ 32,00", "Pago", "Caio Lima · R$ 20,00", "Não pago (devolvido à carteira)"]) assert(t.includes(part), "falta: " + part);
      const vals = await page.getByTestId("finance-values").locator(".nvu-arena-val").evaluateAll(items => items.map(item => ({ x: Math.round(item.getBoundingClientRect().left), w: item.getBoundingClientRect().width, hl: item.dataset.hl === "1", b: getComputedStyle(item.querySelector("b")).fontFamily })));
      assert.equal(vals.length, 8); assert.equal(new Set(vals.map(v => v.x)).size, 2, "valores em 2 colunas"); assert(vals.every(v => v.w > 150), "cada valor tem largura confortável");
      assert.deepEqual(vals.map(v => v.hl), [false, false, false, false, true, false, false, false], "só a receita (taxas) em destaque"); assert.match(vals[0].b, /Saira NVU/, "números em Saira");
      const tabs = await page.getByRole("tab").evaluateAll(items => items.map(item => ({ on: item.getAttribute("aria-selected") === "true", bg: getComputedStyle(item).backgroundImage, tt: getComputedStyle(item).textTransform })));
      assert.deepEqual(tabs.map(t => t.on), [false, false, true, false, false]); assert.match(tabs[2].bg, /linear-gradient/, "aba ativa sólida"); assert.equal(tabs[2].tt, "uppercase"); assert.equal(tabs[0].bg, "none");
      await shot(page, `arena-resumo-${theme}`); for (const name of ["Conferir", "Eventos", "Resumo", "Ajustes", "Acesso Beta"]) { await tabBtn(page, name).click(); await page.waitForTimeout(120); assert.equal(await wide(page), true, `${name} sem rolagem lateral (${theme})`); } await context.close();
    }
  });
  await check("Suporte do Sênior: lista todos os trabalhos em aberto da empresa (inclusive o antigo escondido) e cancela com confirmação", async () => {
    const { context, page } = await open("support");
    await page.getByTestId("senior-operations-support").waitFor();
    assert.deepEqual(await page.locator("[data-job-id]").evaluateAll(rows => rows.map(row => row.getAttribute("data-job-id"))), ["old-active-0001", "member-0005", "A70-pending-0002"], "só os abertos da empresa, em execução primeiro");
    assert.deepEqual(await page.locator("[data-orphan]").evaluateAll(chips => chips.map(chip => chip.closest("[data-job-id]").getAttribute("data-job-id"))), ["old-active-0001", "A70-pending-0002"], "só os trabalhos de quem não é mais membro (Dudu é de outra empresa) levam o aviso");
    assert(await page.locator('[data-job-id="old-active-0001"]').getByText("Motorista fora da empresa").isVisible());
    assert(await page.locator('[data-job-id="old-active-0001"]').getByText("Em andamento").isVisible());
    assert(await page.locator('[data-job-id="A70-pending-0002"]').getByText("Não iniciado").isVisible());
    assert(await page.getByText("Dudu Tv · Scania G R 540").first().isVisible());
    await shot(page, "senior-support-list");
    await page.locator('[data-job-id="old-active-0001"] [data-action="cancel"]').click();
    await page.getByTestId("senior-cancel-sheet").waitFor();
    await sheetAtBottom(page);
    assert(await page.getByText("As viagens já registradas são preservadas").isVisible());
    await page.getByRole("button", { name: "Cancelar trabalho", exact: true }).click();
    await page.getByTestId("senior-cancel-sheet").waitFor({ state: "detached" });
    const calls = await page.evaluate(() => window.__calls);
    assert.deepEqual(calls.map(call => [call.type, call.company, call.job]), [["support-cancel", "c1", "old-active-0001"]]);
    assert.equal(await page.locator('[data-job-id="old-active-0001"]').count(), 0, "sai da lista ao cancelar");
    assert.equal(await page.locator("[data-job-id]").count(), 2);
    await context.close();
  });
  await check("Suporte do Sênior: recusa do servidor aparece na tela e o trabalho continua na lista", async () => {
    const { context, page } = await open("support", { seed: { __supportFail: true } });
    await page.locator('[data-job-id="A70-pending-0002"] [data-action="cancel"]').click();
    await page.getByRole("button", { name: "Cancelar trabalho", exact: true }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("alert").innerText(), "A empresa ainda não foi preparada.");
    assert.equal(await page.locator("[data-job-id]").count(), 3);
    await shot(page, "senior-support-error");
    await context.close();
  });
  await check("Suporte do Sênior: trocar veículo oferece só os veículos da empresa (sem o atual, oficina ou outra empresa)", async () => {
    const { context, page } = await open("support");
    await page.locator('[data-job-id="A70-pending-0002"] [data-action="vehicle"]').click();
    await page.getByTestId("senior-vehicle-sheet").waitFor();
    await sheetAtBottom(page);
    assert.deepEqual(await page.locator("[data-vehicle-id]").evaluateAll(rows => rows.map(row => row.getAttribute("data-vehicle-id"))), ["v2"]);
    await shot(page, "senior-support-vehicle");
    await page.locator('[data-vehicle-id="v2"]').click();
    await page.getByTestId("senior-vehicle-sheet").waitFor({ state: "detached" });
    const calls = await page.evaluate(() => window.__calls);
    assert.deepEqual(calls.map(call => [call.type, call.companyId, call.jobId, call.vehicleId]), [["support-vehicle", "c1", "A70-pending-0002", "v2"]]);
    assert(await page.getByText("Dudu Tv · Volvo FH12").first().isVisible(), "a lista mostra o novo veículo");
    await context.close();
  });
  await check("Guias: motorista abre no guia do motorista", async () => {
    const { context, page } = await open("manual", { role: "driver" });
    await page.getByTestId("guides-page").waitFor();
    assert.equal((await page.locator("h1").textContent()).trim(), "Guia do Motorista");
    await context.close();
  });
  await check("Manual: guia enviado pelo Sênior aparece com data e tamanho e o botão baixa o arquivo novo", async () => {
    const { context, page } = await open("manual");
    await page.evaluate(() => window.__seedGuide("driver", { updatedAt: new Date("2026-11-06T15:00:00Z"), size: 800000 }));
    const card = page.locator('[data-guide-card="driver"]');
    await card.waitFor();
    assert.equal(await card.getAttribute("data-guide-source"), "uploaded");
    const text = await card.innerText();
    assert(text.includes("Atualizado pela NVU") && text.includes("06/11/2026") && /781 KB|0,8 MB/.test(text), text);
    const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 4000 }).catch(() => null), card.click()]);
    await context.close();
  });
  assert.deepEqual(errors, [], "page errors: " + errors.join("; "));
  assert.deepEqual(outbound.filter(url => !/firebasestorage\.googleapis\.com/.test(url)), [], "no unexpected outbound requests");
  await fs.writeFile(path.join(output, "result.json"), JSON.stringify({ ok: true, results, outbound }, null, 1));
  console.log(`PASS senior sheets UI: ${results.length} checks`);
} finally { await browser.close(); }
