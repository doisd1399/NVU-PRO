package com.nvu.operacional;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;

/**
 * Guided Android Settings flow for the permanent Pro bubble permission.
 *
 * One dialog lists every step with what is done and what comes next, always offers the action
 * of the current step, remembers how far the driver got (so reopening resumes instead of
 * repeating) and finishes by itself as soon as Android reports the permission. The order of the
 * steps is imposed by Android, see {@link ProOverlaySetupPolicy}.
 */
public final class ProOverlayPermissionSetupActivity extends Activity {
    private static final int REQUEST_OVERLAY_TRY = 4111;
    private static final int REQUEST_APP_INFO = 4112;
    private static final int REQUEST_OVERLAY_ENABLE = 4113;
    private static final String PREFS = "nvu_overlay_setup";
    private static final String KEY_TRIED_AT = "triedAt";
    private static final String KEY_UNLOCK_AT = "unlockOpenedAt";

    private AlertDialog dialog;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) {
            // Do not restart a settings flow after the OS recreates this Activity.
            finish();
            return;
        }
        // No capture session can be alive here (the Web dialog does not offer this guide then),
        // so this reading is the driver's own permission.
        if (isGranted()) { clearProgress(); finish(); return; }
        SharedPreferences progress = progress();
        showStep(ProOverlaySetupPolicy.startStep(false, Build.VERSION.SDK_INT,
            progress.getLong(KEY_TRIED_AT, 0L), progress.getLong(KEY_UNLOCK_AT, 0L), System.currentTimeMillis()), false);
    }

    @Override protected void onDestroy() {
        if (dialog != null && dialog.isShowing()) dialog.dismiss();
        dialog = null;
        super.onDestroy();
    }

    private void showStep(ProOverlaySetupPolicy.Step step, boolean stillBlocked) {
        if (isFinishing()) return;
        if (dialog != null && dialog.isShowing()) dialog.dismiss();
        final int sdk = Build.VERSION.SDK_INT;
        AlertDialog.Builder builder = new AlertDialog.Builder(this)
            .setTitle(stillBlocked ? "Sobreposição ainda desativada" : "Ativar a bolha permanente")
            .setMessage(buildChecklist(step, sdk, stillBlocked))
            .setPositiveButton(actionLabel(step), (d, which) -> openScreenFor(step))
            .setNegativeButton("Agora não", (d, which) -> finish())
            .setOnCancelListener(d -> finish());
        if (ProOverlaySetupPolicy.positionOf(step, sdk) > 1) {
            builder.setNeutralButton("Recomeçar", (d, which) -> {
                clearProgress();
                showStep(ProOverlaySetupPolicy.hasRestrictedUnlockStep(sdk)
                    ? ProOverlaySetupPolicy.Step.OVERLAY_TRY : ProOverlaySetupPolicy.Step.OVERLAY_ENABLE, false);
            });
        }
        dialog = builder.show();
    }

    private static String actionLabel(ProOverlaySetupPolicy.Step step) {
        return step == ProOverlaySetupPolicy.Step.UNLOCK_RESTRICTED ? "Abrir informações do app" : "Abrir sobreposição";
    }

    private CharSequence buildChecklist(ProOverlaySetupPolicy.Step step, int sdk, boolean stillBlocked) {
        final boolean restricted = ProOverlaySetupPolicy.hasRestrictedUnlockStep(sdk);
        final int total = ProOverlaySetupPolicy.totalSteps(sdk);
        final int current = ProOverlaySetupPolicy.positionOf(step, sdk);
        final String[] titles = restricted
            ? new String[] {
                "Abra “Sobrepor a outros apps”, toque em NVU e tente ligar o interruptor.",
                "Nas informações do app NVU, toque no menu ⋮ e escolha “Permitir configurações restritas”.",
                "Volte a “Sobrepor a outros apps”, toque em NVU e ligue o interruptor." }
            : new String[] { "Abra “Sobrepor a outros apps”, toque em NVU e ligue o interruptor." };
        final String[] hints = restricted
            ? new String[] {
                "O Android pode avisar “configuração restrita”. É esperado: esse aviso libera o próximo passo.",
                "Confirme com o bloqueio de tela. Se a opção não aparecer no menu, volte ao passo 1 e toque no "
                    + "interruptor da NVU: em alguns aparelhos ela só aparece depois dessa tentativa.",
                "Depois volte à NVU." }
            : new String[] { "Depois volte à NVU." };

        SpannableStringBuilder out = new SpannableStringBuilder();
        if (stillBlocked) {
            out.append("O Android ainda não liberou a bolha. Repita a liberação e confira cada item.\n\n");
        } else if (restricted) {
            out.append("Em APK instalado fora da loja, o Android bloqueia essa permissão até você liberar "
                + "as configurações restritas. Siga os passos e volte à NVU quando terminar.\n\n");
        }
        for (int i = 1; i <= total; i++) {
            final boolean done = i < current;
            final boolean now = i == current;
            final int start = out.length();
            out.append(done ? "✓ " : now ? "→ " : "• ").append(String.valueOf(i)).append(". ").append(titles[i - 1]);
            if (now) out.setSpan(new StyleSpan(Typeface.BOLD), start, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            else out.setSpan(new ForegroundColorSpan(Color.rgb(128, 128, 128)), start, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            if (now) {
                final int hintStart = out.length() + 1;
                out.append("\n").append(hints[i - 1]);
                out.setSpan(new RelativeSizeSpan(0.9f), hintStart, out.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            }
            out.append(i < total ? "\n\n" : "");
        }
        return out;
    }

    private void openScreenFor(ProOverlaySetupPolicy.Step step) {
        try {
            if (step == ProOverlaySetupPolicy.Step.UNLOCK_RESTRICTED) {
                startActivityForResult(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getPackageName())), REQUEST_APP_INFO);
            } else {
                // Android 11+ ignores a package URI here and may show the full app list.
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION),
                    step == ProOverlaySetupPolicy.Step.OVERLAY_TRY ? REQUEST_OVERLAY_TRY : REQUEST_OVERLAY_ENABLE);
            }
        } catch (Exception error) {
            showFallback();
        }
    }

    private void showFallback() {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
            .setTitle("Não foi possível abrir o Android")
            .setMessage("Abra manualmente Configurações > Apps > NVU e procure “Sobrepor a outros apps” "
                + "(ou “Exibir sobre outros apps”). Para liberar a bolha sem mexer nas configurações, "
                + "use a bolha temporária no Modo Pro.")
            .setPositiveButton("Fechar", (d, which) -> finish())
            .setOnCancelListener(d -> finish())
            .show();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        final ProOverlaySetupPolicy.Step from = requestCode == REQUEST_APP_INFO
            ? ProOverlaySetupPolicy.Step.UNLOCK_RESTRICTED
            : requestCode == REQUEST_OVERLAY_TRY
                ? ProOverlaySetupPolicy.Step.OVERLAY_TRY
                : ProOverlaySetupPolicy.Step.OVERLAY_ENABLE;
        ProModeController.validateOverlayAtEntry(this);
        if (isGranted()) { clearProgress(); finish(); return; }
        rememberReturnFrom(from);
        showStep(ProOverlaySetupPolicy.stepAfterReturn(from, false, Build.VERSION.SDK_INT),
            ProOverlaySetupPolicy.isStillBlockedAfter(from));
    }

    private boolean isGranted() {
        return ProModeController.hasPersistentOverlay(this);
    }

    private SharedPreferences progress() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private void rememberReturnFrom(ProOverlaySetupPolicy.Step from) {
        SharedPreferences.Editor editor = progress().edit();
        long now = System.currentTimeMillis();
        if (from == ProOverlaySetupPolicy.Step.OVERLAY_TRY) {
            editor.putLong(KEY_TRIED_AT, now).remove(KEY_UNLOCK_AT);
        } else if (from == ProOverlaySetupPolicy.Step.UNLOCK_RESTRICTED) {
            editor.putLong(KEY_UNLOCK_AT, now);
        } else {
            // Still blocked after the last step: the next start must repeat the unlock.
            editor.remove(KEY_UNLOCK_AT);
        }
        editor.apply();
    }

    private void clearProgress() {
        progress().edit().clear().apply();
    }
}
