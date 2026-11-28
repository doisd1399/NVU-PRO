/** Histórico de classificação: só o período atual (parcial) e períodos encerrados com classificação confirmada; nunca um período que não começou. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildConfirmedHistory, clampRangeToToday, describeHistoryRow, keyOfRankingDay } from "../src/lib/rankingHistoryPeriods";

const now = new Date("2026-11-24T15:00:00Z"); // terça-feira, 12h em São Paulo

// ── Períodos ──
for (const view of ["Semanal", "Mensal"] as const) {
  const list = buildConfirmedHistory(view, now, 5);
  assert.equal(list.length, 6, `${view}: atual + 5 encerrados`);
  assert.equal(list[0].current, true);
  assert.ok(list.slice(1).every(p => !p.current), "só o primeiro é o atual");
  assert.ok(list[0].start.getTime() <= now.getTime() && list[0].end.getTime() >= now.getTime(), "o atual contém agora");
  assert.ok(list.slice(1).every(p => p.end.getTime() < now.getTime()), "os demais já terminaram");
  assert.ok(list.every(p => p.start.getTime() <= now.getTime()), "nenhum período começa depois de agora");
  const starts = list.map(p => p.start.getTime());
  assert.deepEqual([...starts].sort((a, b) => b - a), starts, "do mais novo para o mais antigo");
  assert.equal(new Set(list.map(p => p.start.toISOString())).size, list.length, "sem repetição");
}
const weeks = buildConfirmedHistory("Semanal", now, 2);
assert.match(weeks[0].label, /22\/11 a 28\/11/, "semana de domingo a sábado");
assert.match(buildConfirmedHistory("Mensal", now, 1)[1].label, /out/i);
// Em 1º de dezembro (início de mês) o atual é dezembro e novembro já está encerrado.
const first = buildConfirmedHistory("Mensal", new Date("2026-12-01T10:00:00Z"), 1);
assert.match(first[0].label, /dez/i); assert.match(first[1].label, /nov/i);

// ── Linhas ──
const ranked = { status: "ready", summary: { current: { trips: 9 }, hasActivity: true, position: 2, total: 7 } };
const idle = { status: "ready", summary: { current: { trips: 0 }, hasActivity: false, position: null, total: 7 } };
const none = { status: "ready", summary: { current: null, hasActivity: false, position: null, total: 7 } };
assert.deepEqual(describeHistoryRow(true, ranked), { visible: true, kind: "current", primary: "2º de 7", secondary: "Em andamento · parcial" });
assert.equal((describeHistoryRow(true, idle) as any).primary, "Sem viagens ainda");
assert.equal((describeHistoryRow(true, none) as any).primary, "Ainda sem classificação");
assert.equal(describeHistoryRow(true, { status: "loading" }).visible && (describeHistoryRow(true, { status: "loading" }) as any).kind, "loading");
assert.deepEqual(describeHistoryRow(false, ranked), { visible: true, kind: "confirmed", primary: "2º de 7", secondary: "Confirmada" });
for (const result of [idle, none, { status: "missing" }, { status: "unavailable" }, { status: "ready", summary: null }]) {
  assert.equal(describeHistoryRow(false, result as any).visible, false, `encerrado sem classificação confirmada não aparece (${result.status})`);
}
assert.equal(describeHistoryRow(false, { status: "loading" }).visible, true, "enquanto carrega, mostra o carregando");

// ── Filtro por período: nada no futuro ──
assert.equal(keyOfRankingDay(now), "2026-11-24");
assert.equal(clampRangeToToday("2026-12-01", "2026-12-31", now), null, "intervalo que começa depois de hoje não vale");
assert.deepEqual(clampRangeToToday("2026-11-01", "2026-12-31", now), { startDate: "2026-11-01", endDate: "2026-11-24" }, "o fim nunca passa de hoje");
assert.deepEqual(clampRangeToToday("2026-10-01", "2026-10-31", now), { startDate: "2026-10-01", endDate: "2026-10-31" }, "intervalo passado fica igual");
assert.deepEqual(clampRangeToToday("2026-11-24", "2026-11-24", now), { startDate: "2026-11-24", endDate: "2026-11-24" }, "hoje vale");

// ── As telas usam essas regras ──
const card = fs.readFileSync("src/components/ProfileRankingPerformanceCard.tsx", "utf8");
const modal = fs.readFileSync("src/components/RankingParticipantPremiumModal.tsx", "utf8");
const picker = fs.readFileSync("src/components/RankingPeriodModal.tsx", "utf8");
const page = fs.readFileSync("src/pages/RankingGlobal.tsx", "utf8");
assert.ok(card.includes("buildConfirmedHistory(") && card.includes("describeHistoryRow(") && !card.includes("buildClassificationPeriods("), "cartão do perfil");
assert.ok(modal.includes("buildConfirmedHistory(") && modal.includes("describeHistoryRow(") && modal.includes('useLiveCalendarReference("utc")'), "histórico do ranking parte de agora");
assert.ok(!/<RankingHistory[^>]*referenceDate=\{end\}/.test(modal), "o fim do filtro (que pode ser futuro) não é mais o ponto de partida");
assert.ok(picker.includes("disabled={{ after: today }}") && !picker.includes("referenceYear + 10"), "calendário não deixa escolher dia futuro");
assert.ok(page.includes("clampRangeToToday("), "seleção guardada no futuro é corrigida");

console.log("PASS histórico de classificação: atual + encerrados (nunca futuro), só classificações confirmadas, filtro sem datas futuras.");
