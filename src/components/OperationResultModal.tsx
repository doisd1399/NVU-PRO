import React from 'react';
import { Send } from 'lucide-react';
import { HistoryMoneySummary } from './common/HistoryMoneySummary';
import type { HistoryMoneyGroup } from '../lib/tripMoneySummary';
import { OperationSheet, type OperationFact } from './operations/OperationSheet';

export interface OperationResultData {
  contractName: string;
  tempoExecucao: string;
  tempoRestante: string;
  isAtrasado: boolean;
  prazoTotal: string;
  totalViagens: number;
  vehicleName?: string;
  companyName?: string;
  prazoLimite?: string;
  trailerName?: string;
  showTrailer?: boolean;
  /** Legacy field remains accepted for old navigation payloads, but is not formatted without a currency. */
  totalGanhos?: number;
  moneyGroups?: HistoryMoneyGroup[];
  hasDeadline?: boolean;
}

interface OperationResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRequestNewJob?: () => void;
  resultData: OperationResultData | null;
  status?: 'completed' | 'in_progress';
  id?: string;
}

/** Resumo de uma operação, finalizada ou em andamento, na mesma folha de Informações e Resultados do resto do app. */
export function OperationResultModal({ isOpen, onClose, onRequestNewJob, resultData, status = 'completed', id }: OperationResultModalProps) {
  if (!isOpen || !resultData) return null;
  const running = status === 'in_progress', late = resultData.isAtrasado;
  const facts: OperationFact[] = [
    { label: 'Viagens', value: resultData.totalViagens },
    { label: 'Ganhos no jogo', tone: 'gain', value: <HistoryMoneySummary groups={resultData.moneyGroups || []} totalEligibleTrips={resultData.totalViagens} /> },
    ...(running ? [{ label: 'Prazo', value: resultData.prazoLimite || 'Não definido', note: resultData.prazoTotal }] : [{ label: 'Prazo total', value: resultData.prazoTotal }]),
    { label: late ? 'Atraso' : running ? 'Restante' : 'Sobrou de prazo', value: resultData.tempoRestante, tone: late ? 'warn' : undefined },
    { label: running ? 'Em execução há' : 'Execução', value: resultData.tempoExecucao },
    { label: 'Situação', value: resultData.hasDeadline === false ? 'Sem prazo definido' : late ? 'Fora do prazo' : 'Dentro do prazo', tone: late ? 'warn' : undefined },
    ...(resultData.showTrailer !== false ? [{ label: 'Reboque', value: resultData.trailerName || 'Nenhum', wide: true }] : []),
  ];
  return <OperationSheet id={id} testId={running ? 'operation-info-compact' : 'operation-result'} title={running ? undefined : 'Operação finalizada!'} onClose={onClose}
    info={{ name: resultData.contractName, context: resultData.companyName, vehicle: resultData.vehicleName || 'Veículo não informado', status: running ? { label: late ? 'Prazo excedido' : 'Em andamento', tone: late ? 'overdue' : 'active' } : { label: 'Finalizada', tone: 'done' }, facts }}
    actions={onRequestNewJob && !running ? [{ id: 'new-job', label: 'Solicitar Novo Trabalho', icon: Send, onClick: onRequestNewJob }] : []} />;
}
