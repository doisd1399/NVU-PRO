import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "../lib/firebase";
import { normalizeVoiceSettings, type SettingsSyncPort, type VoiceSettings } from "../lib/voiceAssistantCore";

/**
 * Preferências do assistente na conta da pessoa (um documento por usuário: assistantSettings/{uid}). Servem para o volume e os demais ajustes
 * acompanharem a conta em outro aparelho ou depois de reinstalar o app. A cópia local continua sendo a que vale na hora: falha aqui é silenciosa.
 */
export const assistantSettingsPort: SettingsSyncPort = {
  async pull(userId: string) {
    if (!userId) return null;
    const snap = await getDoc(doc(db, "assistantSettings", userId));
    if (!snap.exists()) return null;
    const data = snap.data() as { settings?: Partial<VoiceSettings>; updatedAtMs?: unknown };
    const updatedAtMs = Number(data.updatedAtMs);
    if (!data.settings || typeof data.settings !== "object" || !Number.isFinite(updatedAtMs) || updatedAtMs <= 0) return null;
    return { settings: data.settings, updatedAtMs };
  },
  async push(userId: string, settings: VoiceSettings, updatedAtMs: number) {
    if (!userId) return;
    await setDoc(doc(db, "assistantSettings", userId), { v: 1, updatedAtMs: Math.round(updatedAtMs), settings: normalizeVoiceSettings(settings), updatedAt: serverTimestamp() });
  },
};
