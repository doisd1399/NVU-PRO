import React, { useState, useSyncExternalStore } from "react";
import { AudioLines, ListChecks, SlidersHorizontal } from "lucide-react";
import { voiceAssistant } from "../../../lib/voiceAssistant";
import type { SituationCard } from "../../../lib/assistant/situation";
import { SettingsPanel, Sheet, SituationPanel } from "../../AssistantPanels";
import { BatchMessageComposer } from "../../chat/BatchMessageComposer";
import { MessageComposer } from "../../chat/MessageComposer";
import { LinkRow, SwitchRow } from "../parts";
import "../../VoiceAssistantSettings.css";
import "../../AssistantOverview.css";
import "../../../pages/Chat.css";

const SHEET = "nvu-gx-sheet nk nk-sheet iw-sheet";
/** Ajustes: a voz do assistente, o que ele faz hoje e os atalhos da gestão. */
export function HubSettings({ role, links, onVoice, onClose }: { role: "admin" | "driver"; links: { icon: React.ReactNode; title: string; hint?: string; onClick: () => void }[]; onVoice: () => void; onClose: () => void }) {
  const { settings } = useSyncExternalStore(voiceAssistant.subscribe, voiceAssistant.getSnapshot, voiceAssistant.getSnapshot);
  const [open, setOpen] = useState<"" | "voice" | "details">(""), [compose, setCompose] = useState<SituationCard | null>(null), [batch, setBatch] = useState<SituationCard[] | null>(null);
  const admin = role === "admin";
  return <><Sheet className={SHEET} title="Ajustes" onClose={onClose}>
    <div className="iw-settings">
      <SwitchRow title="Assistente de voz" hint={settings.voice === "male" ? "Voz masculina" : "Voz feminina"} on={settings.enabled} onChange={(enabled) => voiceAssistant.updateSettings({ enabled })} />
      <SwitchRow title="Falar sozinho durante o uso" hint="Saudação, prazos e avisos importantes" on={settings.assistant !== "query"} onChange={(on) => voiceAssistant.updateSettings({ assistant: on ? "interactive" : "query" })} />
      <LinkRow icon={<SlidersHorizontal size={20} />} title="Preferências de voz" hint="Voz, volume e avisos" onClick={() => setOpen("voice")} />
      <LinkRow icon={<AudioLines size={20} />} title="Consultas e dicas" hint="O que precisa de mim, andamento e novidades" onClick={onVoice} />
      <LinkRow icon={<ListChecks size={20} />} title="Situação detalhada" hint={admin ? "Cobrar, adiar avisos e resumo do período" : "Adiar avisos e resumo do período"} onClick={() => setOpen("details")} />
      <h3 className="nk-sec iw-sec">O que eu faço sozinho</h3>
      {admin ? <ul className="iw-does"><li><b>Libero a próxima operação</b><small>Quando o motorista conclui a anterior</small></li><li><b>Mostro prazo e parada</b><small>Último dia, prazo vencido e 24 h sem viagem</small></li><li><b>Aviso por voz</b><small>Com o app aberto</small></li></ul>
        : <ul className="iw-does"><li><b>Mostro a próxima operação</b><small>Quando você conclui a anterior</small></li><li><b>Aviso sobre o prazo e a parada</b><small>Por voz, com o app aberto</small></li></ul>}
      {links.length > 0 && <><h3 className="nk-sec iw-sec">Mais</h3>{links.map((l) => <LinkRow key={l.title} {...l} />)}</>}
    </div></Sheet>
    {open === "voice" && <Sheet className={`${SHEET} is-prefs`} title="Preferências de voz" onClose={() => setOpen("")}><SettingsPanel /></Sheet>}
    {open === "details" && <Sheet className={SHEET} title="Situação detalhada" onClose={() => setOpen("")}><SituationPanel onCompose={setCompose} onBatch={setBatch} /></Sheet>}
    {compose && <MessageComposer card={compose} onClose={() => setCompose(null)} />}
    {batch && <BatchMessageComposer cards={batch} onClose={() => setBatch(null)} />}</>;
}
