import React, { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Check, ClipboardCheck, Clock3, ExternalLink, FileSearch, Handshake, MessageSquare, Play, Repeat2, Square, Undo2, UserPlus, Wallet, X } from 'lucide-react';
import { readNativeVoiceStatus, voiceAssistant, type NativeVoiceStatus } from '../lib/voiceAssistant';
import { HOURLY_LIMITS } from '../lib/voiceAssistantCore';
import { VOICE_CATALOG } from '../lib/voiceCatalog';
import { CONTEXT_CATALOG, isContextCue } from '../lib/assistant/contextCatalog';
import { assistantRuntime } from '../lib/assistant/runtime';
import { CATEGORIES_BY_ROLE } from '../lib/assistant/categories';
import { formatSpan, type Digest, type SituationCard } from '../lib/assistant/situation';
import { batchGroups, cardActionsOf, nudgeLine, type CardButtonId } from '../lib/assistant/cardActions';
import { registerOptionModal } from '../lib/optionModalStack';
import './VoiceAssistantSettings.css';

/** Tela inferior do assistente (mesmo padrão dos seletores do app: trava a rolagem, Esc e botão Voltar fecham). */
export function Sheet({ title, subtitle, onClose, children, className, eyebrow }: {
  title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; /** classe extra da folha (tema de uma página) */ className?: string; /** linha curta acima do título */ eyebrow?: string;
}) {
  const id = useId(), ref = useRef<HTMLDivElement>(null), closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const focusTimer = window.setTimeout(() => ref.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener('keydown', onKey, true);
    return () => { window.clearTimeout(focusTimer); document.removeEventListener('keydown', onKey, true); modal.dispose(); };
  }, []);
  return createPortal(<div className="nvu-voice-sheet-overlay" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={className ? `nvu-voice-sheet ${className}` : "nvu-voice-sheet"} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
      <header className="nvu-voice-sheet-head"><div>{eyebrow && <span className="nvu-voice-sheet-eyebrow">{eyebrow}</span>}<h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="nvu-voice-sheet-close" aria-label="Fechar" onClick={onClose}><X size={16} /></button></header>
      <div className="nvu-voice-sheet-body">{children}</div>
    </div></div>, document.body);
}

const minutesToTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const timeToMinutes = (value: string) => { const [h, m] = value.split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 0; };
const cueText = (cue: string) => isContextCue(cue as never) ? CONTEXT_CATALOG[cue as keyof typeof CONTEXT_CATALOG]?.text ?? cue : (VOICE_CATALOG as Record<string, { text?: string }>)[cue]?.text ?? cue;
const clock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const MAX_VOLUMES = [[1, 'Sem limite'], [0.7, 'Até 70%'], [0.5, 'Até 50%'], [0.3, 'Até 30%']] as const;

/**
 * Tipo de assistente: INTERATIVO fala durante o uso do app (saudação e boletim a cada abertura, avisos, acompanhamento); DE CONSULTA só fala
 * quando a pessoa pede (botão Ouvir da página do assistente). Usado na página e nas Preferências, sempre com o mesmo texto.
 */
export const ASSISTANT_TYPES = [
  { id: 'interactive', title: 'Interativo', hint: 'Fala durante o uso do app: saudação e boletim a cada abertura, avisos e acompanhamento do seu trabalho.' },
  { id: 'query', title: 'De consulta', hint: 'Só fala quando você pede, na página Assistente de voz (botão Ouvir). As confirmações do Modo Pro continuam.' },
] as const;
export function AssistantTypeChoice({ compact }: { compact?: boolean }) {
  const state = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const name = useId(), current = state.settings.assistant;
  return <fieldset className={`nvu-voice-type${compact ? ' is-compact' : ''}`} data-testid="assistant-type"><legend>Tipo de assistente</legend>
    <div className="nvu-voice-choice nvu-voice-choice-type" role="radiogroup" aria-label="Tipo de assistente">
      {ASSISTANT_TYPES.map(type => <label key={type.id} className={current === type.id ? 'is-selected' : ''} data-type={type.id}>
        <input type="radio" name={name} value={type.id} checked={current === type.id} onChange={() => voiceAssistant.updateSettings({ assistant: type.id })} />
        <strong>{type.title}</strong>{!compact && <small>{type.hint}</small>}</label>)}
    </div>
    {compact && <p className="nvu-voice-hint">{ASSISTANT_TYPES.find(type => type.id === current)?.hint}</p>}
  </fieldset>;
}

/** Últimas falas do assistente e por que cada uma aconteceu ("por que falou isso?"). */
function SpokenHistory() {
  const state = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const rows = useMemo(() => voiceAssistant.getHistory(), [state]);
  return <details className="nvu-voice-history"><summary>Últimas falas ({rows.length})</summary>
    {rows.length === 0 ? <p className="nvu-voice-hint">Nada falado ainda neste aparelho.</p>
      : <ul className="nvu-voice-plain" aria-label="Últimas falas">{rows.map(row => <li key={`${row.at}:${row.cue}`}><span><strong>{cueText(row.cue)}</strong><small>{clock(row.at)} · {row.reason}</small></span></li>)}</ul>}
  </details>;
}

/**
 * Preferências do assistente, em seções: Voz e volume · Quando falar · um cartão por contexto de aviso (cada papel vê só os seus,
 * cada um com liga/desliga e volume próprios) · Últimas falas.
 */
export function SettingsPanel() {
  const state = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const radioName = useId(), { settings } = state;
  const role = assistantRuntime.scope()?.role === 'admin' ? 'admin' : 'driver';
  const query = settings.assistant === 'query';   // consulta: os ajustes de fala automática não se aplicam
  return <div className="nvu-voice-panel nvu-pref">
    <section className="nvu-pref-section" aria-label="Tipo de assistente"><h3>Tipo de assistente</h3>
      <AssistantTypeChoice />
      <p className="nvu-voice-hint">Os ajustes ficam salvos na sua conta, inclusive o volume.</p>
    </section>
    <section className="nvu-pref-section" aria-label="Voz e volume"><h3>Voz e volume</h3>
      <fieldset><legend>Voz</legend><div className="nvu-voice-choice">
        {(['male', 'female'] as const).map(voice => <label key={voice} className={settings.voice === voice ? 'is-selected' : ''}>
          <input type="radio" name={radioName} value={voice} checked={settings.voice === voice} onChange={() => voiceAssistant.updateSettings({ voice })} />
          {voice === 'male' ? 'Masculina' : 'Feminina'}</label>)}
      </div></fieldset>
      <label className="nvu-voice-volume"><span>Volume <output>{Math.round(settings.volume * 100)}%</output></span>
        <input type="range" min="0" max="100" step="5" value={Math.round(settings.volume * 100)} aria-label="Volume do assistente"
          onChange={event => voiceAssistant.updateSettings({ volume: Number(event.target.value) / 100 })}
          onPointerUp={() => { if (!state.busy && !state.waiting) voiceAssistant.preview(); }} /></label>
      <button type="button" className="nvu-voice-preview" disabled={!settings.enabled || state.busy || state.waiting} onClick={() => voiceAssistant.preview()}>
        <Play size={13} />{state.busy ? 'Reproduzindo…' : state.waiting ? 'Aguardando áudio…' : 'Testar volume'}</button>
      <p className="nvu-voice-hint">O volume segue uma curva suave: abaixo de 50% a voz fica bem baixa. Use "Testar volume" para ajustar com o volume do aparelho.</p>
      <label className="nvu-voice-mode">Volume máximo<select aria-label="Volume máximo do assistente" value={settings.maxVolume} onChange={event => voiceAssistant.updateSettings({ maxVolume: Number(event.target.value) })}>
        {MAX_VOLUMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      {state.needsInteraction && <p className="nvu-voice-hint" role="status">Toque em Testar volume para ativar o som.</p>}
      {state.failed && <p className="nvu-voice-hint" role="status">Áudio indisponível. Tente testar o volume novamente.</p>}
      {state.busy && <button type="button" className="nvu-voice-preview nvu-voice-stop" onClick={() => assistantRuntime.stopSpeaking()}><Square size={12} />Parar reprodução</button>}
    </section>
    <section className="nvu-pref-section" aria-label="Quando falar"><h3>Quando falar</h3>
      {query && <p className="nvu-voice-hint" role="note" data-testid="query-note">No assistente de consulta nada fala sozinho: os ajustes de fala automática abaixo só valem no interativo.</p>}
      <label className="nvu-voice-mode">Modo<select aria-label="Frequência do assistente" disabled={query && settings.enabled} value={settings.enabled ? settings.mode : 'disabled'}
        onChange={event => voiceAssistant.updateSettings(event.target.value === 'disabled' ? { enabled: false } : { enabled: true, mode: event.target.value === 'quiet' ? 'quiet' : 'complete' })}>
        <option value="complete">Completo</option><option value="quiet">Discreto</option><option value="disabled">Desativado</option></select></label>
      <p className="nvu-voice-hint">{settings.mode === 'quiet' ? 'Saudações e alertas essenciais.' : 'Saudações e eventos confirmados, com intervalos.'}</p>
      <div className="nvu-voice-quiet" aria-label="Horário de silêncio">
        <label className="nvu-voice-check"><input type="checkbox" disabled={query} checked={settings.quietHours.enabled} onChange={() => voiceAssistant.updateSettings({ quietHours: { ...settings.quietHours, enabled: !settings.quietHours.enabled } })} />
          <span>Horário de silêncio<small>Nesse período só falam avisos críticos e as confirmações do Modo Pro; o resto fica na tela</small></span></label>
        {settings.quietHours.enabled && <div className="nvu-voice-quiet-times">
          <label>Das<input type="time" aria-label="Início do silêncio" value={minutesToTime(settings.quietHours.from)} onChange={event => voiceAssistant.updateSettings({ quietHours: { ...settings.quietHours, from: timeToMinutes(event.target.value) } })} /></label>
          <label>Até<input type="time" aria-label="Fim do silêncio" value={minutesToTime(settings.quietHours.to)} onChange={event => voiceAssistant.updateSettings({ quietHours: { ...settings.quietHours, to: timeToMinutes(event.target.value) } })} /></label></div>}
      </div>
      <label className="nvu-voice-mode">Falas automáticas por hora<select aria-label="Limite de falas automáticas por hora" disabled={query} value={settings.hourlyLimit} onChange={event => voiceAssistant.updateSettings({ hourlyLimit: Number(event.target.value) })}>
        {HOURLY_LIMITS.map(value => <option key={value} value={value}>{value === 0 ? 'Sem limite' : `No máximo ${value}`}</option>)}</select></label>
      <p className="nvu-voice-hint">Não conta o que você pede, o exemplo nem as confirmações do Modo Pro.</p>
      <label className="nvu-voice-check"><input type="checkbox" checked={settings.respectPhone} onChange={() => voiceAssistant.updateSettings({ respectPhone: !settings.respectPhone })} />
        <span>Respeitar o celular<small>Android: não fala em chamada; no silencioso ou Não perturbe só as confirmações do Modo Pro</small></span></label>
      <label className="nvu-voice-check"><input type="checkbox" disabled={query} checked={settings.context} onChange={() => voiceAssistant.updateSettings({ context: !settings.context })} />
        <span>Acompanhamento contextual<small>Fala sozinho sobre trabalho, prazo e {role === 'admin' ? 'empresa' : 'a sua operação'}</small></span></label>
      <NativeProStatus />
    </section>
    <section className="nvu-pref-section" aria-label="O que o assistente avisa"><h3>O que o assistente avisa</h3>
      <p className="nvu-voice-hint">Categorias desligadas só ficam sem voz: tudo continua aparecendo nas consultas.</p>
      {CATEGORIES_BY_ROLE[role].map(category => {
        const on = settings.categories[category.id], volume = settings.categoryVolume[category.id];
        return <div key={category.id} className={`nvu-pref-cat${on && settings.context && !query ? '' : ' is-off'}`} data-category={category.id}>
          <header><div><strong>{category.title}</strong><small>{category.hint}</small></div>
            <label className="nvu-voice-check"><input type="checkbox" aria-label={`Avisos de ${category.title}`} disabled={!settings.context || query} checked={on}
              onChange={() => voiceAssistant.updateSettings({ categories: { ...settings.categories, [category.id]: !on } })} /><span>{on ? 'Ligado' : 'Desligado'}</span></label></header>
          <label className="nvu-voice-volume"><span>Volume <output>{Math.round(volume * 100)}%</output></span>
            <input type="range" min="25" max="100" step="5" value={Math.round(volume * 100)} aria-label={`Volume de ${category.title}`} disabled={!on || !settings.context || query}
              onChange={event => voiceAssistant.updateSettings({ categoryVolume: { ...settings.categoryVolume, [category.id]: Number(event.target.value) / 100 } })} /></label>
          <small>{category.example}</small>
        </div>;
      })}
    </section>
    <section className="nvu-pref-section" aria-label="Histórico"><h3>Histórico</h3><SpokenHistory /></section>
  </div>;
}

/** Android: o último aviso do Modo Pro (com o jogo à frente) e o motivo de ter falado ou ficado quieto. */
function NativeProStatus() {
  const [status, setStatus] = useState<NativeVoiceStatus | null>(null);
  useEffect(() => { let alive = true; void readNativeVoiceStatus().then(value => { if (alive) setStatus(value); }); return () => { alive = false; }; }, []);
  if (!status) return null;
  const when = status.lastDecisionAt > 0 ? new Date(status.lastDecisionAt).toLocaleString('pt-BR') : '';
  return <p className="nvu-voice-hint" role="status" data-testid="pro-voice-status">Modo Pro (jogo à frente): {status.lastDecision ? `${status.lastDecision} (${when})` : 'ainda sem aviso neste celular.'}</p>;
}

const TAG_CLASS: Record<1 | 2 | 3, string> = { 3: 'is-high', 2: 'is-mid', 1: 'is-low' };

const BUTTON_ICON: Record<CardButtonId, React.ReactNode> = {
  nudge: <MessageSquare size={14} />, open: <ExternalLink size={14} />, reassign: <Repeat2 size={14} />, designate: <UserPlus size={14} />,
  analyze: <FileSearch size={14} />, respond: <Handshake size={14} />, pay: <Wallet size={14} />,
};

/** Cartão da Situação: botão principal conforme o tipo e o contexto; adiar com sentido ("até avançar" nos trabalhos). */
function CardView({ card, onCompose, viewer }: { card: SituationCard; onCompose?: (card: SituationCard) => void; viewer: 'admin' | 'driver' }) {
  const navigate = useNavigate();
  const { buttons, snooze } = cardActionsOf(card, viewer);
  const nudged = nudgeLine(card, Date.now(), formatSpan);
  const run = (id: CardButtonId) => { if (id === 'nudge') onCompose?.(card); else navigate(card.action.path, { state: card.action.state }); };
  return <li className="nvu-voice-card">
    <div className="nvu-voice-card-head"><span className={`nvu-voice-tag ${TAG_CLASS[card.severity]}`}>{card.tag}</span></div>
    <strong>{card.title}</strong>
    {card.lines.filter(Boolean).map(line => <span key={line}>{line}</span>)}
    {nudged && <span className="nvu-voice-nudged">{nudged}</span>}
    {card.reassignSuggested && <span className="nvu-voice-nudged is-warn">Duas cobranças sem avanço: vale passar o trabalho a outro motorista.</span>}
    <div className="nvu-voice-card-actions">
      <div className="nvu-voice-card-row" data-count={buttons.length}>
        {buttons.map(button => <button key={button.id} type="button" className={`nvu-voice-open${button.primary ? ' is-primary' : ''}`} onClick={() => run(button.id)}>{BUTTON_ICON[button.id]}<span>{button.label}</span></button>)}
      </div>
      {card.category && <div className="nvu-voice-card-row" data-count={snooze ? 2 : 1}>
        <button type="button" className="nvu-voice-open is-quiet" onClick={() => assistantRuntime.acknowledge(card.category!, card.entityId)}><Check size={14} /><span>Estou ciente</span></button>
        {snooze && <button type="button" className="nvu-voice-open is-quiet" onClick={() => assistantRuntime.snoozeCard(card)}><Clock3 size={14} /><span>{snooze.label}</span></button>}
      </div>}
    </div>
  </li>;
}

function DigestView({ digest }: { digest: Digest }) {
  return <div className="nvu-voice-digest" aria-label={`Resumo: ${digest.label}`}>
    <div className="nvu-voice-digest-grid">
      <div><b>{digest.completed}</b><small>concluídos</small></div><div><b>{digest.onTime}</b><small>no prazo</small></div><div><b>{digest.late}</b><small>fora do prazo</small></div>
      <div><b>{digest.activeNow}</b><small>em andamento</small></div><div><b>{digest.overdueNow}</b><small>vencidos agora</small></div><div><b>{digest.stalledNow}</b><small>sem avanço agora</small></div>
    </div>
    {digest.noDeadline > 0 && <p className="nvu-voice-hint">{digest.noDeadline} concluído(s) sem prazo comparável.</p>}
    {digest.mostStalled.length > 0 && <><small className="nvu-voice-section">Mais tempo sem avanço agora</small>
      <ul className="nvu-voice-plain">{digest.mostStalled.map(row => <li key={row.name + row.span}><strong>{row.name}</strong><span>{row.span} sem avanço</span></li>)}</ul></>}
    <p className="nvu-voice-hint">{digest.note}</p>
  </div>;
}

/** Situação agora: cartões específicos, resumo do dia/7 dias, adiados. Usado na página do assistente. */
export function SituationPanel({ onCompose, onBatch }: { onCompose?: (card: SituationCard) => void; onBatch?: (cards: SituationCard[]) => void }) {
  const runtime = useSyncExternalStore(assistantRuntime.subscribe, assistantRuntime.getSnapshot, assistantRuntime.getSnapshot);
  const voice = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const scope = assistantRuntime.scope(), admin = scope?.role === 'admin';
  const [tab, setTab] = useState<'now' | 'day' | 'week'>('now');
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [said, setSaid] = useState('');
  const situation = useMemo(() => assistantRuntime.situation(), [runtime.version]);
  // A lista de adiados fecha sozinha quando esvazia (não reabre aberta no próximo adiamento).
  useEffect(() => { if (situation && situation.snoozed.length === 0) setShowSnoozed(false); }, [situation]);
  const digest = useMemo(() => (admin && tab !== 'now' ? assistantRuntime.digest(tab) : null), [admin, tab, runtime.version]);
  // O relógio local reavalia "há quanto tempo" sem consulta nova.
  const [, setTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setTick(n => n + 1), 30_000); return () => window.clearInterval(timer); }, []);
  return <div className="nvu-voice-panel">
    {admin && <div className="nvu-voice-tabs" role="tablist" aria-label="Período">
      {([['now', 'Agora'], ['day', 'Hoje'], ['week', '7 dias']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-selected' : ''} onClick={() => setTab(id)}>{label}</button>)}
    </div>}
    {tab !== 'now' && digest && <DigestView digest={digest} />}
    {tab !== 'now' && !digest && <p className="nvu-voice-hint" role="status">Os dados ainda estão carregando.</p>}
    {tab === 'now' && <>
      {situation?.status === 'ok' && <div className="nvu-voice-summary-now">
        <button type="button" className="nvu-voice-preview" disabled={!voice.settings.enabled || voice.busy} onClick={() => {
          const { result } = assistantRuntime.request(admin ? 'attention' : 'work');
          setSaid(result === 'started' ? '' : result === 'empty' ? 'Nada para falar agora.' : result === 'busy' ? 'Aguarde a fala atual terminar.' : result === 'loading' ? 'Os dados ainda estão carregando.' : result === 'disabled' ? 'Ligue o assistente para ouvir.' : result === 'paused' ? 'O áudio está em pausa com o aplicativo em segundo plano.' : result === 'stale' ? 'O resumo mudou antes de tocar. Tente de novo.' : 'Resumo indisponível agora.');
        }}><Play size={13} />Resumo agora</button>
        {said && <small role="status">{said}</small>}
      </div>}
      {!situation && <p className="nvu-voice-hint" role="status">Entre em uma conta com empresa ativa para ver a situação.</p>}
      {situation?.status === 'loading' && <p className="nvu-voice-hint" role="status">{situation.note || 'Os dados ainda estão carregando.'}</p>}
      {situation?.status === 'ok' && <>
        {situation.cards.length === 0 && <p className="nvu-voice-empty" role="status">{situation.note ? 'Nada pedindo atenção até agora.' : 'Nada pedindo atenção agora.'}</p>}
        {admin && onBatch && batchGroups(situation.cards).map(group => <div key={group.kind} className="nvu-voice-batch" role="group" aria-label={`Cobrança em lote: ${group.label}`}>
          <span><strong>{group.label}</strong><small>Cada motorista recebe uma mensagem própria.</small></span>
          <button type="button" className="nvu-voice-open is-primary" onClick={() => onBatch(group.cards)}><MessageSquare size={14} /><span>Cobrar todos</span></button></div>)}
        {situation.cards.length > 0 && <ul className="nvu-voice-cards" aria-label="Pontos de atenção">{situation.cards.map(card => <CardView key={card.id} card={card} viewer={admin ? 'admin' : 'driver'} onCompose={admin ? onCompose : undefined} />)}</ul>}
        {situation.note && <p className="nvu-voice-hint" role="status">{situation.note}</p>}
        {situation.snoozed.length > 0 && <div className="nvu-voice-snoozed">
          <button type="button" className="nvu-voice-link" aria-expanded={showSnoozed} onClick={() => setShowSnoozed(!showSnoozed)}>{situation.snoozed.length} item(ns) adiado(s)</button>
          {showSnoozed && <ul className="nvu-voice-plain">{situation.snoozed.map(item => <li key={item.category + item.entityId}><span><strong>{item.label}</strong>{item.until > 0 && <small>volta em {formatSpan(item.until - Date.now())}</small>}</span>
            <button type="button" className="nvu-voice-open is-quiet" onClick={() => assistantRuntime.restore(item.category, item.entityId)}><Undo2 size={12} />Mostrar de novo</button></li>)}</ul>}
        </div>}
      </>}
      {runtime.lastNotice && <div className="nvu-voice-last" aria-label="Último aviso"><small>Último aviso falado</small><span>{runtime.lastNotice.text}</span></div>}
      {voice.busy && <button type="button" className="nvu-voice-preview nvu-voice-stop" onClick={() => assistantRuntime.stopSpeaking()}><Square size={12} />Parar reprodução</button>}
    </>}
  </div>;
}
