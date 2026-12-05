import React, { useEffect, useState } from "react";
import { Building2, ChevronRight, Swords, Trophy, Users, WifiOff } from "lucide-react";
import { StableImage } from "../common/StableImage";
import { db } from "../../lib/firebase";
import { readRemoteVehiclePhoto } from "../../services/vehiclePhotoRepository";
import { useOperationalStore } from "../../context/AppContext";
import { resolveSimulatorDisplayLabel } from "../../lib/simulatorOptions";
import { fmtDateTime } from "../partnerships/shared";
import type { CompetitiveProfile } from "../../services/competitionService";
import {
  MODALITY_LABEL, OUTCOME_LABEL, REPOS, STATUS_LABEL, VEHICLE_CATEGORY_LABEL, WALLET_STATE_LABEL, conditionLines, formatMoneyCents, goalLabel, initialsOf, orNotInformed, passCounts, progressPercent, walletTotals,
  type Competition, type Member, type Pass, type Progress, type StandingEntry, type WalletEntry,
} from "../../lib/competitions";
import { formatGameCents, gameCurrencyOf } from "../../lib/gameCurrency";
import "./Competitions.css";

/** Nome do simulador pelo catálogo (o mesmo rótulo do resto do app). */
export function useSimulatorLabel(): (simulatorId: string) => string {
  const { simulators } = useOperationalStore();
  return (simulatorId: string) => {
    if (!simulatorId) return "";
    const entry = (simulators as { id?: string }[]).find(item => String(item.id) === simulatorId);
    return resolveSimulatorDisplayLabel((entry || { id: simulatorId }) as never, simulators as never[]) || simulatorId;
  };
}

/** Estado da conexão, sempre atualizado (um clique sem conexão nunca é tratado como enviado). */
export const isOnlineNow = (): boolean => typeof navigator === "undefined" || navigator.onLine !== false;
export function useOnline(): boolean {
  const [online, setOnline] = useState(isOnlineNow);
  useEffect(() => {
    const update = () => setOnline(isOnlineNow());
    window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return online;
}

export function Banner({ tone, children }: { tone?: "test" | "offline"; children: React.ReactNode }) {
  return <p className="cmp-banner" data-tone={tone} role="status">{tone === "offline" ? <WifiOff size={16} aria-hidden="true" /> : null}<span>{children}</span></p>;
}
export const TestEnvironmentBanner = () => <Banner tone="test"><b>Ambiente de testes.</b> Nenhum pagamento real é feito ou recebido: valores, passes e saques aqui são simulados até haver um provedor de pagamento aprovado.</Banner>;
export const OfflineBanner = () => <Banner tone="offline">Sem conexão ou dados salvos no aparelho. O que aparece pode estar desatualizado e nenhuma ação é enviada até voltar a conexão.</Banner>;

export function Person({ name, photoURL, uid, size }: { name: string; photoURL: string; uid: string; size?: "lg" | "xl" }) {
  return <StableImage src={photoURL} alt="" loading="lazy" decoding="async" wrapperClassName="cmp-avatar" className="object-cover" referrerPolicy="no-referrer"
    persistentAssetId={uid ? `competition-avatar:${uid}` : undefined} fallback={<span>{initialsOf(name)}</span>} {...({ "data-size": size } as object)} />;
}

export const StatusPill = ({ status }: { status: Competition["status"] }) => <span className="cmp-pill" data-tone={STATUS_LABEL[status].tone}>{STATUS_LABEL[status].text}</span>;

const modalityIcon = (c: Competition) => c.kind === "event" ? <Trophy size={20} aria-hidden="true" /> : c.modality === "companies" ? <Building2 size={20} aria-hidden="true" /> : c.modality === "pairs" ? <Users size={20} aria-hidden="true" /> : <Swords size={20} aria-hidden="true" />;

/** Competição como linha de lista: título, situação, quando e quantos participantes; o toque abre a página própria. */
export function CompetitionRow({ c, uid, onOpen }: { c: Competition; uid: string; onOpen: () => void }) {
  const label = useSimulatorLabel();
  const mine = c.members[uid], needsMe = (mine && mine.response === "pending" && (c.status === "invited")) || Boolean(c.proposal && !c.proposal.acceptances[uid] && (mine || c.invitedIds.includes(uid)));
  const outcome = c.resultByUid[uid];
  const sub = c.status === "completed" && outcome ? `${OUTCOME_LABEL[outcome]} · ${fmtDateTime(c.endedAtMs)}` : `${fmtDateTime(c.terms.startsAtMs)} → ${fmtDateTime(c.terms.endsAtMs)}`;
  const capacity = c.event?.capacity;
  return <button type="button" className="cmp-row" onClick={onOpen} aria-label={`${c.title}, ${STATUS_LABEL[c.status].text}`}>
    <span className="cmp-row-ico">{modalityIcon(c)}</span>
    <span className="cmp-row-head"><strong>{c.title}</strong><span className="cmp-pill" data-tone={needsMe ? "warn" : STATUS_LABEL[c.status].tone}>{needsMe ? "Sua resposta" : STATUS_LABEL[c.status].text}</span></span>
    <span className="cmp-row-sub">{sub}</span>
    <span className="cmp-row-facts"><span>{MODALITY_LABEL[c.modality]}</span><span>{label(c.terms.simulatorId) || REPOS.notInformed}</span><span>{capacity ? `${c.participantIds.length}/${capacity} inscritos` : goalLabel(c.terms)}</span>
      {c.event?.mode === "sponsored" && c.event.prize ? <span>Prêmio {formatMoneyCents(c.event.prize.totalCents)}</span> : null}{c.event?.mode === "pot" ? <span>Inscrição {formatMoneyCents(c.event.entryCents)}</span> : null}{c.money?.kind === "challenge" ? <span>Valor {formatMoneyCents(c.money.stakeCents)}</span> : null}</span>
    <ChevronRight className="cmp-row-chev" size={18} aria-hidden="true" />
  </button>;
}

const RESPONSE_TEXT: Record<Member["response"], string> = { accepted: "Aceitou", pending: "Aguardando resposta", declined: "Recusou" };
export function ParticipantsList({ c, uid, progress, onProfile }: { c: Competition; uid: string; progress?: Progress; onProfile?: (m: Member) => void }) {
  const members = Object.values(c.members), teams: ("" | "A" | "B")[] = c.modality === "pairs" ? ["A", "B"] : [""];
  const auth = (m: Member) => c.modality === "companies" ? c.companyAuth[m.companyId] ?? { status: "pending" as const, byUid: "", atMs: 0, version: 0 } : undefined;
  return <div className="cmp-people">{teams.map(team => <React.Fragment key={team}>
    {team ? <div className="cmp-team"><span>Dupla {team}</span></div> : null}
    {members.filter(m => m.team === team).map(m => {
      const a = auth(m), live = c.status === "live" || c.status === "preliminary" || c.status === "review" || c.status === "completed";
      const presence = m.presenceVersion === c.version && m.vehicle ? "Presença confirmada" : "";
      return <div className="cmp-person" key={m.uid}>
        <Person name={m.name} photoURL={m.photoURL} uid={m.uid} />
        <div className="cmp-person-id"><strong>{m.name}{m.uid === uid ? " (você)" : ""}</strong>
          <small>{m.companyName || REPOS.notInformed}{m.representative ? " · representante" : ""}</small>
          <small>{live && progress ? `${progress.members[m.uid]?.valid ?? 0} viagens válidas` : [RESPONSE_TEXT[m.response], a ? (a.status === "authorized" ? "gestor autorizou" : a.status === "denied" ? "gestor recusou" : "gestor ainda não autorizou") : "", presence].filter(Boolean).join(" · ")}</small>
          {m.vehicle ? <small>Veículo: {m.vehicle.name}</small> : null}
        </div>
        {onProfile ? <button type="button" className="b2p-btn" data-v="text" data-size="sm" onClick={() => onProfile(m)}>Perfil</button> : null}
      </div>;
    })}
  </React.Fragment>)}</div>;
}

/** Progresso por participante: viagens válidas e meta, registros aguardando conferência e última atualização. */
export function ProgressList({ c, progress }: { c: Competition; progress: Progress }) {
  const members = Object.values(c.members);
  return <div>{members.map(m => {
    const row = progress.members[m.uid], valid = row?.valid ?? 0, pct = progressPercent(valid, c.terms.tripGoal);
    return <div className="cmp-progress" key={m.uid}>
      <div className="cmp-progress-head"><b>{m.name}</b><span><b>{valid}</b> de {c.terms.tripGoal} <small>({pct}%)</small></span></div>
      <div className="cmp-bar" role="progressbar" aria-valuemin={0} aria-valuemax={c.terms.tripGoal} aria-valuenow={Math.min(valid, c.terms.tripGoal)} aria-label={`Progresso de ${m.name}`}><span style={{ width: `${pct}%` }} /></div>
      <div className="cmp-progress-meta"><span>{row?.awaiting ? `${row.awaiting} ${row.awaiting === 1 ? "registro aguardando conferência" : "registros aguardando conferência"}` : "Nenhum registro aguardando conferência"}</span>
        <span>{row?.updatedAtMs ? `Atualizado ${fmtDateTime(row.updatedAtMs)}` : "Sem atualização ainda"}</span></div>
    </div>;
  })}</div>;
}

export function StandingList({ standing, goal, provisional }: { standing: StandingEntry[]; goal: number; provisional?: boolean }) {
  return <div>{standing.map(entry => <div className="cmp-rank" key={entry.id} data-win={entry.outcome === "win" ? "1" : "0"}>
    <span className="cmp-rank-pos">{entry.position}º</span>
    <span className="cmp-rank-name"><strong>{entry.label}</strong>
      <small>{provisional ? "Classificação provisória" : OUTCOME_LABEL[entry.outcome]}{entry.contributions && entry.kind === "team" ? ` · ${entry.contributions.map(x => `${x.name.split(" ")[0]} ${x.valid}`).join(" + ")}` : ""}{goal ? ` · meta ${goal}` : ""}</small></span>
    <span className="cmp-rank-val" aria-label={`${entry.valid} viagens válidas`}>{entry.valid}</span>
  </div>)}</div>;
}

export function Conditions({ c }: { c: Competition }) {
  const label = useSimulatorLabel();
  const lines = conditionLines(c.terms, label(c.terms.simulatorId), cents => formatGameCents(cents, gameCurrencyOf(c.terms.simulatorId))).filter(line => !line.startsWith("Observações"));
  return <dl className="cmp-facts">
    <div><dt>Início</dt><dd>{fmtDateTime(c.terms.startsAtMs)}</dd></div><div><dt>Fim</dt><dd>{fmtDateTime(c.terms.endsAtMs)}</dd></div>
    {lines.map(line => { const [k, ...rest] = line.split(": "), value = rest.join(": "); return <div key={k}><dt>{k}</dt><dd>{value.charAt(0).toUpperCase() + value.slice(1)}</dd></div>; })}
    <div data-wide="1"><dt>Observações</dt><dd>{orNotInformed(c.terms.transport.notes)}</dd></div>
    <div data-wide="1"><dt>Critério de vitória</dt><dd>Maior número de viagens válidas no período. Empate fica registrado como empate.</dd></div>
  </dl>;
}

export function useVehiclePhoto(userId: string, simulatorId: string, vehicleId: string, name: string, viewerId: string): string | null | undefined {
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!userId || !simulatorId || !vehicleId) { setPhoto(null); return; }
    let live = true;
    readRemoteVehiclePhoto(db, { userId, simulatorId, vehicleId, vehicleName: name }, viewerId).then(url => { if (live) setPhoto(url); }, () => { if (live) setPhoto(null); });
    return () => { live = false; };
  }, [userId, simulatorId, vehicleId, name, viewerId]);
  return photo;
}

/** Veículo favorito: referência à frota, com foto, modelo, identificação, empresa e simulador; o que falta aparece como "Não informado". */
export function VehicleCard({ vehicle, viewerId }: { vehicle: CompetitiveProfile["favorites"][number]; viewerId: string }) {
  const label = useSimulatorLabel();
  const available = vehicle.available;
  const photo = useVehiclePhoto(available ? vehicle.photoOwnerId : "", available ? vehicle.simulatorId : "", vehicle.vehicleId, available ? vehicle.name : "", viewerId);
  if (!vehicle.available) return <div className="cmp-vehicle" data-off="1"><div className="cmp-vehicle-photo">Foto não informada</div><div className="cmp-vehicle-body"><strong>Veículo indisponível</strong><small>Não faz mais parte da frota cadastrada.</small></div></div>;
  return <div className="cmp-vehicle">
    <div className="cmp-vehicle-photo">{photo ? <img src={photo} alt={`Foto de ${vehicle.name}`} loading="lazy" /> : "Foto não informada"}</div>
    <div className="cmp-vehicle-body"><strong>{orNotInformed(vehicle.name)}</strong>
      <small>Categoria: {VEHICLE_CATEGORY_LABEL[vehicle.category] || REPOS.notInformed}</small><small>Empresa: {orNotInformed(vehicle.companyName)}</small><small>Simulador: {label(vehicle.simulatorId) || REPOS.notInformed}</small>
      <small>Pintura: {orNotInformed(vehicle.paintCode)}</small></div>
  </div>;
}

export function PassSummary({ passes }: { passes: Pass[] }) {
  const n = passCounts(passes);
  return <div className="cmp-passbar" aria-label="Seus passes de organização"><div><b>{n.available}</b><span>Disponíveis</span></div><div><b>{n.reserved}</b><span>Reservados</span></div><div><b>{n.used}</b><span>Utilizados</span></div></div>;
}

export function WalletSummary({ entries }: { entries: WalletEntry[] }) {
  const t = walletTotals(entries);
  return <div className="cmp-wallet"><div><small>Pendente (aguarda homologação)</small><b>{formatMoneyCents(t.pendingCents)}</b></div><div><small>Disponível</small><b>{formatMoneyCents(t.availableCents)}</b></div>
    <div><small>Em pagamento</small><b>{formatMoneyCents(t.inPaymentCents)}</b></div><div><small>Pago</small><b>{formatMoneyCents(t.paidCents)}</b></div></div>;
}
export const walletStateText = (state: WalletEntry["state"]) => WALLET_STATE_LABEL[state];
