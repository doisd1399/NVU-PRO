import React, { useState, useSyncExternalStore } from "react";
import { Play, Settings, Square } from "lucide-react";
import { useHorizontalLayout } from "../hooks/useLandscapeWorkspace";
import { GestaoThemeMarker, gxRoot } from "./common/GestaoThemeMarker";
import { PageHeader } from "./partnerships/shared";
import { SettingsPanel, SituationPanel, Sheet } from "./AssistantPanels";
import { AssistantOverview, useOverviewModel } from "./AssistantOverview";
import { HubShell } from "./intelligence/hub/HubShell";
import { voiceAssistant } from "../lib/voiceAssistant";
import type { SituationCard } from "../lib/assistant/situation";
import { MessageComposer } from "./chat/MessageComposer";
import { BatchMessageComposer } from "./chat/BatchMessageComposer";
import "./partnerships/Partnerships.css";
import "../styles/NvuKit.css";
import "./VoiceAssistantSettings.css";
import "./AssistantOverview.css";
import "../pages/Chat.css";

const NO_LIGHTS: never[] = [];
/** Alturas da onda sonora do cartão: simétricas e sem repetição visível. */
const WAVE = [10, 18, 12, 26, 38, 22, 30, 46, 34, 52, 40, 28, 48, 36, 52, 30, 42, 24, 36, 20, 28, 14, 20, 10];

/**
 * Página do assistente (Empresário e Motorista). O cartão do topo reúne ligar/desligar, ouvir o resumo e as preferências; abaixo vêm as
 * três consultas. A situação detalhada (cobrar motorista, adiar, resumo do dia) abre sob demanda; nada fica duplicado em abas.
 * Aberta pelos ajustes do NVU Intelligence (`onBack`), usa a mesma cena, a estrela e o vidro dos cartões.
 */
export function AssistantPageView({ companyName, simulator, onBack }: { companyName: string; simulator: string; onBack?: () => void }) {
  const voice = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const model = useOverviewModel(), wide = useHorizontalLayout();
  const [prefs, setPrefs] = useState(false), [details, setDetails] = useState(false);
  const [compose, setCompose] = useState<SituationCard | null>(null);
  const [batch, setBatch] = useState<SituationCard[] | null>(null);
  const { settings } = voice, query = settings.assistant === "query";
  const body = <>
    <div className="nvu-assistant-cols"><div>
      <section className="nk-card is-hero nvu-assistant-bar" aria-label="Estado do assistente" data-on={settings.enabled} data-speaking={model.speaking}>
        <header><div><h2 className="nk-h">{settings.enabled ? "Assistente ligado" : "Assistente desligado"}</h2>
          <small>{settings.voice === "male" ? "Voz masculina" : "Voz feminina"} · Volume {Math.round(settings.volume * 100)}%</small></div>
          <button type="button" className="nk-switch nvu-voice-switch" role="switch" aria-label="Ativar assistente de voz" aria-checked={settings.enabled}
            onClick={() => voiceAssistant.updateSettings({ enabled: !settings.enabled })} /></header>
        <div className="nvu-assistant-wave" aria-hidden="true">{WAVE.map((height, i) => <i key={i} style={{ height, animationDelay: `${(i % 7) * -130}ms` }} />)}</div>
        <div className="nvu-assistant-actions">
          <button type="button" className="nk-btn" disabled={!model.showListen} onClick={model.listen} aria-label={model.speaking ? "Parar áudio" : "Ouvir o resumo"}>{model.speaking ? <><Square size={16} />Parar</> : <><Play size={17} />Ouvir o resumo</>}</button>
          <button type="button" className="nk-cut nk-btn2 nvu-assistant-gear" aria-label="Preferências do assistente" onClick={() => setPrefs(true)}><Settings size={21} /></button></div>
        {model.failed && <p className="nvu-ov-note" role="status" data-testid="ov-listen-failed">Não foi possível tocar o áudio agora. Confira o volume e se há uma chamada em andamento, e toque em Ouvir de novo.</p>}
        {model.listenNote && <p className="nvu-ov-note" role="status" data-testid="ov-listen-note">{model.listenNote}</p>}
      </section>
      <div className="nk-card nvu-assistant-auto"><div className="nk-row"><span><b>Falar sozinho durante o uso</b><small>{query ? "Desligado: só fala quando você toca em Ouvir" : "Saudação, boletim e avisos importantes"}</small></span>
        <button type="button" role="switch" className="nk-switch" aria-label="Falar sozinho durante o uso" aria-checked={!query} onClick={() => voiceAssistant.updateSettings({ assistant: query ? "interactive" : "query" })} /></div></div>
    </div><div><AssistantOverview model={model} onDetails={() => setDetails(true)} /></div></div>
    {prefs && <Sheet className="nvu-gx-sheet nk nk-sheet is-prefs" title="Preferências de voz" onClose={() => setPrefs(false)}><SettingsPanel /></Sheet>}
    {details && <Sheet className="nvu-gx-sheet nk nk-sheet" title="Situação detalhada" subtitle="Cobrar motoristas, adiar avisos e resumo do período." onClose={() => setDetails(false)}><SituationPanel onCompose={setCompose} onBatch={setBatch} /></Sheet>}
    {compose && <MessageComposer card={compose} onClose={() => setCompose(null)} />}
    {batch && <BatchMessageComposer cards={batch} onClose={() => setBatch(null)} />}
  </>;
  if (onBack) return <HubShell page="voice" detail={false} busy={false} lights={NO_LIGHTS} frame={{ tabs: [], area: "voice", onArea: () => {}, onBack, title: "Assistente de voz", star: model.speaking ? "talk" : "ok", companyName, simulator,
    speaking: model.speaking, canListen: model.showListen, covered: prefs || details || !!compose || !!batch }}><div className="iw-page nvu-assistant-page" data-page="voice">{body}</div></HubShell>;
  return <div className="nvu-central-page nvu-b2p nvu-assistant-page nk" data-gx-root={gxRoot(!wide)}><GestaoThemeMarker /><div className="nvu-central-stack">
    <PageHeader title="Assistente de voz" description="Resumo, novidades e o que fazer agora." companyName={companyName} simulator={simulator} />
    {body}
  </div></div>;
}
