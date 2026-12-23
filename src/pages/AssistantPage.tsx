import React, { useEffect } from "react";
import { warmCallableOnIntent } from "../lib/warmCallables";
import { useOperationalStore } from "../context/AppContext";
import { useCompanyStore } from "../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../lib/simulatorOptions";
import { AssistantPageView } from "../components/AssistantPageView";

/** Página do assistente (Empresário e Motorista), no mesmo padrão visual da Central de gestão. */
export default function AssistantPage() {
  useEffect(() => { warmCallableOnIntent("getRankingStanding"); warmCallableOnIntent("sendChatMessage"); }, []);
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators } = useOperationalStore("simulators");
  const company = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  return <AssistantPageView companyName={String(company?.companyName || company?.fleetName || "")} simulator={company ? resolveSimulatorDisplayLabel(company, simulators as any[], allCompanies) : ""} />;
}
