import type React from "react";
import { useCallback, useRef, useState } from "react";
import { readDraft, type Draft } from "./missionDraft";

const PREFIX = "nvu.intelligence.v1.", PLACE = "nvu.intelligence.v2.";
/** O escopo da fila é [pessoa, empresa, papel, simulador]. O rascunho é da pessoa naquela empresa: papel e simulador não entram,
 *  porque o simulador só é conhecido um instante depois da abertura e o mesmo rascunho acabava guardado em dois lugares. */
function ownerOf(scopeKey: string): string {
  try { const [uid, company] = JSON.parse(scopeKey); return uid && company ? JSON.stringify([uid, company]) : ""; } catch { return ""; }
}
const older = (scopeKey: string, owner: string) => Object.keys(localStorage).filter((key) => key.startsWith(PREFIX) && (key === PREFIX + scopeKey || (!!owner && ownerOf(key.slice(PREFIX.length)) === owner)));

export function loadDraft(scopeKey: string): Draft | null {
  try {
    const owner = ownerOf(scopeKey), place = PLACE + (owner || scopeKey), copies = older(scopeKey, owner);
    const own = localStorage.getItem(place);
    if (own !== null) return readDraft(own);
    // Versões antigas podiam deixar mais de uma cópia: fica a do escopo atual (ou a mais adiantada) e as outras saem.
    const drafts = copies.map((key) => ({ now: key === PREFIX + scopeKey, draft: readDraft(localStorage.getItem(key)) })).filter((row) => row.draft)
      .sort((a, b) => Number(b.now) - Number(a.now) || b.draft!.step - a.draft!.step);
    const draft = drafts[0]?.draft || null;
    storeDraft(scopeKey, draft);
    return draft;
  } catch { return null; }
}
/** Grava ou apaga o rascunho; apagar tira todas as cópias, inclusive as de versões antigas. */
export function storeDraft(scopeKey: string, draft: Draft | null) {
  try {
    const owner = ownerOf(scopeKey), place = PLACE + (owner || scopeKey);
    older(scopeKey, owner).forEach((key) => localStorage.removeItem(key));
    // O vazio fica gravado: é ele que diz que o rascunho foi descartado.
    localStorage.setItem(place, draft ? JSON.stringify(draft) : "null");
  } catch { /* sem armazenamento: o rascunho continua só na memória */ }
}
/** O rascunho só é gravado quando a pessoa muda algo: reabrir a página nunca regrava um rascunho já descartado. */
export function useMissionDraft(scopeKey: string) {
  const [draft, put] = useState<Draft | null>(() => loadDraft(scopeKey));
  const latest = useRef(draft), scope = useRef(scopeKey);
  scope.current = scopeKey;
  const setDraft = useCallback((next: React.SetStateAction<Draft | null>) => {
    const value = typeof next === "function" ? next(latest.current) : next;
    latest.current = value; put(value); storeDraft(scope.current, value);
  }, []);
  /** Outra tela pode ter ativado ou descartado: lê de novo o que está guardado. */
  const reread = useCallback(() => { const value = loadDraft(scope.current); if (JSON.stringify(value) !== JSON.stringify(latest.current)) { latest.current = value; put(value); } return value; }, []);
  return { draft, setDraft, reread };
}
