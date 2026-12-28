import React, { useContext, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { NightSheets } from './common/nightSheets';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, ClipboardCheck, Clock3, ExternalLink, FileSearch, Handshake, MessageCircle, MessageSquare, Mic, Moon, Play, Repeat2, Smartphone, Square, Undo2, UserPlus, Wallet, X } from 'lucide-react';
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
  const night = useContext(NightSheets), skin = className || (night ? 'nvu-gx-sheet nk nk-sheet' : '');
  const id = useId(), ref = useRef<HTMLDivElement>(null), closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const focusTimer = window.setTimeout(() => ref.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener('keydown', onKey, true);
    return () => { window.clearTimeout(focusTimer); document.removeEventListener('keydown', onKey, true); modal.dispose(); };
  }, []);
  return createPortal(<div className={`nvu-voice-sheet-overlay${night ? " dark nvu-night" : ""}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={skin ? `nvu-voice-sheet ${skin}` : "nvu-voice-sheet"} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
      <header className="nvu-voice-sheet-head"><div>{eyebrow && <span className="nvu-voice-sheet-eyebrow">{eyebrow}</span>}<h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="nvu-voice-sheet-close" aria-label="Fechar" onClick={onClose}><X size={16} /></button></header>
      <div className="nvu-voice-sheet-body">{children}</div>
    </div></div>, document.body);
}

const minutesToTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const timeToMinutes = (value: string) => { const [h, m] = value.split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 0; };
const cueText = (cue: string) => isContextCue(cue as never) ? CONTEXT_CATALOG[cue as keyof typeof CONTEXT_CATALOG]?.text ?? cue : (VOICE_CATALOG as Record<string, { text?: string }>)[cue]?.text ?? cue;
const clock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const MAX_VOLUMES = [[1, 'Sem limite'], [0.7, '70%'], [0.5, '50%'], [0.3, '30%']] as const;

/**
 * Tipo de assistente: INTERATIVO fala durante o uso do app (saudação e boletim a cada abertura, avisos, acompanhamento); DE CONSULTA só fala
 * quando a pessoa pede (botão Ouvir da página do assistente). Usado na página e nas Preferências, sempre com o mesmo texto.
 */
export const ASSISTANT_TYPES = [
  { id: 'interactive', title: 'Interativo', hint: 'Fala durante o uso do app: saudação e boletim a cada abertura, avisos e acompanhamento do seu trabalho.' },
  { id: 'query', title: 'De consulta', hint: 'Só fala quando você pede, na página Assistente de voz (botão Ouvir). As confirmações do Modo Pro continuam.' },
] as const;
export function AssistantTypeChoice() {
  const state = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const name = useId(), current = state.settings.assistant;
  return <div className="nvu-pref-types" role="radiogroup" aria-label="Tipo de assistente" data-testid="assistant-type">
    {ASSISTANT_TYPES.map(type => <label key={type.id} className={`nk-cut${current === type.id ? ' is-selected' : ''}`} data-type={type.id}>
      <input type="radio" name={name} value={type.id} checked={current === type.id} onChange={() => voiceAssistant.updateSettings({ assistant: type.id })} />
      {type.id === 'query' ? <MessageCircle size={22} /> : <Mic size={22} />}<strong>{type.title}</strong><small>{type.hint}</small></label>)}
  </div>;
}
/** Escolha entre poucas opções à vista (voz, volume máximo, frequência). */
function Choice<T extends string | number>({ label, value, options, disabled, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; disabled?: boolean; onChange: (value: T) => void;
}) {
  const name = useId();
  return <div className="nk-cut nk-seg" role="radiogroup" aria-label={label}>{options.map(([id, text]) => <label key={id} className={value === id ? 'is-selected' : ''}>
    <input type="radio" name={name} value={id} disabled={disabled} checked={value === id} onChange={() => onChange(id)} />{text}</label>)}</div>;
}
function Range({ label, value, min, disabled, onChange, onRelease, title = 'Volume' }: {
  label: string; value: number; min: number; disabled?: boolean; title?: string; onChange: (value: number) => void; onRelease?: () => void;
}) {
  const percent = Math.round(value * 100);
  return <label className="nvu-pref-range"><span>{title}<output>{percent}%</output></span>
    <input type="range" min={min} max="100" step="5" value={percent} aria-label={label} disabled={disabled} style={{ '--v': `${((percent - min) / (100 - min)) * 100}%` } as React.CSSProperties}
      onChange={event => onChange(Number(event.target.value) / 100)} onPointerUp={onRelease} /></label>;
}
function Toggle({ icon, title, hint, checked, disabled, onChange }: { icon?: React.ReactNode; title: string; hint?: string; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return <label className={`nk-row${disabled ? ' is-off' : ''}`}>{icon}<span><b>{title}</b>{hint && <small>{hint}</small>}</span>
    <input type="checkbox" className="nk-switch" aria-label={title} disabled={disabled} checked={checked} onChange={onChange} /></label>;
}

/** Últimas falas do assistente e por que cada uma aconteceu ("por que falou isso?"). */
function SpokenHistory() {
  const state = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const rows = useMemo(() => voiceAssistant.getHistory(), [state]), [all, setAll] = useState(false);
  if (!rows.length) return <div className="nk-card"><p className="nvu-pref-note">Nada falado ainda neste aparelho.</p></div>;
  return <div className="nk-card"><ul aria-label="Últimas falas">{(all ? rows : rows.slice(0, 3)).map(row => <li key={`${row.at}:${row.cue}`} className="nk-row"><span><b>{cueText(row.cue)}</b><small>{clock(row.at)} · {row.reason}</small></span></li>)}</ul>
    {rows.length > 3 && <button type="button" className="nk-link nk-line nvu-pref-wide" onClick={() => setAll(!all)}>{all ? 'Ver menos' : `Ver todas (${rows.length})`}</button>}</div>;
}

/** Um contexto de aviso: liga/desliga à vista; o volume próprio e o exemplo abrem ao tocar no nome. */
function CategoryRow({ category, open, onToggle, active }: { category: (typeof CATEGORIES_BY_ROLE)['admin'][number]; open: boolean; onToggle: () => void; active: boolean }) {
  const { settings } = voiceAssistant.getSnapshot(), id = useId();
  const on = settings.categories[category.id];
  return <div className={`nvu-pref-cat${on && active ? '' : ' is-off'}`} data-category={category.id}>
    <div className="nk-row"><button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}><b>{category.title}<ChevronDown size={16} aria-hidden="true" /></b><small>{category.hint}</small></button>
      <input type="checkbox" className="nk-switch" aria-label={`Avisos de ${category.title}`} disabled={!active} checked={on}
        onChange={() => voiceAssistant.updateSettings({ categories: { ...settings.categories, [category.id]: !on } })} /></div>
    {open && <div id={id} className="nvu-pref-cat-more">
      <Range title="Volume deste aviso" label={`Volume de ${category.title}`} min={25} value={settings.categoryVolume[category.id]} disabled={!on || !active}
        onChange={volume => voiceAssistant.updateSettings({ categoryVolume: { ...settings.categoryVolume, [category.id]: volume } })} />
      <small>{category.example}</small></div>}
  </div>;
}

/**
 * Preferências do assistente, em seções: Voz e volume · Quando falar · um cartão por contexto de aviso (cada papel vê só os seus,
 * cada um com liga/desliga e volume próprios) · Últimas falas.
 */
export function SettingsPanel() {
  const state = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const { settings } = state, update = voiceAssistant.updateSettings.bind(voiceAssistant);
  const role = assistantRuntime.scope()?.role === 'admin' ? 'admin' : 'driver', categories = CATEGORIES_BY_ROLE[role];
  const query = settings.assistant === 'query';   // consulta: os ajustes de fala automática não se aplicam
  const [open, setOpen] = useState<string>(categories[0].id);
  const [from, to] = [settings.quietHours.from, settings.quietHours.to].map(minutesToTime);
  return <div className="nvu-pref">
    <div>
      <section aria-label="Quando ele fala"><h3 className="nk-sec">Quando ele fala</h3><AssistantTypeChoice />
        {query && <p className="nvu-pref-note" role="note" data-testid="query-note">No assistente de consulta nada fala sozinho: os ajustes de fala automática abaixo só valem no interativo.</p>}</section>
      <section aria-label="Voz e volume"><h3 className="nk-sec">Voz e volume</h3><div className="nk-card nvu-pref-box">
        <Choice label="Voz" value={settings.voice} options={[['male', 'Masculina'], ['female', 'Feminina']]} onChange={voice => update({ voice })} />
        <Range label="Volume do assistente" min={0} value={settings.volume} onChange={volume => update({ volume })} onRelease={() => { if (!state.busy && !state.waiting) voiceAssistant.preview(); }} />
        <button type="button" className="nk-cut nk-btn2" disabled={!settings.enabled || state.busy || state.waiting} onClick={() => voiceAssistant.preview()}>
          <Play size={16} />{state.busy ? 'Reproduzindo…' : state.waiting ? 'Aguardando áudio…' : 'Testar volume'}</button>
        {state.busy && <button type="button" className="nk-link" onClick={() => assistantRuntime.stopSpeaking()}><Square size={13} />Parar reprodução</button>}
        {state.needsInteraction && <p className="nvu-pref-note" role="status">Toque em Testar volume para ativar o som.</p>}
        {state.failed && <p className="nvu-pref-note" role="status">Áudio indisponível. Tente testar o volume novamente.</p>}
        <p className="nvu-pref-label">Volume máximo</p>
        <Choice label="Volume máximo do assistente" value={settings.maxVolume} options={MAX_VOLUMES} onChange={maxVolume => update({ maxVolume })} />
        <p className="nvu-pref-note">Abaixo de 50% a voz fica bem baixa. Ajuste junto com o volume do aparelho.</p>
      </div></section>
      <section aria-label="Frequência"><h3 className="nk-sec">Frequência</h3><div className="nk-card">
        <div className="nvu-pref-box"><Choice label="Frequência do assistente" value={settings.mode} options={[['complete', 'Completo'], ['quiet', 'Discreto']]} disabled={query} onChange={mode => update({ mode })} />
          <p className="nvu-pref-note">{settings.mode === 'quiet' ? 'Saudações e alertas essenciais.' : 'Saudações e eventos confirmados, com intervalos.'}</p></div>
        <Toggle title="Acompanhamento contextual" hint={`Fala sozinho sobre trabalho, prazo e ${role === 'admin' ? 'empresa' : 'a sua operação'}`} checked={settings.context} disabled={query} onChange={() => update({ context: !settings.context })} />
        <label className={`nk-row${query ? ' is-off' : ''}`}><span><b>Falas por hora</b><small>Não conta o que você pede nem as confirmações do Modo Pro</small></span>
          <select aria-label="Limite de falas automáticas por hora" disabled={query} value={settings.hourlyLimit} onChange={event => update({ hourlyLimit: Number(event.target.value) })}>
            {HOURLY_LIMITS.map(value => <option key={value} value={value}>{value === 0 ? 'Sem limite' : `Até ${value}`}</option>)}</select></label>
        <Toggle icon={<Moon size={20} />} title="Horário de silêncio" hint={settings.quietHours.enabled ? `Das ${from} às ${to}, só avisos críticos e o Modo Pro` : 'Desligado: pode falar a qualquer hora'} checked={settings.quietHours.enabled} disabled={query}
          onChange={() => update({ quietHours: { ...settings.quietHours, enabled: !settings.quietHours.enabled } })} />
        {settings.quietHours.enabled && <div className="nvu-pref-times">
          <label>Das<input type="time" aria-label="Início do silêncio" value={from} onChange={event => update({ quietHours: { ...settings.quietHours, from: timeToMinutes(event.target.value) } })} /></label>
          <label>Até<input type="time" aria-label="Fim do silêncio" value={to} onChange={event => update({ quietHours: { ...settings.quietHours, to: timeToMinutes(event.target.value) } })} /></label></div>}
        <Toggle icon={<Smartphone size={20} />} title="Respeitar o celular" hint="Não fala em chamada; no silencioso, só o Modo Pro" checked={settings.respectPhone} onChange={() => update({ respectPhone: !settings.respectPhone })} />
        <NativeProStatus />
      </div></section>
    </div><div>
      <section aria-label="O que ele avisa"><h3 className="nk-sec">O que ele avisa</h3><div className="nk-card">
        {categories.map(category => <CategoryRow key={category.id} category={category} active={settings.context && !query} open={open === category.id} onToggle={() => setOpen(open === category.id ? '' : category.id)} />)}
      </div><p className="nvu-pref-note">Aviso desligado fica só sem voz: continua na tela.</p></section>
      <section aria-label="Últimas falas"><h3 className="nk-sec">Últimas falas</h3><SpokenHistory /></section>
      <p className="nvu-pref-note">Os ajustes ficam salvos na sua conta.</p>
    </div>
  </div>;
}

/** Android: o último aviso do Modo Pro (com o jogo à frente) e o motivo de ter falado ou ficado quieto. */
function NativeProStatus() {
  const [status, setStatus] = useState<NativeVoiceStatus | null>(null);
  useEffect(() => { let alive = true; void readNativeVoiceStatus().then(value => { if (alive) setStatus(value); }); return () => { alive = false; }; }, []);
  if (!status) return null;
  const when = status.lastDecisionAt > 0 ? new Date(status.lastDecisionAt).toLocaleString('pt-BR') : '';
  return <p className="nvu-pref-note nk-line" role="status" data-testid="pro-voice-status">Modo Pro (jogo à frente): {status.lastDecision ? `${status.lastDecision} (${when})` : 'ainda sem aviso neste celular.'}</p>;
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
