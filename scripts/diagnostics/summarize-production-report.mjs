// Resume o relatório do diagnóstico de produção em linhas APROVADO/FALHOU, SEM números de negócio, nomes ou ids.
// Serve para o log do GitHub Actions (repositório público): o relatório completo nunca é impresso nem enviado como artefato.
// Uso: node scripts/diagnostics/summarize-production-report.mjs <relatorio.json> [dataIsoDaPublicacao]
import fs from "node:fs";

const report = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const since = process.argv[3] || "2026-12-03T02:00:00Z";
const it = report.itens;
const norm = text => String(text || "").replace(/[ \t]+$/gm, "").split("\n").filter(l => l.trim()).join("\n");
const noComments = text => norm(text).split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");
const source = key => it.regras?.fontes?.[key]?.files?.[0]?.content || "";
const checks = [];
const add = (name, ok, detail = "") => checks.push([name, !!ok, detail]);

add("Regras do Storage em produção = storage.rules do repositório", norm(source("firebase.storage/vtc-frota-log.firebasestorage.app")) === norm(fs.readFileSync("storage.rules", "utf8")));
add("Regras do Storage têm arena-posters/", /match \/arena-posters\//.test(source("firebase.storage/vtc-frota-log.firebasestorage.app")));
add("Regras do Firestore em produção = firestore.rules do repositório (ignorando comentários)", noComments(source("cloud.firestore")) === noComments(fs.readFileSync("firestore.rules", "utf8")));
add("Storage consegue consultar o Firestore (papel firestoreServiceAgent)", it.iam?.temFirestoreServiceAgent === true);

const repoIdx = JSON.parse(fs.readFileSync("firestore.indexes.json", "utf8")).indexes.length, prodIdx = it.indices?.composite || [];
add("Índices compostos: mesma quantidade do repositório e todos READY", prodIdx.length === repoIdx && prodIdx.every(i => i.state === "READY"), `${prodIdx.length}/${repoIdx}`);
const queries = Object.values(it.indices?.consultas || {});
add("Consultas de validação aceitas (todas)", queries.length > 0 && queries.every(q => q.ok === true), `${queries.filter(q => q.ok).length}/${queries.length}`);

const rp = it.recibosPro || {};
add("Recibos do Modo PRO: todos conferem com viagem e motorista", rp.eventos > 0 && rp.conferem === rp.eventos && !rp.truncado);
add("Recibos do Modo PRO: nenhuma divergência", [rp.semTripIdOuDriverId, rp.viagemInexistente, rp.viagemSemChaveDeRecibo, rp.chaveDeReciboDiferente, rp.motoristaDiferente].every(n => n === 0));
const ac = it.acessoEmpresas || {};
add("Todo dono de empresa utilizável tem acesso de gestão ativo", ac.frotasUtilizaveis > 0 && ac.donoComAcessoDeGestaoAtivo === ac.frotasUtilizaveis && ac.donoSemDocumentoDeAcesso === 0 && ac.donoComAcessoRevogadoOuSemPapel === 0 && ac.semDono === 0);

const ct = it.contagens || {};
add("Histórico de viagens: todo documento tem companyId (o alias legado empresaId não é a única referência da empresa)", Number.isInteger(ct["historico_viagens (total)"]) && ct["historico_viagens (total)"] > 0 && ct["historico_viagens com companyId"] === ct["historico_viagens (total)"]);

add("Histórico de viagens: nenhum documento fica sem companyId e sem empresaId", ct["historico_viagens com companyId ou empresaId"] === ct["historico_viagens (total)"]);
add("Histórico de viagens: nenhum documento depende SÓ do alias legado empresaId", ct["historico_viagens com companyId ou empresaId"] === ct["historico_viagens com companyId"]);

const names = (fs.readFileSync("functions/.deploy-target", "utf8").split("\n")[0] || "").split(",").map(s => s.trim()).filter(s => s.startsWith("functions:")).map(s => s.slice(10));
const deployed = new Map((it.funcoes?.v1 || []).map(f => [f.name, f]));
if (names.length) {
  const fresh = names.filter(n => deployed.get(n)?.status === "ACTIVE" && deployed.get(n)?.updateTime >= since);
  add(`Funções do alvo atual atualizadas depois de ${since} e ACTIVE`, fresh.length === names.length, `${fresh.length}/${names.length}`);
}
const bad = Object.entries(it.documentosAntigos?.competitions?.faltando || {}).length;
add("Documentos antigos de competições: nenhum campo obrigatório faltando", bad === 0);

for (const [name, ok, detail] of checks) console.log(`${ok ? "APROVADO" : "FALHOU  "}  ${name}${detail ? ` (${detail})` : ""}`);
const failed = checks.filter(c => !c[1]).length;
console.log(failed ? `\n${failed} verificação(ões) FALHOU(ARAM).` : `\nTodas as ${checks.length} verificações aprovadas.`);
process.exit(failed ? 1 : 0);
