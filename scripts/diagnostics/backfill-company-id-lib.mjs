// Regra pura do preenchimento: so completa `companyId` a partir de `empresaId` em historico_viagens. Nunca altera outro campo.
export const text = v => (typeof v === "string" ? v.trim() : "");
/** @returns {{ id: string, companyId: string, updateTime: string } | null} */
export function candidateOf(doc) {
  const f = doc.fields || {};
  const companyId = text(f.companyId?.stringValue), empresaId = text(f.empresaId?.stringValue);
  if (companyId || !empresaId) return null;
  return { id: doc.name.split("/").pop(), companyId: empresaId, updateTime: doc.updateTime };
}
export const bucket = n => n === 0 ? "0" : n <= 10 ? "1-10" : n <= 50 ? "11-50" : n <= 200 ? "51-200" : n <= 1000 ? "201-1000" : "mais de 1000";
export function patchRequest(project, candidate) {
  return {
    url: `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/historico_viagens/${encodeURIComponent(candidate.id)}` +
      `?updateMask.fieldPaths=companyId&currentDocument.updateTime=${encodeURIComponent(candidate.updateTime)}`,
    body: { fields: { companyId: { stringValue: candidate.companyId } } },
  };
}
