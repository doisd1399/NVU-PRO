import React, { useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Building2, Gamepad2, UserRound } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { ProfileCoverHero } from "../../components/common/ProfileCoverHero";
import { DriverProfileToolbar } from "../../components/driver/DriverProfileToolbar";
import type { DriverProfileView } from "../../components/driver/DriverProfileSummary";
import { CompanyPerformanceCard } from "../../components/CompanyPerformanceCard";
import { usePublicCompany } from "../../hooks/usePublicProfile";
import { useProfileMessage } from "../../hooks/useProfileMessage";
import { handleSafeRouteBack } from "../../lib/safeBackNavigation";
import { resolveCompanySimulatorFilterValue, resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import type { RankingAggregatePeriodType } from "../../lib/rankingAggregates";
import { normalizeCompanyDescription } from "../../lib/companyProfileDescription";
import { canManageCompanyProfile, type ProfileViewState } from "./profileViewShared";
import { ProfileStatus } from "./ProfileStatus";
import "../../components/driver/DriverWorkspace.css";
import "../admin/DriverProfileReference.css";
import { GestaoThemeMarker, useGestaoPortrait, gxRoot } from "../../components/common/GestaoThemeMarker";
import "../../styles/GestaoPortrait.css";
import { DesktopFacts } from "../../components/desktop/DesktopExtras";

const NO_TRIPS: any[] = [];
const noop = () => undefined;

/**
 * Perfil de OUTRA empresa: exatamente a página do perfil da empresa (capa, logo, Resumo/Estatísticas, Resumo do período com
 * capa, Histórico de classificação), em modo leitura. Tudo vem de dados que qualquer usuário pode ler: o perfil público da
 * empresa e o ranking (os números do período). Aberto de qualquer lugar (ranking, chat, diretório) por /admin|driver/empresa/:id.
 */
export default function CompanyProfilePage() {
  const { id: companyId = "" } = useParams<{ id: string }>();
  const navigate = useNavigate(), location = useLocation();
  const gestaoPortrait = useGestaoPortrait();
  const state = (location.state || {}) as ProfileViewState;
  const { currentUser, activeRole, seniorCompanyId } = useSessionStore();
  const { allCompanies, companies, activeCompanyId, memberships } = useCompanyStore();
  const { simulators } = useOperationalStore("simulators");
  const [view, setView] = useState<DriverProfileView>("summary");
  const [periodType, setPeriodType] = useState<RankingAggregatePeriodType>("mes");
  const [infoOpen, setInfoOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => { setView("summary"); setInfoOpen(false); }, [companyId]);
  const known = useMemo(() => companies.find(item => item.id === companyId) || allCompanies.find(item => item.id === companyId) || null, [companies, allCompanies, companyId]);
  const profile = usePublicCompany(companyId, known as Record<string, unknown> | null);
  const role = activeRole === "admin" ? "admin" : "driver";
  const viewer = { role, companyId: String(activeCompanyId || ""), userId: String(currentUser?.id || "") } as const;
  const company = profile.data as Record<string, any> | null;
  const name = String(company?.companyName || company?.name || company?.fleetName || "Empresa");
  const logo = String(company?.logoUrl || company?.logoURL || company?.companyLogoURL || company?.logo || "");
  const simulatorLabel = company ? resolveSimulatorDisplayLabel(company as any, simulators as any[], allCompanies as any[]) || company.simulatorName || "Simulador" : "";
  const simulatorId = company ? resolveCompanySimulatorFilterValue(company as any, simulators as Record<string, unknown>[], allCompanies as Record<string, unknown>[]) : "";
  const target = useMemo(() => ({ kind: "company" as const, id: companyId, name, photoURL: logo, subtitle: simulatorLabel }), [companyId, name, logo, simulatorLabel]);
  const message = useProfileMessage(viewer, { url: location.pathname + location.search, state: location.state });
  const goBack = () => handleSafeRouteBack(navigate as any, state.returnUrl || (role === "admin" ? "/admin/fleet" : "/driver/profile"), state.returnUrl ? (state.returnState as Record<string, unknown> | undefined) : undefined);

  // A própria empresa, para quem a administra: a página real (editável), não uma cópia.
  if (role === "admin" && companyId && companyId === activeCompanyId && canManageCompanyProfile(viewer.userId, known as any, memberships as any, seniorCompanyId))
    return <Navigate replace to="/admin/fleet" state={{ activeTab: "company" }} />;
  if (!company) return <ProfileStatus key={retry} kind="company" status={profile.status === "ready" ? "loading" : profile.status === "idle" ? "missing" : profile.status} onBack={goBack} onRetry={() => setRetry(value => value + 1)} />;

  const description = normalizeCompanyDescription(company.profileDescription);
  const canMessage = message.canMessage(target);
  return <div className="nvu-company-profile-page nvu-driver-workspace nvu-workspace-theme" data-profile-view="company" data-company-id={companyId} data-gx-root={gxRoot(gestaoPortrait)}>
    {gestaoPortrait && <GestaoThemeMarker />}
    <div className="nvu-profile-stack nvu-profile-cover-stack">
      <div className="nvu-workspace-cover">
        <ProfileCoverHero key={companyId} scope="company" profileId={companyId} profile={company} name={name} description="Perfil da empresa" avatar={logo}
          viewerId={viewer.userId} simulator={simulatorLabel} simulatorOpen={false} onSimulator={noop} canEdit={false} readOnlySimulator publicSource />
      </div>
      <DesktopFacts title="Dados da empresa" items={[["Empresa", name], ["Simulador", simulatorLabel], ["Sobre", description]]} />
      <div className="nvu-driver-surface" data-page="profile">
        <DriverProfileToolbar company view={view} onViewChange={setView} infoOpen={infoOpen} onInfo={() => setInfoOpen(value => !value)} onEdit={noop} canEdit={false}
          onMessage={canMessage ? () => message.openChat(target) : undefined} messageLabel={`Enviar mensagem para ${name}`} />
        {infoOpen && <div className="nvu-driver-reference-info" data-testid="profile-info">
          <div><Building2 size={16} aria-hidden="true" /><span><small>Empresa</small>{name}</span></div>
          <div><Gamepad2 size={16} aria-hidden="true" /><span><small>Simulador</small>{simulatorLabel}</span></div>
          {description && <div><UserRound size={16} aria-hidden="true" /><span style={{ whiteSpace: "normal" }}><small>Sobre</small>{description}</span></div>}
        </div>}
        <div className="nvu-company-profile-view space-y-4">
          <CompanyPerformanceCard
            historicoTrips={NO_TRIPS} companyId={companyId} allCompanies={allCompanies} companiesLoading={false} companyTripsLoading={false}
            simulatorId={simulatorId} simulators={simulators as Record<string, unknown>[]}
            profilePresentation={{ kind: "company", view, periodType, onPeriodChange: setPeriodType, onScopeChange: noop, viewerId: viewer.userId, company: company as any, canEdit: false, limited: true, rankingFigures: true }} />
        </div>
      </div>
    </div>
  </div>;
}
