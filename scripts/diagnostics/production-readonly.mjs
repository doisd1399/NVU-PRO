// Diagnóstico SOMENTE LEITURA do Firebase de produção (Etapa 2A). Nada é gravado, publicado, migrado ou apagado.
//
// Todas as chamadas passam por `api()`, que só aceita GET e uma lista fechada de POSTs de leitura
// (getIamPolicy, runQuery, runAggregationQuery, batchGet). Qualquer outro método ou endereço é recusado antes de sair da máquina.
// Os dados de usuários e empresas não vão para o relatório: só contagens e categorias (sem ids, nomes, e-mails ou
// endereços de arquivo), mais a configuração do projeto, as regras publicadas e a lista de funções e índices.
//
// Uso (na máquina de quem tem acesso ao projeto; a conta precisa ao menos de leitura: Firebase Viewer ou Owner):
//   gcloud auth login
//   TOKEN="$(gcloud auth print-access-token)" node scripts/diagnostics/production-readonly.mjs
//   (gera diagnostico-producao.json na pasta atual; o teste scripts/test-production-diagnostic-guard.mjs prova o modo somente leitura)
import fs from "node:fs";

const TOKEN = process.env.TOKEN || "";
const P = process.env.PROJETO || "vtc-frota-log";
const BUCKET = process.env.BUCKET || `${P}.firebasestorage.app`;
const OUT = process.env.REPORT_PATH || "diagnostico-producao.json";
const QUOTA = process.env.QUOTA_PROJECT || P; // contas de usuário precisam de um projeto de cota para algumas APIs do Firebase
if (!TOKEN) throw new Error("Falta o token.");

const READ_ONLY_POST = [
  /^https:\/\/cloudresourcemanager\.googleapis\.com\/v1\/projects\/[a-z0-9-]+:getIamPolicy$/,
  /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[a-z0-9-]+\/databases\/\(default\)\/documents:runQuery$/,
  /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[a-z0-9-]+\/databases\/\(default\)\/documents:runAggregationQuery$/,
  /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[a-z0-9-]+\/databases\/\(default\)\/documents:batchGet$/,
];
const calls = { get: 0, post: 0 };
async function api(method, url, body) {
  if (method !== "GET" && !(method === "POST" && READ_ONLY_POST.some(rx => rx.test(url.split("?")[0])))) throw new Error(`Chamada recusada (não é leitura): ${method} ${url.split("?")[0]}`);
  calls[method.toLowerCase()]++;
  const res = await fetch(url, { method, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", "x-goog-user-project": QUOTA }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text.slice(0, 300) }; }
  return { ok: res.ok, status: res.status, json };
}
const errOf = r => r.ok ? null : `${r.status} ${String(r.json?.error?.status || "")} ${String(r.json?.error?.message || r.json?.raw || "").slice(0, 400)}`.trim();
const report = { geradoEm: new Date().toISOString(), projeto: P, bucket: BUCKET, itens: {} };
const section = async (name, fn) => { try { report.itens[name] = await fn(); } catch (e) { report.itens[name] = { erroDoScript: String(e?.message || e).slice(0, 400) }; } };

// ───── 1 e 2. Regras publicadas (fonte completa; as regras já são públicas no repositório) ─────
await section("regras", async () => {
  const rel = await api("GET", `https://firebaserules.googleapis.com/v1/projects/${P}/releases?pageSize=100`);
  if (!rel.ok) return { erro: errOf(rel) };
  const releases = (rel.json.releases || []).map(r => ({ name: r.name.replace(`projects/${P}/releases/`, ""), ruleset: r.rulesetName.split("/").pop(), createTime: r.createTime, updateTime: r.updateTime }));
  const fontes = {};
  for (const r of releases) {
    if (!/^(cloud\.firestore|firebase\.storage\/)/.test(r.name)) continue;
    const rs = await api("GET", `https://firebaserules.googleapis.com/v1/projects/${P}/rulesets/${r.ruleset}`);
    fontes[r.name] = rs.ok ? { createTime: rs.json.createTime, files: (rs.json.source?.files || []).map(f => ({ name: f.name, content: f.content })) } : { erro: errOf(rs) };
  }
  return { releases, fontes };
});

// ───── 3. Permissão entre serviços: o agente do Storage pode consultar o Firestore nas regras? ─────
await section("iam", async () => {
  const proj = await api("GET", `https://cloudresourcemanager.googleapis.com/v1/projects/${P}`);
  if (!proj.ok) return { erro: errOf(proj) };
  const num = proj.json.projectNumber, agent = `serviceAccount:service-${num}@gcp-sa-firebasestorage.iam.gserviceaccount.com`;
  const pol = await api("POST", `https://cloudresourcemanager.googleapis.com/v1/projects/${P}:getIamPolicy`, {});
  if (!pol.ok) return { erro: errOf(pol) };
  const roles = (pol.json.bindings || []).filter(b => (b.members || []).includes(agent)).map(b => b.role);
  return { agenteDoStorage: "service-<número do projeto>@gcp-sa-firebasestorage.iam.gserviceaccount.com", papeisDoAgente: roles,
    temFirestoreServiceAgent: roles.includes("roles/firebaserules.firestoreServiceAgent") };
});

// ───── 4. Configuração do Firebase usada pelo app (comparada no relatório local com src/lib/firebase.ts) ─────
await section("configuracao", async () => {
  const out = {};
  const apps = await api("GET", `https://firebase.googleapis.com/v1beta1/projects/${P}/webApps?pageSize=50`);
  out.webApps = apps.ok ? [] : { erro: errOf(apps) };
  if (apps.ok) for (const a of apps.json.apps || []) {
    const c = await api("GET", `https://firebase.googleapis.com/v1beta1/projects/${P}/webApps/${a.appId}/config`);
    out.webApps.push({ appId: a.appId, displayName: a.displayName || "", state: a.state, config: c.ok ? { projectId: c.json.projectId, storageBucket: c.json.storageBucket, authDomain: c.json.authDomain, apiKey: c.json.apiKey, messagingSenderId: c.json.messagingSenderId, appId: c.json.appId, measurementId: c.json.measurementId || "" } : { erro: errOf(c) } });
  }
  const android = await api("GET", `https://firebase.googleapis.com/v1beta1/projects/${P}/androidApps?pageSize=50`);
  out.androidApps = android.ok ? (android.json.apps || []).map(a => ({ appId: a.appId, packageName: a.packageName, state: a.state })) : { erro: errOf(android) };
  const buckets = await api("GET", `https://firebasestorage.googleapis.com/v1beta/projects/${P}/buckets`);
  out.bucketsDoFirebase = buckets.ok ? (buckets.json.buckets || []).map(b => b.name.split("/").pop()) : { erro: errOf(buckets) };
  const bucket = await api("GET", `https://storage.googleapis.com/storage/v1/b/${BUCKET}?fields=name,location,locationType,storageClass,cors,iamConfiguration,versioning,softDeletePolicy,timeCreated,updated`);
  out.bucket = bucket.ok ? bucket.json : { erro: errOf(bucket) };
  const db = await api("GET", `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)`);
  out.firestore = db.ok ? { locationId: db.json.locationId, type: db.json.type, concurrencyMode: db.json.concurrencyMode, pointInTimeRecoveryEnablement: db.json.pointInTimeRecoveryEnablement, versionRetentionPeriod: db.json.versionRetentionPeriod, earliestVersionTime: db.json.earliestVersionTime, deleteProtectionState: db.json.deleteProtectionState, appEngineIntegrationMode: db.json.appEngineIntegrationMode } : { erro: errOf(db) };
  const appCheck = await api("GET", `https://firebaseappcheck.googleapis.com/v1/projects/${P}/services?pageSize=50`);
  out.appCheck = appCheck.ok ? (appCheck.json.services || []).map(s => ({ service: s.name.split("/").pop(), enforcementMode: s.enforcementMode || "OFF" })) : { erro: errOf(appCheck) };
  return out;
});

// ───── 5. Funções publicadas (nome, região, runtime, data; comparadas com o repositório no relatório local) ─────
await section("funcoes", async () => {
  const v1 = await api("GET", `https://cloudfunctions.googleapis.com/v1/projects/${P}/locations/-/functions?pageSize=1000`);
  const v2 = await api("GET", `https://cloudfunctions.googleapis.com/v2/projects/${P}/locations/-/functions?pageSize=1000`);
  const short = f => ({ name: f.name.split("/").pop(), region: f.name.split("/")[3], runtime: f.runtime || f.buildConfig?.runtime || "", status: f.status || f.state || "", updateTime: f.updateTime || "",
    environment: f.environment || "GEN_1", trigger: f.httpsTrigger ? "https" : f.eventTrigger ? (f.eventTrigger.eventType || "event").split("/").slice(-2).join("/") : f.serviceConfig ? "v2" : "" });
  return { v1: v1.ok ? (v1.json.functions || []).map(short) : { erro: errOf(v1) }, v2: v2.ok ? (v2.json.functions || []).map(short) : { erro: errOf(v2) } };
});

// ───── 6. Índices publicados + validação real das consultas (valores que não existem: nenhum documento é lido) ─────
const FS = `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents`;
const NONE = "__nvu_diagnostico_inexistente__";
const f = (field, op, value) => ({ fieldFilter: { field: { fieldPath: field }, op, value } });
const sv = s => ({ stringValue: s }), iv = n => ({ integerValue: String(n) }), arr = xs => ({ arrayValue: { values: xs } });
const and = (...filters) => filters.length === 1 ? filters[0] : { compositeFilter: { op: "AND", filters } };
await section("indices", async () => {
  const listAll = async (url, key) => { let all = [], token = "", first = null; do { const r = await api("GET", `${url}${token ? `${url.includes("?") ? "&" : "?"}pageToken=${encodeURIComponent(token)}` : ""}`); if (!r.ok) return { ok: false, status: r.status, json: r.json }; all = all.concat(r.json[key] || []); token = r.json.nextPageToken || ""; first = first || r; } while (token); return { ok: true, status: 200, json: { [key]: all } }; };
  // A API de índices do Firestore só aceita pageSize 0 (padrão): sem o parâmetro, e seguindo o nextPageToken.
  const idx = await listAll(`https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/collectionGroups/-/indexes`, "indexes");
  const fields = await listAll(`https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/collectionGroups/-/fields?filter=indexConfig.usesAncestorConfig:false`, "fields");
  const composite = idx.ok ? (idx.json.indexes || []).map(i => ({ collectionGroup: i.name.split("/")[5], queryScope: i.queryScope, state: i.state, fields: (i.fields || []).map(x => [x.fieldPath, x.order || x.arrayConfig || x.vectorConfig && "VECTOR"]) })) : { erro: errOf(idx) };
  const overrides = fields.ok ? (fields.json.fields || []).map(x => ({ collectionGroup: x.name.split("/")[5], field: x.name.split("/").pop(), indexes: (x.indexConfig?.indexes || []).map(i => [i.queryScope, i.order || i.arrayConfig, i.state]) })) : { erro: errOf(fields) };
  const byId = [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }];
  const queries = {
    // Novas na etapa 1 (varredura paginada P0.5)
    "historico_viagens: driverId == X, orderBy __name__ (P0.5)": { from: "historico_viagens", where: f("driverId", "EQUAL", sv(NONE)), orderBy: byId },
    "historico_viagens: motoristaId == X, orderBy __name__ (P0.5)": { from: "historico_viagens", where: f("motoristaId", "EQUAL", sv(NONE)), orderBy: byId },
    "competition_trip_ledger: competitionId == X, orderBy __name__ (P0.5)": { from: "competition_trip_ledger", where: f("competitionId", "EQUAL", sv(NONE)), orderBy: byId },
    // Já existentes, usadas pelo agendador e pelo app
    "competitions: status == live, endsAtMs <= 0": { from: "competitions", where: and(f("status", "EQUAL", sv("live")), f("endsAtMs", "LESS_THAN_OR_EQUAL", iv(0))) },
    "competitions: status == preliminary, result.contestUntilMs <= 0": { from: "competitions", where: and(f("status", "EQUAL", sv("preliminary")), f("result.contestUntilMs", "LESS_THAN_OR_EQUAL", iv(0))) },
    "competitions: participantIds contém X, status == live": { from: "competitions", where: and(f("participantIds", "ARRAY_CONTAINS", sv(NONE)), f("status", "EQUAL", sv("live"))) },
    "competitions: participantIds contém X, status in [...]": { from: "competitions", where: and(f("participantIds", "ARRAY_CONTAINS", sv(NONE)), f("status", "IN", arr([sv("invited"), sv("confirmed"), sv("live")]))) },
    "competitions: kind == event, status in [...], orderBy startsAtMs desc": { from: "competitions", where: and(f("kind", "EQUAL", sv("event")), f("status", "IN", arr([sv("published"), sv("live")]))), orderBy: [{ field: { fieldPath: "startsAtMs" }, direction: "DESCENDING" }] },
    "competitions: createdBy == X, status in [invited, confirmed]": { from: "competitions", where: and(f("createdBy", "EQUAL", sv(NONE)), f("status", "IN", arr([sv("invited"), sv("confirmed")]))) },
    "competition_passes: ownerId == X, state == available": { from: "competition_passes", where: and(f("ownerId", "EQUAL", sv(NONE)), f("state", "EQUAL", sv("available"))) },
    "companyMembers: userId == X, status == active": { from: "companyMembers", where: and(f("userId", "EQUAL", sv(NONE)), f("status", "EQUAL", sv("active"))) },
    // Padrão já usado em produção (comparação): companyDeletion e conquistas
    "trabalhos: status == completed, orderBy __name__ (conquistas)": { from: "trabalhos", where: f("status", "EQUAL", sv(NONE)), orderBy: byId },
  };
  const resultado = {};
  for (const [label, q] of Object.entries(queries)) {
    const r = await api("POST", `${FS}:runQuery`, { structuredQuery: { from: [{ collectionId: q.from }], where: q.where, ...(q.orderBy ? { orderBy: q.orderBy } : {}), select: { fields: [{ fieldPath: "__name__" }] }, limit: 1 } });
    const rows = Array.isArray(r.json) ? r.json.filter(x => x.document).length : 0;
    const e = errOf(r) || (Array.isArray(r.json) && r.json.find(x => x.error) ? JSON.stringify(r.json.find(x => x.error).error).slice(0, 400) : null);
    resultado[label] = e ? { ok: false, erro: e } : { ok: true, documentosLidos: rows };
  }
  return { composite, overrides, consultas: resultado };
});

// ───── Varredura com máscara de campos (só para contar; nada sai do runner além de contagens) ─────
async function scan(collection, fields, each, maxPages = 60) {
  let cursor = null, pages = 0, total = 0;
  while (pages++ < maxPages) {
    const r = await api("POST", `${FS}:runQuery`, { structuredQuery: { from: [{ collectionId: collection }], select: { fields: fields.map(fieldPath => ({ fieldPath })) },
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }], ...(cursor ? { startAt: { values: [{ referenceValue: cursor }], before: false } } : {}), limit: 500 } });
    if (!r.ok) throw new Error(errOf(r));
    const docs = (r.json || []).filter(x => x.document).map(x => x.document);
    docs.forEach(d => each(d.name.split("/").pop(), d.fields || {}));
    total += docs.length;
    if (docs.length < 500) return { total, truncado: false };
    cursor = docs[docs.length - 1].name;
  }
  return { total, truncado: true };
}
const val = v => v == null ? undefined : "stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue
  : "nullValue" in v ? null : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : "arrayValue" in v ? (v.arrayValue.values || []).map(val) : "timestampValue" in v ? v.timestampValue : undefined;
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };

/** Categoria do endereço de uma imagem, sem guardar o endereço: tipo, host conhecido e pasta (com o id da empresa trocado por "própria"/"do grupo"/"outra"). */
function imageCategory(url, docId, groupId) {
  if (url === undefined || url === null) return { tipo: "ausente" };
  if (typeof url !== "string") return { tipo: `não-texto (${typeof url})` };
  const u = url.trim();
  if (!u) return { tipo: "vazio" };
  if (u.startsWith("data:")) return { tipo: "data-uri" };
  if (u.startsWith("gs://")) return { tipo: "gs://", pasta: folderOf(u.replace(/^gs:\/\/[^/]+\//, ""), docId, groupId) };
  if (!/^https?:\/\//i.test(u)) return { tipo: "caminho-sem-host", pasta: folderOf(u, docId, groupId) };
  let parsed; try { parsed = new URL(u); } catch { return { tipo: "url-inválida" }; }
  if (parsed.protocol === "http:") return { tipo: "http (sem TLS)", host: parsed.hostname };
  if (parsed.hostname === "firebasestorage.googleapis.com") {
    const m = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!m) return { tipo: "firebasestorage-formato-desconhecido" };
    const own = m[1] === BUCKET || m[1] === `${P}.appspot.com`;
    return { tipo: own ? `firebasestorage (${m[1] === BUCKET ? "bucket atual" : "bucket appspot antigo"})` : "firebasestorage (OUTRO projeto)", pasta: own ? folderOf(decodeURIComponent(m[2]), docId, groupId) : undefined, token: parsed.searchParams.has("token") };
  }
  if (parsed.hostname === "storage.googleapis.com") return { tipo: "storage.googleapis.com", pasta: parsed.pathname.startsWith(`/${BUCKET}/`) || parsed.pathname.startsWith(`/${P}.appspot.com/`) ? folderOf(decodeURIComponent(parsed.pathname.split("/").slice(2).join("/")), docId, groupId) : "outro bucket" };
  return { tipo: "https externo", host: parsed.hostname };
}
function folderOf(path, docId, groupId) {
  const parts = path.split("/");
  if (parts[0] === "empresas" && parts.length >= 3) {
    const owner = parts[1] === docId ? "própria" : groupId && parts[1] === groupId ? "do grupo" : groupId && parts[1].startsWith(`${groupId}-`) ? "do grupo" : "OUTRA empresa";
    return `empresas/{${owner}}/${parts[2]}/…`;
  }
  return `${parts[0]}/…`;
}
const pathOfUrl = u => { try { const p = new URL(u); const m = p.pathname.match(/^\/v0\/b\/[^/]+\/o\/(.+)$/); return m ? decodeURIComponent(m[1]) : null; } catch { return null; } };

// ───── 7. Logo das empresas (frotas e projeção pública) ─────
await section("logos", async () => {
  const frotas = { total: 0, logoUrl: {}, hosts: {}, logoStoragePath: {}, statusDaEmpresa: {} };
  const s1 = await scan("frotas", ["logoUrl", "logoStoragePath", "companyGroupId", "status"], (id, raw) => {
    const d = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, val(v)]));
    frotas.total++; inc(frotas.statusDaEmpresa, String(d.status ?? "ausente"));
    const cat = imageCategory(d.logoUrl, id, d.companyGroupId);
    inc(frotas.logoUrl, [cat.tipo, cat.pasta, cat.token === false ? "sem token" : ""].filter(Boolean).join(" · "));
    if (cat.host) inc(frotas.hosts, cat.host);
    const path = typeof d.logoStoragePath === "string" ? d.logoStoragePath.trim() : "";
    const urlPath = typeof d.logoUrl === "string" ? pathOfUrl(d.logoUrl) : null;
    inc(frotas.logoStoragePath, !path ? "ausente" : !urlPath ? "presente, logoUrl não é do Storage" : urlPath === path ? "igual ao arquivo do logoUrl" : "DIFERENTE do arquivo do logoUrl (antigo)");
  });
  const publicas = { total: 0, logoUrl: {} };
  const s2 = await scan("public_companies", ["logoUrl", "companyGroupId"], (id, raw) => {
    const d = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, val(v)]));
    publicas.total++; const cat = imageCategory(d.logoUrl, id, d.companyGroupId); inc(publicas.logoUrl, [cat.tipo, cat.pasta].filter(Boolean).join(" · "));
  });
  return { frotas: { ...frotas, truncado: s1.truncado }, public_companies: { ...publicas, truncado: s2.truncado } };
});

// ───── 7b. Arquivos enviados por pasta no Storage (só quantidade e datas; nenhum nome) ─────
await section("storage", async () => {
  const out = {};
  const now = Date.now(), DAY = 864e5;
  for (const [label, q] of Object.entries({ "empresas/*/company-logos/**": "matchGlob=empresas/*/company-logos/**", "company-logo-drafts/": "prefix=company-logo-drafts/", "profile-photos/": "prefix=profile-photos/", "profile-covers/": "prefix=profile-covers/", "arena-posters/": "prefix=arena-posters/" })) {
    let page = "", count = 0, last = "", d7 = 0, d30 = 0, pages = 0, erro = null;
    do {
      const r = await api("GET", `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o?${q}&maxResults=1000&fields=items(timeCreated),nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      if (!r.ok) { erro = errOf(r); break; }
      for (const it of r.json.items || []) { count++; if (it.timeCreated > last) last = it.timeCreated; const age = now - Date.parse(it.timeCreated); if (age <= 7 * DAY) d7++; if (age <= 30 * DAY) d30++; }
      page = r.json.nextPageToken || "";
    } while (page && ++pages < 20);
    out[label] = erro ? { erro } : { arquivos: count, ultimos7dias: d7, ultimos30dias: d30, envioMaisRecente: last || null, truncado: !!page };
  }
  return out;
});

// ───── 8. Documentos antigos da Arena (formato dos campos que a etapa 1 passou a tolerar) ─────
await section("documentosAntigos", async () => {
  const c = { total: 0, status: {}, kind: {}, faltando: {}, propostas: {}, resultados: {}, eventosComPremio: {} };
  const s = await scan("competitions", ["status", "kind", "terms", "proposal", "result", "event.mode", "event.prize.funded", "companyIds", "companyAuth", "version", "endsAtMs"], (id, raw) => {
    const d = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, val(v)]));
    c.total++; inc(c.status, String(d.status ?? "ausente")); inc(c.kind, String(d.kind ?? "ausente"));
    const t = d.terms || {};
    for (const [k, bad] of Object.entries({ terms: !d.terms, "terms.transport": !t.transport, "terms.transport.trailerRule": !t.transport?.trailerRule, "terms.vehicles": !t.vehicles, "terms.vehicles.models": t.vehicles && !Array.isArray(t.vehicles.models), "terms.mode": !t.mode, version: d.version == null, companyAuth: !d.companyAuth, companyIds: !Array.isArray(d.companyIds) })) if (bad) inc(c.faltando, k);
    if (d.proposal && typeof d.proposal === "object") { inc(c.propostas, "com proposta"); for (const k of ["aspects", "replace", "acceptances", "expiresAtMs", "terms", "id", "version"]) if (d.proposal[k] == null) inc(c.propostas, `sem ${k}`); }
    if (d.result && typeof d.result === "object") { inc(c.resultados, "com resultado"); for (const k of ["contests", "standing", "winnerIds", "contestUntilMs", "status"]) if (d.result[k] == null) inc(c.resultados, `sem ${k}`); }
    if (d.kind === "event" && d["event"]?.mode === "sponsored") inc(c.eventosComPremio, `patrocinado · financiado=${d.event?.prize?.funded === true} · ${d.status}`);
  });
  return { competitions: { ...c, truncado: s.truncado } };
});

// ───── 8b. Contagens agregadas (sem ler documentos) ─────
const count = async (collection, where) => {
  const r = await api("POST", `${FS}:runAggregationQuery`, { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: collection }], ...(where ? { where } : {}) }, aggregations: [{ alias: "n", count: {} }] } });
  if (!r.ok) return `erro: ${errOf(r)}`;
  const row = (r.json || []).find(x => x.result); return row ? Number(row.result.aggregateFields.n.integerValue) : null;
};
await section("contagens", async () => ({
  "pro_receipt_events (total)": await count("pro_receipt_events"),
  "pro_receipt_events com tripId": await count("pro_receipt_events", f("tripId", "GREATER_THAN", sv(""))),
  "pro_receipt_events com driverId": await count("pro_receipt_events", f("driverId", "GREATER_THAN", sv(""))),
  "historico_viagens (total)": await count("historico_viagens"),
  "historico_viagens com receiptEventKey": await count("historico_viagens", f("receiptEventKey", "GREATER_THAN", sv(""))),
  "historico_viagens com companyId": await count("historico_viagens", f("companyId", "GREATER_THAN", sv(""))),
  "competition_trip_ledger (total)": await count("competition_trip_ledger"),
  "competition_progress (total)": await count("competition_progress"),
  "competition_wallet_entries prêmio pending": await count("competition_wallet_entries", and(f("kind", "EQUAL", sv("prize")), f("state", "EQUAL", sv("pending")))),
  "competition_wallet_entries prêmio available": await count("competition_wallet_entries", and(f("kind", "EQUAL", sv("prize")), f("state", "EQUAL", sv("available")))),
  "competition_wallet_entries (total)": await count("competition_wallet_entries"),
  "competitions em andamento ou pendentes (invited/confirmed/live/preliminary/review)": await count("competitions", f("status", "IN", arr(["invited", "confirmed", "live", "preliminary", "review"].map(sv)))),
}));

// ───── 9. Recibos do Modo PRO × viagens (a regra da P0.1 exige: recibo do servidor com a MESMA viagem e o MESMO motorista) ─────
const batchGet = async (collection, ids, mask) => {
  const docs = ids.map(id => `projects/${P}/databases/(default)/documents/${collection}/${id}`);
  const r = await api("POST", `${FS}:batchGet`, { documents: docs, mask: { fieldPaths: mask } });
  if (!r.ok) throw new Error(errOf(r));
  const out = new Map();
  for (const row of r.json || []) { if (row.found) out.set(row.found.name.split("/").pop(), Object.fromEntries(Object.entries(row.found.fields || {}).map(([k, v]) => [k, val(v)]))); else if (row.missing) out.set(row.missing.split("/").pop(), null); }
  return out;
};
await section("historicoEmpresaAlias", async () => {
  const c = { total: 0, comAmbos: 0, soCompanyId: 0, soEmpresaId: 0, nenhum: 0, divergentes: 0 };
  const s = await scan("historico_viagens", ["companyId", "empresaId"], (id, raw) => {
    const a = val(raw.companyId), b = val(raw.empresaId), ha = typeof a === "string" && a !== "", hb = typeof b === "string" && b !== "";
    c.total++; if (ha && hb) { c.comAmbos++; if (a !== b) c.divergentes++; } else if (ha) c.soCompanyId++; else if (hb) c.soEmpresaId++; else c.nenhum++;
  }, 400);
  return { ...c, truncado: s.truncado };
});
await section("recibosPro", async () => {
  const events = [];
  const s = await scan("pro_receipt_events", ["tripId", "driverId"], (id, raw) => events.push({ key: id, tripId: val(raw.tripId), driverId: val(raw.driverId) }));
  const out = { eventos: events.length, truncado: s.truncado, semTripIdOuDriverId: 0, viagemInexistente: 0, viagemSemChaveDeRecibo: 0, chaveDeReciboDiferente: 0, motoristaDiferente: 0, conferem: 0 };
  const valid = events.filter(e => { const ok = typeof e.tripId === "string" && e.tripId && !e.tripId.includes("/") && typeof e.driverId === "string" && e.driverId; if (!ok) out.semTripIdOuDriverId++; return ok; });
  for (let i = 0; i < valid.length; i += 100) {
    const chunk = valid.slice(i, i + 100);
    const trips = await batchGet("historico_viagens", [...new Set(chunk.map(e => e.tripId))], ["driverId", "motoristaId", "userId", "receiptEventKey"]);
    for (const e of chunk) {
      const t = trips.get(e.tripId);
      if (!t) { out.viagemInexistente++; continue; }
      const driver = (typeof t.driverId === "string" && t.driverId) || (typeof t.motoristaId === "string" && t.motoristaId) || (typeof t.userId === "string" && t.userId) || "";
      if (typeof t.receiptEventKey !== "string" || !t.receiptEventKey) out.viagemSemChaveDeRecibo++;
      else if (t.receiptEventKey !== e.key) out.chaveDeReciboDiferente++;
      else if (driver !== e.driverId) out.motoristaDiferente++;
      else out.conferem++;
    }
  }
  return out;
});

// ───── 10. Acesso da gestão às empresas ativas (as regras do Storage e da Arena leem company_access/{empresa}/members/{dono}) ─────
await section("acessoEmpresas", async () => {
  const frotas = [];
  const s = await scan("frotas", ["status", "deleted", "isDeleted", "active", "isActive", "userId", "ownerId"], (id, raw) => frotas.push({ id, ...Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, val(v)])) }));
  const usable = frotas.filter(f => f.deleted !== true && f.isDeleted !== true && f.active !== false && f.isActive !== false && !["deleted", "archived", "disabled", "blocked"].includes(String(f.status ?? "active").toLowerCase()));
  const out = { frotasTotal: frotas.length, frotasUtilizaveis: usable.length, truncado: s.truncado, semDono: 0, donoComAcessoDeGestaoAtivo: 0, donoSemDocumentoDeAcesso: 0, donoComAcessoRevogadoOuSemPapel: 0 };
  const withOwner = usable.map(f => ({ id: f.id, owner: (typeof f.ownerId === "string" && f.ownerId) || (typeof f.userId === "string" && f.userId) || "" })).filter(f => { if (!f.owner) out.semDono++; return !!f.owner; });
  for (let i = 0; i < withOwner.length; i += 100) {
    const chunk = withOwner.slice(i, i + 100);
    const docs = chunk.map(f => `projects/${P}/databases/(default)/documents/company_access/${f.id}/members/${f.owner}`);
    const r = await api("POST", `${FS}:batchGet`, { documents: docs, mask: { fieldPaths: ["status", "revokedAt", "roles"] } });
    if (!r.ok) throw new Error(errOf(r));
    for (const row of r.json || []) {
      if (row.missing) { out.donoSemDocumentoDeAcesso++; continue; }
      const a = Object.fromEntries(Object.entries(row.found?.fields || {}).map(([k, v]) => [k, val(v)]));
      const ok = a.status === "active" && (a.revokedAt == null) && Array.isArray(a.roles) && a.roles.some(x => x === "admin" || x === "owner");
      if (ok) out.donoComAcessoDeGestaoAtivo++; else out.donoComAcessoRevogadoOuSemPapel++;
    }
  }
  return out;
});

report.chamadas = calls;
fs.writeFileSync(OUT, JSON.stringify(report, null, 1));
console.log(`Relatório gravado (${fs.statSync(OUT).size} bytes). Chamadas: ${calls.get} GET, ${calls.post} POST de leitura.`);
