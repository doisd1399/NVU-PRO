import React, { useMemo, useState } from "react";
import { useLocation, useParams } from "react-router-dom";
import { useOperationalStore, useSessionStore } from "../context/AppContext";
import { useCompanyStore } from "../context/CompanyContext";
import { resolveSimulatorDisplayLabel } from "../lib/simulatorOptions";
import { driverDisplayIdentity } from "../lib/driverDisplayIdentity";
import { formatDriverName } from "../lib/utils";
import { ChatListView } from "../components/chat/ChatListView";
import { ChatThreadView } from "../components/chat/ChatThreadView";
import { useChatInbox } from "../hooks/useChatInbox";
import { useDesktopLayout } from "../hooks/useLandscapeWorkspace";
import { useDirectorySearch } from "../hooks/useDirectorySearch";
import type { ChatTarget } from "../lib/chat";
import "../components/partnerships/Partnerships.css";
import "./Chat.css";

const INACTIVE = ["deleted", "archived", "disabled", "blocked", "inactive", "suspended", "rejected", "pending"];
const logoOf = (company: Record<string, any>) => String(company.logoUrl || company.logoURL || company.companyLogoURL || company.logo || "");
const nameOf = (company: Record<string, any>) => String(company.companyName || company.name || company.fleetName || "Empresa");

/** Chat: conversas e diretório de empresas e motoristas (perfil e envio de mensagem). Mesma página para o empresário (/admin/chat) e o motorista (/driver/chat). */
export default function ChatPage() {
  const { currentUser, activeRole } = useSessionStore();
  const { activeCompanyId, companies, allCompanies, allCompanyMembers } = useCompanyStore();
  const { users, simulators } = useOperationalStore("directory");
  const location = useLocation(), { threadId } = useParams();
  const role = activeRole === "admin" ? "admin" : "driver", base = role === "admin" ? "/admin" : "/driver", uid = currentUser?.id ?? "";
  const desktop = useDesktopLayout();
  const inbox = useChatInbox(uid, true, { role, companyId: activeCompanyId || "" });
  const [term, setTerm] = useState("");
  const directory = useDirectorySearch(term, uid);
  const company = companies.find(item => item.id === activeCompanyId) || allCompanies.find(item => item.id === activeCompanyId);
  const simulator = (item: Record<string, any>) => resolveSimulatorDisplayLabel(item as any, simulators as any[], allCompanies as any[]) || "";

  const people = useMemo<ChatTarget[]>(() => role !== "admin" ? [] : allCompanyMembers
    .filter(member => member.companyId === activeCompanyId && member.status === "active" && member.userId !== uid && (member.roles?.includes("driver") || member.role === "driver"))
    .map(member => { const user = (users as any[]).find(item => item.id === member.userId); const identity = user ? driverDisplayIdentity(user) : null;
      return { kind: "driver" as const, id: member.userId, name: formatDriverName(identity?.name || user?.name) || "Motorista", photoURL: String(identity?.profilePhotoURL || ""), subtitle: "Motorista" }; })
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")), [role, allCompanyMembers, activeCompanyId, users, uid]);
  const orgs = useMemo<ChatTarget[]>(() => (allCompanies as any[]).filter(item => item.id && item.deleted !== true && !INACTIVE.includes(String(item.status || "").toLowerCase()))
    .map(item => ({ kind: "company" as const, id: String(item.id), name: nameOf(item), photoURL: logoOf(item), subtitle: simulator(item) || "Empresa" }))
    .sort((a, b) => (a.id === activeCompanyId ? -1 : b.id === activeCompanyId ? 1 : a.name.localeCompare(b.name, "pt-BR"))), [allCompanies, activeCompanyId, simulators]);

  const thread = threadId ? <ChatThreadView threadId={threadId} base={base} role={role} uid={uid} companyId={activeCompanyId || ""} inboxThreads={inbox.threads} inboxReady={inbox.ready}
    target={(location.state as { target?: ChatTarget } | null)?.target ?? null} /> : null;
  if (thread && !desktop) return thread;

  return <ChatListView role={role} base={base} uid={uid} companyId={activeCompanyId || ""} companyName={company ? nameOf(company) : ""} simulator={company ? simulator(company) : ""} inbox={inbox} people={people} orgs={orgs}
    remote={{ people: directory.result.people, companies: directory.result.companies, loading: directory.loading, error: directory.error }} onSearchChange={setTerm} desktop={desktop} thread={thread} threadId={threadId} />;
}
