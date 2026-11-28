// Seção Conquistas (cliente): o modelo da tela lê o MESMO documento que o servidor grava (motor real), mostra metas do dia/semana/mês,
// níveis com data, histórico retroativo e a tela renderiza para motorista e empresa. Teste controlado (HTML renderizado), não em aparelho.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";

const root = path.resolve(import.meta.dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "nvu-ach-ui-"));
// A tela só precisa dos dados prontos: o serviço do Firestore e a folha (Sheet) entram como pedaços mínimos.
const stubs = {
  "achievementsService": `export const readCachedAchievementDoc = () => null; export const subscribeAchievementProfile = () => () => {}; export const subscribeRecentUnlocks = () => () => {}; export const achievementProfileId = (k, id) => k + "_" + id;`,
  "AssistantPanels": `import React from "react"; export const Sheet = ({ title, children }) => React.createElement("div", { "data-sheet": title }, children);`,
};
const stubPlugin = { name: "stubs", setup(b) {
  for (const [name, contents] of Object.entries(stubs)) b.onResolve({ filter: new RegExp(`/${name}$`) }, args => ({ path: args.path, namespace: "stub" }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, args => ({ contents: stubs[args.path.split("/").pop()], loader: "jsx", resolveDir: root }));
} };
const entry = path.join(temp, "entry.tsx");
fs.writeFileSync(entry, `export { renderToStaticMarkup } from "react-dom/server"; export { createElement } from "react";
export { AchievementsPanel } from ${JSON.stringify(path.join(root, "src/components/achievements/AchievementsPanel.tsx"))};
export { buildAchievementsView } from ${JSON.stringify(path.join(root, "src/lib/achievements/view.ts"))};
export { displayCatalog, tierName } from ${JSON.stringify(path.join(root, "src/lib/achievements/catalog.ts"))};
export * as engine from ${JSON.stringify(path.join(root, "functions/src/achievementsEngine.ts"))};
export { ACHIEVEMENTS } from ${JSON.stringify(path.join(root, "functions/src/achievementsCatalog.ts"))};`);
const out = path.join(temp, "bundle.cjs");
await build({ entryPoints: [entry], bundle: true, format: "cjs", platform: "node", outfile: out, loader: { ".css": "empty" }, plugins: [stubPlugin], jsx: "automatic", nodePaths: [path.join(root, "node_modules")], absWorkingDir: root, logLevel: "silent" });
const m = createRequire(import.meta.url)(out);
const { engine, buildAchievementsView, renderToStaticMarkup, createElement, AchievementsPanel, ACHIEVEMENTS, displayCatalog } = m;

const NOW = Date.parse("2026-11-24T15:00:00Z"); // terça-feira, 12h em São Paulo
const at = (key, hour = 12) => Date.parse(`${key}T${String(hour).padStart(2, "0")}:00:00-03:00`);
const persist = s => engine.parseState(JSON.parse(JSON.stringify(s)), s.kind, s.subjectId);
function history(kind, subjectId, days) { // dias = lista de [chave do dia, viagens]
  let s = engine.emptyState(kind, subjectId);
  for (const [key, count] of days) for (let i = 0; i < count; i++) s = persist(engine.applyTrip(s, { dayKey: key, atMs: at(key, 8 + (i % 10)), partner: false, driverId: kind === "company" ? `m${i % 4}` : undefined }).state);
  return s;
}

// ── O catálogo da tela cobre todo o catálogo do servidor (mesma fonte): nada sobra, nada falta ──
for (const kind of ["driver", "company"]) {
  const shown = displayCatalog(kind).map(d => d.id).sort(), server = ACHIEVEMENTS.filter(a => a.kind === kind).map(a => a.id).sort();
  assert.deepEqual(shown, server, `${kind}: tela e servidor têm as mesmas conquistas`);
}

// ── Perfil sem dados: tudo bloqueado, metas iniciais, mensagem de início ──
{
  const view = buildAchievementsView(null, "driver", "u1", NOW);
  assert.equal(view.hasData, false); assert.equal(view.medalsUnlocked, 0); assert.equal(view.levelsUnlocked, 0);
  assert.deepEqual(view.goals.map(g => [g.period, g.target, g.progress, g.hit]), [["day", 3, 0, false], ["week", 10, 0, false], ["month", 30, 0, false]]);
  assert.equal(view.streak.current, 0);
  const html = renderToStaticMarkup(createElement(AchievementsPanel, { view, kind: "driver" }));
  assert.match(html, /primeira viagem confirmada/); assert.match(html, /Bloqueada/); assert.match(html, /Meta/);
}

// ── Histórico retroativo: 3 meses de estrada importados viram níveis com a data certa ──
{
  const days = [];
  for (let i = 0; i < 90; i++) { const key = engine.keyOfDayNumber(engine.dayNumber("2026-08-26") + i); if (i % 3 !== 2) days.push([key, 2 + (i % 3)]); }
  const state = history("driver", "u1", days);
  const view = buildAchievementsView(state, "driver", "u1", NOW);
  const trips = view.cards.find(c => c.id === "d_trips");
  assert.equal(view.hasData, true); assert.ok(trips.value > 100, `viagens importadas (${trips.value})`);
  assert.ok(trips.tier >= 4, "níveis até 100 viagens");
  assert.equal(trips.tierTimes.length, trips.tier, "cada nível tem a sua data");
  assert.ok(trips.tierTimes.every((t, i) => i === 0 || t >= trips.tierTimes[i - 1]), "datas em ordem");
  assert.equal(trips.tierTimes[0], at("2026-08-26", 8), "nível 1 na data da primeira viagem da carreira");
  const veteran = view.cards.find(c => c.id === "d_veteran"); assert.ok(veteran.tier >= 0);
  assert.ok(view.recent.length > 0 && view.recent.every((r, i, a) => i === 0 || a[i - 1].at >= r.at), "últimas conquistas, da mais nova para a mais antiga");
  const html = renderToStaticMarkup(createElement(AchievementsPanel, { view, kind: "driver" }));
  assert.match(html, /Conquistada em \d{2}\/\d{2}\/\d{4}/); assert.match(html, /Últimas conquistas/);
}

// ── Metas do dia/semana/mês e sequência ──
{
  // Segunda 23/11 (3 viagens) e terça 24/11 (6 viagens). A meta do dia 24 acompanha o ritmo recente (3/dia × 1,1 → degrau 5) e foi batida com 6.
  // Semana (domingo 22/11 a sábado 28/11) = 9 de 10; mês = 9.
  const state = history("driver", "u1", [["2026-11-23", 3], ["2026-11-24", 6]]);
  const view = buildAchievementsView(state, "driver", "u1", NOW);
  const [day, week, month] = view.goals;
  assert.equal(day.period, "day"); assert.equal(day.target, 5, "meta adaptada ao ritmo"); assert.equal(day.progress, 6); assert.equal(day.hit, true, "meta do dia batida");
  assert.equal(week.target, 10); assert.equal(week.progress, 9); assert.equal(week.hit, false); assert.equal(week.remaining, 1);
  assert.equal(month.progress, 9);
  assert.equal(view.streak.current, 2, "dois dias seguidos viajando");
  const html = renderToStaticMarkup(createElement(AchievementsPanel, { view, kind: "driver" }));
  assert.match(html, /Meta batida/); assert.match(html, /data-period="day" data-hit="true"/); assert.match(html, /data-period="week" data-hit="false"/);
  assert.match(html, /Esta semana/); assert.match(html, /Este mês/); assert.match(html, /domingo a sábado/);
  // Domingo 29/11 sem viajar desde terça: sequência atual zera na tela (a melhor fica no documento).
  const later = buildAchievementsView(state, "driver", "u1", NOW + 5 * 86_400_000);
  assert.equal(later.streak.current, 0);
  assert.equal(later.goals[0].progress, 0, "meta do dia seguinte recomeça");
  assert.equal(later.goals[1].progress, 0, "nova semana (domingo 29/11)"); assert.equal(later.goals[2].progress, 9, "o mês de novembro continua");
  const sameWeek = buildAchievementsView(state, "driver", "u1", NOW + 3 * 86_400_000); assert.equal(sameWeek.goals[1].progress, 9, "sexta ainda é a mesma semana");
}

// ── Empresa: mesmas metas, textos da frota ──
{
  const state = history("company", "c1", [["2026-11-24", 6]]);
  const view = buildAchievementsView(state, "company", "c1", NOW);
  assert.equal(view.goals[0].target, 5, "primeira meta do dia da empresa");
  assert.equal(view.goals[0].hit, true);
  const html = renderToStaticMarkup(createElement(AchievementsPanel, { view, kind: "company" }));
  assert.match(html, /Metas da frota/); assert.match(html, /Equipe/); assert.doesNotMatch(html, /Maratona/, "conquistas de motorista não aparecem na empresa");
  assert.equal(view.cards.find(c => c.id === "c_team").value, 4, "motoristas diferentes da frota");
}

// ── Documento estragado nunca quebra a tela ──
{
  const view = buildAchievementsView({ m: { trips: "x" }, days: 7, goals: [], unlocked: { d_trips: { tier: 99, at: "z" } } }, "driver", "u1", NOW);
  assert.equal(view.cards.length, displayCatalog("driver").length);
  assert.doesNotThrow(() => renderToStaticMarkup(createElement(AchievementsPanel, { view, kind: "driver" })));
}
fs.rmSync(temp, { recursive: true, force: true });
console.log("PASS conquistas (cliente): catálogo único com o servidor, histórico retroativo com datas, metas dia/semana/mês, sequência, empresa e documento inválido.");
