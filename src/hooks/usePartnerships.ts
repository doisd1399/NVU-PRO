import { useMemo } from "react";
import { createSharedListener } from "../lib/sharedListener";
import { partnershipService } from "../services/partnershipService";
import type { Partnership } from "../lib/partnerships";

export type PartnershipsState = { rows: Partnership[]; ready: boolean; error: boolean };
const EMPTY: Partnership[] = [];

/** Escuta das parcerias da empresa, compartilhada pela Central (indicador do botão) e pela página Parcerias. */
const companyPartnerships = createSharedListener<Partnership[]>(EMPTY, (companyId, emit) => partnershipService.subscribeCompany(companyId,
  rows => emit({ value: rows, ready: true, error: false }),
  () => emit({ ready: true, error: true })));

/** Parcerias da empresa ativa (tempo real). Sem empresa, devolve lista vazia e pronta. */
export function usePartnerships(companyId: string | null | undefined): PartnershipsState {
  const snap = companyPartnerships.use(companyId);
  const id = companyId || "";
  // Parcerias canceladas/recusadas que a própria empresa excluiu da lista não aparecem mais.
  const rows = useMemo(() => snap.value.filter(row => !row.hiddenFor.includes(id)), [snap.value, id]);
  return useMemo(() => ({ rows, ready: snap.ready, error: snap.error }), [rows, snap.ready, snap.error]);
}
