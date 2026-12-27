import { DesktopFacts } from "../../components/desktop/DesktopExtras";
import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Building2, Gamepad2 } from "lucide-react";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { ProfileCoverHero } from "../../components/common/ProfileCoverHero";
import { DriverProfileToolbar } from "../../components/driver/DriverProfileToolbar";
import type { DriverProfileView } from "../../components/driver/DriverProfileSummary";
import { DriverPerformanceCard } from "../../components/DriverPerformanceCard";
import { usePublicCompany, usePublicUser } from "../../hooks/usePublicProfile";
import { useProfileMessage } from "../../hooks/useProfileMessage";
import { useRankingParticipantVehicle } from "../../hooks/useRankingParticipantVehicle";
import { useVehiclePhoto } from "../../hooks/useVehiclePhoto";
import { handleSafeRouteBack } from "../../lib/safeBackNavigation";
import { resolveCompanySimulatorFilterValue, resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { resolveVehiclePhotoOperationSimulatorId } from "../../lib/vehiclePhotoIdentity";
import { resolveDriverPhoto } from "../../lib/resolveDriverPhoto";
import { formatDriverName } from "../../lib/utils";
import type { RankingAggregatePeriodType } from "../../lib/rankingAggregates";
import type { ProfileViewState } from "./profileViewShared";
import { ProfileStatus } from "./ProfileStatus";
import "../../components/driver/DriverWorkspace.css";
import "../admin/DriverProfileReference.css";
import { GestaoThemeMarker, useGestaoPortrait, gxRoot } from "../../components/common/GestaoThemeMarker";
import "../../styles/GestaoPortrait.css";

const NO_TRIPS: any[] = [];
const noop = () => undefined;

/**
 * Perfil de um motorista de OUTRA empresa (ou de quem o usuário não gerencia): a mesma página do perfil do motorista (capa,
 * foto, Resumo e Estatísticas, veículo atual, empresa), em modo leitura. Identidade, veículo e números vêm de dados que
 * qualquer usuário pode ler (perfil público, ranking e projeção do veículo atual); contatos privados nunca aparecem.
 */
export default function ForeignDriverProfile({ driverId }: { driverId: string }) {
  const navigate = useNavigate(), location = useLocation();
  const gestaoPortrait = useGestaoPortrait();
  const state = (location.state || {}) as ProfileViewState;
  const { currentUser, activeRole } = useSessionStore();
  const { allCompanies, companies, activeCompanyId } = useCompanyStore();
  const { users, simulators } = useOperationalStore("directory");
  const [view, setView] = useState<DriverProfileView>("summary");
  const [periodType, setPeriodType] = useState<RankingAggregatePeriodType>("mes");
  const [infoOpen, setInfoOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => { setView("summary"); setInfoOpen(false); }, [driverId]);

  const knownUser = useMemo(() => (users as any[]).find(user => user.id === driverId) || null, [users, driverId]);
  const profile = usePublicUser(driverId, knownUser as Record<string, unknown> | null);
  const driver = profile.data as Record<string, any> | null;
  const driverCompanyId = String(driver?.companyId || "");
  const knownCompany = useMemo(() => companies.find(item => item.id === driverCompanyId) || allCompanies.find(item => item.id === driverCompanyId) || null, [companies, allCompanies, driverCompanyId]);
  const companyProfile = usePublicCompany(driverCompanyId || undefined, knownCompany as Record<string, unknown> | null);
  const company = (companyProfile.data || knownCompany) as Record<string, any> | null;

  const role = activeRole === "admin" ? "admin" : "driver";
  const viewer = { role, companyId: String(activeCompanyId || ""), userId: String(currentUser?.id || "") } as const;
  const simulatorLabel = company ? resolveSimulatorDisplayLabel(company as any, simulators as any[], allCompanies as any[]) || company.simulatorName || "Simulador" : "Simulador";
  const simulatorId = company ? resolveCompanySimulatorFilterValue(company as any, simulators as Record<string, unknown>[], allCompanies as Record<string, unknown>[]) : "";

  // Veículo atual: projeção compacta do servidor + foto do ranking (como no card do ranking).
  const participantVehicle = useRankingParticipantVehicle(driverId, driverCompanyId, null, null, { viewerId: viewer.userId, simulatorId, companies: allCompanies as any[], simulators: simulators as any[] });
  const currentJob = participantVehicle.authoritative && participantVehicle.status === "unavailable" ? null : participantVehicle.operation;
  const vehicle = participantVehicle.vehicle;
  const operationCompany = (allCompanies as any[]).find(item => String(item.id || "") === String(currentJob?.companyId || driverCompanyId)) || company;
  const photoSimulatorId = resolveVehiclePhotoOperationSimulatorId(currentJob as any, operationCompany as any, simulatorId, simulators as any[], allCompanies as any[], vehicle ? [vehicle] : []);
  const vehicleId = String(currentJob?.vehicleId || currentJob?.veiculoId || vehicle?.id || "").trim();
  const photoIdentity = currentJob && photoSimulatorId && vehicleId ? { userId: driverId, simulatorId: photoSimulatorId, vehicleId, vehicleName: String(vehicle?.name || "Veículo atual") } : null;
  const vehiclePhoto = useVehiclePhoto(photoIdentity, String(currentJob?.companyId || driverCompanyId), false);

  const name = formatDriverName(String(driver?.name || "Motorista"));
  const target = useMemo(() => ({ kind: "driver" as const, id: driverId, name, photoURL: driver ? resolveDriverPhoto(driver as any) : "", subtitle: "Motorista" }), [driverId, name, driver]);
  const message = useProfileMessage(viewer, { url: location.pathname + location.search, state: location.state });
  const goBack = () => handleSafeRouteBack(navigate as any, state.returnUrl || (role === "admin" ? "/admin/fleet" : "/driver/profile"), state.returnUrl ? (state.returnState as Record<string, unknown> | undefined) : undefined);
  if (!driver) return <ProfileStatus key={retry} kind="driver" status={profile.status === "ready" ? "loading" : profile.status === "idle" ? "missing" : profile.status} onBack={goBack} onRetry={() => setRetry(value => value + 1)} />;

  const canMessage = message.canMessage(target);
  const companyView = company ? { id: String(company.id || driverCompanyId), name: String(company.companyName || company.name || "Empresa"), logo: String(company.logoUrl || company.logoURL || company.companyLogoURL || company.logo || "") } : null;
  return <div className="nvu-company-profile-page nvu-driver-workspace nvu-workspace-theme nvu-driver-reference" data-profile-page="profile" data-profile-view="driver" data-driver-id={driverId} data-gx-root={gxRoot(gestaoPortrait)}>
    {gestaoPortrait && <GestaoThemeMarker />}
    <div className="nvu-profile-stack nvu-profile-cover-stack">
      <div className="nvu-driver-reference-hero">
        <ProfileCoverHero key={driverId} scope="driver" profileId={driverId} profile={driver} name={name} description="Motorista Parceiro" avatar={resolveDriverPhoto(driver as any)}
          viewerId={viewer.userId} simulator={simulatorLabel} simulatorOpen={false} onSimulator={noop} canEdit={false} readOnlySimulator publicSource />
      </div>
      <DesktopFacts title="Dados do motorista" items={[["Empresa", companyView?.name], ["Simulador", simulatorLabel], ["Veículo atual", currentJob ? String(vehicle?.name || currentJob?.vehicleName || "") : ""]]} />
      <div className="nvu-driver-surface" data-page="profile">
        <DriverProfileToolbar view={view} onViewChange={setView} infoOpen={infoOpen} onInfo={() => setInfoOpen(value => !value)} onEdit={noop} canEdit={false}
          onMessage={canMessage ? () => message.openChat(target) : undefined} messageLabel={`Enviar mensagem para ${name}`} />
        {infoOpen && <div className="nvu-driver-reference-info" data-testid="profile-info">
          {companyView && <div><Building2 size={16} aria-hidden="true" /><span><small>Empresa</small>{companyView.name}</span></div>}
          <div><Gamepad2 size={16} aria-hidden="true" /><span><small>Simulador</small>{simulatorLabel}</span></div>
        </div>}
        <DriverPerformanceCard
          rankingScope="global" hideScopeSelector
          profilePresentation={{
            view, periodType, onPeriodChange: setPeriodType, onScopeChange: noop, viewerId: viewer.userId, viewingOther: true, limited: true, rankingFigures: true,
            company: companyView, companyLoading: Boolean(driverCompanyId) && !companyView,
            vehicle: currentJob ? { id: vehicleId, name: String(vehicle?.name || currentJob?.vehicleName || "Veículo atual"), photo: vehiclePhoto.src, onPhotoLoad: vehiclePhoto.onImageLoad, onPhotoError: vehiclePhoto.onImageError } : null,
          }}
          historicoTrips={NO_TRIPS} driverId={driverId} activeCompanyId={driverCompanyId || null} allCompanyMembers={NO_TRIPS} users={[driver]} currentUser={driver}
          driverTripsLoading={false} simulatorId={simulatorId} allCompanies={allCompanies} simulators={simulators as Record<string, unknown>[]} />
      </div>
    </div>
  </div>;
}
