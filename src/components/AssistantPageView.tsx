import React, { useState, useSyncExternalStore } from "react";
import { Settings, Volume2, VolumeX } from "lucide-react";
import { PageHeader } from "./partnerships/shared";
import { AssistantTypeChoice, SettingsPanel, SituationPanel, Sheet } from "./AssistantPanels";
import { AssistantOverview } from "./AssistantOverview";
import { voiceAssistant } from "../lib/voiceAssistant";
import type { SituationCard } from "../lib/assistant/situation";
import { MessageComposer } from "./chat/MessageComposer";
import { BatchMessageComposer } from "./chat/BatchMessageComposer";
import "./partnerships/Partnerships.css";
import "./VoiceAssistantSettings.css";
import "./AssistantOverview.css";
import "../pages/Chat.css";

/**
 * Página do assistente (Empresário e Motorista). Uma entrada só: o controle compacto (liga/desliga + engrenagem de preferências) e as
 * três consultas. A situação detalhada (cobrar motorista, adiar, resumo do dia) abre sob demanda; nada fica duplicado em abas.
 */
export function AssistantPageView({ companyName, simulator }: { companyName: string; simulator: string }) {
  const voice = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const [prefs, setPrefs] = useState(false), [details, setDetails] = useState(false);
  const [compose, setCompose] = useState<SituationCard | null>(null);
  const [batch, setBatch] = useState<SituationCard[] | null>(null);
  const { settings } = voice;
  return <div className="nvu-central-page nvu-b2p nvu-assistant-page"><div className="nvu-central-stack">
    <PageHeader title="Assistente de voz" description="Resumo, novidades e o que fazer agora." companyName={companyName} simulator={simulator} />
    <section className="nvu-assistant-bar" aria-label="Estado do assistente">
      <span className="nvu-assistant-bar-icon">{settings.enabled ? <Volume2 size={17} /> : <VolumeX size={17} />}</span>
      <div className="nvu-assistant-bar-text"><strong>{settings.enabled ? "Assistente ligado" : "Assistente desligado"}</strong>
        {settings.enabled && <small>{settings.assistant === "query" ? "De consulta" : "Interativo"} · {settings.voice === "male" ? "Voz masculina" : "Voz feminina"}{settings.assistant === "query" ? "" : ` · ${settings.mode === "quiet" ? "Discreto" : "Completo"}`}</small>}</div>
      <button type="button" className="nvu-voice-switch" role="switch" aria-label="Ativar assistente de voz" aria-checked={settings.enabled}
        onClick={() => voiceAssistant.updateSettings({ enabled: !settings.enabled })}><span /></button>
      <button type="button" className="nvu-assistant-gear" aria-label="Preferências do assistente" onClick={() => setPrefs(true)}><Settings size={19} /></button>
    </section>
    <AssistantTypeChoice compact />
    <div className="nvu-assistant-body"><AssistantOverview onDetails={() => setDetails(true)} /></div>
    {prefs && <Sheet title="Preferências" subtitle="Voz, volume, modo e o que o assistente pode falar." onClose={() => setPrefs(false)}><SettingsPanel /></Sheet>}
    {details && <Sheet title="Situação detalhada" subtitle="Cobrar motoristas, adiar avisos e resumo do período." onClose={() => setDetails(false)}><SituationPanel onCompose={setCompose} onBatch={setBatch} /></Sheet>}
    {compose && <MessageComposer card={compose} onClose={() => setCompose(null)} />}
    {batch && <BatchMessageComposer cards={batch} onClose={() => setBatch(null)} />}
  </div></div>;
}
