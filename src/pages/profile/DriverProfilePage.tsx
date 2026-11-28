import React, { useMemo } from "react";
import { useLocation, useParams } from "react-router-dom";
import { useSessionStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { usePublicUser } from "../../hooks/usePublicProfile";
import DriverProfileReference from "../admin/DriverProfileReference";
import ForeignDriverProfile from "./ForeignDriverProfile";
import { canManageCompanyProfile, type ProfileViewState } from "./profileViewShared";

/**
 * Uma única rota de perfil de motorista (/admin|driver/motorista/:id e /admin/driver/:id/perfil). Quem administra a empresa do
 * motorista vê a página completa (viagens, contatos, ranking interno); todos os demais, a MESMA página em modo leitura com os
 * dados públicos. A empresa do motorista vem do perfil público, nunca só do contexto de quem abriu.
 */
export default function DriverProfilePage() {
  const { id: driverId = "" } = useParams<{ id: string }>();
  const location = useLocation();
  const state = (location.state || {}) as ProfileViewState;
  const { currentUser, seniorCompanyId } = useSessionStore();
  const { companies, allCompanies, memberships, allCompanyMembers } = useCompanyStore();
  const profile = usePublicUser(driverId);
  const currentCompanyId = String(profile.data?.companyId || "");
  const managedCompanyId = useMemo(() => {
    // A página completa (dados privados da empresa) só vale para a empresa ATUAL do motorista. Um vínculo antigo ou paralelo
    // (ex.: ainda membro da DC, mas hoje na Tijoleira) não pode trocar o perfil que o ranking mostra pela visão de outra empresa.
    // Enquanto o perfil público não diz a empresa (carregando/sem campo), valem os vínculos e o contexto de quem abriu.
    const candidates = (currentCompanyId ? [currentCompanyId] : [
      ...((allCompanyMembers || []) as any[]).filter(member => member.userId === driverId && member.status === "active").map(member => String(member.companyId || "")),
      String(state.companyId || ""),
    ]).filter(Boolean);
    return candidates.find(companyId => {
      const company = companies.find(item => item.id === companyId) || allCompanies.find(item => item.id === companyId);
      return canManageCompanyProfile(String(currentUser?.id || ""), company as any, memberships as any, seniorCompanyId);
    }) || "";
  }, [currentCompanyId, allCompanyMembers, driverId, state.companyId, companies, allCompanies, memberships, currentUser?.id, seniorCompanyId]);
  // Enquanto o perfil público carrega e há contexto de gestão, a página completa já abre (era o comportamento anterior).
  if (managedCompanyId) return <DriverProfileReference companyIdOverride={managedCompanyId} />;
  return <ForeignDriverProfile driverId={driverId} />;
}
