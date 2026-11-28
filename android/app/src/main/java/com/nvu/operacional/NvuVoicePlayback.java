package com.nvu.operacional;

import android.content.Context;
import android.content.SharedPreferences;
import android.app.NotificationManager;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Set;

/** One process-wide speech channel shared by the WebView and both Pro services.
 * It consumes confirmed events only; it never controls capture or operation state. */
public final class NvuVoicePlayback {
    private static final String PREFS = "nvu_voice_assistant_v1";
    private static final long GAP_MS = 8000L;
    /** Confirmações do Modo Pro: passam pelo silencioso/Não perturbe (nunca por uma chamada). */
    private static final Set<String> ESSENTIAL = new LinkedHashSet<>(Arrays.asList("event_pro_ready", "event_trip_detected", "event_trip_saved", "event_trip_saved_b", "event_trip_saved_c", "event_pause_needed", "event_trip_failed", "event_offline", "event_back_online"));
    private static final int FADE_STEPS = 6; private static final long FADE_STEP_MS = 35L;
    private static NvuVoicePlayback instance;
    private static final Set<String> CUES = new LinkedHashSet<>(Arrays.asList(
        "driver_greet_morning_idle", "driver_greet_morning_job", "driver_greet_morning_active", "driver_greet_afternoon_idle", "driver_greet_afternoon_job",
        "driver_greet_afternoon_active", "driver_greet_night_idle", "driver_greet_night_job", "driver_greet_night_active", "admin_greet_morning_calm",
        "admin_greet_morning_active", "admin_greet_morning_news", "admin_greet_afternoon_calm", "admin_greet_afternoon_active", "admin_greet_afternoon_news",
        "admin_greet_night_calm", "admin_greet_night_active", "admin_greet_night_news", "event_new_job", "event_job_cancelled",
        "event_pro_ready", "event_job_started", "event_trip_detected", "event_trip_saved", "event_trip_saved_b",
        "event_trip_saved_c", "event_half_done", "event_near_goal", "event_last_trip", "event_goal_reached",
        "event_pause_needed", "event_trip_failed", "event_offline", "event_back_online", "event_deadline_near",
        "event_deadline_goal_risk", "event_deadline_passed", "event_job_completed", "event_payment_confirmed", "admin_late",
        "admin_driver_completed", "admin_goal_reached", "admin_driver_started", "admin_trips_batch", "admin_job_declined",
        "admin_payments_due", "admin_payment_received", "admin_new_candidate", "admin_partnership_offer",
        "driver_greeting_1", "driver_greeting_2", "driver_greeting_3", "driver_greeting_4", "driver_greeting_5", "admin_greeting_1", "admin_greeting_2", "admin_greeting_3", "admin_greeting_4", "admin_greeting_5", "page_operations", "page_assign", "page_active_jobs", "page_team", "page_recruitment", "page_fleet", "page_trips", "page_partnerships", "page_wallet"));

    public interface Callback { void started(); void finished(boolean played, boolean failed); }
    public interface Listener { void state(boolean busy, String token, String stage); }
    private static final class Request {
        final String cue, token, owner, dedupeKey; final int priority; final long expiresAt; final Callback callback;
        boolean started; boolean chained; boolean essential; Float volume;
        Request(String cue, String token, String owner, int priority, long expiresAt, String dedupeKey, Callback callback) {
            this.dedupeKey = dedupeKey; this.cue = cue; this.token = token; this.owner = owner; this.priority = priority; this.expiresAt = expiresAt; this.callback = callback;
        }
    }
    private final Context context;
    private final SharedPreferences prefs;
    private final java.util.function.LongSupplier wallClock;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ArrayList<Listener> listeners = new ArrayList<>();
    private final LinkedHashSet<String> seen = new LinkedHashSet<>();
    private final HashMap<String, Long> lastCueAt = new HashMap<>();
    private Request active, pending;
    /** Confirmações do Modo Pro que chegaram com a fila ocupada: esperam a vez em ordem (antes a mais nova apagava a anterior e a viagem registrada ficava muda). */
    private final java.util.ArrayDeque<Request> proQueue = new java.util.ArrayDeque<>();
    private static final int PRO_QUEUE_MAX = 4;
    private static boolean automation(Request request) { return request != null && request.owner != null && request.owner.startsWith("automation:"); }
    private boolean queuedDuplicate(String token, String dedupeKey) { for (Request queued : proQueue) if (queued.token.equals(token) || queued.dedupeKey.equals(dedupeKey)) return true; return false; }
    private MediaPlayer player;
    private long lastFinished;
    private final Runnable pumpRunnable = this::pump;
    private final Runnable watchdog = () -> finish(false, true);
    private final AudioManager.OnAudioFocusChangeListener focusListener = change -> {
        // Outro app (chamada, navegação) tomou o foco: a fala para; ducking (música abaixa) não nos afeta.
        // Modo Pro (jogo à frente): o jogo costuma pedir o foco de novo a cada som e cortava a confirmação ao meio; aí só uma chamada interrompe.
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) { if (active != null && (!automation(active) || inCall())) finish(false, false); }
    };
    private Object focusRequest;
    private int fadeStep; private float fadeLevel; private MediaPlayer fadePlayer;
    private final Runnable fadeRunnable = this::fadeTick;

    private NvuVoicePlayback(Context context) { this(context, System::currentTimeMillis); }
    NvuVoicePlayback(Context context, java.util.function.LongSupplier wallClock) { this.context = context.getApplicationContext(); this.wallClock = wallClock; prefs = this.context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String saved = prefs.getString("seenEvents", ""); if (!saved.isEmpty()) seen.addAll(Arrays.asList(saved.split("\u001f")));
    }
    private long wall() { return wallClock.getAsLong(); }
    public static synchronized NvuVoicePlayback get(Context context) {
        if (instance == null) instance = new NvuVoicePlayback(context);
        return instance;
    }
    public static boolean isConfigured(Context context) { return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("configured", false); }
    public static boolean validCue(String cue) { return cue != null && (CUES.contains(cue) || NvuVoiceContextCues.IDS.contains(cue)); }
    public void addListener(Listener listener) { handler.post(() -> { if (!listeners.contains(listener)) listeners.add(listener); }); }
    public void removeListener(Listener listener) { handler.post(() -> listeners.remove(listener)); }
    public boolean busy() { return active != null || NvuAudioManager.isLegacyVoicePlaying(); }
    private void state(String token, String stage) {
        for (Listener listener : new ArrayList<>(listeners)) { try { listener.state(busy(), token, stage); } catch (RuntimeException ignored) { } }
    }
    public void configure(boolean enabled, String voice, double volume, String uid, Runnable done) {
        configure(enabled, voice, volume, uid, "complete", done);
    }
    public void configure(boolean enabled, String voice, double volume, String uid, String mode, Runnable done) {
        configure(enabled, voice, volume, uid, mode, true, done);
    }
    public void configure(boolean enabled, String voice, double volume, String uid, String mode, boolean respectPhone, Runnable done) {
        handler.post(() -> {
            String oldUser = prefs.getString("userId", "");
            boolean changedUser = !oldUser.isEmpty() && !oldUser.equals(uid);
            prefs.edit().putBoolean("configured", true).putBoolean("enabled", enabled).putString("voice", "female".equals(voice) ? "female" : "male")
                .putString("mode", "quiet".equals(mode) ? "quiet" : "complete").putFloat("volume", (float) Math.max(0, Math.min(1, volume))).putBoolean("respectPhone", respectPhone).putString("userId", uid).apply();
            if (!enabled || changedUser) {
                stopAll(); NvuAudioManager.silenceLegacyVoices();
                if (changedUser) { seen.clear(); lastCueAt.clear(); prefs.edit().remove("seenEvents").apply(); }
            } else if (player != null) {
                try { float level = prefs.getFloat("volume", .4225f); fadeLevel = level; if (fadePlayer == null || fadeStep >= FADE_STEPS) player.setVolume(level, level); } catch (RuntimeException ignored) { }
            }
            state("", "configured"); if (done != null) done.run();
        });
    }
    public void enqueue(String cue, String token, String owner, int priority, long expiresAt, Callback callback) {
        enqueue(cue, token, owner, priority, expiresAt, token, callback);
    }
    public void enqueue(String cue, String token, String owner, int priority, long expiresAt, String dedupeKey, Callback callback) {
        enqueue(cue, token, owner, priority, expiresAt, dedupeKey, false, callback);
    }
    /** `chained`: parte seguinte de um resumo pedido pelo usuário; segue sem o intervalo mínimo entre falas automáticas. */
    public void enqueue(String cue, String token, String owner, int priority, long expiresAt, String dedupeKey, boolean chained, Callback callback) {
        enqueue(cue, token, owner, priority, expiresAt, dedupeKey, chained, priority >= 4 || ESSENTIAL.contains(cue), null, callback);
    }
    /** `essential`: confirmação do Modo Pro ou aviso crítico; `volume`: ganho desta fala (teto e volume da categoria já aplicados), null = o salvo. */
    public void enqueue(String cue, String token, String owner, int priority, long expiresAt, String dedupeKey, boolean chained, boolean essential, Float volume, Callback callback) {
        handler.post(() -> {
            if (("quiet".equals(prefs.getString("mode", "complete")) && Arrays.asList("event_pro_ready", "event_trip_saved_b", "event_trip_saved_c", "event_half_done", "event_near_goal", "admin_driver_started", "admin_trips_batch").contains(cue)) || !validCue(cue) || token == null || token.isEmpty() || !prefs.getBoolean("enabled", true) || expiresAt <= wall()) {
                try { callback.finished(false, false); } catch (RuntimeException ignored) { } return;
            }
            long last = lastCueAt.containsKey(cue) ? lastCueAt.get(cue) : 0L;
            if (seen.contains(dedupeKey) || (active != null && (active.token.equals(token) || active.dedupeKey.equals(dedupeKey))) || (pending != null && (pending.token.equals(token) || pending.dedupeKey.equals(dedupeKey))) || queuedDuplicate(token, dedupeKey)
                || (owner.startsWith("automation:") && last > 0 && SystemClock.elapsedRealtime() - last < 12000L)) {
                try { callback.finished(false, false); } catch (RuntimeException ignored) { } return;
            }
            if (phoneBlocks(essential)) { try { callback.finished(false, false); } catch (RuntimeException ignored) { } return; }
            Request request = new Request(cue, token, owner, priority, Math.min(expiresAt, wall() + (chained ? 90000L : 20000L)), dedupeKey == null || dedupeKey.isEmpty() ? token : dedupeKey, callback);
            request.chained = chained; request.essential = essential; request.volume = volume;
            if (active != null || NvuAudioManager.isLegacyVoicePlaying() || !chained && lastFinished > 0 && SystemClock.elapsedRealtime() - lastFinished < GAP_MS) {
                // Modo Pro: duas confirmações seguidas (viagem registrada + marco, ou duas viagens) esperam em fila, em vez de uma apagar a outra.
                if (automation(request) && automation(pending)) {
                    if (request.priority > pending.priority) { proQueue.addFirst(pending); pending = request; } else proQueue.addLast(request);
                    while (proQueue.size() > PRO_QUEUE_MAX) complete(proQueue.pollFirst(), false, false);
                    pump(); return;
                }
                if (priority < 2 && active != null) { try { callback.finished(false, false); } catch (RuntimeException ignored) { } return; }
                if (pending != null && pending.priority > priority) { try { callback.finished(false, false); } catch (RuntimeException ignored) { } return; }
                if (pending != null) complete(pending, false, false);
                pending = request; pump(); return;
            }
            if (pending != null) { if (pending.priority > priority) { try { callback.finished(false, false); } catch (RuntimeException ignored) { } return; } complete(pending, false, false); pending = null; }
            start(request);
        });
    }
    private void complete(Request request, boolean played, boolean failed) { try { request.callback.finished(played, failed); } catch (RuntimeException ignored) { } }
    private void start(Request request) {
        if (active != null || !prefs.getBoolean("enabled", true) || request.expiresAt <= wall() || phoneBlocks(request.essential)) { complete(request, false, false); return; }
        active = request;
        if (!acquireFocus(automation(request))) { finish(false, false); return; }
        try {
            MediaPlayer next = new MediaPlayer(); player = next;
            next.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            String asset = "public/audio/nvu/" + prefs.getString("voice", "male") + "/" + request.cue + ".mp3";
            try (AssetFileDescriptor fd = context.getAssets().openFd(asset)) { next.setDataSource(fd.getFileDescriptor(), fd.getStartOffset(), fd.getLength()); }
            float level = request.volume != null ? Math.max(0f, Math.min(1f, request.volume)) : prefs.getFloat("volume", .4225f); next.setVolume(0f, 0f); next.setLooping(false);
            next.setOnPreparedListener(ready -> {
                if (active != request || player != ready) return;
                if (request.expiresAt <= wall()) { finish(false, false); return; }
                try {
                    ready.start(); beginFade(ready, level); request.started = true; seen.add(request.dedupeKey);
                    while (seen.size() > 2048) seen.remove(seen.iterator().next());
                    prefs.edit().putString("seenEvents", String.join("\u001f", seen)).apply();
                    lastCueAt.put(request.cue, SystemClock.elapsedRealtime());
                    request.callback.started(); state(request.token, "started");
                } catch (RuntimeException error) { finish(false, true); }
            });
            next.setOnCompletionListener(done -> { if (player == done) finish(true, false); });
            next.setOnErrorListener((failed, what, extra) -> { if (player == failed) finish(false, true); return true; });
            state(request.token, "preparing"); handler.postDelayed(watchdog, 15000L); next.prepareAsync();
        } catch (Exception error) { finish(false, true); }
    }
    private void finish(boolean played, boolean failed) {
        handler.removeCallbacks(watchdog); handler.removeCallbacks(fadeRunnable); fadePlayer = null; abandonFocus();
        Request done = active; active = null;
        if (player != null) { try { player.setOnPreparedListener(null); player.setOnCompletionListener(null); player.setOnErrorListener(null); player.release(); } catch (RuntimeException ignored) { } player = null; }
        if (done != null) {
            if (done.started) lastFinished = SystemClock.elapsedRealtime();
            complete(done, played, failed); state(done.token, failed ? "failed" : "finished");
        }
        pump();
    }
    private boolean inCall() {
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return false;
            int mode = audio.getMode();
            return mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_RINGTONE;
        } catch (RuntimeException ignored) { return false; }
    }
    /** Chamada em andamento: nada fala. Silencioso/vibrar e Não perturbe: só as confirmações essenciais do Modo Pro. */
    private boolean phoneBlocks(boolean essential) {
        if (!prefs.getBoolean("respectPhone", true)) return false;
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio != null) {
                int mode = audio.getMode();
                if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION || mode == AudioManager.MODE_RINGTONE) return true;
                if (!essential && audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL) return true;
            }
            if (!essential) {
                NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (notifications != null && notifications.getCurrentInterruptionFilter() > NotificationManager.INTERRUPTION_FILTER_ALL) return true;
            }
        } catch (RuntimeException ignored) { /* sem acesso ao estado do aparelho: fala normalmente */ }
        return false;
    }
    /** Foco de áudio "pode abaixar": a música dos outros apps diminui enquanto fala e volta depois. Recusado (ex.: chamada) = não fala. */
    private boolean acquireFocus(boolean pro) {
        // Modo Pro: o foco serve só para abaixar a música dos outros apps. Se o jogo (ou o sistema, com o app em segundo plano) negar,
        // a confirmação fala mesmo assim; a chamada em andamento já foi checada em phoneBlocks.
        boolean respect = prefs.getBoolean("respectPhone", true) && !pro;
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return true;
            int result;
            if (Build.VERSION.SDK_INT >= 26) {
                AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
                AudioFocusRequest request = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(attributes).setOnAudioFocusChangeListener(focusListener, handler).build();
                focusRequest = request; result = audio.requestAudioFocus(request);
            } else result = audio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK);
            return result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED || !respect;
        } catch (RuntimeException ignored) { return true; }
    }
    private void abandonFocus() {
        try {
            AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
            if (audio == null) return;
            if (Build.VERSION.SDK_INT >= 26) { if (focusRequest instanceof AudioFocusRequest) audio.abandonAudioFocusRequest((AudioFocusRequest) focusRequest); }
            else audio.abandonAudioFocus(focusListener);
        } catch (RuntimeException ignored) { }
        focusRequest = null;
    }
    /** Entrada suave (~0,2 s): evita o estalo e o susto no começo da fala. */
    private void beginFade(MediaPlayer started, float level) {
        handler.removeCallbacks(fadeRunnable); fadePlayer = started; fadeLevel = level; fadeStep = 0; fadeTick();
    }
    private void fadeTick() {
        MediaPlayer current = fadePlayer; if (current == null || current != player) return;
        float volume = fadeLevel * Math.min(1f, fadeStep / (float) FADE_STEPS);
        try { current.setVolume(volume, volume); } catch (RuntimeException ignored) { }
        if (fadeStep < FADE_STEPS) { fadeStep++; handler.postDelayed(fadeRunnable, FADE_STEP_MS); }
    }
    private void pump() {
        handler.removeCallbacks(pumpRunnable);
        if (active != null) return;
        if (pending == null) pending = proQueue.pollFirst();
        if (pending == null) return;
        if (!prefs.getBoolean("enabled", true) || pending.expiresAt <= wall()) { Request old = pending; pending = null; complete(old, false, false); pump(); return; }
        long wait = NvuAudioManager.isLegacyVoicePlaying() ? 150L : pending.chained ? 0L : Math.max(0L, lastFinished > 0 ? GAP_MS - (SystemClock.elapsedRealtime() - lastFinished) : 0L);
        if (wait > 0) { handler.postDelayed(pumpRunnable, Math.min(wait, Math.max(1L, pending.expiresAt - wall()))); return; }
        Request next = pending; pending = null; start(next);
    }
    /**
     * O app (WebView) está à frente? Em segundo plano (Modo Pro com o jogo à frente) só o canal nativo pode falar.
     * Começa em "não": se o sistema recriou o processo só para o serviço do Modo Pro, não há interface para falar a conclusão.
     */
    static volatile boolean webVisible = false;
    /** Último aviso do Modo Pro e o motivo de não ter falado: fica gravado e aparece em Preferências, para o problema ser achado sem adivinhar. */
    private void note(String text) { try { prefs.edit().putLong("lastDecisionAt", wall()).putString("lastDecision", text).apply(); } catch (RuntimeException ignored) { } }
    public java.util.Map<String, Object> status() {
        java.util.HashMap<String, Object> out = new java.util.HashMap<>();
        out.put("configured", prefs.getBoolean("configured", false)); out.put("enabled", prefs.getBoolean("enabled", true));
        out.put("followUp", prefs.getBoolean("followUp", true)); out.put("accountSet", !prefs.getString("userId", "").isEmpty());
        out.put("respectPhone", prefs.getBoolean("respectPhone", true)); out.put("mode", prefs.getString("mode", "complete"));
        out.put("lastDecision", prefs.getString("lastDecision", "")); out.put("lastDecisionAt", prefs.getLong("lastDecisionAt", 0L));
        return out;
    }
    /** Acompanhamento da operação ligado pela pessoa (mesmo ajuste "Acompanhamento" do assistente). */
    public void setFollowUp(boolean on) { handler.post(() -> prefs.edit().putBoolean("followUp", on).apply()); }
    /** Marco de progresso que acabou de ser atingido: 25, 50, 75 ou 100 %, com a frase aprovada que já existe para ele. */
    static final class Milestone { final int percent; final String cue; Milestone(int percent, String cue) { this.percent = percent; this.cue = cue; } }
    /**
     * Maior marco novo entre `previous` e `progress` viagens confirmadas de `total` (um salto de 20% para 80% fala só o de 75%).
     * 100% = meta atingida (aguardando finalizar) ou operação finalizada, conforme o servidor já tenha fechado o trabalho.
     * No modo silencioso só a conclusão fala (as demais não são "importantes").
     */
    static Milestone milestoneFor(int previous, int progress, int total, boolean closed, boolean quiet) {
        if (total <= 0 || previous < 0 || progress <= previous || progress > total) return null;
        int[] marks = {100, 75, 50, 25};
        for (int mark : marks) {
            if ((long) progress * 100 >= (long) mark * total && (long) previous * 100 < (long) mark * total) {
                if (quiet && mark != 100) return null;
                String cue = mark == 100 ? (closed ? "ctx_driver_done_generic" : "ctx_driver_ready_to_finish") : "ctx_driver_progress_" + mark;
                return new Milestone(mark, cue);
            }
        }
        return null;
    }
    /**
     * Chamada só depois do ACK durável do servidor, logo após a confirmação da viagem. A chave de repetição é a mesma da interface
     * (ms|motorista|empresa|trabalho|marco): se o app já falou ou falar depois, o marco nunca toca duas vezes.
     * Conclusão fechada pelo servidor só é falada aqui com o app em segundo plano; com o app à frente a interface fala a versão completa.
     */
    public static void progressMilestone(Context context, String driverId, String companyId, String jobId, int previous, int progress, int total, boolean closed) {
        try {
            NvuVoicePlayback voice = get(context);
            if (!isConfigured(context)) { voice.note("Progresso: o assistente ainda não foi configurado neste celular. Abra o app uma vez."); return; }
            if (driverId == null || driverId.isEmpty() || companyId == null || companyId.isEmpty() || jobId == null || jobId.isEmpty()) { voice.note("Progresso: faltou identificar motorista, empresa ou trabalho."); return; }
            if (!driverId.equals(voice.prefs.getString("userId", ""))) { voice.note("Progresso: a voz do app está configurada para outra conta."); return; }
            if (!voice.prefs.getBoolean("followUp", true)) { voice.note("Progresso: o Acompanhamento contextual está desligado em Preferências."); return; }
            Milestone milestone = milestoneFor(previous, progress, total, closed, "quiet".equals(voice.prefs.getString("mode", "complete")));
            if (milestone == null) { voice.note("Progresso: " + progress + " de " + total + " viagens, nenhum marco (25/50/75/100%) atingido" + (total <= 0 ? " ou total da operação desconhecido." : ".")); return; }
            if (closed && webVisible) { voice.note("Conclusão: o app está à frente e fala a versão completa."); return; }
            String key = "ms|" + driverId + "|" + companyId + "|" + jobId + "|" + milestone.percent;
            // Confirmação do Modo Pro (jogo à frente, celular muitas vezes no silencioso/Não perturbe): essencial como "viagem registrada"; chamada nunca.
            final int percent = milestone.percent;
            voice.enqueue(milestone.cue, key, "automation:milestone", 3, voice.wall() + 60000L, key, true, true, null, new Callback() {
                public void started() { voice.note("Falou o marco de " + percent + "%."); }
                public void finished(boolean played, boolean failed) { if (!played) voice.note("Marco de " + percent + "% não tocou: " + (failed ? "falha ao reproduzir o áudio." : "chamada em andamento, voz desligada ou já falado.")); }
            });
        } catch (RuntimeException ignored) { /* Audio never alters the confirmed trip. */ }
    }
    /** Called only after the native writer has durably accepted the server ACK. */
    public static void confirmedTrip(Context context, String driverId, String companyId, String tripId) {
        try {
            NvuVoicePlayback voice = get(context);
            if (!isConfigured(context)) { voice.note("Viagem registrada: o assistente ainda não foi configurado neste celular. Abra o app uma vez."); return; }
            if (driverId == null || driverId.isEmpty() || companyId == null || companyId.isEmpty() || tripId == null || tripId.isEmpty()) { voice.note("Viagem registrada: faltou identificar motorista, empresa ou viagem."); return; }
            if (!driverId.equals(voice.prefs.getString("userId", ""))) { voice.note("Viagem registrada: a voz do app está configurada para outra conta."); return; }
            String key = "event_trip_saved|" + driverId + "|" + companyId + "|" + tripId;
            voice.enqueue("event_trip_saved", key, "automation:confirmed", 3, voice.wall() + 20000L, key, new Callback() {
                public void started() { voice.note("Falou \"viagem registrada\"."); }
                public void finished(boolean played, boolean failed) { if (!played) voice.note("\"Viagem registrada\" não tocou: " + (failed ? "falha ao reproduzir o áudio." : "chamada em andamento, voz desligada ou já falado.")); }
            });
        } catch (RuntimeException ignored) { /* Audio never alters the confirmed trip. */ }
    }
    public void stopWeb(String token) { handler.post(() -> {
        if (pending != null && "web".equals(pending.owner) && (token == null || token.equals(pending.token))) { Request old = pending; pending = null; complete(old, false, false); }
        if (active != null && "web".equals(active.owner) && (token == null || token.equals(active.token))) finish(false, false);
    }); }
    public void cancelOwner(String owner) { handler.post(() -> {
        if (pending != null && owner.equals(pending.owner)) { Request old = pending; pending = null; complete(old, false, false); }
        for (java.util.Iterator<Request> it = proQueue.iterator(); it.hasNext();) { Request queued = it.next(); if (owner.equals(queued.owner)) { it.remove(); complete(queued, false, false); } }
        if (active != null && owner.equals(active.owner)) finish(false, false);
    }); }
    private void stopAll() {
        handler.removeCallbacks(pumpRunnable);
        if (pending != null) { Request old = pending; pending = null; complete(old, false, false); }
        while (!proQueue.isEmpty()) complete(proQueue.pollFirst(), false, false);
        if (active != null) finish(false, false);
    }
}
