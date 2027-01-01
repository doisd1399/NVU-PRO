import React from 'react';
import { HistoryMoneySummary } from './common/HistoryMoneySummary';
import type { HistoryMoneyGroup } from '../lib/tripMoneySummary';
import type { ArrivalTrip } from '../lib/operationArrival';
import { OperationArrival, type OperationArrivalProps } from './driver/arrival/OperationArrival';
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
  /** Operação concluída: de qual trabalho é, início e vencimento (ms; 0 sem prazo) e cada viagem, para a tela da chegada. */
  jobId?: string;
  startAt?: number;
  dueAt?: number;
  trips?: ArrivalTrip[];
}

interface OperationResultModalProps extends Pick<OperationArrivalProps, 'vehicle' | 'companyId' | 'photo' | 'driverName' | 'incoming'> {
  isOpen: boolean;
  onClose: () => void;
  /** Devolve `false` quando o pedido não foi enviado. */
  onRequestNewJob?: OperationArrivalProps['onRequestNewJob'];
  resultData: OperationResultData | null;
  status?: 'completed' | 'in_progress';
  id?: string;
}

/** Operação finalizada: a tela da chegada. Em andamento: a mesma folha de Informações e Resultados do resto do app. */
export function OperationResultModal({ isOpen, onClose, onRequestNewJob, resultData, status = 'completed', id, vehicle, companyId, photo, driverName, incoming }: OperationResultModalProps) {
  if (!isOpen || !resultData) return null;
  if (status === 'completed') return <OperationArrival data={resultData} vehicle={vehicle} companyId={companyId} photo={photo} driverName={driverName} incoming={incoming} onRequestNewJob={onRequestNewJob} onClose={onClose} />;
  const late = resultData.isAtrasado;
  const facts: OperationFact[] = [
    { label: 'Viagens', value: resultData.totalViagens },
    { label: 'Ganhos no jogo', tone: 'gain', value: <HistoryMoneySummary groups={resultData.moneyGroups || []} totalEligibleTrips={resultData.totalViagens} /> },
    { label: 'Prazo', value: resultData.prazoLimite || 'Não definido', note: resultData.prazoTotal },
    { label: late ? 'Atraso' : 'Restante', value: resultData.tempoRestante, tone: late ? 'warn' : undefined },
    { label: 'Em execução há', value: resultData.tempoExecucao },
    { label: 'Situação', value: resultData.hasDeadline === false ? 'Sem prazo definido' : late ? 'Fora do prazo' : 'Dentro do prazo', tone: late ? 'warn' : undefined },
    ...(resultData.showTrailer !== false ? [{ label: 'Reboque', value: resultData.trailerName || 'Nenhum', wide: true }] : []),
  ];
  return <OperationSheet id={id} testId="operation-info-compact" onClose={onClose} actions={[]}
    info={{ name: resultData.contractName, context: resultData.companyName, vehicle: resultData.vehicleName || 'Veículo não informado', status: { label: late ? 'Prazo excedido' : 'Em andamento', tone: late ? 'overdue' : 'active' }, facts }} />;
}
