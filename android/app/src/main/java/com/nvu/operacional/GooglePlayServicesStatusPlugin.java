package com.nvu.operacional;

import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Informa se o Google Play Services está presente e habilitado neste aparelho.
 *
 * Sem ele o login Google LEGADO nunca devolve resultado: a SignInHubActivity abre com a ação
 * NO_IMPL, termina na hora e o plugin não responde, deixando o botão girando para sempre
 * (achado P4 da homologação da Etapa 4). O login não depende só desta checagem: ela existe
 * para o app poder avisar o usuário em vez de esperar uma resposta que não virá.
 */
@CapacitorPlugin(name = "GooglePlayServicesStatus")
public class GooglePlayServicesStatusPlugin extends Plugin {
    private static final String GMS_PACKAGE = "com.google.android.gms";

    @PluginMethod
    public void check(PluginCall call) {
        boolean installed = false;
        boolean enabled = false;
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(GMS_PACKAGE, 0);
            installed = true;
            ApplicationInfo app = info.applicationInfo;
            enabled = app != null && app.enabled;
        } catch (PackageManager.NameNotFoundException ignored) {
            // Aparelho sem Google Play Services (ex.: imagem AOSP, alguns Huawei).
        } catch (RuntimeException ignored) {
            // Falha ao consultar: não bloqueia o login; o JS trata "desconhecido" como disponível.
            JSObject unknown = new JSObject();
            unknown.put("available", true);
            unknown.put("installed", true);
            unknown.put("enabled", true);
            unknown.put("unknown", true);
            call.resolve(unknown);
            return;
        }
        JSObject result = new JSObject();
        result.put("available", installed && enabled);
        result.put("installed", installed);
        result.put("enabled", enabled);
        call.resolve(result);
    }
}
