// Testes CONTROLADOS: o resumo do servidor vira observação do assistente só quando pronto e coerente; nunca é comparado com a tela.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { observationFromStanding, type StandingRequest } from "../src/lib/rankingStanding.ts";
import { ContextualAssistant, type Candidate } from "../src/lib/assistant/engine.ts";
import { AssistantMemory, type MemoryScope } from "../src/lib/assistant/memory.ts";

const req: StandingRequest = { subject: "driver", userId: "u1", companyId: "c1", simulatorKey: "gto", periodType: "semana" };
const ok = (extra: Record<string, unknown> = {}) => ({ success: true, status: "ready", subject: "driver", periodType: "semana", periodKey: "semana_2026-11-15", position: 4, total: 20, ranked: true, ageMs: 1000, ...extra });

test("resposta pronta vira observação oficial do próprio motorista (origem 'srv:')", () => {
  const o = observationFromStanding(ok(), req)!;
  assert.deepEqual({ k: o.subjectKind, id: o.subjectId, t: o.rankingType, p: o.periodId, pos: o.position, tot: o.total, c: o.complete, f: o.final, sim: o.simulatorKey },
    { k: "driver", id: "u1", t: "srv:global", p: "semana:semana_2026-11-15", pos: 4, tot: 20, c: true, f: true, sim: "gto" });
  assert.equal(o.score, null); assert.match(String(o.typeLabel), /resumo/);
});
test("empresa usa a empresa como sujeito e o tipo 'srv:entre'", () => {
  const o = observationFromStanding(ok({ subject: "company" }), { ...req, subject: "company" })!;
  assert.deepEqual([o.subjectKind, o.subjectId, o.rankingType], ["company", "c1", "srv:entre"]);
});
test("sem posição no período: observação completa sem posição (não aparece), nunca uma posição inventada", () => {
  const o = observationFromStanding(ok({ position: null, ranked: false }), req)!;
  assert.equal(o.position, null); assert.equal(o.complete, true);
  assert.equal(observationFromStanding(ok({ position: 99 }), req)!.position, null, "posição fora do total é descartada");
  assert.equal(observationFromStanding(ok({ position: 0 }), req)!.position, null);
});
test("agregado velho, ausente, sem suporte, incoerente com o pedido ou resposta ruim: nada é emitido", () => {
  for (const bad of [ok({ status: "stale" }), ok({ status: "missing" }), ok({ status: "unsupported" }), ok({ success: false }), ok({ subject: "company" }), ok({ periodType: "mes" }),
    ok({ periodKey: "" }), ok({ total: 0 }), ok({ total: "x" as unknown as number }), null, undefined]) assert.equal(observationFromStanding(bad as never, req), null);
});

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
function rig(scope: MemoryScope = { accountId: "u1", role: "driver", companyId: "c1", simulatorKey: "gto" }, storage = mem()) {
  let now = Date.UTC(2026, 10, 16, 12, 0, 0); const out: Candidate[] = [];
  const engine = new ContextualAssistant(scope, new AssistantMemory(scope, () => storage, () => now), { now: () => now, online: () => true, pendingSync: () => 0, dispatch: c => { out.push(c); } });
  return { engine, out, cues: () => out.map(c => c.cue), advance: (ms: number) => { now += ms; engine.tick(); } };
}
const srv = (position: number | null, extra: Record<string, unknown> = {}) => ({ ...observationFromStanding(ok({ position, ranked: position !== null }), req)!, id: "x", at: 1, ...extra });

test("no assistente: 1ª leitura é só referência; subir de posição na leitura seguinte da MESMA origem avisa", () => {
  const r = rig();
  r.engine.ingest("ranking", { loaded: true, rows: [srv(10)] }); assert.deepEqual(r.cues(), [], "primeira leitura não narra");
  r.engine.ingest("ranking", { loaded: true, rows: [srv(6)] }); assert.deepEqual(r.cues(), ["ctx_rank_up"]);
});
test("no assistente: leitura do servidor e da tela nunca se comparam (escopos separados)", () => {
  const r = rig();
  r.engine.ingest("ranking", { loaded: true, rows: [srv(10)] });
  // a tela mostra a posição 3 (mesmo período): é OUTRA origem, então não nasce subida a partir da leitura do servidor
  r.engine.ingest("ranking", { loaded: true, rows: [{ ...srv(3), rankingType: "global", id: "y" }] });
  assert.deepEqual(r.cues(), []);
});
test("no assistente: sujeito de outra conta, simulador diferente ou leitura incompleta são ignorados", () => {
  const r = rig();
  r.engine.ingest("ranking", { loaded: true, rows: [srv(10)] });
  r.engine.ingest("ranking", { loaded: true, rows: [srv(1, { subjectId: "u2" }), srv(1, { simulatorKey: "ets2" }), srv(1, { complete: false })] });
  assert.deepEqual(r.cues(), []);
});
test("a ponte lê o resumo uma vez por abertura, só em tela elegível, com simulador, online, e o serviço só emite o que o servidor confirmou", () => {
  const bridge = readFileSync("src/components/VoiceContextBridge.tsx", "utf8");
  assert.match(bridge, /standingRead\.current\.has\(key\)/);
  assert.match(bridge, /voiceAssistant\.getSessionId\(\)/);
  assert.match(bridge, /!eligible \|\| !simulatorKey \|\| navigator\.onLine === false/);
  assert.match(bridge, /subject: role === 'admin' \? 'company' : 'driver'/);
  const service = readFileSync("src/services/rankingStandingService.ts", "utf8");
  assert.match(service, /auth\.currentUser\?\.uid !== userId\) return false/);
  assert.match(service, /observationFromStanding\(result\.data/);
  assert.doesNotMatch(service, /onSnapshot|getDocs|getDoc\(|setDoc|updateDoc/);
});
