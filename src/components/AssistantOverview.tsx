import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { ChevronDown, Lightbulb, Play, Square } from 'lucide-react';
import { assistantRuntime } from '../lib/assistant/runtime';
import { voiceAssistant } from '../lib/voiceAssistant';
import type { BriefKind } from '../lib/assistant/briefing';
import { CONSULT_TITLES, shownItems, type Hero, type Overview, type OverviewItem, type Progress, type Tile } from '../lib/assistant/overview';
import type { Tip } from '../lib/assistant/tips';
import { loadJournal } from '../services/assistantSyncService';
import './AssistantOverview.css';

const KIND_ORDER: BriefKind[] = ['happened', 'status', 'next'];
const clock = (ms: number) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
const pt = (n: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(n);

function Bar({ progress, label }: { progress: Progress; label?: boolean }) {
  const left = Math.max(0, progress.total - progress.done);
  return <div className="nvu-ov-progress" role="img" aria-label={`${progress.done} de ${progress.total} viagens confirmadas`}>
    <span className="nvu-ov-bar"><i style={{ width: `${Math.min(100, progress.pct)}%` }} /></span>
    {label !== false && <small><b>{progress.done}</b> de {progress.total} viagens{left > 0 ? ` · ${left === 1 ? 'falta 1' : `faltam ${left}`}` : ' · meta atingida'}{left > 0 ? ` · ${pt(progress.pct)}%` : ''}</small>}
  </div>;
}
function Facts({ item }: { item: OverviewItem }) {
  const facts = item.facts.filter(f => f.value);
  return facts.length ? <dl className="nvu-ov-facts">{facts.map(f => <div key={f.label} className={f.tone ? `is-${f.tone}` : ''}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl> : null;
}

/** Item no formato único: situação, título, progresso, informações alinhadas e UM botão discreto que abre o registro certo. */
function ItemView({ item, onOpen, primary, showState }: { item: OverviewItem; onOpen: (item: OverviewItem) => void; primary?: boolean; showState: boolean }) {
  const audio = primary ? assistantRuntime.audioOutcome(item.id) : undefined;
  const Tag = primary ? 'article' : 'li';
  return <Tag className={`nvu-ov-item${primary ? ' is-primary' : ''} is-${item.tone}`} data-testid={primary ? 'ov-primary' : 'ov-row'} data-kind={item.kind}>
    <header><span className={`nvu-ov-badge is-${item.tone}`}>{item.badge}</span>
      {showState && item.state === 'new' && <em>Novo</em>}{showState && item.state === 'snoozed' && <em className="is-quiet">Aviso adiado</em>}</header>
    {primary ? <h3>{item.title}</h3> : <strong>{item.title}</strong>}
    {item.progress ? <Bar progress={item.progress} /> : item.detail ? <p>{item.detail}</p> : null}
    <Facts item={item} />
    {item.syncNote && <small className="nvu-ov-warn">{item.syncNote}</small>}
    {audio && <small>{audio.state === 'completed' ? 'Áudio ouvido' : 'Áudio interrompido'} às {clock(audio.at)}</small>}
    <div className="nvu-ov-actions">
      <button type="button" className="nvu-ov-act" onClick={() => onOpen(item)}>{item.actionLabel}<span aria-hidden="true"> ›</span></button>
      {primary && item.reason && <details className="nvu-ov-why"><summary>Por que aparece aqui?</summary><p>{item.reason}</p></details>}
    </div>
  </Tag>;
}

/** Painel da empresa: quatro indicadores. */
function Tiles({ tiles }: { tiles: Tile[] }) {
  return <section className="nvu-ov-tiles" aria-label="Painel da empresa" data-testid="ov-tiles">
    {tiles.map(t => <div key={t.id} className={`nvu-ov-tile is-${t.tone}`} data-tile={t.id}><b>{t.value}</b><span>{t.label}</span></div>)}
  </section>;
}
/** Cartão da operação atual do motorista. */
function HeroCard({ hero, onOpen, item }: { hero: Hero; item: OverviewItem | null; onOpen: (item: OverviewItem) => void }) {
  return <section className={`nvu-ov-hero is-${hero.tone}`} aria-label="Minha operação" data-testid="ov-hero">
    <header><small>Minha operação</small><span className={`nvu-ov-badge is-${hero.tone}`}>{hero.statusLine}</span></header>
    <h3>{hero.title}</h3>
    {hero.progress && <Bar progress={hero.progress} />}
    <dl className="nvu-ov-facts"><div className={`is-${hero.dueTone}`}><dt>Prazo</dt><dd>{hero.dueLabel.replace(/^Prazo /, '')}</dd></div>
      {hero.paceLine && <div><dt>Ritmo</dt><dd>{hero.paceLine.replace(/^Para cumprir o prazo: /, 'Preciso de ')}</dd></div>}</dl>
    {item && <div className="nvu-ov-actions"><button type="button" className="nvu-ov-act" onClick={() => onOpen(item)}>{item.actionLabel}<span aria-hidden="true"> ›</span></button></div>}
  </section>;
}

function TipCard({ tips, role }: { tips: Tip[]; role: 'admin' | 'driver' }) {
  const [index, setIndex] = useState(0), navigate = useNavigate();
  const tip = tips[index % Math.max(1, tips.length)];
  if (!tip) return null;
  return <aside className={`nvu-ov-tip is-${tip.tone}`} aria-label="Dica" data-testid="ov-tip" data-tip={tip.id}>
    <span className="nvu-ov-tip-icon" aria-hidden="true"><Lightbulb size={16} /></span>
    <div>
      <small>{role === 'admin' ? 'Dica de gestão' : 'Dica de viagem'}{tip.kind === 'feature' ? ' · recurso' : ''}</small>
      <strong>{tip.title}</strong><p>{tip.body}</p>
      {tip.evidence.length > 0 && <small className="nvu-ov-tip-evidence">{tip.evidence.join(' · ')}</small>}
      <div className="nvu-ov-tip-actions">
        {tip.action && <button type="button" className="nvu-ov-act" onClick={() => navigate(tip.action!.ref.path, { state: { ...(tip.action!.ref.state ?? {}), returnUrl: '/assistente' } })}>{tip.action.label}<span aria-hidden="true"> ›</span></button>}
        <button type="button" className="nvu-ov-quiet" onClick={() => { assistantRuntime.dismissTip(tip.id); setIndex(0); }}>Entendi</button>
        {tips.length > 1 && <button type="button" className="nvu-ov-quiet" onClick={() => setIndex(index + 1)}>Outra dica ({tips.length - 1})</button>}
      </div>
    </div>
  </aside>;
}

/**
 * As três consultas, com a cara de cada papel: a EMPRESA vê um painel (quatro indicadores + trabalhos com progresso e prazo) e o
 * MOTORISTA vê o cartão da própria operação. Resumo compacto, uma recomendação principal, até duas secundárias e o resto atrás de
 * "Ver mais". Abrir o aplicativo não consome novidades: só o que esta tela MOSTRA (principal + secundárias) vira "apresentado".
 */
export function AssistantOverview({ onDetails }: { onDetails?: () => void }) {
  const navigate = useNavigate();
  const runtime = useSyncExternalStore(assistantRuntime.subscribe, assistantRuntime.getSnapshot, assistantRuntime.getSnapshot);
  const voice = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const scope = assistantRuntime.scope();
  const role = scope?.role === 'admin' ? 'admin' : 'driver', titles = CONSULT_TITLES[role];
  const [kind, setKind] = useState<BriefKind>('next');
  const [open, setOpen] = useState(false), [loadingJournal, setLoadingJournal] = useState(false), [listenNote, setListenNote] = useState('');
  // Contexto novo (outra conta/empresa/papel/simulador): recomeça do zero.
  useEffect(() => { setOpen(false); setListenNote(''); void assistantRuntime.pullMemory(); }, [scope?.accountId, scope?.companyId, scope?.role, scope?.simulatorKey]);
  // "O que aconteceu?": busca o diário durável (só quando a pessoa pede; no máximo uma página) e junta com o que já está carregado.
  useEffect(() => {
    if (kind !== 'happened' || !scope || !runtime.active) return;
    const reference = assistantRuntime.reference();
    if (reference == null) return;
    let cancelled = false; setLoadingJournal(true);
    loadJournal({ role: scope.role, uid: scope.accountId, companyId: scope.companyId, sinceMs: reference })
      .then(page => { if (!cancelled) assistantRuntime.setJournal(page.events, page.coverageSinceMs); })
      .catch(() => { if (!cancelled) assistantRuntime.setJournal([], null); })
      .finally(() => { if (!cancelled) setLoadingJournal(false); });
    return () => { cancelled = true; };
  }, [kind, scope?.accountId, scope?.companyId, scope?.role, runtime.active]);
  const [, setTick] = useState(0);
  useEffect(() => { const timer = window.setInterval(() => setTick(n => n + 1), 30_000); return () => window.clearInterval(timer); }, []);
  const ov: Overview = useMemo(() => assistantRuntime.overview(kind), [kind, runtime.version, runtime.active]);   // eslint-disable-line react-hooks/exhaustive-deps
  const tips = useMemo(() => assistantRuntime.tips(), [runtime.version, runtime.active]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Só o que a tela MOSTROU vira "apresentado"; uma assinatura evita repetir a marcação a cada atualização.
  const signature = `${kind}|${ov.status}|${shownItems(ov).map(i => i.id).join(',')}`;
  useEffect(() => { if (ov.status === 'ok' || (ov.kind === 'happened' && ov.firstUse)) assistantRuntime.presentOverview(ov); }, [signature]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setOpen(false); setListenNote(''); }, [kind]);

  const act = (item: OverviewItem) => {
    const check = assistantRuntime.revalidate(item);
    if (check.ok === false) { toast.info(check.message); return; }
    if (check.note) toast.message(check.note);
    navigate(check.action.path, { state: { ...(check.action.state ?? {}), returnUrl: '/assistente' } });
  };
  const speaking = voice.busy || voice.waiting;
  // Ouvir fica sempre à mão (sem nada a falar, o aviso explica).
  const showListen = speaking || (ov.status !== 'loading' && ov.status !== 'unavailable');   // em qualquer tipo de assistente (interativo ou de consulta) dá para ouvir quando quiser
  const listen = () => {
    if (speaking) { assistantRuntime.stopSpeaking(); return; }
    setListenNote('');
    const { status, uncovered } = assistantRuntime.listenOverview(ov);
    setListenNote(
      status === 'disabled' ? (voice.settings.enabled ? 'O áudio ainda não está disponível nesta tela. Tente de novo em instantes.' : 'Ligue o assistente para ouvir.')   // só pede para ligar quando está mesmo desligado
      : status === 'paused' ? 'O áudio está em pausa enquanto o aplicativo estiver em segundo plano.'
      : status === 'stale' ? 'Este aviso mudou antes de tocar. Atualizei a consulta.'
      : status === 'busy' ? 'Aguarde o aviso do Modo Pro terminar.'
      : status === 'nocoverage' ? 'Ainda não há gravação de áudio para este tipo de aviso. O texto traz os detalhes.'
      : status === 'empty' ? 'Não há nada pendente para falar agora.'
      : uncovered.length ? 'Alguns avisos não têm áudio e ficam só no texto.' : '');
  };
  const refreshing = [...ov.updating, ...(loadingJournal && !ov.updating.includes('histórico') ? ['histórico'] : [])];
  const extra = ov.more.length > 0 || ov.period != null || ov.resolvedRecent.length > 0 || ov.coverage != null;
  const moreCount = ov.more.length, showState = kind === 'next';
  const dashboard = kind === 'status' && ov.status !== 'loading' && (ov.tiles.length > 0 || ov.hero != null);
  // No andamento do motorista o cartão da operação já mostra o trabalho atual: a lista traz só o que é diferente (recebidos, ranking).
  const heroItem = dashboard && ov.hero ? ov.primary : null;
  const list = heroItem ? [...ov.secondary] : ov.secondary;

  return <div className={`nvu-ov is-${role}`} aria-label="Consultas do assistente">
    <div className="nvu-ov-kinds" role="tablist" aria-label="Consulta">
      {KIND_ORDER.map(id => <button key={id} type="button" role="tab" aria-selected={kind === id} className={kind === id ? 'is-on' : ''} onClick={() => setKind(id)}>{titles[id]}</button>)}
    </div>
    <section className={`nvu-ov-head is-${ov.headlineTone}`} data-testid="ov-summary" aria-live="polite">
      <div>{dashboard ? <small>{ov.scopeNote}</small> : <><strong>{ov.status === 'unavailable' ? 'Assistente indisponível' : ov.headline}</strong>{ov.scopeNote && <small>{ov.scopeNote}</small>}</>}</div>
      {showListen && <button type="button" className="nvu-ov-listen" onClick={listen} aria-label={speaking ? 'Parar áudio' : 'Ouvir o resumo'}>{speaking ? <Square size={13} /> : <Play size={13} />}<span>{speaking ? 'Parar' : 'Ouvir'}</span></button>}
    </section>
    {dashboard && ov.tiles.length > 0 && <Tiles tiles={ov.tiles} />}
    {dashboard && ov.hero && <HeroCard hero={ov.hero} item={heroItem} onOpen={act} />}
    {(refreshing.length > 0 || ov.notes.length > 0) && <p className="nvu-ov-note" role="status">{refreshing.length > 0 ? `Atualizando ${refreshing.join(' e ')}… ` : ''}{ov.notes.join(' ')}</p>}
    {ov.status === 'loading' && <p className="nvu-ov-note" role="status">Carregando os dados…</p>}
    {ov.status === 'unavailable' && <p className="nvu-ov-note" role="status">Entre em uma conta e empresa para usar o assistente.</p>}
    {ov.status === 'empty' && ov.emptyText && <p className="nvu-ov-empty" role="status" data-testid="ov-empty">{ov.emptyText}</p>}
    {!heroItem && ov.primary && <ItemView item={ov.primary} onOpen={act} primary showState={showState} />}
    {list.length > 0 && <ul className="nvu-ov-list" aria-label="Também merece atenção">{list.map(item => <ItemView key={item.id} item={item} onOpen={act} showState={showState} />)}</ul>}
    {extra && <button type="button" className="nvu-ov-more" aria-expanded={open} onClick={() => setOpen(v => !v)}><ChevronDown size={14} />{open ? 'Ver menos' : moreCount ? `Ver mais (${moreCount})` : 'Ver mais'}</button>}
    {open && <div className="nvu-ov-extra" data-testid="ov-extra">
      {ov.more.length > 0 && <ul className="nvu-ov-list" aria-label="Demais itens">{ov.more.map(item => <ItemView key={item.id} item={item} onOpen={act} showState={showState} />)}</ul>}
      {kind === 'happened' && ov.more.length > 0 && <p className="nvu-ov-note">Os {ov.more.length} restantes continuam disponíveis: só o que aparece acima foi marcado como apresentado.</p>}
      {ov.period && <section className="nvu-ov-period" aria-label={ov.period.label}><strong>{ov.period.label}</strong>{ov.period.lines.map(line => <span key={line}>{line}</span>)}</section>}
      {ov.resolvedRecent.length > 0 && <section className="nvu-ov-period" aria-label="Resolvidas"><strong>Resolvidas nas últimas 24 h</strong>
        {ov.resolvedRecent.map(r => <span key={r.id}>{r.title}{r.meta ? ` · ${r.meta}` : ''}</span>)}</section>}
      {ov.coverage && <p className="nvu-ov-note" role="note">{ov.coverage}</p>}
    </div>}
    {voice.failed && !speaking && <p className="nvu-ov-note" role="status" data-testid="ov-listen-failed">Não foi possível tocar o áudio agora. Confira o volume e se há uma chamada em andamento, e toque em Ouvir de novo.</p>}
    {listenNote && <p className="nvu-ov-note" role="status" data-testid="ov-listen-note">{listenNote}</p>}
    {tips.length > 0 && ov.status !== 'loading' && <TipCard key={tips.map(t => t.id).join('|')} tips={tips} role={role} />}
    {onDetails && ov.status !== 'unavailable' && <button type="button" className="nvu-ov-link" onClick={onDetails}>Situação detalhada e mensagens</button>}
  </div>;
}
