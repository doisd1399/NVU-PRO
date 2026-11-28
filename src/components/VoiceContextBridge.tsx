import { pullAssistantMemory, pushAssistantMemory } from '../services/assistantSyncService';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { subscribeRecentUnlocks } from '../services/achievementsService';
import { unlockLabel } from '../lib/achievements/catalog';
import { useSessionStore, useOperationalStore } from '../context/AppContext';
import { useCompanyStore } from '../context/CompanyContext';
import { assistantRuntime } from '../lib/assistant/runtime';
import type { SourceName } from '../lib/assistant/engine';
import { VOICE_OBSERVATION_EVENT, type VoiceObservation } from '../lib/voiceEventSource';
import { SyncManager } from '../services/syncManager';
import { onAuthTeardown } from '../lib/authLifecycle';
import { voiceAssistant } from '../lib/voiceAssistant';
import { rewardService } from '../services/rewardService';
import { rankingStandingService } from '../services/rankingStandingService';
import { formatDriverName } from '../lib/utils';
import { resolveSimulatorId } from '../lib/resolveSimulator';

/**
 * Alimenta o assistente contextual com as MESMAS fontes que as telas já carregam (store de trabalhos, vínculos e as observações
 * emitidas pelos serviços existentes). Não abre assinaturas nem consulta o servidor. O relógio local só reavalia dados em memória.
 */
export function VoiceContextBridge() {
  const { currentUser, activeRole } = useSessionStore();
  const { jobs, jobsReady, users, simulators } = useOperationalStore();
  const { activeCompanyId, companies, allCompanyMembers, allCompanyMembersReady } = useCompanyStore();
  const uid = currentUser?.id || '', companyId = activeCompanyId || '';
  const role = activeRole === 'admin' ? 'admin' : 'driver';
  const company = companies.find(row => row.id === companyId);
  const simulatorKey = String(company?.simulatorId || company?.simulatorName || '');
  // O simulador dos trabalhos é comparado pelo identificador canônico (o mesmo da Central): a empresa pode guardar um apelido ou id antigo
  // ("GTO", "gto", id do catálogo) e o trabalho outro; comparar só o texto escondia todos os trabalhos (principalmente no painel Sênior,
  // onde a empresa vista não é a do próprio usuário).
  const canonicalSimulator = useMemo(() => (company ? resolveSimulatorId(company, simulators as any[], companies as any[]) : ''), [company, simulators, companies]);
  const sameSimulator = useRef<(value: string) => boolean>(() => false);
  sameSimulator.current = (value: string) => {
    if (!canonicalSimulator || canonicalSimulator === 'all') return true;
    const row = resolveSimulatorId(value, simulators as any[], companies as any[]);
    return !row || row === canonicalSimulator;
  };
  const location = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate); navigateRef.current = navigate;
  // A cada NOVA ABERTURA do app (partida ou volta depois de alguns minutos fora) a sessão de voz muda: boletim, pagamentos e ranking valem de novo.
  const sessionId = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSessionId, voiceAssistant.getSessionId);
  const paymentsRead = useRef(new Set<string>());
  const standingRead = useRef(new Set<string>());
  // Boletim: Central do empresário (aba Operações) ou área do motorista. Uma vez por abertura do app; navegar de volta com o app aberto não repete.
  const tab = String((location.state as { activeTab?: string } | null)?.activeTab || 'operations');
  const eligible = role === 'admin' ? ['/admin', '/admin/fleet'].includes(location.pathname) && tab === 'operations' : location.pathname.startsWith('/driver');
  const latest = useRef({ jobs, jobsReady });
  // Parcerias chegam por lado (contratante / executora): o assistente vê a união, nunca só uma das metades.
  const partnershipSides = useRef(new Map<string, Record<string, any>[]>());
  latest.current = { jobs, jobsReady };
  const eligibleRef = useRef(eligible); eligibleRef.current = eligible;

  // Contexto: conta + papel + empresa + simulador. Mudou algum? Outro motor, outra memória, fila limpa.
  useEffect(() => {
    partnershipSides.current.clear();
    assistantRuntime.configure(uid && companyId && activeRole ? { accountId: uid, role, companyId, simulatorKey } : null, {
      online: () => navigator.onLine !== false,
      pendingSync: jobId => { try { return SyncManager.getPendingRegistrationIds(jobId).length; } catch { return 1; /* desconhecido = não afirmar inatividade */ } },
      sync: { pull: pullAssistantMemory, push: pushAssistantMemory },
      sameSimulator: value => sameSimulator.current(value),
      // Conquista nova com a frase ainda sem gravação: aviso na tela (a voz só fala quando o MP3 existir).
      textNotice: ({ key, text, action }) => {
        const unlockId = key.split('|')[1] || '', cut = unlockId.lastIndexOf('_');
        const label = cut > 0 ? unlockLabel(unlockId.slice(0, cut), Number(unlockId.slice(cut + 1))) : '';
        toast(text, { description: label || undefined, duration: 9000, action: { label: 'Ver', onClick: () => navigateRef.current(action.path, action.state ? { state: action.state } : undefined) } });
      },
    });
    const off = onAuthTeardown(() => assistantRuntime.configure(null));
    return () => { off(); };
  }, [uid, companyId, role, activeRole, simulatorKey]);

  useEffect(() => {
    const sync = () => assistantRuntime.setBulletinContext(Boolean(uid && companyId && eligible), voiceAssistant.getSessionId());
    sync();
    // Voltar ao app depois de alguns minutos fora abre uma nova sessão de voz: o boletim vale de novo.
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [uid, companyId, eligible, role, sessionId]);
  // Pagamentos pendentes: leitura única por abertura, só quando o empresário abre a Central (para "em ordem" ser verdadeiro).
  useEffect(() => {
    if (role !== 'admin' || !uid || !companyId || !eligible) return;
    const key = `${companyId}|${voiceAssistant.getSessionId()}`;
    if (paymentsRead.current.has(key)) return;
    paymentsRead.current.add(key); void rewardService.readPendingPaymentsOnce(companyId);
  }, [role, uid, companyId, eligible, sessionId]);
  // Nomes curtos dos motoristas, só para a tela (o áudio nunca fala nomes).
  useEffect(() => { assistantRuntime.setDirectory((users as Array<{ id?: string; name?: string }>).map(user => [String(user.id || ''), formatDriverName(user.name)] as [string, string])); }, [users]);
  // Posição no ranking: leitura única por abertura no servidor (agregado oficial), sem depender de abrir a tela de Ranking.
  // Sem simulador do cadastro da empresa não há o que perguntar: fica em silêncio.
  useEffect(() => {
    if (!uid || !companyId || !eligible || !simulatorKey || navigator.onLine === false) return;
    const key = `${uid}|${companyId}|${role}|${simulatorKey}|${voiceAssistant.getSessionId()}`;
    if (standingRead.current.has(key)) return;
    standingRead.current.add(key);
    void rankingStandingService.readOnce({ subject: role === 'admin' ? 'company' : 'driver', companyId, simulatorKey, periodType: 'semana' });
  }, [role, uid, companyId, simulatorKey, eligible, sessionId]);
  const pushJobs = () => assistantRuntime.ingest('jobs', { loaded: latest.current.jobsReady, rows: latest.current.jobs as Record<string, any>[], synchronized: navigator.onLine !== false });
  useEffect(() => { pushJobs(); }, [jobs, jobsReady, uid, companyId, role, simulatorKey, canonicalSimulator]);
  useEffect(() => { assistantRuntime.ingest('members', { loaded: allCompanyMembersReady, rows: allCompanyMembers as Record<string, any>[] }); },
    [allCompanyMembers, allCompanyMembersReady, uid, companyId, role, simulatorKey]);

  // Conquistas do perfil em uso (motorista: as dele; empresa: as da empresa). Só o que o servidor confirmou entra: a abertura é a referência
  // silenciosa e só um desbloqueio NOVO (não retroativo) vira aviso.
  useEffect(() => {
    if (!uid || !companyId || !activeRole) return;
    return subscribeRecentUnlocks(role === 'admin' ? 'company' : 'driver', role === 'admin' ? companyId : uid,
      (rows, fromCache) => { if (!fromCache) assistantRuntime.ingest('achievements', { loaded: true, rows: rows as unknown as Record<string, any>[] }); }, () => undefined);
  }, [uid, companyId, role, activeRole]);

  useEffect(() => {
    const observe = (event: Event) => {
      const o = (event as CustomEvent<VoiceObservation>).detail;
      if (!o?.rows || o.userId !== uid) return;
      // Observações só chegam de snapshots confirmados pelo servidor (fora do cache); aqui só se confere a conta e a empresa.
      const map: Partial<Record<VoiceObservation['kind'], SourceName>> = { partnerships: 'partnerships', offers: 'offers', payments: 'payments', candidates: 'candidates', ranking: 'ranking' };
      const name = map[o.kind]; if (!name) return;
      if (o.kind !== 'ranking' && o.companyId !== companyId) return;
      if (o.role && o.role !== role && o.kind !== 'ranking') return;
      if (name === 'partnerships') {
        partnershipSides.current.set(String(o.channel || 'all'), o.rows);
        const merged = new Map<string, Record<string, any>>();
        partnershipSides.current.forEach(rows => rows.forEach(r => { if (r.id) merged.set(String(r.id), r); }));
        assistantRuntime.ingest(name, { loaded: true, rows: [...merged.values()] });
        return;
      }
      assistantRuntime.ingest(name, { loaded: true, rows: o.rows });
    };
    const online = () => pushJobs();
    const visible = () => { if (document.visibilityState !== 'hidden') { assistantRuntime.setBulletinContext(Boolean(uid && companyId && eligibleRef.current), voiceAssistant.getSessionId()); assistantRuntime.tick(); } };
    window.addEventListener(VOICE_OBSERVATION_EVENT, observe);
    window.addEventListener('online', online); window.addEventListener('offline', online);
    // Relógio local: reavalia prazo e inatividade com dados já carregados (sem consulta).
    const timer = window.setInterval(visible, 20_000);
    return () => {
      window.removeEventListener(VOICE_OBSERVATION_EVENT, observe); window.removeEventListener('online', online); window.removeEventListener('offline', online);
      window.clearInterval(timer);
    };
  }, [uid, companyId, role]);
  return null;
}
