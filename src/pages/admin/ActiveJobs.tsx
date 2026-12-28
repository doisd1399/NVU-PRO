import { handleSafeRouteBack } from "../../lib/safeBackNavigation";
import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { BackLink, PageHeader } from "../../components/partnerships/shared";
import OperationsTab from "./fleet/OperationsTab";
import "../../components/partnerships/Partnerships.css";
import { GestaoThemeMarker, gxRoot, useGestaoPortrait } from "../../components/common/GestaoThemeMarker";
import "../../styles/GestaoPortrait.css";
import { useScrollTopOnViewChange } from "../../hooks/useScrollTopOnViewChange";

/** Trabalhos ativos (Central de gestão): página própria com as operações em andamento da empresa, com o card de cada uma. */
export default function ActiveJobs() {
  // Marca da gestão em pé na própria raiz (o CSS lê [data-gx-root] em vez de :has(> [data-gx])).
  const gxPortrait = useGestaoPortrait();
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators } = useOperationalStore("simulators");
  const navigate = useNavigate();
  const location = useLocation();
  // Aberto pelo assistente de voz: só os trabalhos do aviso, com saída clara para a lista completa.
  const [filterIds, setFilterIds] = useState<string[] | null>(() => { const ids = (location.state as { filterIds?: unknown } | null)?.filterIds; return Array.isArray(ids) && ids.length ? ids.map(String) : null; });
  const me = activeCompanyId || "", ownCompany = companies.find(item => item.id === me) || allCompanies.find(item => item.id === me);
  const [resultsId, setResultsId] = useState<string | null>(null);
  // 1.0.713: a página fica retida (e pré-renderizada) entre as visitas. Cada navegação nova até ela começa como uma
  // abertura: a lista completa, ou só os trabalhos do aviso quando o assistente de voz os enviou no estado da rota.
  const openedKey = useRef(location.key);
  useEffect(() => {
    if (openedKey.current === location.key) return;
    openedKey.current = location.key;
    const ids = (location.state as { filterIds?: unknown } | null)?.filterIds;
    setFilterIds(Array.isArray(ids) && ids.length ? ids.map(String) : null);
    setResultsId(null);
  }, [location.key]);
  useScrollTopOnViewChange(resultsId);
  return <div className="nvu-central-page nvu-b2p" data-gx-page={resultsId ? "results" : "jobs"} data-gx-root={gxRoot(gxPortrait)}><GestaoThemeMarker /><div className="nvu-central-stack">
    <PageHeader title={resultsId ? "Resultados" : "Trabalhos ativos"} description={resultsId ? "Ganhos e ritmo da operação." : "Operações em andamento."} companyName={String(ownCompany?.companyName || ownCompany?.fleetName || "")}
      simulator={ownCompany ? resolveSimulatorDisplayLabel(ownCompany, simulators as any[], allCompanies) : ""} />
    <BackLink key={resultsId ? "results" : "jobs"} route={!resultsId} label={resultsId ? "Trabalhos ativos" : "Central"} onClick={() => resultsId ? setResultsId(null) : handleSafeRouteBack(navigate as any, "/admin/fleet", { activeTab: "operations" })} />
    {filterIds && !resultsId ? <p className="b2p-note-box" role="status">Mostrando {filterIds.length} {filterIds.length === 1 ? "trabalho" : "trabalhos"} do aviso. <button type="button" className="b2p-link" onClick={() => setFilterIds(null)}>Mostrar todos</button></p> : null}
    {me ? <OperationsTab view="jobs" resultsId={resultsId} onResultsChange={setResultsId} filterIds={filterIds} /> : <p className="b2p-empty">Selecione uma empresa.</p>}
  </div></div>;
}
