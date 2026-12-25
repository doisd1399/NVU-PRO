// B169: com a leitura inteira do histórico aberta e completa, um período é recorte dela (sem escuta própria);
// viagens novas chegam ao período pela leitura inteira; se a leitura inteira falhar, o período volta à sua leitura.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { execFileSync } from "node:child_process";

const dom = new JSDOM('<div id="root"></div>', { url: "http://127.0.0.1/admin/fleet", pretendToBeVisual: true });
for (const name of ["window", "document", "localStorage", "sessionStorage", "CustomEvent", "Event", "navigator", "HTMLElement", "Element", "requestAnimationFrame", "cancelAnimationFrame"]) {
  Object.defineProperty(globalThis, name, { value: (dom.window as any)[name], configurable: true });
}
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// As escutas do serviço viram registros controlados pelo teste.
type Listen = { narrow: any; onData: (t: any[]) => void; onError: (e: unknown) => void; onCoverage: (c: any) => void; stopped: boolean };
const listens: Listen[] = [];
(globalThis as any).__NVU_DERIVE_LISTENS__ = listens;
const mocks: Record<string, string> = {
  "src/application/trip/CanonicalTripQueryService.ts": `export class CanonicalTripQueryService {
    static listenCompanyTrips(companyId, onData, onError, onCoverage, owners, narrow) {
      const l = { narrow: narrow || {}, onData, onError, onCoverage, stopped: false };
      globalThis.__NVU_DERIVE_LISTENS__.push(l);
      return () => { l.stopped = true; };
    }
  }`,
  "src/services/partnershipService.ts": `export const partnershipService = { subscribeCompany: (id, onData) => { onData([]); return () => {}; } };`,
};
const outfile = path.resolve("node_modules/.cache/nvu-audit/history-window-derive.mjs");
await fs.mkdir(path.dirname(outfile), { recursive: true });
await build({
  stdin: { contents: `export { useTripHistory, publishTripHistoryOptimistically } from './src/hooks/useTripHistory';
    export { resetBootSchedulerForTests } from './src/lib/bootScheduler';`, resolveDir: process.cwd(), loader: "ts" },
  outfile, bundle: true, format: "esm", platform: "node", packages: "external", jsx: "automatic",
  define: { "import.meta.env": JSON.stringify({ VITE_FIREBASE_PROJECT_ID: "demo-nvu-v36-4-staging", VITE_USE_FIREBASE_EMULATORS: "true" }) },
  loader: { ".css": "empty" },
  plugins: [{ name: "derive-fixtures", setup(builder) {
    builder.onLoad({ filter: /\/src\/.*\.[tj]sx?$/ }, ({ path: file }) => {
      const relative = path.relative(process.cwd(), file);
      // --baseline <commit>: o mesmo teste sobre o hook de antes (deve falhar no passo 2).
      const at = process.argv.indexOf("--baseline");
      if (at > 0 && relative === "src/hooks/useTripHistory.ts") return { contents: execFileSync("git", ["show", `${process.argv[at + 1]}:${relative}`], { encoding: "utf8" }), loader: "ts" };
      const replacement = mocks[relative];
      return replacement ? { contents: replacement, loader: "ts" } : undefined;
    });
  } }],
});
const tested = await import(pathToFileURL(outfile).href);
tested.resetBootSchedulerForTests({ settled: true });

const DAY = 86_400_000;
const now = Date.UTC(2026, 11, 25, 12);
const trip = (id: string, ms: number, value = 100_000) => ({ id, canonicalTripId: id, tripId: id, companyId: "co", driverId: "d1",
  status: "SERVER_CONFIRMED", recordStatus: "concluida", metricAt: new Date(ms).toISOString(), completedAt: new Date(ms).toISOString(), valorCents: value });
const all = [trip("t-now", now - DAY), trip("t-week", now - 6 * DAY), trip("t-old", now - 90 * DAY)];
const complete = { status: "complete", fromCache: false, hasPendingWrites: false, failedSources: 0, physicalRows: 3, projectedRows: 3,
  unverifiedProjectionRows: 0, rejectedRows: 0, projectionMode: "scoped-history" };
const window = { startMs: now - 10 * DAY, endMs: now };

const seen: Record<string, any> = {};
function Probe({ name, window: w }: { name: string; window?: any }) {
  seen[name] = tested.useTripHistory("co", { userId: "u1", companyView: true, ...(w ? { metricWindow: w } : {}) });
  return null;
}
const root = createRoot(document.getElementById("root")!);
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const render = (children: any[]) => act(async () => root.render(React.createElement(React.Fragment, null, ...children)));
const ids = (name: string) => seen[name].historicoTrips.map((t: any) => t.id).sort();
const own = () => listens.filter((l) => l.narrow.metricWindow);
const whole = () => listens.find((l) => !l.narrow.metricWindow && !l.narrow.jobIds)!;

// 1. Só o período: escuta própria.
await render([React.createElement(Probe, { key: "p", name: "period", window })]);
await flush();
assert.equal(own().length, 1, "o período abre a sua leitura");
// A leitura do período entrega objetos próprios (cópias), como as escutas reais do Firestore.
await act(async () => { own()[0].onData(structuredClone(all.slice(0, 2))); own()[0].onCoverage({ ...complete, physicalRows: 2, projectedRows: 2 }); });
await flush();
assert.deepEqual(ids("period"), ["t-now", "t-week"]);

const shownBefore = seen.period.historicoTrips;
// 2. A leitura inteira abre e se completa: o período passa a ser recorte dela e a escuta própria fecha.
await render([React.createElement(Probe, { key: "p", name: "period", window }), React.createElement(Probe, { key: "w", name: "whole" })]);
await flush();
await act(async () => { whole().onData(all); whole().onCoverage(complete); });
await flush();
assert.equal(own()[0].stopped, true, "a escuta própria do período fecha quando a leitura inteira serve");
assert.deepEqual(ids("whole"), ["t-now", "t-old", "t-week"]);
assert.deepEqual(ids("period"), ["t-now", "t-week"], "o recorte mostra as mesmas viagens do período");
assert.equal(seen.period.historicoTrips, shownBefore, "mesmo conteúdo: a troca para o recorte não entrega lista nova às telas");
assert.equal(seen.period.historyReady, true);
assert.equal(seen.period.coverage, "complete");

// 3. Uma viagem nova chega só pela leitura inteira e aparece no período.
const fresh = trip("t-new", now - 3_600_000, 50_000);
await act(async () => { whole().onData([fresh, ...all]); });
await flush();
assert.deepEqual(ids("period"), ["t-new", "t-now", "t-week"], "viagem nova aparece no período sem escuta própria");

// 4. Um relatório igual da leitura inteira não redesenha o período (mesma lista e mesmo resumo).
const before = seen.period;
await act(async () => { whole().onCoverage({ ...complete }); });
await flush();
assert.equal(seen.period.historicoTrips, before.historicoTrips, "nada mudou: o período mantém a mesma lista");

// 5. Outro período é servido na hora pelo recorte, sem abrir escuta.
const opened = listens.length;
const older = { startMs: now - 100 * DAY, endMs: now - 80 * DAY };
await render([React.createElement(Probe, { key: "p", name: "period", window }), React.createElement(Probe, { key: "w", name: "whole" }),
  React.createElement(Probe, { key: "o", name: "older", window: older })]);
await flush();
assert.equal(listens.length, opened, "período novo não abre escuta enquanto a leitura inteira serve");
assert.deepEqual(ids("older"), ["t-old"]);

// 6. A leitura inteira falha: os períodos voltam à sua leitura própria (nada fica parado num recorte velho).
await act(async () => { whole().onError(new Error("unavailable")); });
await flush();
const reopened = own().filter((l) => !l.stopped);
assert.equal(reopened.length, 2, "cada período reabre a sua leitura quando a leitura inteira falha");
await act(async () => { for (const l of reopened) { const rows = l.narrow.metricWindow.endMs > now - DAY ? [fresh, ...all.slice(0, 2)] : [all[2]];
  l.onData(rows); l.onCoverage({ ...complete, physicalRows: rows.length, projectedRows: rows.length }); } });
await flush();
assert.deepEqual(ids("period"), ["t-new", "t-now", "t-week"]);
assert.deepEqual(ids("older"), ["t-old"]);

await act(async () => root.unmount());
console.log("history-window-derive: 6 cenários ok");
process.exit(0);
