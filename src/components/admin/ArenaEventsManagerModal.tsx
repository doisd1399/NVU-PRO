import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarPlus, ChevronDown, ImagePlus, Loader2, Trash2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { useOperationalStore, useSessionStore } from "../../context/AppContext";
import { competitionService } from "../../services/competitionService";
import { uploadArenaPoster } from "../../services/arenaPosterService";
import { SCORING_LABEL, STATUS_LABEL, centsToMoneyInput, minValueFromInput, competitionErrorMessage, type Competition, type ScoringMode } from "../../lib/competitions";
import { gameCurrencyOf, gameCurrencySymbol } from "../../lib/gameCurrency";
import { ValueMinField } from "../competitions/ValueMinField";
import { DURATION_PRESETS, MAX_DURATION_MINUTES, dateInputOf, durationOf, endsAtOf, eventFormProblem, posterFileProblem, startsAtOf, timeInputOf } from "../../lib/arenaEvent";
import { parseMoneyToCents } from "../../lib/partnerships";
import { bracketFor, eventPot, prizeTable, reais, type MoneySettingsFull } from "../../lib/competitionMoney";
import { fmtDateTime } from "../partnerships/shared";
import { ManagementDialog } from "./management/ManagementDialog";
import "./management/ManagementDashboard.css";
import "./management/OperationInfoSheet.css";
import "./management/SeniorSheets.css";
import "./ArenaEventsManager.css";

const durationText = (minutes: number): string => {
  const preset = DURATION_PRESETS.find(item => item.minutes === minutes);
  if (preset) return preset.label;
  if (minutes % 1440 === 0) return `${minutes / 1440} dias`;
  return minutes % 60 === 0 ? `${minutes / 60} horas` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};
const stateOf = (c: Competition): string => {
  if (c.status === "draft") return "Rascunho";
  if (c.status === "invited") return c.event && c.participantIds.length >= c.event.capacity ? "Vagas completas" : "Inscrições abertas";
  return STATUS_LABEL[c.status].text;
};

type Draft = {
  title: string; description: string; date: string; time: string; preset: number | "custom"; customHours: string; capacity: number; /** evento com pote: valor da inscrição (centavos) */ entryCents: number; mode: "fee" | "sponsored" | "pot"; simulatorId: string; goal: string; keepGoal: number; scoring: ScoringMode; minValue: string; /** teto de um evento criado antes do valor mínimo: preservado ao salvar */ legacyCapCents: number | null;
  trailer: "any" | "required" | "none"; cargo: string; prize: string; split: "100" | "60,30,10"; sponsor: string; funded: boolean; fundingRef: string;
};
function draftOf(event: Competition | undefined, firstSimulator: string): Draft {
  const t = event?.terms, minutes = t ? durationOf(t.startsAtMs, t.endsAtMs) : 180, preset = DURATION_PRESETS.some(item => item.minutes === minutes) ? minutes : "custom" as const;
  return {
    title: event?.title || "", description: event?.event?.description || "", date: t ? dateInputOf(t.startsAtMs) : "", time: t ? timeInputOf(t.startsAtMs) : "20:00", preset, customHours: String(Math.round((minutes / 60) * 100) / 100),
    capacity: event?.event?.capacity || 5, entryCents: event?.event?.entryCents || 0, mode: event?.event?.mode || "fee", simulatorId: t?.simulatorId || firstSimulator, goal: String(t?.mode === "race" && t.tripGoal ? t.tripGoal : 5), keepGoal: t?.mode === "trips" ? t.tripGoal : 0, scoring: t?.mode || "trips", minValue: centsToMoneyInput(t?.minValueCents), legacyCapCents: t?.valueCapCents ?? null, trailer: t?.transport.trailerRule || "any", cargo: t?.transport.cargoType || "",
    prize: event?.event?.prize ? (event.event.prize.totalCents / 100).toFixed(2).replace(".", ",") : "", split: event?.event?.prize?.shares.length === 3 ? "60,30,10" : "100", sponsor: event?.event?.prize?.sponsorName || "", funded: Boolean(event?.event?.prize?.funded), fundingRef: "",
  };
}

/** Cartaz + dados do evento. Só a organização da NVU chega aqui (Painel Sênior); o evento publicado aparece para todos na Arena NVU. */
function EventForm({ event, onDone, onBusy }: { event?: Competition; onDone: () => void; onBusy: (busy: boolean) => void }) {
  const { currentUser } = useSessionStore();
  const { simulators } = useOperationalStore();
  const list = simulators as { id?: string; name?: string }[], uid = String(currentUser?.id || "");
  const [f, setF] = useState<Draft>(() => draftOf(event, String(list[0]?.id || "")));
  const [file, setFile] = useState<File | null>(null), [preview, setPreview] = useState(""), [removePoster, setRemovePoster] = useState(false), [uploaded, setUploaded] = useState<{ name: string; url: string } | null>(null);
  const [busy, setBusy] = useState<"" | "draft" | "publish">(""), [error, setError] = useState(""), [rules, setRules] = useState(false), [requestId] = useState(() => competitionService.newRequestId());
  const input = useRef<HTMLInputElement>(null);
  // Parâmetros do dinheiro (valores de inscrição, vagas e faixas): só a organização os lê. Sem eles o formato "com pote" não aparece.
  const [money, setMoney] = useState<MoneySettingsFull | null>(null);
  useEffect(() => { let alive = true; competitionService.moneyConfigFull().then(result => { if (alive) setMoney(result.settings); }, () => undefined); return () => { alive = false; }; }, []);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setF(current => ({ ...current, [key]: value }));
  useEffect(() => { if (!file) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);

  const startsAtMs = startsAtOf(f.date, f.time), minutes = f.preset === "custom" ? Math.round(Number(f.customHours.replace(",", ".")) * 60) : f.preset;
  const currentPoster = removePoster ? "" : preview || event?.event?.posterUrl || "";
  const endsAtMs = Number.isFinite(startsAtMs) && Number.isFinite(minutes) ? endsAtOf(startsAtMs, minutes) : NaN;
  const pick = (picked: File | undefined) => {
    if (!picked) return;
    const problem = posterFileProblem(picked);
    if (problem) { setError(problem); return; }
    setError(""); setFile(picked); setRemovePoster(false); setUploaded(null);
  };
  const run = async (publish: boolean) => {
    const capError = minValueFromInput(f.minValue, parseMoneyToCents).error;
    if (capError) { setError(capError); return; }
    const problem = eventFormProblem({ title: f.title, startsAtMs, durationMinutes: minutes, nowMs: Date.now(), publish });
    if (problem) { setError(problem); return; }
    if (f.mode === "pot") {
      if (!money) { setError("Os parâmetros do dinheiro ainda não carregaram. Tente de novo."); return; }
      if (f.scoring === "revenue") { setError("O dinheiro vale em Mais viagens e Corrida. Escolha outro modo de vencer."); return; }
      if (!money.evento.entryCents.includes(f.entryCents)) { setError("Escolha o valor da inscrição."); return; }
      if (f.capacity < money.evento.minParticipants || f.capacity > money.evento.capacity) { setError(`Vagas entre ${money.evento.minParticipants} e ${money.evento.capacity}.`); return; }
    }
    setBusy(publish ? "publish" : "draft"); onBusy(true); setError("");
    try {
      let posterUrl: string | undefined;
      if (file) { posterUrl = uploaded && uploaded.name === `${file.name}:${file.size}` ? uploaded.url : await uploadArenaPoster(file, uid); setUploaded({ name: `${file.name}:${file.size}`, url: posterUrl }); }
      else if (removePoster) posterUrl = "";
      const payload = {
        ...(event ? { eventId: event.id } : { requestId }), title: f.title, description: f.description, capacity: f.capacity, mode: f.mode, ...(f.mode === "pot" ? { entryCents: f.entryCents } : {}), simulatorId: f.simulatorId, durationMinutes: minutes,
        ...(posterUrl !== undefined ? { posterUrl } : {}),
        terms: { tripGoal: f.scoring === "race" ? Number(f.goal) : f.scoring === "trips" ? f.keepGoal : 0, mode: f.scoring, valueCapCents: f.legacyCapCents, minValueCents: minValueFromInput(f.minValue, parseMoneyToCents).cents, startsAtMs, transport: { cargoType: f.cargo, notes: "", trailerRule: f.trailer }, vehicles: { mode: "any", models: [] } },
        ...(f.mode === "sponsored" ? { prize: { totalCents: parseMoneyToCents(f.prize), shares: f.split === "100" ? [100] : [60, 30, 10], sponsorName: f.sponsor, funded: f.funded, fundingRef: f.fundingRef } } : {}),
      };
      const saved = await competitionService.saveEvent(payload);
      if (publish) await competitionService.publishEvent(saved.eventId);
      toast.success(publish ? "Evento publicado. Todos já veem na Arena NVU." : "Rascunho salvo.");
      onDone();
    } catch (e) { setError(e instanceof Error && !("code" in e) ? e.message : competitionErrorMessage(e)); } finally { setBusy(""); onBusy(false); }
  };

  return <div className="nvu-senior-form nvu-arena-form" data-testid="arena-event-form">
    <div className="nvu-arena-poster-box">
      <div className="nvu-arena-poster" data-empty={currentPoster ? "0" : "1"}>{currentPoster ? <img src={currentPoster} alt="Cartaz do evento" /> : <span><ImagePlus size={30} strokeWidth={1.5} aria-hidden="true" />Cartaz do evento</span>}</div>
      <div className="nvu-arena-poster-actions">
        <p>Imagem no estilo de cartaz (vertical funciona melhor). JPG, PNG ou WebP; o app reduz o tamanho antes de enviar.</p>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Escolher cartaz" onChange={e => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => input.current?.click()}><ImagePlus size={15} aria-hidden="true" />{currentPoster ? "Trocar imagem" : "Escolher imagem"}</button>
        {currentPoster ? <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => { setFile(null); setUploaded(null); setRemovePoster(true); }}><Trash2 size={15} aria-hidden="true" />Remover</button> : null}
      </div>
    </div>
    <label className="nvu-senior-field"><span>Título</span><input value={f.title} maxLength={80} onChange={e => set("title", e.target.value)} placeholder="Ex.: Maratona NVU" /></label>
    <label className="nvu-senior-field"><span>Descrição</span><textarea rows={3} value={f.description} maxLength={400} onChange={e => set("description", e.target.value)} placeholder="O que é o evento, regras e premiação em poucas linhas." /></label>
    <div className="nvu-arena-two">
      <label className="nvu-senior-field"><span>Data de início</span><input type="date" value={f.date} onChange={e => set("date", e.target.value)} /></label>
      <label className="nvu-senior-field"><span>Horário (Brasília)</span><input type="time" value={f.time} onChange={e => set("time", e.target.value)} /></label>
    </div>
    <label className="nvu-senior-field"><span>Duração</span>
      <select className="nvu-senior-input" aria-label="Duração" value={String(f.preset)} onChange={e => set("preset", e.target.value === "custom" ? "custom" : Number(e.target.value))}>{DURATION_PRESETS.map(item => <option key={item.minutes} value={item.minutes}>{item.label}</option>)}<option value="custom">Outra duração…</option></select></label>
    {f.preset === "custom" ? <label className="nvu-senior-field"><span>Duração em horas (de 1 a {MAX_DURATION_MINUTES / 60})</span><input inputMode="decimal" value={f.customHours} onChange={e => set("customHours", e.target.value)} /></label> : null}
    <p className="nvu-arena-sum" role="status">{Number.isFinite(startsAtMs) && Number.isFinite(endsAtMs) ? `Começa ${fmtDateTime(startsAtMs)} e termina ${fmtDateTime(endsAtMs)} (${durationText(minutes as number)}).` : "Informe a data e o horário para ver quando o evento termina."}</p>

    <button type="button" className="nvu-arena-more" aria-expanded={rules} onClick={() => setRules(v => !v)}>Regras da prova<ChevronDown size={16} aria-hidden="true" style={{ transform: rules ? "rotate(180deg)" : "none" }} /></button>
    {rules ? <div className="nvu-senior-form">
      {f.mode === "pot" && money ? <div className="nvu-senior-field"><span>Vagas (de {money.evento.minParticipants} a {money.evento.capacity})</span>
        <input type="number" inputMode="numeric" min={money.evento.minParticipants} max={money.evento.capacity} value={f.capacity} aria-label="Vagas" onChange={e => set("capacity", Math.max(0, Math.round(Number(e.target.value) || 0)))} /></div>
        : <div className="nvu-senior-field"><span>Participantes</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Participantes">{([5, 10] as const).map(n => <button type="button" role="radio" aria-checked={f.capacity === n} key={n} data-on={f.capacity === n ? "1" : "0"} onClick={() => set("capacity", n)}>{n} participantes</button>)}</div></div>}
      <div className="nvu-senior-field"><span>Formato</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Formato">{([["fee", "Com taxa pelo serviço"], ["sponsored", "Gratuito patrocinado"], ...(money && !event?.money ? [["pot", "Com pote"]] : [])] as [Draft["mode"], string][]).map(([id, text]) => <button type="button" role="radio" aria-checked={f.mode === id} key={id} data-on={f.mode === id ? "1" : "0"} onClick={() => { set("mode", id); if (id === "pot" && money) { set("capacity", money.evento.capacity); if (!money.evento.entryCents.includes(f.entryCents)) set("entryCents", money.evento.entryCents[0]); } else if (f.capacity !== 5 && f.capacity !== 10) set("capacity", 5); }}>{text}</button>)}</div>
        <p className="nvu-senior-note">{f.mode === "fee" ? "Cada participante usa um passe. A taxa remunera a organização e NÃO vira prêmio em dinheiro." : f.mode === "pot" ? "Cada participante paga a inscrição; o pote cresce a cada inscrição confirmada, a NVU retém a taxa e o restante é dividido por faixa de inscritos. Abaixo do mínimo, tudo é devolvido. Não usa passe." : "Participar não exige passe. O prêmio é fixo e precisa estar financiado antes de publicar."}</p></div>
      {f.mode === "pot" && money ? <>
        <div className="nvu-senior-field"><span>Valor da inscrição</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Valor da inscrição">{money.evento.entryCents.map(cents => <button type="button" role="radio" aria-checked={f.entryCents === cents} key={cents} data-on={f.entryCents === cents ? "1" : "0"} onClick={() => set("entryCents", cents)}>{reais(cents)}</button>)}</div></div>
        <div className="nvu-senior-note" data-testid="pot-sim">
          {money.evento.brackets.map(b => { const mid = Math.min(b.to, money.evento.capacity), pot = eventPot(f.entryCents, mid, money.evento.feeBps), prizes = prizeTable(pot.potCents, bracketFor(money.evento.brackets, mid)?.shares || b.shares);
            return <div key={b.from}><b>{b.from}–{b.to} inscritos</b>: com {mid}, pote {reais(pot.potCents)} (taxa NVU {reais(pot.feeCents)}) → {prizes.map((c, i) => `${i + 1}º ${reais(c)}`).join(" · ")}</div>; })}
        </div>
      </> : null}
      <label className="nvu-senior-field"><span>Simulador</span><select className="nvu-senior-input" value={f.simulatorId} onChange={e => set("simulatorId", e.target.value)}>{list.map(s => <option key={String(s.id)} value={String(s.id)}>{String(s.name || s.id)}</option>)}</select></label>
      <div className="nvu-arena-two">
        {f.scoring === "race" ? <label className="nvu-senior-field"><span>Corrida até (viagens, até 50)</span><input type="number" min={1} max={50} value={f.goal} onChange={e => set("goal", e.target.value)} /></label> : <div className="nvu-senior-field"><span>Meta</span><p className="nvu-senior-note" style={{ margin: 0 }}>Sem meta de viagens.</p></div>}
        <label className="nvu-senior-field"><span>Reboque</span><select className="nvu-senior-input" value={f.trailer} onChange={e => set("trailer", e.target.value as Draft["trailer"])}><option value="any">Qualquer</option><option value="required">Obrigatório</option><option value="none">Não permitido</option></select></label>
      </div>
      <div className="nvu-senior-field"><span>Como vence</span><div className="nvu-arena-seg" role="radiogroup" aria-label="Como vence">{(["trips", "race", "revenue"] as const).map(id => <button type="button" role="radio" aria-checked={f.scoring === id} key={id} data-on={f.scoring === id ? "1" : "0"} onClick={() => set("scoring", id)}>{SCORING_LABEL[id].name}</button>)}</div>
        <p className="nvu-senior-note">{SCORING_LABEL[f.scoring].rule}</p></div>
      <ValueMinField variant="senior" value={f.minValue} onChange={value => set("minValue", value)} symbol={gameCurrencySymbol(gameCurrencyOf(f.simulatorId))} error={minValueFromInput(f.minValue, parseMoneyToCents).error} />
      <label className="nvu-senior-field"><span>Tipo de carga (opcional)</span><input value={f.cargo} maxLength={80} onChange={e => set("cargo", e.target.value)} /></label>
      <p className="nvu-senior-note">Só contam viagens registradas pelo Modo PRO. O Modo Print não vale em eventos.</p>
      {f.mode === "sponsored" ? <>
        <div className="nvu-arena-two">
          <label className="nvu-senior-field"><span>Prêmio total (R$)</span><input inputMode="decimal" value={f.prize} onChange={e => set("prize", e.target.value)} /></label>
          <label className="nvu-senior-field"><span>Divisão</span><select className="nvu-senior-input" value={f.split} onChange={e => set("split", e.target.value as Draft["split"])}><option value="100">1º leva tudo</option><option value="60,30,10">60% / 30% / 10%</option></select></label>
        </div>
        <label className="nvu-senior-field"><span>Patrocinador</span><input value={f.sponsor} maxLength={80} onChange={e => set("sponsor", e.target.value)} /></label>
        <label className="nvu-senior-field"><span>Referência do financiamento (comprovante/contrato)</span><input value={f.fundingRef} maxLength={120} onChange={e => set("fundingRef", e.target.value)} /></label>
        <label className="nvu-arena-check"><input type="checkbox" checked={f.funded} onChange={e => set("funded", e.target.checked)} /><span>Confirmo que o prêmio já foi financiado pelo patrocinador</span></label>
      </> : null}
    </div> : null}
    {error ? <p className="nvu-senior-error" role="alert">{error}</p> : null}
    <div className="nvu-arena-actions">
      <button type="button" className="nvu-senior-mini" disabled={Boolean(busy)} onClick={() => void run(false)}>{busy === "draft" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}Salvar rascunho</button>
      <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={Boolean(busy)} onClick={() => void run(true)}>{busy === "publish" ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : null}Publicar para todos</button>
    </div>
  </div>;
}

/**
 * Painel Sênior › Opções › Eventos da Arena. É o ÚNICO lugar onde eventos oficiais são criados, editados, publicados e cancelados;
 * depois de publicado, o evento aparece para todos os usuários no calendário da Arena NVU.
 */
export function ArenaEventsManagerModal({ onClose }: { onClose: () => void }) {
  const [events, setEvents] = useState<Competition[]>([]), [drafts, setDrafts] = useState<Competition[]>([]), [loaded, setLoaded] = useState(false), [failed, setFailed] = useState(false);
  const [view, setView] = useState<{ kind: "list" } | { kind: "form"; event?: Competition }>({ kind: "list" }), [busy, setBusy] = useState(false), [confirm, setConfirm] = useState("");
  useEffect(() => {
    const stops = [
      competitionService.subscribeEvents({ onData: rows => { setEvents(rows); setLoaded(true); setFailed(false); }, onError: () => { setLoaded(true); setFailed(true); } }),
      competitionService.subscribeEventDrafts({ onData: rows => setDrafts(rows), onError: () => undefined }),
    ];
    return () => stops.forEach(stop => stop());
  }, []);
  const rows = useMemo(() => [...drafts, ...events].sort((a, b) => Number(b.status === "draft") - Number(a.status === "draft") || b.terms.startsAtMs - a.terms.startsAtMs), [drafts, events]);
  const act = async (id: string, work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try { await work(); toast.success(success); setConfirm(""); } catch (e) { toast.error(competitionErrorMessage(e)); } finally { setBusy(false); }
  };
  const editable = (c: Competition) => c.status === "draft" || (c.status === "invited" && c.participantIds.length === 0 && !c.money);
  const cancelable = (c: Competition) => ["draft", "invited", "confirmed"].includes(c.status);

  return <ManagementDialog title={view.kind === "form" ? (view.event ? "Editar evento" : "Novo evento") : "Eventos da Arena"} variant="sheet" busy={busy} onClose={view.kind === "form" ? () => setView({ kind: "list" }) : onClose}>
    <div className="nvu-senior-sheet" data-testid="senior-arena-events-sheet">
      {view.kind === "form" ? <EventForm event={view.event} onBusy={setBusy} onDone={() => setView({ kind: "list" })} /> : <>
        <p className="nvu-senior-note">Só a organização cria eventos, e só por aqui. Depois de publicado, o evento aparece para todos os usuários na Arena NVU, com cartaz, contagem de tempo, progresso e classificação. Só contam viagens do Modo PRO.</p>
        <button type="button" className="nvu-senior-action" data-action="new-event" onClick={() => setView({ kind: "form" })}><CalendarPlus size={22} strokeWidth={1.7} aria-hidden="true" /><span><strong>Novo evento</strong><small>Cartaz, título, descrição, data, horário e duração.</small></span></button>
        {failed ? <p className="nvu-senior-error" role="alert">Não foi possível carregar os eventos agora.</p> : null}
        <div className="nvu-senior-guides">
          {rows.map(c => <div className="nvu-senior-guide nvu-arena-event" key={c.id} data-event={c.id} data-status={c.status}>
            <span className="nvu-arena-thumb">{c.event?.posterUrl ? <img src={c.event.posterUrl} alt="" loading="lazy" /> : <Trophy size={22} strokeWidth={1.5} aria-hidden="true" />}</span>
            <div><strong>{c.title}</strong><small>{fmtDateTime(c.terms.startsAtMs)} · {durationText(durationOf(c.terms.startsAtMs, c.terms.endsAtMs))}</small><small>{stateOf(c)}{c.event ? ` · ${c.participantIds.length}/${c.event.capacity} inscritos` : ""}{c.money?.kind === "event" ? ` · inscrição ${reais(c.money.entryCents)}` : ""}</small></div>
            <div className="nvu-senior-guide-actions">
              {editable(c) ? <button type="button" className="nvu-senior-mini" disabled={busy} onClick={() => setView({ kind: "form", event: c })}>Editar</button> : null}
              {c.status === "draft" ? <button type="button" className="nvu-senior-mini" data-tone="accent" disabled={busy} onClick={() => void act(c.id, () => competitionService.publishEvent(c.id), "Evento publicado. Todos já veem na Arena NVU.")}>Publicar</button> : null}
              {cancelable(c) ? (confirm === c.id
                ? <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={busy} onClick={() => void act(c.id, () => competitionService.cancelEvent(c.id), c.money ? "Evento cancelado. As inscrições voltaram para as carteiras." : "Evento cancelado. Os passes reservados voltaram.")}>Confirmar cancelamento</button>
                : <button type="button" className="nvu-senior-mini" data-tone="danger" disabled={busy} onClick={() => setConfirm(c.id)}>Cancelar</button>) : null}
            </div>
          </div>)}
          {loaded && !rows.length && !failed ? <div className="nvu-senior-empty">Nenhum evento ainda. Toque em “Novo evento” para criar o primeiro.</div> : null}
          {!loaded ? <div className="nvu-senior-empty">Carregando…</div> : null}
        </div>
      </>}
    </div>
  </ManagementDialog>;
}
