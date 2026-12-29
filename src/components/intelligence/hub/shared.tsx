import React, { useEffect, useMemo, useRef, useState } from "react";
import { useOperationalStore } from "../../../context/AppContext";
import { assistantRuntime } from "../../../lib/assistant/runtime";
import { DAY, type Person } from "../../../lib/intelligenceBoard";
import type { Row } from "../../../lib/assistant/appFacts";
import type { OverviewModel } from "../../AssistantOverview";
import type { StarState } from "../scene/engine";

/** O relógio da página: "há quanto tempo" anda sozinho, sem consulta nova. */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(id); }, []);
  return now;
}
export function useCompanyJobs(companyId: string): Row[] {
  const { jobs } = useOperationalStore();
  return useMemo(() => (jobs as unknown as Row[]).filter((job) => String(job.companyId || job.empresaId || "") === companyId), [jobs, companyId]);
}
/** Cobrado há menos de um dia: não aparece de novo como decisão. */
export const askedRecently = (p: Person, now: number) => { const at = p.job ? assistantRuntime.nudgedAt(String(p.job.id)) : null; return at != null && now - at < DAY; };

/** Estado da estrela. Falar vem primeiro; "Concluído" aparece por um instante depois de cada gravação que deu certo. */
export function useStar({ loading, saving, failed, warn, speaking }: { loading: boolean; saving: boolean; failed: boolean; warn: boolean; speaking: boolean }): StarState {
  const [done, setDone] = useState(false), was = useRef(false);
  useEffect(() => {
    if (saving) { was.current = true; setDone(false); return; }
    if (!was.current) return; was.current = false; if (failed) return;
    setDone(true); const id = window.setTimeout(() => setDone(false), 2600); return () => window.clearTimeout(id);
  }, [saving, failed]);
  return speaking ? "talk" : saving ? "run" : loading ? "think" : done ? "done" : warn ? "warn" : "ok";
}
/** O que está sendo dito, para a legenda da onda sonora. */
export const spokenText = (model: OverviewModel) => { return model.ov.headline || "Resumo de agora"; };
export const listenNote = (model: OverviewModel) => model.listenNote || (model.failed ? "Não consegui tocar o áudio. Tente de novo." : "");
/** Enquanto a empresa é conferida. */
export const LoadingCard = () => <section className="nk-card iw-head ni-loading" role="status"><h2 className="nk-h">Preparando o ambiente…</h2><p className="iw-lead-text">Só um instante.</p><i /><i /></section>;
