package com.nvu.operacional;

import android.app.Activity;
import android.content.Context;
import android.os.Build;
import android.os.PowerManager;
import android.util.Log;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

/**
 * B172: pede ao Android a taxa alta da tela (90/120 Hz) enquanto o app está aberto. Sem esse pedido, vários aparelhos
 * mantêm o app a 60 Hz mesmo com tela de 120 Hz: arraste e animações ficam limitados a 60 quadros por segundo.
 *
 * Só muda a taxa, nunca a resolução. Com a economia de bateria ligada o pedido é retirado. A escolha do usuário nas
 * configurações do aparelho (por exemplo, tela fixa em 60 Hz) continua valendo, porque quem decide é o Android.
 */
final class HighRefreshRate {
    /** Acima disso o tempo por quadro fica curto demais para uma página web e o gasto de bateria não compensa. */
    static final float MAX_HZ = 121f;
    static final int KEEP_SYSTEM_CHOICE = 0;

    private HighRefreshRate() {}

    static final class Choice {
        final int modeId;
        final float hz;
        Choice(int modeId, float hz) { this.modeId = modeId; this.hz = hz; }
    }

    /** Maior taxa até MAX_HZ com a MESMA resolução atual; KEEP_SYSTEM_CHOICE quando não há taxa acima de 60 Hz. */
    static Choice choose(int width, int height, int[] ids, int[] widths, int[] heights, float[] rates, boolean powerSave) {
        Choice best = new Choice(KEEP_SYSTEM_CHOICE, 0f);
        if (powerSave) return best;
        for (int i = 0; i < ids.length; i++) {
            if (widths[i] != width || heights[i] != height) continue;
            if (rates[i] > MAX_HZ || rates[i] < 61f || rates[i] <= best.hz) continue;
            best = new Choice(ids[i], rates[i]);
        }
        return best;
    }

    static Display displayOf(Activity activity) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? activity.getDisplay() : activity.getWindowManager().getDefaultDisplay();
    }

    static boolean powerSave(Context context) {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return power != null && power.isPowerSaveMode();
    }

    /** Aplicado ao voltar para a tela: cobre abertura, retorno e mudança da economia de bateria. */
    static void apply(Activity activity, View webView) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        try {
            Display display = displayOf(activity);
            if (display == null) return;
            Display.Mode current = display.getMode();
            Display.Mode[] modes = display.getSupportedModes();
            int[] ids = new int[modes.length], widths = new int[modes.length], heights = new int[modes.length];
            float[] rates = new float[modes.length];
            for (int i = 0; i < modes.length; i++) {
                ids[i] = modes[i].getModeId();
                widths[i] = modes[i].getPhysicalWidth();
                heights[i] = modes[i].getPhysicalHeight();
                rates[i] = modes[i].getRefreshRate();
            }
            Choice choice = choose(current.getPhysicalWidth(), current.getPhysicalHeight(), ids, widths, heights, rates, powerSave(activity));
            Window window = activity.getWindow();
            WindowManager.LayoutParams params = window.getAttributes();
            if (params.preferredDisplayModeId != choice.modeId) {
                params.preferredDisplayModeId = choice.modeId;
                window.setAttributes(params);
            }
            // Android 15+: cada parte da tela também pede a sua taxa; sem isto o WebView pode continuar a 60 Hz.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM && webView != null) {
                webView.setRequestedFrameRate(choice.hz > 0f ? choice.hz : View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT);
            }
        } catch (RuntimeException error) {
            // Aparelho que não aceita o pedido: segue na taxa escolhida pelo sistema.
            Log.w("NVU", "Taxa alta da tela não aplicada", error);
        }
    }
}
