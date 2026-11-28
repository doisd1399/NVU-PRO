package com.nvu.operacional;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NvuVoice")
public class NvuVoicePlugin extends Plugin {
    private NvuVoicePlayback playback;
    private NvuVoicePlayback.Listener listener;
    @Override public void load() {
        playback = NvuVoicePlayback.get(getContext());
        listener = (busy, token, stage) -> {
            JSObject value = new JSObject(); value.put("busy", busy); value.put("token", token); value.put("stage", stage);
            notifyListeners("state", value);
        };
        playback.addListener(listener);
    }
    @PluginMethod public void configure(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        String voice = call.getString("voice", "male"), uid = call.getString("userId", "");
        double volume = call.getData().optDouble("volume", .4225);
        if (!Double.isFinite(volume)) volume = .4225;
        playback.setFollowUp(!Boolean.FALSE.equals(call.getBoolean("context", true)));
        playback.configure(enabled, voice, volume, uid, call.getString("mode", "complete"), !Boolean.FALSE.equals(call.getBoolean("respectPhone", true)), () -> { JSObject result = new JSObject(); result.put("busy", playback.busy()); call.resolve(result); });
    }
    @PluginMethod public void play(PluginCall call) {
        String cue = call.getString("cue", ""), token = call.getString("token", "");
        if (!NvuVoicePlayback.validCue(cue) || token.isEmpty()) { call.reject("Áudio inválido."); return; }
        int priority = Math.max(0, Math.min(4, call.getData().optInt("priority", 1)));
        long expires = call.getData().optLong("expiresAt", System.currentTimeMillis() + 20000L);
        double requested = call.getData().optDouble("volume", -1);
        Float volume = Double.isFinite(requested) && requested >= 0 ? (float) Math.min(1, requested) : null;
        boolean essential = Boolean.TRUE.equals(call.getBoolean("essential", false)) || priority >= 4;
        playback.enqueue(cue, token, "web", priority, expires, call.getString("dedupeKey", token), Boolean.TRUE.equals(call.getBoolean("chain", false)), essential, volume, new NvuVoicePlayback.Callback() {
            public void started() { }
            public void finished(boolean played, boolean failed) { JSObject result = new JSObject(); result.put("played", played); result.put("failed", failed); call.resolve(result); }
        });
    }
    /** Estado da voz nativa do Modo Pro (o que está ligado e por que o último aviso falou ou não). */
    @PluginMethod public void status(PluginCall call) { JSObject result = new JSObject(); for (java.util.Map.Entry<String, Object> entry : playback.status().entrySet()) result.put(entry.getKey(), entry.getValue()); call.resolve(result); }
    @PluginMethod public void stop(PluginCall call) { playback.stopWeb(call.getString("token")); call.resolve(); }
    @Override protected void handleOnPause() { NvuVoicePlayback.webVisible = false; if (playback != null) playback.stopWeb(null); }
    @Override protected void handleOnResume() { NvuVoicePlayback.webVisible = true; }
    @Override protected void handleOnDestroy() { if (playback != null) { playback.stopWeb(null); if (listener != null) playback.removeListener(listener); } }
}
