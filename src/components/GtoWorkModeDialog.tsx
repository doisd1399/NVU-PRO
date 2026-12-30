import { BackClose, PageBack } from "./common/BackStep";
import { isWindowsDesktop } from "../lib/windowsAutomation";
import { CachedImage } from "./common/CachedImage";
import { ArrowLeft, ArrowRight, Camera, ChevronRight, CircleDot, Sparkles, X, Settings2, MonitorPlay } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isSimpleAutomationNativeAvailable, SimpleAutomation } from "../lib/simpleAutomationNative";
import { preloadRoute } from "../lib/routePreload";
import { usePrintModeVisible } from "../hooks/usePrintModeVisible";
import {
  isProOverlayProbeAvailable,
  ProOverlayProbe,
  type ProOverlayProbeStatus,
} from "../lib/proOverlayProbe";
import {
  describeProbeStage,
  getProBubbleOptions,
  isProProbeFailureStage,
  PRO_AUTO_START_SECONDS,
  type ProBubbleBadgeTone,
  type ProBubbleOption,
} from "../lib/proBubbleOptions";

const BADGE_TONE_CLASS: Record<ProBubbleBadgeTone, string> = { ok: "is-ok", action: "is-action", info: "is-info" };

export type GtoWorkMode = "print" | "simple" | "max";

type WorkModeDialogVariant = "gto" | "simple";

interface GtoWorkModeDialogProps {
  open: boolean;
  embedded?: boolean;
  /** "guide": os mesmos passos e ações, no visual Luz-guia do Trabalho atual (a cena desenha os vidros e a estrela). */
  look?: "guide";
  variant: WorkModeDialogVariant;
  simulatorLabel?: string;
  busy?: boolean;
  vehiclePhoto?: string | null;
  vehicleName?: string;
  vehiclePhotoPending?: boolean;
  /** Motivo de o Modo PRO não existir para este simulador nesta plataforma: o cartão continua visível e explica. */
  proUnavailable?: string;
  onClose: () => void;
  onSelect: (mode: GtoWorkMode) => void | Promise<void>;
}

export function GtoWorkModeDialog({
  open,
  embedded = false,
  look,
  variant,
  simulatorLabel,
  busy = false,
  vehiclePhoto,
  vehicleName,
  vehiclePhotoPending = false,
  proUnavailable,
  onClose,
  onSelect,
}: GtoWorkModeDialogProps) {
  const [maxStep, setMaxStep] = useState(false);
  const [proStep, setProStep] = useState(false);
  const [overlayReady, setOverlayReady] = useState(false);
  const [temporaryActive, setTemporaryActive] = useState(false);
  // The driver opened the Android guide from this dialog and is expected to come back.
  const [waitingPermanent, setWaitingPermanent] = useState(false);
  const [autoStart, setAutoStart] = useState<number | null>(null);
  const [proError, setProError] = useState("");
  const [probeStatus, setProbeStatus] = useState<ProOverlayProbeStatus | null>(null);
  const [probeBusy, setProbeBusy] = useState(false);
  const overlayReadyRef = useRef(false);
  const inlineRef = useRef<HTMLDivElement | null>(null);
  const waitingPermanentRef = useRef(false);
  const [vehiclePhotoFailed, setVehiclePhotoFailed] = useState(false);
  // The dashboard supplies the same locally persisted bytes used by its vehicle card.
  const effectiveVehiclePhoto = vehiclePhoto;
  const isGto = variant === "gto";
  // Max remains implemented and callable through the existing onSelect contract,
  // but its card is intentionally hidden from the standard "Iniciar trabalho" chooser.
  const showMaxMode = false;
  // Painel Sênior › Controle de envio de viagens can hide the print card for drivers.
  // Sem Modo PRO aqui, o Print é o único caminho e nunca some.
  const printVisible = usePrintModeVisible(open), showPrintMode = printVisible || Boolean(proUnavailable);
  const title = isGto
    ? "Iniciar trabalho GTO"
    : `Iniciar trabalho ${simulatorLabel || "do simulador"}`;

  useEffect(() => {
    if (!open) {
      setMaxStep(false); setProStep(false); setProError("");
      waitingPermanentRef.current = false; setWaitingPermanent(false); setAutoStart(null);
    } else void preloadRoute("/driver/trip").catch(() => undefined);
  }, [open]);

  // Dentro do cartão (em pé ou deitado), a escolha aparece onde o motorista tocou: garante que ela fique à vista.
  useEffect(() => {
    if (!open || !embedded) return;
    // Também ao trocar de passo (Modo Pro), que muda a altura da escolha.
    const frame = window.requestAnimationFrame(() => inlineRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }));
    return () => window.cancelAnimationFrame(frame);
  }, [open, embedded, proStep, maxStep]);

  useEffect(() => {
    setVehiclePhotoFailed(false);
  }, [effectiveVehiclePhoto]);

  // Both bubbles are always offered, so both states are read together. The permanent flag is the
  // driver's own permission even while a capture session lends a temporary one.
  const refreshBubbleState = useCallback(async () => {
    const [pro, probe] = await Promise.all([
      SimpleAutomation.getStatus().catch(() => null),
      isProOverlayProbeAvailable() ? ProOverlayProbe.getStatus().catch(() => null) : Promise.resolve(null),
    ]);
    const ready = Boolean(pro?.persistentOverlayPermission);
    const wasReady = overlayReadyRef.current;
    overlayReadyRef.current = ready;
    setOverlayReady(ready);
    setTemporaryActive(Boolean(probe?.active || pro?.temporaryCaptureActive));
    if (!wasReady && ready && waitingPermanentRef.current) {
      // The driver finished the Android steps: continue instead of asking for one more tap.
      waitingPermanentRef.current = false;
      setWaitingPermanent(false);
      setAutoStart(PRO_AUTO_START_SECONDS);
    }
  }, []);

  useEffect(() => {
    if (!open || !proStep || !isSimpleAutomationNativeAvailable()) return;
    const refresh = () => { void refreshBubbleState(); };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    // Returning from Android Settings does not always raise focus/visibility in the WebView.
    const poll = waitingPermanent ? window.setInterval(refresh, 1500) : null;
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      if (poll !== null) window.clearInterval(poll);
    };
  }, [open, proStep, waitingPermanent, refreshBubbleState]);

  // The page behind re-renders often and hands over a new onSelect every time: the countdown must
  // depend only on its own value, or every re-render would restart the second being counted.
  const onSelectRef = useRef(onSelect);
  useEffect(() => { onSelectRef.current = onSelect; });
  useEffect(() => {
    if (autoStart === null) return;
    if (autoStart <= 0) { setAutoStart(null); void onSelectRef.current("simple"); return; }
    const timer = window.setTimeout(() => setAutoStart(value => (value === null ? null : value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [autoStart]);

  const startPermanentBubble = () => {
    setProError("");
    if (overlayReady) { void onSelect("simple"); return; }
    waitingPermanentRef.current = true;
    setWaitingPermanent(true);
    void SimpleAutomation.openOverlaySettings().catch(() => {
      waitingPermanentRef.current = false;
      setWaitingPermanent(false);
      setProError("Não foi possível abrir as configurações do Android.");
    });
  };

  const startWithTemporaryBubble = async () => {
    if (!isProOverlayProbeAvailable() || probeBusy) return;
    setProError("");
    setAutoStart(null);
    waitingPermanentRef.current = false;
    setWaitingPermanent(false);
    setProbeBusy(true);
    let startedHere = false;
    try {
      const existing = await ProOverlayProbe.getStatus();
      setProbeStatus(existing);
      if (existing.active) {
        await onSelect("simple");
        return;
      }
      // The capture is requested on purpose even when the permanent permission is on: one
      // authorization then covers the whole Pro session, with no new request at every finish.
      const requested = await ProOverlayProbe.run({ allowPersistentOverlay: true });
      startedHere = true;
      setProbeStatus(requested);
      for (let attempt = 0; attempt < 40; attempt++) {
        await new Promise(resolve => window.setTimeout(resolve, 500));
        const result = await ProOverlayProbe.getStatus();
        setProbeStatus(result);
        if (result.active || result.stage === "OVERLAY_OK") {
          await onSelect("simple");
          // Wait for the foreground service to complete Android's async start.
          // A rejected launch must not leave screen capture running.
          for (let check = 0; check < 12; check++) {
            const running = (await SimpleAutomation.getStatus()).running;
            if (running) return;
            await new Promise(resolve => window.setTimeout(resolve, 250));
          }
          throw new Error("O serviço Pro não confirmou a abertura. A captura temporária foi encerrada para permitir nova tentativa.");
        }
        if (result.stage === "ALREADY_GRANTED") {
          // An older native build refuses to capture while the permanent permission is on.
          const current = await SimpleAutomation.getStatus();
          if (current.persistentOverlayPermission) {
            await onSelect("simple");
            return;
          }
          throw new Error("A sessão de captura anterior terminou. Autorize uma nova captura para continuar.");
        }
        if (isProProbeFailureStage(result.stage)) {
          const permanentReady = Boolean((await SimpleAutomation.getStatus().catch(() => null))?.persistentOverlayPermission);
          throw new Error(describeProbeStage(result.stage, { permanentReady }).text);
        }
      }
      throw new Error("A autorização demorou. Toque de novo para tentar outra vez ou use a bolha permanente (opção 2).");
    } catch (error) {
      if (startedHere) await ProOverlayProbe.stop().catch(() => undefined);
      setProError(error instanceof Error ? error.message : "Não foi possível iniciar a bolha temporária.");
    } finally {
      setProbeBusy(false);
      void refreshBubbleState();
    }
  };

  if (!open || typeof document === "undefined") return null;

  const bubbleOptions = getProBubbleOptions({
    permanentReady: overlayReady,
    temporaryActive,
    temporaryBusy: probeBusy,
    temporaryAvailable: isProOverlayProbeAvailable(),
  });

  if (look === "guide") {
    const onWindows = isWindowsDesktop();
    return (
      <div data-step={proStep ? "pro" : "modes"} className="lg-modos" data-print={showPrintMode ? "1" : "0"} role="region" aria-labelledby="work-mode-title">
        <PageBack onBack={() => { if (!proStep) onClose(); else if (!probeBusy) setProStep(false); }} />
        <div className="lg-cab">
          <div><h2 id="work-mode-title">{proStep ? "Liberar a bolha NVU" : title}</h2>
            <p>{proStep ? "Ela acompanha você por cima do jogo." : "Escolha como registrar esta operação."}</p></div>
          <button type="button" className="lg-volta" onClick={proStep ? () => setProStep(false) : onClose} disabled={proStep && probeBusy}
            aria-label={proStep ? "Voltar à escolha do modo" : "Voltar ao trabalho atual"}><ArrowLeft aria-hidden="true" />Voltar</button>
        </div>
        {proStep ? (
          <>
            <div className="lg-vao" data-lg="vao" aria-hidden="true" />
            <div className="lg-bolhas">
              {autoStart !== null && <div role="status" data-testid="pro-auto-start" className="lg-aviso is-linha"><span>Permissão liberada. Iniciando o Modo Pro em {autoStart}s…</span>
                <button type="button" onClick={() => setAutoStart(null)}>Cancelar</button></div>}
              <GuideBubble data-testid="pro-bubble-temporary" order="01" title="Bolha temporária" option={bubbleOptions.temporary}
                disabled={busy || probeBusy || bubbleOptions.temporary.disabled} onClick={() => void startWithTemporaryBubble()} first />
              <GuideBubble data-testid="pro-bubble-permanent" order="02" title="Bolha permanente" option={bubbleOptions.permanent}
                action={waitingPermanent && !overlayReady ? "Aguardando o Android…" : undefined}
                disabled={busy || probeBusy || bubbleOptions.permanent.disabled} onClick={startPermanentBubble} />
              {probeBusy && probeStatus && <p role="status" className="lg-aviso">{describeProbeStage(probeStatus.stage, { permanentReady: overlayReady }).text}</p>}
              {proError && <p role="alert" className="lg-aviso" data-tone="error">{proError}{probeStatus?.detail ? <small>Detalhe técnico: {probeStatus.detail}</small> : null}</p>}
            </div>
          </>
        ) : (
          <>
            <button type="button" className="lg-pro" data-work-mode="pro" data-lg="p1" data-h="1" data-off={proUnavailable ? "" : undefined} disabled={busy || Boolean(proUnavailable)}
              onClick={() => { if (onWindows) void onSelect("simple"); else { setProStep(true); setProError(""); } }}>
              <span className="lg-h3">Modo<span className="lg-tag"><span>PRO</span></span></span>
              <span className="lg-p">{proUnavailable || (onWindows ? "Seu assistente dentro do jogo. Acompanha cada entrega sozinho. Ctrl+N abre ou oculta." : "Seu assistente de viagem dentro do simulador.")}</span>
              {!proUnavailable && <span className="lg-ir">{busy ? "Preparando…" : "Toque para iniciar"}<span aria-hidden="true"><ArrowRight strokeWidth={2.4} /></span></span>}
            </button>
            {showPrintMode && <button type="button" className="lg-print" data-work-mode="print" data-lg="p2" data-h="2" disabled={busy} onClick={() => void onSelect("print")}>
              <span className="lg-lente" aria-hidden="true"><i /><i /></span><span className="lg-g"><b>Modo print</b><small>Lançamento manual.</small></span><ChevronRight aria-hidden="true" />
            </button>}
          </>
        )}
      </div>
    );
  }

  const content = (
    <div
      ref={embedded ? inlineRef : undefined}
      data-step={proStep ? "pro" : maxStep ? "max" : "modes"}
      className={embedded ? "nvu-inline-work-modes" : "fixed inset-0 z-[140] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-5"}
      role={embedded ? "region" : "dialog"}
      aria-modal={embedded ? undefined : true}
      aria-labelledby="work-mode-title"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      {embedded ? <PageBack onBack={() => { if (!proStep) onClose(); else if (!probeBusy) setProStep(false); }} /> : <BackClose onClose={onClose} />}
      <div className="w-full max-w-md max-h-[85dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-nvu-surface shadow-2xl">
        <div className="flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-slate-100 dark:border-white/5">
          <div>
            <h2
              id="work-mode-title"
              className="text-[16px] font-bold text-slate-900 dark:text-white"
            >
              {title}
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-500 dark:text-nvu-muted">
              {proStep
                ? "Escolha como deseja liberar a bolha NVU para esta operação."
                : maxStep
                ? "O modo automático Max usa detecção inteligente de tela e a bolha NVU."
                : isGto
                  ? "Escolha como deseja registrar esta operação no GTO."
                  : "Escolha como deseja registrar esta operação no Modo pro."}
            </p>
          </div>
          <button
            type="button"
            // Embutido no cartão, o Voltar do topo desfaz um passo: do Modo Pro volta à escolha do modo; da escolha, ao trabalho atual.
            onClick={embedded && proStep ? () => setProStep(false) : onClose}
            disabled={embedded && proStep && probeBusy}
            aria-label={embedded ? (proStep ? "Voltar à escolha do modo" : "Voltar ao trabalho atual") : "Fechar"}
            className={embedded ? "nvu-work-mode-back nvu-page-back h-8 shrink-0 rounded-lg flex items-center justify-center gap-1 px-2 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5" : "h-8 w-8 shrink-0 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5"}
          >
            {embedded ? <><ArrowLeft size={16} /><span>Voltar</span></> : <X size={17} />}
          </button>
        </div>

        <div className="nvu-wm-scope p-3 space-y-2.5">
          {!embedded && effectiveVehiclePhoto && !vehiclePhotoFailed && !proStep && !maxStep ? (
            <div data-testid="work-mode-vehicle-card" className="overflow-hidden rounded-xl border border-slate-200 dark:border-white/10">
              <CachedImage
                src={effectiveVehiclePhoto}
                alt="Veículo atual"
                loading="eager"
                onError={() => setVehiclePhotoFailed(true)}
                className="w-full h-36 object-cover"
              />
              {vehicleName && <p className="px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white">{vehicleName}</p>}
              {vehiclePhotoPending && <p role="status" className="px-3 pb-2 text-[11px] text-slate-500 dark:text-nvu-muted">Foto salva no aparelho; sincronização pendente.</p>}
            </div>
          ) : !embedded && effectiveVehiclePhoto && !proStep && !maxStep ? (
            <div role="status" className="w-full h-36 rounded-xl bg-slate-100 dark:bg-white/5 flex items-center justify-center px-4 text-center text-xs text-slate-500 dark:text-nvu-muted">
              Não foi possível carregar a fotografia agora.
            </div>
          ) : null}
          {proStep ? (
            <>
              {autoStart !== null && (
                <div role="status" data-testid="pro-auto-start" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 dark:border-emerald-400/30 bg-emerald-50 dark:bg-emerald-400/5 p-3 text-xs text-emerald-800 dark:text-emerald-200">
                  <span>Permissão liberada. Iniciando o Modo Pro em {autoStart}s…</span>
                  <button type="button" onClick={() => setAutoStart(null)} className="font-semibold underline">Cancelar</button>
                </div>
              )}
              {/* 1.0.691 R4: a temporária vem primeiro (01, em destaque) e a permanente abaixo (02); textos curtos em proBubbleOptions.ts. */}
              <ProBubbleCard
                data-testid="pro-bubble-temporary"
                order="01"
                title="Bolha temporária"
                icon={<MonitorPlay aria-hidden="true" />}
                option={bubbleOptions.temporary}
                disabled={busy || probeBusy || bubbleOptions.temporary.disabled}
                onClick={() => void startWithTemporaryBubble()}
                first
              />
              <ProBubbleCard
                data-testid="pro-bubble-permanent"
                order="02"
                title="Bolha permanente"
                icon={<Settings2 aria-hidden="true" />}
                option={bubbleOptions.permanent}
                action={waitingPermanent && !overlayReady ? "Aguardando o Android…" : undefined}
                disabled={busy || probeBusy || bubbleOptions.permanent.disabled}
                onClick={startPermanentBubble}
              />
              {probeBusy && probeStatus && <p role="status" className="text-xs text-slate-600 dark:text-nvu-text-soft">{describeProbeStage(probeStatus.stage, { permanentReady: overlayReady }).text}</p>}
              {proError && <p role="alert" className="text-xs text-rose-600">{proError}</p>}
              {proError && probeStatus?.detail && <p className="text-[10px] text-slate-400 dark:text-nvu-muted">Detalhe técnico: {probeStatus.detail}</p>}
              {!embedded && <button type="button" disabled={probeBusy} onClick={() => setProStep(false)} className="text-xs font-semibold text-slate-600 dark:text-nvu-text-soft p-2">Voltar</button>}
            </>
          ) : !maxStep ? (
            <>
              {/* 1.0.691 R4: o Modo PRO é o cartão em destaque (placa chanfrada, tema claro e escuro); o cartão inteiro é o botão. */}
              <div className="nvu-wm-pro-wrap">
                <button
                  type="button"
                  data-work-mode="pro"
                  onClick={() => { if (isWindowsDesktop()) void onSelect("simple"); else { setProStep(true); setProError(""); } }}
                  disabled={busy || Boolean(proUnavailable)}
                  className="nvu-wm-chamfer nvu-wm-pro"
                >
                  <span className="nvu-wm-pro-stripes" aria-hidden="true" />
                  <span className="nvu-wm-pro-sheen" aria-hidden="true" />
                  <span className="nvu-wm-pro-in">
                    <span className="nvu-wm-emblem" aria-hidden="true"><Sparkles strokeWidth={1.9} /></span>
                    <span className="nvu-wm-copy">
                      <span className="nvu-wm-title"><span className="nvu-wm-title-modo">Modo</span> <span className="nvu-wm-tag">pro</span></span>
                      <span className="nvu-wm-desc">
                        {proUnavailable ? proUnavailable : isWindowsDesktop()
                          ? "Ativa o assistente de viagem no jogo (Ctrl+N para abrir ou ocultar) e acompanha as entregas pela telemetria do simulador."
                          : "Seu assistente de viagem dentro do simulador."}
                      </span>
                      {/* Deitado, o convite fica sob a descrição e a seta ao lado (o cartão cabe na área da direita). */}
                      {!proUnavailable && <span className="nvu-wm-cta-inline" aria-hidden="true"><span className="nvu-wm-dot" />Toque para iniciar</span>}
                    </span>
                    {!proUnavailable && <span className="nvu-wm-cta">
                      <span className="nvu-wm-dot" aria-hidden="true" />
                      <span className="nvu-wm-cta-text">Toque para iniciar</span>
                      <span className="nvu-wm-go" aria-hidden="true"><ArrowRight strokeWidth={2.4} /></span>
                    </span>}
                  </span>
                </button>
              </div>

              {showPrintMode && (
              <button
                type="button"
                data-work-mode="print"
                onClick={() => void onSelect("print")}
                disabled={busy}
                className="nvu-wm-chamfer nvu-wm-print"
              >
                <span className="nvu-wm-print-in">
                  <span className="nvu-wm-print-ic" aria-hidden="true"><Camera /></span>
                  <span className="nvu-wm-print-copy"><b>Modo print</b><small>Lançamento manual.</small></span>
                  <ChevronRight aria-hidden="true" />
                </span>
              </button>
              )}

              {isGto && showMaxMode && (
                <button
                  type="button"
                  onClick={() => setMaxStep(true)}
                  disabled={busy}
                  className="w-full rounded-xl border border-violet-200/80 dark:border-violet-400/20 bg-violet-50/70 dark:bg-violet-400/5 hover:bg-violet-50 dark:hover:bg-violet-400/10 disabled:opacity-60 active:scale-[0.995] transition-all p-3.5 text-left"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
                      <CircleDot size={19} />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-[14px] text-slate-900 dark:text-white">
                        Modo automático Max
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-nvu-muted">
                        Detecção inteligente de tela, fretes e conclusão com a bolha NVU exclusiva do GTO.
                      </p>
                    </div>
                  </div>
                </button>
              )}
            </>
          ) : (
            <>
              <div className="rounded-xl border border-violet-200/80 dark:border-violet-400/20 bg-violet-50/70 dark:bg-violet-400/5 p-3.5">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-violet-600 text-white flex items-center justify-center shrink-0">
                    <CircleDot size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-[14px] text-slate-900 dark:text-white">
                      Preparar modo automático Max
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500 dark:text-nvu-muted">
                      A NVU vai solicitar as permissões necessárias, ativar a bolha e abrir o GTO com detecção inteligente.
                    </p>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onSelect("max")}
                disabled={busy}
                className="w-full rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 active:scale-[0.995] transition-all px-4 py-3.5 text-white text-[14px] font-bold flex items-center justify-center gap-2"
              >
                <CircleDot size={18} />
                Ativar modo automático Max
              </button>
              <button
                type="button"
                onClick={() => setMaxStep(false)}
                disabled={busy}
                className="w-full rounded-xl border border-slate-200 dark:border-white/10 px-4 py-3 text-[13px] font-semibold text-slate-600 dark:text-nvu-text-soft hover:bg-slate-50 dark:hover:bg-white/5"
              >
                Voltar
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
  return embedded ? content : createPortal(content, document.body);
}

/** One of the two Pro bubble choices: numbered chamfered plate, short description, action and state badge. */
function ProBubbleCard({ "data-testid": testId, order, title, icon, option, action, disabled, onClick, first = false }: {
  "data-testid": string;
  order: string;
  title: string;
  icon: ReactNode;
  option: ProBubbleOption;
  /** Replaces the option's action while the driver finishes a step in Android settings. */
  action?: string;
  disabled: boolean;
  onClick: () => void;
  first?: boolean;
}) {
  const actionText = action ?? option.action;
  return (
    <button type="button" data-testid={testId} disabled={disabled} onClick={onClick} className={`nvu-wm-chamfer nvu-wm-bubble ${first ? "is-first" : "is-second"}`}>
      <span className="nvu-wm-bubble-in">
        <span className="nvu-wm-plate" aria-hidden="true">{icon}</span>
        <span className="nvu-wm-bubble-body">
          <span className="nvu-wm-bubble-title"><span className="nvu-wm-num">{order}</span> {title}</span>
          <span className="nvu-wm-bubble-desc">{option.description}</span>
          <span className="nvu-wm-bubble-foot">
            {actionText && <span className="nvu-wm-act">{actionText}<ArrowRight aria-hidden="true" strokeWidth={2.4} /></span>}
            <span className={`nvu-wm-badge ${BADGE_TONE_CLASS[option.badgeTone]}`}>{option.badge}</span>
          </span>
        </span>
      </span>
    </button>
  );
}

/** A mesma escolha de bolha no visual Luz-guia: o desenho do aparelho mostra o que cada opção faz. */
function GuideBubble({ "data-testid": testId, order, title, option, action, disabled, onClick, first = false }: {
  "data-testid": string; order: string; title: string; option: ProBubbleOption; action?: string; disabled: boolean; onClick: () => void; first?: boolean;
}) {
  const actionText = action ?? option.action;
  return (
    <button type="button" className="lg-bolha" data-testid={testId} data-lg={first ? "p3" : "p4"} data-h={first ? "3" : "4"} disabled={disabled} onClick={onClick}>
      <svg className="lg-ap" viewBox="0 0 56 78" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="8" y="2" width="40" height="74" rx="7" /><path d="M15 60h26M15 66h16" strokeOpacity=".45" />
        {first ? <circle className="lg-b1" cx="28" cy="30" r="10" /> : <circle className="lg-b2" cx="46" cy="22" r="8" />}</svg>
      <span className="lg-g"><b><span className="lg-n">{order}</span> {title}</b><span className="lg-p">{option.description}</span>
        <span className="lg-pe">{actionText && <em>{actionText}<ArrowRight aria-hidden="true" strokeWidth={2.3} /></em>}<small className={BADGE_TONE_CLASS[option.badgeTone]}>{option.badge}</small></span></span>
    </button>
  );
}
