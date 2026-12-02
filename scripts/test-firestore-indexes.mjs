// Verificação ESTÁTICA dos índices da Arena (não depende do emulador, que não exige índices).
// Para cada consulta das funções e do app que toca competições/viagens da Arena, aplica as regras de índice do Firestore:
//  - só igualdade / array-contains (e orderBy apenas por __name__ crescente): servida pelos índices automáticos de campo único;
//  - igualdade + intervalo/ordenação em outro campo: exige índice composto (igualdades + campo ordenado por último, mesma direção),
//    ou a junção de compostos que terminem no mesmo campo/direção (cada igualdade coberta por um deles);
//  - `in` conta como igualdade (o Firestore desdobra em várias consultas de igualdade).
// Também confere que o código ainda contém cada consulta catalogada (se mudar, o catálogo precisa mudar junto) e que
// firestore.indexes.json não isenta (fieldOverrides) os campos usados nas consultas novas da etapa 1.
// A validação em PRODUÇÃO é feita pelo scripts/diagnostics/production-readonly.mjs (consulta real com valor inexistente).
// Uso: node scripts/test-firestore-indexes.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

const spec = JSON.parse(fs.readFileSync("firestore.indexes.json", "utf8"));
const src = file => fs.readFileSync(file, "utf8");
const EQ = "eq", RANGE = "range";
/** [rótulo, arquivo, trecho que precisa existir no código, coleção, filtros [campo, tipo], orderBy [campo, direção] | null] */
const CATALOG = [
  ["P0.5 varredura paginada (driverId/motoristaId/competitionId + __name__)", "functions/src/competitionProgress.ts", `.where(field, "==", value).orderBy(admin.firestore.FieldPath.documentId())`, "historico_viagens", [["driverId", EQ]], ["__name__", "ASCENDING"]],
  ["P0.5 varredura paginada — motoristaId", "functions/src/competitionProgress.ts", `for (const field of ["driverId", "motoristaId"])`, "historico_viagens", [["motoristaId", EQ]], ["__name__", "ASCENDING"]],
  ["P0.5 livro da competição", "functions/src/competitionProgress.ts", `allPages(db, COMPETITION_TRIP_LEDGER, "competitionId", competitionId)`, "competition_trip_ledger", [["competitionId", EQ]], ["__name__", "ASCENDING"]],
  ["viagem nova → competições ao vivo do motorista", "functions/src/competitionProgress.ts", `.where("participantIds", "array-contains", driverId).where("status", "==", "live")`, "competitions", [["participantIds", EQ], ["status", EQ]], null],
  ["agendador: pré-início", "functions/src/competitions.ts", `.where("status", "in", [...PRE_START])`, "competitions", [["status", EQ]], null],
  ["agendador: encerrar ao vivo vencidas", "functions/src/competitions.ts", `.where("status", "==", "live").where("endsAtMs", "<=", env.now)`, "competitions", [["status", EQ], ["endsAtMs", RANGE]], ["endsAtMs", "ASCENDING"]],
  ["agendador: preliminar → revisão", "functions/src/competitions.ts", `.where("status", "==", "preliminary").where("result.contestUntilMs", "<=", env.now)`, "competitions", [["status", EQ], ["result.contestUntilMs", RANGE]], ["result.contestUntilMs", "ASCENDING"]],
  ["criar desafio: passe disponível", "functions/src/competitionsCore.ts", `.where("ownerId", "==", uid).where("state", "==", "available")`, "competition_passes", [["ownerId", EQ], ["state", EQ]], null],
  ["criar desafio: limite de pendentes", "functions/src/competitionsCore.ts", `.where("createdBy", "==", uid).where("status", "in", ["invited", "confirmed"])`, "competitions", [["createdBy", EQ], ["status", EQ]], null],
  ["conflito de homologação: vínculos", "functions/src/competitionProgress.ts", `db.collection("companyMembers").where("userId", "==", uid).where("status", "==", "active")`, "companyMembers", [["userId", EQ], ["status", EQ]], null],
  ["app: minhas competições", "src/services/competitionService.ts", `where(field, "array-contains", uid), where("status", "in", ACTIVE_STATUSES)`, "competitions", [["participantIds", EQ], ["status", EQ]], null],
  ["app: eventos visíveis", "src/services/competitionService.ts", `where("kind", "==", "event"), where("status", "in", EVENT_VISIBLE_STATUSES), orderBy("startsAtMs", "desc")`, "competitions", [["kind", EQ], ["status", EQ]], ["startsAtMs", "DESCENDING"]],
  ["app: rascunhos de evento", "src/services/competitionService.ts", `where("kind", "==", "event"), where("status", "==", "draft")`, "competitions", [["kind", EQ], ["status", EQ]], null],
  ["app: histórico (situação)", "src/services/competitionService.ts", `orderBy("endsAtMs", "desc")`, "competitions", [["participantIds", EQ], ["status", EQ], ["endsAtMs", RANGE]], ["endsAtMs", "DESCENDING"]],
  ["app: histórico (situação + modalidade)", "src/services/competitionService.ts", `where("modality", "==", filters.modality)`, "competitions", [["participantIds", EQ], ["status", EQ], ["modality", EQ], ["endsAtMs", RANGE]], ["endsAtMs", "DESCENDING"]],
  ["app: histórico (situação + simulador)", "src/services/competitionService.ts", `where("simulatorId", "==", filters.simulatorId)`, "competitions", [["participantIds", EQ], ["status", EQ], ["simulatorId", EQ], ["endsAtMs", RANGE]], ["endsAtMs", "DESCENDING"]],
];

const indexes = spec.indexes.map(i => ({ group: i.collectionGroup, fields: i.fields.map(f => [f.fieldPath, f.order || (f.arrayConfig ? "CONTAINS" : "")]) }));
const coversWithSuffix = (group, eqSubset, order) => indexes.some(i => i.group === group && i.fields.length === eqSubset.length + 1
  && i.fields[i.fields.length - 1][0] === order[0] && i.fields[i.fields.length - 1][1] === order[1]
  && i.fields.slice(0, -1).every(([f]) => eqSubset.includes(f)) && eqSubset.every(f => i.fields.slice(0, -1).some(([g]) => g === f)));
const mergeCovers = (group, eqs, order) => eqs.every(e => indexes.some(i => i.group === group
  && i.fields[i.fields.length - 1][0] === order[0] && i.fields[i.fields.length - 1][1] === order[1]
  && i.fields.slice(0, -1).some(([f]) => f === e) && i.fields.slice(0, -1).every(([f]) => eqs.includes(f))));

let pass = 0;
for (const [label, file, snippet, group, filters, orderBy] of CATALOG) {
  assert.ok(src(file).includes(snippet), `${label}: a consulta mudou em ${file} (atualize o catálogo)`);
  const eqs = filters.filter(([, t]) => t === EQ).map(([f]) => f), ranges = filters.filter(([, t]) => t === RANGE).map(([f]) => f);
  assert.ok(ranges.length <= 1 && (!ranges.length || (orderBy && orderBy[0] === ranges[0])), `${label}: intervalo precisa ser o campo ordenado`);
  const needsComposite = orderBy && orderBy[0] !== "__name__" && (eqs.length > 0);
  if (orderBy && orderBy[0] === "__name__") assert.equal(orderBy[1], "ASCENDING", `${label}: __name__ decrescente exige índice composto`);
  if (needsComposite) {
    const order = [orderBy[0], orderBy[1]];
    assert.ok(coversWithSuffix(group, eqs, order) || mergeCovers(group, eqs, order), `${label}: falta índice composto em ${group} (${eqs.join(", ")} + ${order.join(" ")})`);
  }
  console.log(`OK  ${label} — ${needsComposite ? "índice composto declarado" : "índices automáticos de campo único"}`);
  pass++;
}
const exempt = (spec.fieldOverrides || []).filter(o => ["historico_viagens:driverId", "historico_viagens:motoristaId", "competition_trip_ledger:competitionId"].includes(`${o.collectionGroup}:${o.fieldPath}`) && (o.indexes || []).length === 0);
assert.equal(exempt.length, 0, "firestore.indexes.json isenta um campo usado pela varredura paginada");
console.log(`PASS índices da Arena: ${pass} consultas conferidas contra firestore.indexes.json (${indexes.length} índices compostos declarados); nenhuma isenção nos campos da varredura.`);
