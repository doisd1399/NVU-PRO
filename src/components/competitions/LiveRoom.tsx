import React, { useState } from "react";
import { ChevronDown, Route, Timer } from "lucide-react";
import { PRO_MODE_RULE, SCORING_LABEL, countdownText, hasGoal, durationText, orNotInformed, progressPercent, standingOf, tripTimeline, type Competition, type Member, type Progress, type StandingEntry } from "../../lib/competitions";
import { formatGameCents, gameCurrencyOf } from "../../lib/gameCurrency";
import { useVehiclePhoto } from "./CompetitionParts";
import { Ava, Note, Percurso, State, dayOf, hourText, monthShort, useNow, whenText } from "./ArenaParts";

/** "12 dez · 14h32" (Brasília): quando a viagem foi concluída. */
const tripWhen = (ms: number): string => `${Number(dayOf(ms))} ${monthShort(ms)} · ${hourText(ms)}`;

/**
 * Contador de tempo da prova. Antes do início conta até a largada; depois conta o que falta para o fim, com a barra do tempo já decorrido.
 * O relógio anda de segundo em segundo só enquanto a prova está na tela.
 */
export function LiveClock({ comp }: { comp: Competition }) {
  const live = comp.status === "live", pre = comp.status === "invited" || comp.status === "confirmed", now = useNow(live || pre ? 1000 : 3_600_000);
  const { startsAtMs, endsAtMs } = comp.terms, total = Math.max(1, endsAtMs - startsAtMs), elapsed = Math.min(total, Math.max(0, now - startsAtMs));
  if (!live && !pre) return null;
  const remaining = live ? endsAtMs - now : startsAtMs - now, over = live && remaining <= 0, waiting = pre && remaining <= 0;
  return <div className="arena-clock" role="timer" aria-label={live ? "Tempo restante da prova" : "Tempo até a largada"} data-live={live ? "1" : "0"}>
    <span className="arena-clock-label"><Timer size={16} aria-hidden="true" />{live ? "Tempo restante" : waiting ? "Iniciando" : "Começa em"}</span>
    <b className="arena-clock-time" aria-live="off">{over ? "00:00:00" : countdownText(remaining)}</b>
    {live ? <><div className="arena-track" role="progressbar" aria-label="Tempo decorrido" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((elapsed / total) * 100)}><i style={{ width: `${Math.round((elapsed / total) * 100)}%` }} /></div>
      <small>Começou {whenText(startsAtMs)} · termina {whenText(endsAtMs)}</small></>
      : <small>{waiting ? "A prova começa assim que o servidor confirmar o início (até 5 minutos)." : `Largada ${whenText(startsAtMs)}`}</small>}
  </div>;
}

/** Veículo registrado na competição, com a foto que o próprio participante publicou (quando existe). */
export function VehicleStrip({ member, viewerId }: { member: Member; viewerId: string }) {
  const v = member.vehicle, photo = useVehiclePhoto(v ? member.uid : "", v ? v.simulatorId : "", v ? v.vehicleId : "", v ? v.name : "", viewerId);
  if (!v) return <div className="arena-live-vehicle" data-empty="1"><span className="arena-live-photo" aria-hidden="true" /><span><strong>Veículo ainda não confirmado</strong><small>Aparece quando a presença é confirmada.</small></span></div>;
  return <div className="arena-live-vehicle"><span className="arena-live-photo">{photo ? <img src={photo} alt={`Foto de ${v.name}`} loading="lazy" decoding="async" /> : <small>Sem foto</small>}</span>
    <span><strong>{orNotInformed(v.name)}</strong><small>{v.plate ? `Placa ${v.plate}` : "Identificação não informada"}</small></span></div>;
}

function Trips({ member, progress, startedAtMs }: { member: Member; progress: Progress; startedAtMs: number }) {
  const [open, setOpen] = useState(false), lines = tripTimeline(progress.members[member.uid]?.trips ?? [], startedAtMs);
  return <div className="arena-live-trips">
    <button type="button" className="arena-more" aria-expanded={open} onClick={() => setOpen(v => !v)}><span><Route size={16} aria-hidden="true" /> Viagens contadas ({lines.length})</span><ChevronDown size={18} aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : "none" }} /></button>
    {open ? (lines.length ? <><ol className="arena-trips">{lines.map(line => <li key={line.tripId} data-testid="live-trip">
      <b>{line.number}</b>
      <span><strong>{line.origin && line.destination ? `${line.origin} → ${line.destination}` : "Viagem concluída"}</strong>
        <small>{line.km != null ? `${Math.round(line.km)} km · ` : ""}{line.vehicleName ? `${line.vehicleName} · ` : ""}concluída {tripWhen(line.atMs)}</small></span>
      <em title="Tempo desde a viagem anterior (ou desde o início da prova)">{line.elapsedMs > 0 ? durationText(line.elapsedMs) : "—"}</em>
    </li>)}</ol>
      <Note>O tempo de cada viagem é o intervalo desde a anterior (ou desde o início da prova): o NVU registra o horário em que a viagem é concluída.</Note></>
      : <Note>Nenhuma viagem contada ainda.</Note>) : null}
  </div>;
}

/**
 * Acompanhamento ao vivo: classificação de cada participante (ou equipe/empresa), e a lista com nome, progresso, veículo com foto
 * e as viagens contadas com o tempo de cada uma. Só viagens do Modo PRO aparecem aqui.
 */
export function LiveBoard({ comp, progress, standing, uid, showTrips = true }: { comp: Competition; progress: Progress; standing: StandingEntry[]; uid: string; showTrips?: boolean }) {
  const goal = comp.terms.tripGoal, mode = comp.terms.mode, withGoal = hasGoal(comp.terms), members = Object.values(comp.members), startedAtMs = comp.startedAtMs || comp.terms.startsAtMs;
  const money = (cents: number) => formatGameCents(cents, gameCurrencyOf(comp.terms.simulatorId));
  const statusOf = (m: Member): string => progress.members[m.uid]?.awaiting ? "em validação" : comp.status === "live" ? "em prova" : "concluiu";
  // Ordem dos participantes: a mesma regra da classificação do modo (viagens, corrida ou faturamento), olhando cada motorista.
  const order = new Map(standingOf({ modality: "duel", members: comp.members, terms: comp.terms }, progress.members).map(entry => [entry.id, entry.position]));
  const ranked = [...members].sort((a, b) => (order.get(a.uid) ?? 99) - (order.get(b.uid) ?? 99) || a.name.localeCompare(b.name));
  const best = Math.max(1, ...standing.map(entry => mode === "revenue" ? entry.valueCents ?? 0 : entry.valid));
  const scored = (entry: StandingEntry): boolean => mode === "revenue" ? (entry.valueCents ?? 0) > 0 : entry.valid > 0;
  const shares = (value: number): string => `${Math.max(2, Math.round((value / best) * 100))}%`;
  const finishTime = (ms: number): string => `${Number(dayOf(ms))} ${monthShort(ms)} · ${hourText(ms)}`;
  return <>
    <h3 className="arena-h3">Classificação · {SCORING_LABEL[mode].name}</h3>
    <ol className="arena-live-rank" aria-label="Classificação">{standing.map(entry => <li key={entry.id} data-lead={entry.position === 1 && scored(entry) ? "1" : "0"} data-mode={mode}>
      <b className="arena-live-pos">{String(entry.position).padStart(2, "0")}</b>
      <span className="arena-live-who"><strong>{entry.label}</strong>{entry.contributions && entry.kind === "team" ? <small>{entry.contributions.map(x => `${x.name.split(" ")[0]} ${mode === "revenue" ? money(x.valueCents ?? 0) : x.valid}`).join(" + ")}</small> : null}
        {mode === "race" && entry.finishedAtMs ? <small data-testid="race-finish">🏁 Chegou · {finishTime(entry.finishedAtMs)}</small> : null}
        {mode === "revenue" ? <small>{entry.valid} {entry.valid === 1 ? "viagem" : "viagens"}</small> : null}</span>
      <span className="arena-live-val" data-testid="live-score">{mode === "revenue" ? money(entry.valueCents ?? 0) : <>{mode === "race" ? Math.min(entry.valid, goal) : entry.valid}{withGoal ? <small>/{goal}</small> : null}</>}</span>
      <span className="arena-live-bar">{mode === "revenue" ? <div className="arena-track" role="presentation"><i style={{ width: shares(entry.valueCents ?? 0) }} /></div> : !withGoal ? <div className="arena-track" role="presentation"><i style={{ width: shares(entry.valid) }} /></div> : <Percurso valid={entry.valid} goal={goal} />}</span>
    </li>)}</ol>
    <h3 className="arena-h3">Participantes</h3>
    <div className="arena-live-people">{ranked.map(m => {
      const row = progress.members[m.uid], valid = row?.valid ?? 0, total = row?.valueCents ?? 0;
      return <article className="arena-live-person" key={m.uid} data-me={m.uid === uid ? "1" : "0"} aria-label={mode === "revenue" ? `${m.name}: ${money(total)} em ${valid} viagens` : withGoal ? `${m.name}: ${valid} de ${goal} viagens` : `${m.name}: ${valid} viagens`}>
        <header><Ava name={m.name} photoURL={m.photoURL} uid={m.uid} me={m.uid === uid} />
          <span className="arena-person-id"><strong>{m.name}{m.uid === uid ? " (você)" : ""}</strong><small>{m.companyName || "Não informado"}{m.representative ? " · representante" : ""} · {statusOf(m)}</small></span>
          <span className="arena-person-val">{mode === "revenue" ? money(total) : <>{valid}{withGoal ? <small>/{goal}</small> : null}</>}</span></header>
        {mode === "revenue" || !withGoal ? null : <Percurso valid={valid} goal={goal} />}
        <small className="arena-live-meta">{mode === "revenue" ? `${valid} ${valid === 1 ? "viagem válida" : "viagens válidas"}` : mode === "race" ? `${progressPercent(valid, goal)}% da corrida` : withGoal ? `${progressPercent(valid, goal)}% da meta` : `${valid} ${valid === 1 ? "viagem válida" : "viagens válidas"}`} · {row?.awaiting ? `${row.awaiting} ${row.awaiting === 1 ? "registro aguardando conferência" : "registros aguardando conferência"}` : "nenhum registro aguardando conferência"}</small>
        <VehicleStrip member={m} viewerId={uid} />
        {showTrips ? <Trips member={m} progress={progress} startedAtMs={startedAtMs} /> : null}
      </article>;
    })}</div>
    <Note>{PRO_MODE_RULE.short} Viagens registradas pelo Modo Print não aparecem aqui nem somam na classificação.</Note>
  </>;
}
export { State };
