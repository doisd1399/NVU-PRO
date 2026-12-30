import React from "react";
import { ChartNoAxesColumnIncreasing, Download, ImagePlus, Info, X } from "lucide-react";
import "../admin/management/ManagementDashboard.css";
import "./DriverOperationCard.css";
import { CachedImage } from "../common/CachedImage";
import { useDesktopLayout, useHorizontalLayout } from "../../hooks/useLandscapeWorkspace";
import { OperationProgressBar } from "../common/OperationProgressBar";
import { DriverOperationTiming } from "./DriverOperationTiming";
import { DriverStatusRow } from "./DriverStatusRow";

import type { PhotoFrames } from "../../lib/vehiclePhotoFrame";
import type { VehiclePhotoBytes } from "../../services/vehiclePhotoService";

export type DriverOperationCardProps = {
  photo: {
    src?: string | null; busy: boolean; canEdit: boolean; error?: string; pending: boolean;
    /** Confirmado que o veículo não tem foto: a própria região da foto vira o aviso para adicioná-la antes de começar. */
    missing?: boolean;
    /** Identidade da foto (motorista, simulador e veículo): mudou, a foto anterior sai na hora. */
    identity?: string;
    /** Posição e zoom da foto no plano de fundo do Trabalho atual, por formato de tela. */
    frames?: PhotoFrames;
    /** Abre a foto escolhida para a pessoa ajustar antes de salvar. Sem isto, a foto escolhida é salva direto. */
    onPrepare?: (file: File) => Promise<VehiclePhotoBytes | null>;
    /** Salva a foto ajustada, com a posição dela. */
    onApply?: (photo: VehiclePhotoBytes, frames: PhotoFrames) => Promise<boolean>;
    /** Salva só a nova posição da foto atual. */
    onReframe?: (frames: PhotoFrames) => Promise<boolean>;
    onLoad?: () => void; onError?: () => void;
    inputRef: React.Ref<HTMLInputElement>; onFileSelected: (event: React.ChangeEvent<HTMLInputElement>) => void; onPick: () => void;
  };
  info: { id: string; open: boolean; onOpen: () => void };
  /** Resultados da operação (1.0.709): o mesmo ícone dos cards de Trabalhos ativos da empresa, ao lado das informações. */
  results?: { open: boolean; onOpen: () => void };
  /** Only when every delivery is done and the operation waits for the driver to finish it. */
  finish: null | { heading: string; description?: string; label: string; disabled: boolean; onFinish: () => void };
  notice?: React.ReactNode;
  /** Operação de parceria B2P: mostra o selo "Parceria" ao lado do nome. */
  partnership?: boolean;
  vehicle: { name: string; trailer?: string; operationName: string; onPaints: () => void };
  progress: { done: number; total: number; remaining: number; percent: number; replayKey: string };
  sync?: React.ReactNode;
  timing: { remaining: string; disabled: boolean; busy: boolean; onStart: () => void };
  status: { online: boolean; suspended: boolean; onChange: (online: boolean) => void };
  /**
   * Trabalho atual (1.0.682): "split" põe a foto e o veículo numa área própria (à esquerda; em cima no retrato) e entrega o resto do
   * cartão a `side`, que o mostra na área da direita junto das outras telas (fila, rotas, viagens) sem tirar a foto do lugar.
   */
  layout?: "stack" | "split";
  proInvite?: {
    content?: React.ReactNode;
    enabled: boolean;
    open: boolean;
    onToggle: () => void;
    onClose: () => void;
    onOpen: () => void;
    maintenanceMessage?: string;
    onCloseMaintenance?: () => void;
  };
  side?: (operation: React.ReactNode, title: React.ReactNode, proInviteControl?: React.ReactNode) => React.ReactNode;
};

/**
 * The driver's current operation, drawn with the same card as "Trabalhos ativos" of the company panel (same classes and
 * styles) minus the driver row: the driver already is on his own page. Order: operation name (with its info and results
 * buttons), vehicle photo, vehicle line, figures and progress, start button, remaining time, availability.
 */
export function DriverOperationCard({ photo, info, results, finish, notice, partnership, vehicle, progress, sync, timing, status, layout = "stack", side, proInvite }: DriverOperationCardProps) {
  // Deitado ou tela larga: o status desce para a coluna da foto. Em pé, continua no fim do cartão.
  const statusInMedia = useHorizontalLayout() && layout === "split";
  const desktop = useDesktopLayout();
  const photoBlock = <>
    <input ref={photo.inputRef} type="file" accept="image/*" className="hidden" onChange={photo.onFileSelected} />
    <button type="button" className="nvu-central-vehicle-photo nvu-driver-op-photo nvu-driver-vehicle-photo" disabled={photo.busy || !photo.canEdit}
      data-alert={!photo.src && photo.missing ? "1" : undefined}
      aria-label={photo.src ? "Substituir foto do veículo" : "Adicionar foto do veículo"} onClick={photo.onPick}>
      {photo.src ? <CachedImage src={photo.src} onLoad={photo.onLoad} onError={photo.onError} alt="Fotografia cadastrada do veículo" className="h-full w-full object-cover" />
        : photo.missing
          ? <span className="nvu-driver-op-photo-empty nvu-driver-op-photo-alert" data-testid="vehicle-photo-alert">
              <ImagePlus size={26} aria-hidden="true" />
              <strong>Adicione a foto do veículo antes de começar</strong>
              <small>Ela aparece no Ranking e no seu perfil. Toque aqui para escolher a foto.</small>
            </span>
          : <span className="nvu-driver-op-photo-empty"><ImagePlus size={20} aria-hidden="true" /> Adicionar foto do veículo</span>}
      {photo.busy && <span className="nvu-driver-op-photo-busy">Salvando…</span>}
    </button>
    {photo.error && <p role="alert" className="nvu-driver-op-photo-note" data-tone="error">{photo.error}</p>}
    {photo.pending && !photo.busy && <p role="status" className="nvu-driver-op-photo-note">Foto salva no aparelho. Sincronização pendente; será tentada quando a conexão voltar.</p>}
  </>;
  const paintButton = <button type="button" className="nvu-central-paint-button" onClick={vehicle.onPaints} aria-label="Ver pinturas do veículo e reboque" title="Pinturas disponíveis"><Download size={19} strokeWidth={1.7} aria-hidden="true" /></button>;
  const vehicleName = <div className="nvu-central-vehicle-name"><strong>{vehicle.name}</strong>{vehicle.trailer ? <small>{vehicle.trailer}</small> : null}</div>;
  const infoButton = <button type="button" className="nvu-central-operation-info" aria-label="Informações da operação em andamento" aria-haspopup="dialog"
    aria-expanded={info.open} aria-controls={info.id} onClick={info.onOpen}><Info size={18} strokeWidth={1.8} aria-hidden="true" /></button>;
  const resultsButton = results ? <button type="button" className="nvu-central-results-button" aria-label="Ver resultados da operação em andamento" title="Resultados"
    aria-pressed={results.open} onClick={results.onOpen} data-testid="driver-operation-results"><ChartNoAxesColumnIncreasing size={18} strokeWidth={1.9} aria-hidden="true" /></button> : null;
  const operationName = <span className="nvu-central-operation-name" title={vehicle.operationName}>{vehicle.operationName}{partnership ? <em className="nvu-partnership-tag">Parceria</em> : null}</span>;
  const figures = <>
    {finish && <div className="nvu-driver-op-finish" data-testid="driver-operation-finish">
      <div><strong>{finish.heading}</strong><span>{finish.description || "Finalize a operação para continuar. O servidor confirmará as entregas."}</span></div>
      <button type="button" onClick={finish.onFinish} disabled={finish.disabled}>{finish.label}</button>
    </div>}
    {notice}
  </>;
  const statusRow = <DriverStatusRow online={status.online} suspended={status.suspended} onChange={status.onChange} />;
  // Escolha do modo ("Iniciar trabalho") e aviso de manutenção aparecem dentro do próprio cartão, em pé e deitado (1.0.691).
  const showProPanel = (statusInMedia || layout === "stack") && Boolean(proInvite?.open || proInvite?.maintenanceMessage);
  const proPanel = showProPanel ? (proInvite?.maintenanceMessage ? (
    <section className="nvu-pro-maintenance" role="status" aria-label="Modo de envio em manutenção">
      <span className="nvu-pro-maintenance-eyebrow">ENVIO EM MANUTENÇÃO</span>
      <p>{proInvite.maintenanceMessage}</p>
      <button type="button" onClick={proInvite?.onCloseMaintenance}>Entendi</button>
    </section>
  ) : proInvite?.content || (
    <section className="nvu-pro-invite" role="region" aria-label="Convite do assistente PRO">
      <button type="button" className="nvu-pro-invite-close" aria-label="Fechar convite PRO" onClick={proInvite?.onClose}><X size={16} aria-hidden="true" /></button>
      <strong className="nvu-pro-invite-brand">NVU PRO</strong>
      <p>Abra o assistente PRO para acompanhar esta viagem.</p>
      <button type="button" className="nvu-pro-invite-open" onClick={proInvite?.onOpen}>Abrir modo PRO</button>
    </section>
  )) : null;

  const proInviteControl = null;

  const metrics = <>
    {proPanel || <div className="nvu-central-operation-stats">
      {statusInMedia && side && <h3 className="a3-caption">Progresso das entregas</h3>}
      <div className="nvu-central-operation-metrics">
        <div><strong>{progress.done}/{progress.total}</strong><span>{statusInMedia && side ? "Realizadas" : "Entregas"}</span></div>
        <div><strong>{progress.remaining}</strong><span>Restantes</span></div>
        <div><strong>{progress.percent.toFixed(0)}%</strong><span>Concluído</span></div>
      </div>
      <div className="nvu-driver-op-progress" role="progressbar" aria-label="Progresso da operação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.percent)}>
        <OperationProgressBar percent={progress.percent} replayKey={progress.replayKey}
          trackClassName="h-[5px] bg-[color-mix(in_srgb,var(--central-text)_12%,transparent)] dark:bg-[color-mix(in_srgb,var(--central-text)_12%,transparent)]"
          fillClassName="bg-[var(--central-accent)] dark:bg-[var(--central-accent)]" />
      </div>
    </div>}
    {sync}
    {!(showProPanel && proInvite?.content) && <DriverOperationTiming remaining={timing.remaining} disabled={timing.disabled} busy={timing.busy} onStart={timing.onStart} hideRemaining={showProPanel} />}
    {statusInMedia ? null : statusRow}
  </>;

  if (layout === "split") {
    // Esquerda: a foto, o veículo (com as pinturas) e, deitado, o status do motorista, que preenche a coluna abaixo da foto (1.0.683).
    // Direita: a operação (nome, informações, números, início e, em pé, o status).
    // Com `side`, o nome da operação e o botão de informações sobem para a linha dos ícones (economiza uma linha).
    const title = <div className="nvu-current-op-title" data-results={resultsButton ? "" : undefined}>{operationName}{infoButton}{resultsButton}</div>;
    const operation = <div className="nvu-current-op-main">
      {figures}
      {side ? null : title}
      {metrics}
    </div>;
    return <section className="nvu-driver-op-card nvu-central-palette nvu-central-operation nvu-current-op" data-layout="split" data-pro-invite={showProPanel ? "true" : "false"} aria-label="Operação atual" data-testid="driver-operation-card">
      <div className="nvu-current-op-media">
        {photoBlock}
        <div className="nvu-central-vehicle-line nvu-current-op-vehicle">{paintButton}{vehicleName}</div>
        {statusInMedia ? statusRow : null}
      </div>
      <div className="nvu-current-op-side">{side ? side(operation, title, proInviteControl) : operation}</div>
    </section>;
  }

  // Computador (e Android deitado): nome da operação no topo, foto larga e baixa de um lado; veículo, números e ações do outro, na mesma altura.
  if (desktop) return <section className="order-3 nvu-driver-op-card nvu-central-palette nvu-central-operation" data-desk="" data-pro-invite={showProPanel ? "true" : "false"} aria-label="Operação atual" data-testid="driver-operation-card">
    <span className="nvu-edge-light" aria-hidden="true" />
    <header className="nvu-op-head">{operationName}<div>{infoButton}{resultsButton}</div></header>
    <div className="nvu-op-media">{photoBlock}</div>
    <div className="nvu-op-side">
      <div className="nvu-central-vehicle-line nvu-current-operation-vehicle">{paintButton}{vehicleName}</div>
      {figures}
      {metrics}
    </div>
  </section>;

  return <section className="order-3 nvu-driver-op-card nvu-central-palette nvu-central-operation mb-3 sm:mb-4 mt-0" data-pro-invite={showProPanel ? "true" : "false"} aria-label="Operação atual" data-testid="driver-operation-card">
    <span className="nvu-edge-light" aria-hidden="true" />
    <header className="nvu-op-head">{operationName}<div>{infoButton}{resultsButton}</div></header>
    {photoBlock}
    {figures}
    <div className="nvu-central-vehicle-line nvu-current-operation-vehicle">{paintButton}{vehicleName}</div>
    {metrics}
  </section>;
}
