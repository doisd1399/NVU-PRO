// Preenche `companyId` (= `empresaId`) em historico_viagens que so tem o alias legado. ESCRITA EM PRODUCAO, so com APLICAR=sim.
// Padrao: SIMULACAO (nao grava). Grava somente o campo companyId, com precondicao de updateTime (nada e sobrescrito se o documento mudou).
// Recusa aplicar acima de MAX candidatos. Log sem ids, nomes ou valores: so faixas e contagens tecnicas.
import { candidateOf, bucket, patchRequest } from "./backfill-company-id-lib.mjs";
const P = process.env.PROJECT || "vtc-frota-log", TOKEN = process.env.TOKEN, APLICAR = process.env.APLICAR === "sim";
const MAX = Number(process.env.MAX || 200), LIMIT = Number(process.env.LIMIT || 0), DELAY = Number(process.env.DELAY_MS || 400);
if (!TOKEN) { console.error("Falta TOKEN"); process.exit(1); }
const FS = `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents`;
const call = async (method, url, body) => { const r = await fetch(url, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); let json = null; try { json = await r.json(); } catch { /* sem corpo */ } return { ok: r.ok, status: r.status, json }; };

const candidates = []; let scanned = 0, cursor = null, truncated = false;
for (let page = 0; ; page++) {
  if (page >= 400) { truncated = true; break; }
  const r = await call("POST", `${FS}:runQuery`, { structuredQuery: { from: [{ collectionId: "historico_viagens" }], select: { fields: [{ fieldPath: "companyId" }, { fieldPath: "empresaId" }] },
    orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }], ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: false } } : {}), limit: 500 } });
  if (!r.ok) { console.error(`Falha na leitura: HTTP ${r.status}`); process.exit(1); }
  const docs = (r.json || []).filter(x => x.document).map(x => x.document);
  scanned += docs.length; for (const d of docs) { const c = candidateOf(d); if (c) candidates.push(c); }
  if (docs.length < 500) break; cursor = docs[docs.length - 1].name;
}
console.log(`Varredura ${truncated ? "TRUNCADA" : "completa"}; documentos que dependem so de empresaId: faixa ${bucket(candidates.length)}.`);
if (truncated) { console.error("Varredura truncada: nada sera gravado."); process.exit(1); }
const total = candidates.length;
if (LIMIT > 0 && candidates.length > LIMIT) candidates.length = LIMIT;
console.log(`Lote desta execucao: ${candidates.length} documento(s)${LIMIT > 0 ? ` (limite ${LIMIT})` : ""}.`);
if (!APLICAR) { console.log("SIMULACAO: nada foi gravado. Para gravar: APLICAR=sim."); process.exit(0); }
if (candidates.length > MAX) { console.error(`Recusado: lote acima do limite MAX=${MAX}. Aumente MAX conscientemente.`); process.exit(1); }
let ok = 0, conflito = 0, falha = 0;
for (const c of candidates) {
  const q = patchRequest(P, c); const r = await call("PATCH", q.url, q.body);
  if (r.ok) ok++; else if (r.status === 400 || r.status === 409 || r.status === 412) conflito++; else { falha++; console.error(`falha HTTP ${r.status}`); if (falha >= 5) break; }
  await new Promise(res => setTimeout(res, DELAY));
}
console.log(`Restam apos este lote (estimado): faixa ${bucket(Math.max(0, total - ok))}.`);
console.log(`Gravacao concluida: ${ok === candidates.length ? "todos aplicados" : `aplicados ${ok}/${candidates.length}`}; conflitos de versao ${conflito}; falhas ${falha}.`);
process.exit(falha ? 1 : 0);
