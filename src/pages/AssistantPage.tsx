import React, { useEffect } from "react";
import { warmCallableOnIntent } from "../lib/warmCallables";
import { Intelligence } from "../components/intelligence/Intelligence";
import { isTrailerlessSimulator } from "../lib/resolveSimulator";
import { useOperationalStore, useSessionStore } from "../context/AppContext";
import { useCompanyStore } from "../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../lib/simulatorOptions";
import { AssistantPageView } from "../components/AssistantPageView";

/** Página do assistente (Empresário e Motorista), no mesmo padrão visual da Central de gestão. */
export default function AssistantPage() {
  useEffect(() => {
    warmCallableOnIntent("getRankingStanding");
    warmCallableOnIntent("sendChatMessage");
  }, []);
  const { activeCompanyId, companies, allCompanies } = useCompanyStore();
  const { simulators } = useOperationalStore("simulators");
  const company =
    companies.find((item) => item.id === activeCompanyId) ||
    allCompanies.find((item) => item.id === activeCompanyId);
  const { activeRole, currentUser } = useSessionStore();
  const [voice, setVoice] = React.useState(false);
  const management = activeRole === "admin" && !!activeCompanyId;
  if (management && !voice)
    return (
      <Intelligence
        key={JSON.stringify([activeCompanyId, currentUser?.id])}
        companyName={company?.companyName || company?.fleetName || "Empresa"}
        bus={isTrailerlessSimulator(company, simulators as unknown[])}
        onVoice={() => setVoice(true)}
      />
    );
  return (
    <>
      {management && (
        <button className="nvu-ni" onClick={() => setVoice(false)}>
          ← NVU Intelligence
        </button>
      )}
      <AssistantPageView
        companyName={String(company?.companyName || company?.fleetName || "")}
        simulator={
          company
            ? resolveSimulatorDisplayLabel(
                company,
                simulators as any[],
                allCompanies,
              )
            : ""
        }
      />
    </>
  );
}
