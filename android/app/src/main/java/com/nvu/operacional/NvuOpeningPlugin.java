package com.nvu.operacional;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * A página avisa que a primeira tela está inteira (imagens, veículos e estrela em movimento). Até esse aviso a abertura do Android
 * continua por cima: o usuário nunca vê a tela vazia nem montada aos poucos. MainActivity tem um limite próprio, caso ele não venha.
 */
@CapacitorPlugin(name = "NvuOpening")
public class NvuOpeningPlugin extends Plugin {
    @PluginMethod
    public void ready(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            MainActivity activity = (MainActivity) getActivity();
            activity.runOnUiThread(activity::finishOpening);
        }
        call.resolve();
    }
}
