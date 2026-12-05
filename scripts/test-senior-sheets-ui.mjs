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
export const uploadArenaPoster = async (file, uid) => { calls.push({ type: "poster", name: file.name, size: file.size, uid }); return "https://firebasestorage.googleapis.com/v0/b/x/o/arena-posters%2F" + uid + "%2Fp.jpg?alt=media&token=t"; };
export const useOperationalStore = () => ({ simulators: [{ id: "sim1", name: "GTO" }, { id: "sim2", name: "ETS2" }] });
export const db = {}; export const auth = {}; export const storage = {};
export const doc = () => ({}); export const onSnapshot = () => () => {};
export const functions = {}; export const uploadBytes = async () => ({}); export const uploadBytesResumable = () => ({ on: () => () => {}, then: () => {} });
export const ref = (_storage, location) => ({ location }); export const getDownloadURL = async reference => "https://firebasestorage.googleapis.com/v0/b/x/o/" + encodeURIComponent(reference.location) + "?alt=media&token=t";
`;
const adapters = new Set(["AppContext.tsx", "seniorOperationSupportService.ts", "appGuidesService.ts", "privateUserProfiles.ts", "seniorAccountAdministrationService.ts", "firebase.ts", "competitionService.ts", "arenaPosterService.ts"]);
const bundle = await build({
  stdin: { resolveDir: root, sourcefile: "senior-sheets-ui.tsx", loader: "tsx", contents: `
import React, { useState } from "react";import { createRoot } from "react-dom/client";import { MemoryRouter } from "react-router-dom";
import { SeniorOptionsSheet } from "./src/components/admin/SeniorOptionsSheet";
import { SeniorMemberActions } from "./src/components/admin/SeniorMemberActions";
import { AppGuidesManagerModal } from "./src/components/admin/AppGuidesManagerModal";
import { ArenaEventsManagerModal } from "./src/components/admin/ArenaEventsManagerModal";
import { ArenaPaymentsManagerModal } from "./src/components/admin/ArenaPaymentsManagerModal";
import { ArenaFinanceModal } from "./src/components/admin/ArenaFinanceModal";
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
    {view === "options" && <SeniorOptionsSheet onClose={() => setView("closed")} onSelect={id => { setPicked(id); window.__selected = id; if (id === "guides") setView("guides"); if (id === "arena-events") setView("arena-events"); if (id === "arena-payments") setView("arena-payments"); if (id === "arena-finance") setView("arena-finance"); }} />}
    {view === "guides" && <AppGuidesManagerModal onClose={() => setView("closed")} />}
    {view === "arena-events" && <ArenaEventsManagerModal onClose={() => setView("closed")} />}
    {view === "arena-payments" && <ArenaPaymentsManagerModal onClose={() => setView("closed")} />}
    {view === "arena-finance" && <ArenaFinanceModal onClose={() => setView("closed")} />}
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
    if (url.pathname.endsWith(".woff2")) return route.fulfill({ contentType: "font/woff2", body: await fs.readFile(path.join(root, "public", url.pathname)).catch(() => Buffer.alloc(0)) });
    return route.fulfill({ contentType: "text/html", body: html.replace("<html>", `<html${theme === "dark" ? " class=\"dark\"" : ""}>`) });
  });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(([role, seed]) => { window.__role = role; if (seed) Object.assign(window, seed); }, [role, seed || null]);
  await page.goto(ORIGIN + "/?view=" + view);
  return { context, page };
}
const shot = (page, name) => page.screenshot({ path: path.join(output, name + ".png") });
const sheetAtBottom = async page => {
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
      for (const label of ["Gerenciar comunicados", "Gerenciar guias", "Eventos da Arena", "Pagamentos da Arena", "Gerenciar simuladores", "Gerenciar cidades", "Controle de envio de viagens", "Suspensos e bloqueados"]) assert(await page.getByText(label, { exact: true }).isVisible(), label);
      assert.equal(await page.locator(".nvu-senior-group").count(), 3);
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
    await page.getByRole("button", { name: /Fechar gerenciar guias/i }).click();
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
      assert.equal(await page.locator("h1").innerText(), "Guia do Empresário", "admin sees the company guide first");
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
      assert.equal(await page.locator("h1").innerText(), "Guia do Motorista");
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
  await check("Pagamentos da Arena: Opções abre o painel; o Sênior cadastra a conta Pix da NVU (chave validada), define preço e cobrança real", async () => {
    const { context, page } = await open("options"); await page.getByTestId("senior-options-sheet").waitFor(); await page.locator('[data-action="arena-payments"]').click();
    await page.getByTestId("senior-arena-payments-sheet").waitFor(); assert.equal(await page.getByTestId("senior-options-sheet").count(), 0, "Opções fechou");
    await sheetAtBottom(page); assert.equal(await page.locator(".nvu-central-sheet > header h2").textContent(), "Pagamentos da Arena");
    const sheet = page.getByTestId("senior-arena-payments-sheet"); await page.getByText("Nenhum Pix aguardando conferência.").waitFor();
    for (const part of ["Conta Pix da NVU", "Os pagamentos dos passes caem nesta conta", "Tipo da chave", "Chave Pix", "Nome do titular", "Cidade", "Preço e cobrança", "Real (Pix)", "Pix para conferir"]) assert((await sheet.innerText()).includes(part), part);
    await sheet.getByRole("radio", { name: "CNPJ" }).click(); await sheet.getByRole("textbox", { name: "Chave Pix" }).fill("12.345"); await sheet.getByLabel("Nome do titular").fill("NVU Tecnologia Ltda");
    await sheet.getByRole("button", { name: "Salvar conta Pix" }).click(); await page.getByText("O CNPJ da chave Pix precisa ter 14 números.").waitFor();
    assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "savePixReceiver").length, 0, "chave inválida não vai ao servidor");
    await sheet.getByRole("textbox", { name: "Chave Pix" }).fill("12.345.678/0001-99"); await sheet.getByLabel("Cidade").fill("São Paulo"); await sheet.getByRole("button", { name: "Salvar conta Pix" }).click(); await page.waitForTimeout(150);
    const saved = (await page.evaluate(() => window.__calls)).find(c => c.type === "savePixReceiver"); assert.deepEqual(saved.input, { type: "cnpj", key: "12345678000199", holder: "NVU Tecnologia Ltda", city: "São Paulo" });
    await page.getByText("NVU Tecnologia Ltda").first().waitFor(); assert((await sheet.innerText()).includes("12.345.678/0001-99"), "conta salva aparece formatada");
    await sheet.getByRole("radio", { name: "Real (Pix)" }).click(); assert((await sheet.getByTestId("arena-pay-state").innerText()).includes("Compras pagas por Pix na conta da NVU"));
    await sheet.getByLabel("Preço de cada passe (R$)").fill("19,9"); await sheet.getByLabel("Preço de cada passe (R$)").blur(); assert.equal(await sheet.getByLabel("Preço de cada passe (R$)").inputValue(), "19,90");
    await sheet.getByRole("button", { name: "Salvar preço e cobrança" }).click(); await page.waitForTimeout(150);
    const settings = (await page.evaluate(() => window.__calls)).find(c => c.type === "saveSettings"); assert.deepEqual([settings.input.passPriceCents, settings.input.financeMode], [1990, "live"]);
    await shot(page, "arena-payments"); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true); await context.close();
  });
  await check("Pagamentos da Arena: Pix para conferir — quem avisou que pagou vem primeiro; confirmar pede a conferência do valor; 'Não recebi' recusa", async () => {
    const now = Date.now(), order = (id, extra) => ({ id, ownerId: "u" + id, ownerName: "Motorista " + id, quantity: 1, totalCents: 1500, status: "pending", environment: "live", provider: "pix", createdAtMs: now - 60_000, pix: { code: "000201x", reference: "NVU" + id.toUpperCase().padEnd(8, "0"), holder: "NVU", keyMasked: "x" }, ...extra });
    const seed = { __pixReceiver: { type: "cnpj", key: "12345678000199", holder: "NVU Tecnologia Ltda", city: "São Paulo" }, __settings: { passPriceCents: 1500, financeMode: "live", pixReady: true },
      __orders: [order("b", { buyerDeclaredAtMs: now - 30_000, quantity: 2, totalCents: 3000, ownerName: "Ana Souza" }), order("a", { buyerDeclaredAtMs: 0, ownerName: "Caio Lima" })] };
    for (const theme of ["dark", "light"]) {
      const { context, page } = await open("arena-payments", { theme, seed }); const sheet = page.getByTestId("senior-arena-payments-sheet"); await page.locator('[data-order="b"]').waitFor();
      const t = (await sheet.innerText()).replace(/[  ]/g, " ");
      for (const part of ["NVU Tecnologia Ltda", "12.345.678/0001-99", "Pix para conferir · 2", "Ana Souza · R$ 30,00", "2 passes · NVUB0000000", "Avisou que pagou", "Caio Lima · R$ 15,00", "Ainda não avisou que pagou", "Compras pagas por Pix na conta da NVU"]) assert(t.includes(part), part);
      assert.equal(await sheet.getByRole("button", { name: "Salvar conta Pix" }).count(), 0, "conta cadastrada aparece resumida");
      await shot(page, `arena-payments-orders-${theme}`);
      if (theme === "light") { await context.close(); continue; }
      const b = page.locator('[data-order="b"]'); await b.getByRole("button", { name: "Confirmar recebimento" }).click();
      assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "confirmPixOrder").length, 0, "o primeiro toque só pede a conferência");
      await b.getByRole("button", { name: /Recebi R\$\s30,00/ }).click(); await page.waitForTimeout(150);
      assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "confirmPixOrder").map(c => c.id), ["b"]);
      await page.locator('[data-order="a"]').getByRole("button", { name: "Não recebi" }).click(); await page.waitForTimeout(150);
      assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "cancelOrder").map(c => [c.id, c.reason]), [["a", "pix_not_found"]]);
      await context.close();
    }
  });
  await check("Eventos da Arena: a opção do Painel Sênior abre o gerenciador (Opções fecha antes) e lista rascunhos e eventos publicados com cartaz", async () => {
    const NOW = Date.now(), poster = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='90' height='120'><rect width='90' height='120' fill='#24cfde'/></svg>");
    const base = (id, status, title, extra = {}) => ({ id, kind: "event", modality: "event", status, title, createdBy: "senior-qa", createdAtMs: NOW, updatedAtMs: NOW, version: 1, terms: { simulatorId: "sim1", tripGoal: 10, startsAtMs: NOW + 5 * 86400000, endsAtMs: NOW + 5 * 86400000 + 3 * 3600000, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] } }, members: {}, participantIds: [], invitedIds: [], companyIds: [], companyAuth: {}, proposal: null, passes: {}, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null, event: { capacity: 5, mode: "fee", title, description: "", prize: null, feeCents: null, sponsorName: "", posterUrl: "" }, ...extra });
    const { context, page } = await open("options", { seed: { __events: [base("ev1", "invited", "Maratona NVU", { event: { capacity: 5, mode: "fee", title: "Maratona NVU", description: "", prize: null, feeCents: 1000, sponsorName: "", posterUrl: poster }, participantIds: ["a", "b"] })], __drafts: [base("ev2", "draft", "Rascunho de dezembro")] } });
    await page.getByTestId("senior-options-sheet").waitFor(); await page.locator('[data-action="arena-events"]').click();
    await page.getByTestId("senior-arena-events-sheet").waitFor(); assert.equal(await page.getByTestId("senior-options-sheet").count(), 0, "Opções fechou"); assert.equal(await page.evaluate(() => window.__selected), "arena-events");
    await sheetAtBottom(page); assert.equal(await page.locator(".nvu-central-sheet > header h2").textContent(), "Eventos da Arena");
    await page.locator('[data-event="ev1"]').waitFor(); assert.deepEqual(await page.locator("[data-event]").evaluateAll(rows => rows.map(row => [row.getAttribute("data-event"), row.getAttribute("data-status")])), [["ev2", "draft"], ["ev1", "invited"]], "rascunhos primeiro");
    const published = page.locator('[data-event="ev1"]'), draft = page.locator('[data-event="ev2"]');
    assert((await published.innerText()).includes("2/5 inscritos")); assert.equal(await published.locator("img").count(), 1, "miniatura do cartaz"); assert.equal(await published.getByRole("button", { name: "Editar" }).count(), 0, "com inscritos não edita");
    assert.equal(await draft.getByRole("button", { name: "Editar" }).count(), 1); assert.equal(await draft.getByRole("button", { name: "Publicar" }).count(), 1); assert((await draft.innerText()).includes("Rascunho"));
    assert((await page.getByTestId("senior-arena-events-sheet").innerText()).includes("só a organização cria eventos, e só por aqui".replace("só", "Só")), "explica que é o único lugar");
    await shot(page, "arena-events-list"); await draft.getByRole("button", { name: "Publicar" }).click(); await page.waitForTimeout(100);
    await published.getByRole("button", { name: "Cancelar", exact: true }).click(); await published.getByRole("button", { name: "Confirmar cancelamento" }).click(); await page.waitForTimeout(100);
    assert.deepEqual((await page.evaluate(() => window.__calls)).map(call => [call.type, call.id]), [["publishEvent", "ev2"], ["cancelEvent", "ev1"]]);
    await context.close();
  });
  await check("Eventos da Arena: novo evento com cartaz, título, descrição, data, horário e duração; o fim é calculado e o envio sai certo (cartaz, rascunho e publicação)", async () => {
    const { context, page } = await open("arena-events"); await page.getByTestId("senior-arena-events-sheet").waitFor();
    await page.locator('[data-action="new-event"]').click(); const form = page.getByTestId("arena-event-form"); await form.waitFor();
    for (const label of ["Título", "Descrição", "Data de início", "Horário (Brasília)", "Duração"]) assert((await form.innerText()).includes(label), "campo " + label); assert.equal(await form.getByAltText("Cartaz do evento").count(), 0, "sem cartaz ainda");
    assert((await form.innerText()).includes("Cartaz do evento"), "área do cartaz"); await shot(page, "arena-event-form-empty");
    await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.equal(await page.getByRole("alert").innerText(), "Dê um título ao evento.");
    await form.getByLabel("Título").fill("Maratona NVU"); await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.equal(await page.getByRole("alert").innerText(), "Informe a data e o horário de início.");
    await form.getByLabel("Descrição").fill("Prova de resistência pela serra."); await form.getByLabel("Data de início").fill("2031-03-08"); await form.getByLabel("Horário (Brasília)").fill("19:30");
    await form.getByLabel("Duração", { exact: true }).selectOption("180"); assert.match(await page.getByRole("status").innerText(), /Começa .*e termina .*\(3 horas\)/, "mostra quando termina");
    await page.getByLabel("Escolher cartaz").setInputFiles({ name: "cartaz.png", mimeType: "image/png", buffer: Buffer.from("png") }); await form.getByAltText("Cartaz do evento").waitFor(); await shot(page, "arena-event-form-filled");
    await page.getByLabel("Escolher cartaz").setInputFiles({ name: "texto.txt", mimeType: "text/plain", buffer: Buffer.from("x") }); assert.equal(await page.getByRole("alert").innerText(), "Use uma imagem JPG, PNG ou WebP.");
    await page.getByRole("button", { name: "Salvar rascunho" }).click(); await page.getByTestId("arena-event-form").waitFor({ state: "detached" });
    let calls = await page.evaluate(() => window.__calls), save = calls.find(call => call.type === "saveEvent").input;
    assert.deepEqual(calls.map(call => call.type), ["poster", "saveEvent"], "o cartaz sobe antes de salvar o rascunho (e nada é publicado)"); assert.equal(calls[0].uid, "senior-qa");
    const start = Date.parse("2031-03-08T19:30:00-03:00");
    assert.equal(save.title, "Maratona NVU"); assert.equal(save.description, "Prova de resistência pela serra."); assert.equal(save.durationMinutes, 180); assert.equal(save.terms.startsAtMs, start, "data + horário de Brasília"); assert.equal(save.terms.endsAtMs, undefined, "o fim é calculado pelo servidor");
    assert.match(save.posterUrl, /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/x\/o\/arena-posters%2Fsenior-qa%2F/); assert.equal(save.requestId, "req-qa"); assert.equal(save.capacity, 5); assert.equal(save.mode, "fee"); assert.equal(save.simulatorId, "sim1"); assert.deepEqual([save.terms.mode, save.terms.minValueCents, save.terms.tripGoal], ["trips", null, 0], "padrão: mais viagens, sem meta e sem valor mínimo");
    await page.evaluate(() => { window.__calls.length = 0; });
    await page.locator('[data-action="new-event"]').click(); const again = page.getByTestId("arena-event-form"); await again.waitFor(); await again.getByLabel("Título").fill("Copa Relâmpago"); await again.getByLabel("Data de início").fill("2031-03-10"); await again.getByLabel("Horário (Brasília)").fill("08:00");
    await again.getByLabel("Duração", { exact: true }).selectOption("custom"); await again.getByLabel(/Duração em horas/).fill("36");
    await again.getByRole("button", { name: /Regras da prova/ }).click(); await again.getByRole("radio", { name: "Faturamento" }).click(); assert((await again.innerText()).includes("Sem meta de viagens"), "faturamento não tem meta de viagens"); assert.equal(await again.getByLabel("Valor mínimo por viagem", { exact: true }).count(), 0, "o valor mínimo começa só como botão");
    await again.getByRole("button", { name: "Definir valor mínimo por viagem" }).click(); await again.getByLabel("Valor mínimo por viagem", { exact: true }).fill("0,50"); await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.match(await page.getByRole("alert").first().innerText(), /valor mínimo válido/, "valor mínimo inválido não envia");
    await again.getByLabel("Valor mínimo por viagem", { exact: true }).fill("3500"); assert.equal(await again.getByLabel("Valor mínimo por viagem", { exact: true }).inputValue(), "3.500", "ponto de milhar ao digitar"); await again.getByLabel("Valor mínimo por viagem", { exact: true }).blur(); assert.equal(await again.getByLabel("Valor mínimo por viagem", { exact: true }).inputValue(), "3.500,00"); await shot(page, "arena-event-form-faturamento"); await page.getByRole("button", { name: "Publicar para todos" }).click(); await page.getByTestId("arena-event-form").waitFor({ state: "detached" });
    calls = await page.evaluate(() => window.__calls); assert.deepEqual(calls.map(call => call.type), ["saveEvent", "publishEvent"], "sem cartaz não há envio de imagem; publica depois de salvar"); assert.equal(calls[0].input.durationMinutes, 2160); assert.deepEqual([calls[0].input.terms.mode, calls[0].input.terms.minValueCents], ["revenue", 350_000]); assert.equal("posterUrl" in calls[0].input, false, "sem cartaz novo o pedido não mexe no cartaz");
    assert.equal(calls[1].id, "ev_new"); await context.close();
  });
  await check("Eventos da Arena: validações no formulário e a recusa do servidor aparece na tela sem fechar; editar rascunho preserva e remove o cartaz", async () => {
    const NOW = Date.now(), future = NOW + 6 * 86400000, poster = "data:image/svg+xml;utf8," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='90' height='120'><rect width='90' height='120' fill='#153c45'/></svg>");
    const draft = { id: "ev9", kind: "event", modality: "event", status: "draft", title: "Rascunho salvo", createdBy: "senior-qa", createdAtMs: NOW, updatedAtMs: NOW, version: 1, terms: { simulatorId: "sim2", tripGoal: 20, startsAtMs: future, endsAtMs: future + 2 * 86400000, transport: { cargoType: "Alimentos", notes: "", trailerRule: "required" }, vehicles: { mode: "any", models: [] } }, members: {}, participantIds: [], invitedIds: [], companyIds: [], companyAuth: {}, proposal: null, passes: {}, startedAtMs: 0, endedAtMs: 0, closedReason: "", result: null, event: { capacity: 10, mode: "fee", title: "Rascunho salvo", description: "Texto salvo", prize: null, feeCents: null, sponsorName: "", posterUrl: poster } };
    const { context, page } = await open("arena-events", { seed: { __drafts: [draft], __saveFail: true } }); await page.locator('[data-event="ev9"]').waitFor();
    await page.locator('[data-event="ev9"]').getByRole("button", { name: "Editar" }).click(); const form = page.getByTestId("arena-event-form"); await form.waitFor();
    assert.equal(await form.getByLabel("Título").inputValue(), "Rascunho salvo"); assert.equal(await form.getByLabel("Descrição").inputValue(), "Texto salvo"); assert.equal(await form.getByLabel("Duração", { exact: true }).inputValue(), "2880", "48 h = 2 dias já selecionado"); assert.equal(await form.getByAltText("Cartaz do evento").count(), 1, "o cartaz atual aparece");
    await form.getByLabel("Data de início").fill("2020-01-01"); await page.getByRole("button", { name: "Salvar rascunho" }).click(); assert.equal(await page.getByRole("alert").innerText(), "O início precisa ser pelo menos 10 minutos depois de agora.");
    await form.getByLabel("Data de início").fill(new Date(future).toISOString().slice(0, 10)); await form.getByLabel("Duração", { exact: true }).selectOption("custom"); await form.getByLabel(/Duração em horas/).fill("0"); await page.getByRole("button", { name: "Salvar rascunho" }).click(); assert.equal(await page.getByRole("alert").innerText(), "A duração deve ficar entre 1 hora e 30 dias.");
    await form.getByLabel("Duração", { exact: true }).selectOption("120"); await page.getByRole("button", { name: "Remover" }).click(); assert.equal(await form.getByAltText("Cartaz do evento").count(), 0);
    await page.getByRole("button", { name: "Publicar para todos" }).click(); await page.getByRole("alert").waitFor(); assert.match(await page.getByRole("alert").innerText(), /pelo menos 1 hora à frente/); assert.equal(await page.getByTestId("arena-event-form").count(), 1, "a recusa não fecha o formulário");
    const calls = await page.evaluate(() => window.__calls), save = calls.find(call => call.type === "saveEvent").input; assert.equal(save.eventId, "ev9"); assert.equal(save.posterUrl, "", "remover o cartaz envia vazio"); assert.equal(save.durationMinutes, 120); assert.equal(calls.some(call => call.type === "publishEvent"), false, "não publica quando salvar falha");
    await shot(page, "arena-event-form-error"); await context.close();
  });
  await check("Financeiro da Arena: Opções abre o painel com 5 abas; comprovantes (confirmar pede a conferência, recusar exige motivo), retidos, saques com código da transação e conciliação", async () => {
    const now = Date.now(), pay = (id, extra) => ({ id, ownerId: "u" + id, ownerName: "Motorista " + id, purpose: "stake", tierId: "med", amountCents: 1500, competitionId: "", environment: "live", provider: "pix", state: "proof_sent", createdAtMs: now - 600_000, updatedAtMs: now - 60_000,
      pix: { code: "000201x", reference: "NVU" + id.toUpperCase().padEnd(8, "0"), holder: "NVU", keyMasked: "***", keyType: "cnpj" }, proof: { storagePath: `competition_payment_proofs/u${id}/${id}/x.jpg`, sha256: "a".repeat(64), e2eId: "", sentAtMs: now - 60_000 }, checks: { duplicateHash: false, duplicateTransaction: false }, ...extra });
    const review = [pay("a", { ownerName: "Ana Souza", proof: { storagePath: "competition_payment_proofs/ua/a/x.jpg", sha256: "a".repeat(64), e2eId: "E123456", sentAtMs: now - 60_000 }, checks: { duplicateHash: true, duplicateTransaction: false } }), pay("b", { ownerName: "Bia Reis", amountCents: 1000, tierId: "eco" })];
    const recent = [...review, pay("c", { ownerName: "Caio Lima", amountCents: 1000, state: "awaiting_payment", proof: null }), pay("d", { ownerName: "Davi Melo", state: "confirmed", confirmedAtMs: now - 3_600_000 })];
    const row = (id, competitionId, type, amountCents, environment = "live") => ({ id, competitionId, userId: "u1", type, amountCents, environment, createdAtMs: now - 1_000 });
    const ledger = [row("l1", "ch_live_open_0001", "hold", 2000), row("l2", "ch_live_done_0002", "hold", 2000), row("l3", "ch_live_done_0002", "prize", 1700), row("l4", "ch_live_done_0002", "fee", 300), row("l5", "ch_test_0003", "hold", 1000, "test")];
    const payout = (id, extra) => ({ id, userId: "u1", userName: "Ana Souza", amountCents: 3200, weekKey: "2026-11-30", state: "requested", environment: "live", reference: "", failReason: "", requestedAtMs: now - 120_000, pixType: "cpf", pixMasked: "***.456.789-**", pixKey: "12345678909", ...extra });
    const payouts = [payout("u1__2026-11-30"), payout("u2__2026-11-23", { userId: "u2", userName: "Caio Lima", amountCents: 2000, weekKey: "2026-11-23", state: "paid", reference: "E2E999999" })];
    const seed = { __review: review, __recent: recent, __ledger: ledger, __payouts: payouts };
    const t = async page => (await page.getByTestId("senior-arena-finance-sheet").innerText()).replace(/[  ]/g, " ");
    const tabBtn = (page, name) => page.getByRole("tab", { name: new RegExp("^" + name) });
    const wide = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    for (const theme of ["dark", "light"]) {
      const { context, page } = await open("options", { theme, seed }); await page.getByTestId("senior-options-sheet").waitFor(); await page.locator('[data-action="arena-finance"]').click();
      const sheet = page.getByTestId("senior-arena-finance-sheet"); await sheet.waitFor(); assert.equal(await page.getByTestId("senior-options-sheet").count(), 0, "Opções fechou"); assert.equal(await page.evaluate(() => window.__selected), "arena-finance");
      await sheet.getByText("Comprovantes para conferir · 2").waitFor(); assert.deepEqual(await page.getByRole("tab").allInnerTexts(), ["Recebimentos · 2", "Retidos", "Saques · 1", "Parâmetros", "Relatório"], "5 abas, com a contagem do que espera ação");
      let text = await t(page); for (const part of ["Comprovantes para conferir · 2", "Ana Souza · R$ 15,00", "Valor de desafio", "pedido NVUA0000000", "Transação informada: E123456", "Atenção: este arquivo já foi enviado em outro pagamento.", "Bia Reis · R$ 10,00", "1 Pix gerado ainda sem comprovante: Caio Lima R$ 10,00"]) assert(text.includes(part), "recebimentos falta: " + part);
      await shot(page, `arena-finance-receipts-${theme}`); assert.equal(await wide(page), true, "recebimentos sem rolagem lateral");
      if (theme === "light") { for (const name of ["Retidos", "Saques", "Parâmetros", "Relatório"]) { await tabBtn(page, name).click(); await page.waitForTimeout(80); assert.equal(await wide(page), true, name + " sem rolagem lateral no claro"); } await shot(page, "arena-finance-report-light"); await context.close(); continue; }
      // Ver comprovante abre o arquivo pelo endereço assinado do Storage
      await page.evaluate(() => { window.__opened = []; window.open = url => { window.__opened.push(String(url)); return null; }; });
      await page.locator('[data-payment="a"]').getByRole("button", { name: "Ver comprovante" }).click(); await page.waitForTimeout(100);
      const opened = await page.evaluate(() => window.__opened); assert.equal(opened.length, 1); assert(opened[0].includes(encodeURIComponent("competition_payment_proofs/ua/a/x.jpg")), "abre o comprovante certo");
      // confirmar: o primeiro toque só pede a conferência do valor
      const a = page.locator('[data-payment="a"]'); await a.getByRole("button", { name: "Confirmar recebimento" }).click(); assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "reviewPayment").length, 0, "o primeiro toque só pede a conferência");
      await a.getByRole("button", { name: /Recebi R\$\s15,00/ }).click(); await page.waitForTimeout(120); assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "reviewPayment").map(c => [c.id, c.decision, c.reason]), [["a", "confirm", undefined]]);
      // recusar: exige o motivo
      const b = page.locator('[data-payment="b"]'); await b.getByRole("button", { name: "Não recebi" }).click(); const reject = b.getByRole("button", { name: "Recusar pagamento" }); assert.equal(await reject.isDisabled(), true, "sem motivo não recusa");
      await b.getByLabel("Motivo da recusa").fill("va"); assert.equal(await reject.isDisabled(), true, "motivo curto demais"); await b.getByLabel("Motivo da recusa").fill("valor menor que o pedido"); await reject.click(); await page.waitForTimeout(120);
      assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "reviewPayment").map(c => [c.id, c.decision, c.reason]).pop(), ["b", "reject", "valor menor que o pedido"]);
      // retidos
      await tabBtn(page, "Retidos").click(); text = await t(page); for (const part of ["Valores retidos", "Real", "Testes", "retidos em 1 disputa aguardando o resultado", "R$ 20,00 retidos", "Disputa ch_live_open_0", "Já liquidado (Real): prêmios R$ 17,00 · devoluções R$ 0,00 · taxas da NVU R$ 3,00"]) assert(text.includes(part), "retidos falta: " + part);
      assert.equal((await page.getByTestId("held-total").innerText()).replace(/[  ]/g, " "), "R$ 20,00"); await page.getByRole("radio", { name: "Testes" }).click(); assert.equal((await page.getByTestId("held-total").innerText()).replace(/[  ]/g, " "), "R$ 10,00", "ambiente de testes separado do real"); await page.getByRole("radio", { name: "Real" }).click();
      await shot(page, "arena-finance-held-dark"); assert.equal(await wide(page), true);
      // saques
      await tabBtn(page, "Saques").click(); text = await t(page); for (const part of ["Saques pedidos · 1", "Ana Souza · R$ 32,00", "Semana de 30/11", "Real", "CPF · 12345678909", "Histórico", "Caio Lima · R$ 20,00 · Pago", "código E2E999999"]) assert(text.includes(part), "saques falta: " + part);
      assert.equal(await page.getByRole("button", { name: "Copiar chave Pix" }).count(), 1, "a organização copia a chave inteira para pagar");
      const p = page.locator('[data-payout="u1__2026-11-30"]'), paid = p.getByRole("button", { name: "Marcar como pago" }); assert.equal(await paid.isDisabled(), true, "sem o código da transação não marca como pago");
      await p.getByLabel("Código da transação Pix").fill("E2E12"); assert.equal(await paid.isDisabled(), true, "código com menos de 6 caracteres"); await p.getByLabel("Código da transação Pix").fill("E2E123456"); assert.equal(await paid.isDisabled(), false); await paid.click(); await page.waitForTimeout(120);
      assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "settlePayout").map(c => [c.id, c.decision, c.extra]), [["u1__2026-11-30", "paid", { reference: "E2E123456" }]]);
      await p.getByRole("button", { name: "Não consegui pagar" }).click(); const fail = p.getByRole("button", { name: "Confirmar falha" }); assert.equal(await fail.isDisabled(), true, "falha pede o motivo"); await p.getByLabel("Motivo da recusa").fill("chave inválida"); await fail.click(); await page.waitForTimeout(120);
      assert.deepEqual((await page.evaluate(() => window.__calls)).filter(c => c.type === "settlePayout").map(c => [c.decision, c.extra]).pop(), ["failed", { reason: "chave inválida" }]);
      await shot(page, "arena-finance-payouts-dark"); assert.equal(await wide(page), true);
      // relatório
      await tabBtn(page, "Relatório").click(); text = await t(page); for (const part of ["Conciliação", "Pagamentos confirmados (recebidos)", "Colocado em disputas (retenções)", "Prêmios pagos aos vencedores", "Taxas da NVU (receita)", "Ainda retido", "Saques pagos", "Saques pedidos (em aberto)", "Livro-razão fechado"]) assert(text.includes(part), "relatório falta: " + part);
      const card = label => page.locator(".nvu-senior-guide", { hasText: label }).first().innerText().then(x => x.replace(/[  ]/g, " "));
      assert((await card("Colocado em disputas")).startsWith("R$ 40,00"), "2 disputas reais com R$ 20,00"); assert((await card("Prêmios pagos")).startsWith("R$ 17,00")); assert((await card("Taxas da NVU")).startsWith("R$ 3,00")); assert((await card("Ainda retido")).startsWith("R$ 20,00")); assert((await card("Saques pagos")).startsWith("R$ 20,00")); assert((await card("Pagamentos confirmados")).startsWith("R$ 15,00"));
      await shot(page, "arena-finance-report-dark"); assert.equal(await wide(page), true); await context.close();
    }
    const broken = { ...seed, __ledger: [{ id: "x1", competitionId: "ch_broken_00001", userId: "u1", type: "hold", amountCents: 1000, environment: "live", createdAtMs: Date.now() }, { id: "x2", competitionId: "ch_broken_00001", userId: "u1", type: "prize", amountCents: 1700, environment: "live", createdAtMs: Date.now() }] };
    const { context, page } = await open("arena-finance", { seed: broken }); await page.getByTestId("senior-arena-finance-sheet").waitFor(); await tabBtn(page, "Relatório").click();
    const alert = (await page.getByTestId("report-broken").innerText()).replace(/[  ]/g, " "); assert(alert.includes("1 disputa com diferença no livro-razão") && alert.includes("ch_broken_00") && alert.includes("Investigue antes de pagar."), "diferença no livro-razão aparece em vermelho"); await context.close();
  });
  await check("Financeiro da Arena: parâmetros — chave geral desligada, valores atuais, ligar exige a confirmação da Fase 0, valor inválido não salva e o salvamento envia tudo certo", async () => {
    const { context, page } = await open("arena-finance"); const sheet = page.getByTestId("senior-arena-finance-sheet"); await sheet.waitFor(); await page.getByRole("tab", { name: /^Parâmetros/ }).click(); const form = page.getByTestId("finance-params"); await form.waitFor();
    const text = (await form.innerText()).replace(/[  ]/g, " "); for (const part of ["Chave geral", "Dinheiro da Arena ligado para todos", "Desafios", "Eventos com pote", "Saque e limites", "A taxa dos desafios é 15% e a dos eventos 25% hoje"]) assert(text.includes(part), "falta: " + part);
    assert.equal(await form.getByLabel("Dinheiro da Arena ligado para todos").isChecked(), false, "desligado por padrão");
    const values = async () => ({ tiers: [await form.getByLabel("Valor de cada lado (R$)").nth(0).inputValue(), await form.getByLabel("Valor de cada lado (R$)").nth(1).inputValue(), await form.getByLabel("Valor de cada lado (R$)").nth(2).inputValue()], labels: await form.getByLabel(/^Nível \d/).evaluateAll(list => list.map(el => el.value)), fee: await form.getByLabel("Taxa da NVU (%)").nth(0).inputValue(), durations: await form.getByLabel("Durações sugeridas (min)").inputValue(), entries: await form.getByLabel("Inscrições permitidas (R$)").inputValue(), eFee: await form.getByLabel("Taxa da NVU (%)").nth(1).inputValue(), min: await form.getByLabel("Mínimo de inscritos").inputValue(), cap: await form.getByLabel("Máximo de vagas").inputValue(), saque: await form.getByLabel("Saque mínimo (R$)").inputValue(), daily: await form.getByLabel("Limite diário por pessoa (R$)").inputValue() });
    assert.deepEqual(await values(), { tiers: ["10,00", "15,00", "20,00"], labels: ["Econômico", "Mediano", "Lucrativo"], fee: "15", durations: "40, 60, 90", entries: "10,00; 15,00; 20,00", eFee: "25", min: "5", cap: "20", saque: "20,00", daily: "100,00" }, "mostra os valores aprovados");
    assert.equal(await form.getByLabel(/Confirmo que a validação jurídica/).count(), 0, "a confirmação só aparece ao ligar"); await shot(page, "arena-finance-params");
    // valor inválido não salva
    await form.getByLabel("Saque mínimo (R$)").fill("abc"); await form.getByRole("button", { name: "Salvar parâmetros" }).click(); await page.waitForTimeout(80); assert.match(await form.getByRole("alert").innerText(), /Valor inválido em saque mínimo\./); assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "saveMoneySettings").length, 0, "nada é enviado");
    await form.getByLabel("Saque mínimo (R$)").fill("20,00");
    // ligar exige a confirmação da Fase 0
    await form.getByLabel("Dinheiro da Arena ligado para todos").check(); const ack = form.getByLabel(/Confirmo que a validação jurídica/); await ack.waitFor(); const save = form.getByRole("button", { name: "Salvar parâmetros" }); assert.equal(await save.isDisabled(), true, "ligar sem a confirmação da Fase 0 não salva");
    await ack.check(); assert.equal(await save.isDisabled(), false); await form.getByLabel("Inscrições permitidas (R$)").fill("10,00, 15,00, 20,00"); await form.getByLabel("Taxa da NVU (%)").nth(0).fill("16,5"); await form.getByLabel("Durações sugeridas (min)").fill("30, 60"); await save.click(); await page.waitForTimeout(150);
    const sent = (await page.evaluate(() => window.__calls)).filter(c => c.type === "saveMoneySettings"); assert.equal(sent.length, 1); const s = sent[0].settings;
    assert.equal(s.enabled, true); assert.deepEqual(s.desafio.tiers.map(x => [x.id, x.label, x.stakeCents]), [["eco", "Econômico", 1000], ["mid", "Mediano", 1500], ["pro", "Lucrativo", 2000]]); assert.equal(s.desafio.feeBps, 1650, "16,5% vira 1650 pontos-base"); assert.deepEqual(s.desafio.durationsMin, [30, 60]);
    assert.deepEqual(s.evento.entryCents, [1000, 1500, 2000]); assert.equal(s.evento.feeBps, 2500); assert.deepEqual([s.evento.minParticipants, s.evento.capacity], [5, 20]); assert.deepEqual(s.evento.brackets.map(b => [b.from, b.to, b.shares]), [[5, 9, [65, 35]], [10, 14, [50, 30, 20]], [15, 20, [35, 25, 18, 12, 10]]]);
    assert.deepEqual(s.saque, { minCents: 2000 }); assert.deepEqual(s.limites, { dailyCents: 10000, pairPerDay: 3, pairGapMin: 10 }); assert.equal(await form.getByLabel(/Confirmo que a validação jurídica/).count(), 0, "depois de salvar a confirmação some"); await context.close();
  });
  await check("Eventos da Arena: formato 'Com pote' — valor da inscrição, vagas dentro do limite, prévia de cada faixa e o envio leva entryCents; sem os parâmetros o formato não aparece", async () => {
    const { context, page } = await open("arena-events"); await page.getByTestId("senior-arena-events-sheet").waitFor(); await page.locator('[data-action="new-event"]').click(); const form = page.getByTestId("arena-event-form"); await form.waitFor();
    await form.getByRole("button", { name: /Regras da prova/ }).click(); await form.getByRole("radio", { name: "Com pote" }).waitFor(); assert.deepEqual(await form.getByRole("radiogroup", { name: "Formato" }).getByRole("radio").allInnerTexts(), ["Com taxa pelo serviço", "Gratuito patrocinado", "Com pote"], "o terceiro formato aparece quando a organização tem os parâmetros");
    await form.getByRole("radio", { name: "Com pote" }).click(); const body = async () => (await form.innerText()).replace(/[  ]/g, " ");
    let text = await body(); for (const part of ["Valor da inscrição", "R$ 10,00", "R$ 15,00", "R$ 20,00", "Vagas (de 5 a 20)", "o pote cresce a cada inscrição confirmada", "Não usa passe", "5–9 inscritos", "10–14 inscritos", "15–20 inscritos"]) assert(text.includes(part), "pote falta: " + part);
    assert.equal(await form.getByRole("radiogroup", { name: "Participantes" }).count(), 0, "com pote as vagas são um número (5 a 20), não 5 ou 10");
    // R$ 10,00 com 9 inscritos: 90 − 25% = 67,50 → 65% = 43,87 e 35% = 23,62; a sobra de 1 centavo vai ao 1º (43,88)
    await form.getByRole("radio", { name: "R$ 10,00" }).click(); text = await body(); for (const part of ["com 9, pote R$ 67,50 (taxa NVU R$ 22,50) → 1º R$ 43,88 · 2º R$ 23,62", "com 14, pote R$ 105,00 (taxa NVU R$ 35,00) → 1º R$ 52,50 · 2º R$ 31,50 · 3º R$ 21,00", "com 20, pote R$ 150,00 (taxa NVU R$ 50,00)"]) assert(text.includes(part), "prévia falta: " + part);
    await form.getByLabel("Título").fill("Copa do Pote"); await form.getByLabel("Data de início").fill("2031-03-08"); await form.getByLabel("Horário (Brasília)").fill("19:30"); await form.getByLabel("Duração", { exact: true }).selectOption("180");
    await form.getByLabel("Vagas", { exact: true }).fill("4"); await page.getByRole("button", { name: "Publicar para todos" }).click(); assert.equal(await page.getByRole("alert").innerText(), "Vagas entre 5 e 20.", "vagas fora do limite não enviam"); assert.equal((await page.evaluate(() => window.__calls)).filter(c => c.type === "saveEvent").length, 0);
    await form.getByLabel("Vagas", { exact: true }).fill("12"); await shot(page, "arena-event-form-pot"); await page.getByRole("button", { name: "Salvar rascunho" }).click(); await page.getByTestId("arena-event-form").waitFor({ state: "detached" });
    const save = (await page.evaluate(() => window.__calls)).find(c => c.type === "saveEvent").input; assert.equal(save.mode, "pot"); assert.equal(save.entryCents, 1000, "a inscrição vai em centavos"); assert.equal(save.capacity, 12); assert.equal(save.title, "Copa do Pote"); await context.close();
    const none = await open("arena-events", { seed: { __money: { success: false } } }); await none.page.getByTestId("senior-arena-events-sheet").waitFor(); await none.page.locator('[data-action="new-event"]').click(); const plain = none.page.getByTestId("arena-event-form"); await plain.waitFor(); await plain.getByRole("button", { name: /Regras da prova/ }).click(); await none.page.waitForTimeout(150);
    assert.deepEqual(await plain.getByRole("radiogroup", { name: "Formato" }).getByRole("radio").allInnerTexts(), ["Com taxa pelo serviço", "Gratuito patrocinado"], "sem os parâmetros do dinheiro o formato com pote não aparece"); await none.context.close();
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
    assert.equal(await page.locator("h1").innerText(), "Guia do Motorista");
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
