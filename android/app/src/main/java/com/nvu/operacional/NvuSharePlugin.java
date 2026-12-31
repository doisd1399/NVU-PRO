package com.nvu.operacional;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/** Abre o menu de compartilhar do aparelho com o cartão da operação concluída (uma imagem JPEG feita pelo app). */
@CapacitorPlugin(name = "NvuShare")
public class NvuSharePlugin extends Plugin {
    private static final int MAX_BASE64_LENGTH = 12_000_000;

    @PluginMethod
    public void shareImage(PluginCall call) {
        String data = call.getString("data", "");
        if (data == null || data.isEmpty() || data.length() > MAX_BASE64_LENGTH) {
            call.reject("SHARE_IMAGE_INVALID");
            return;
        }
        String title = call.getString("title", "");
        getBridge().execute(() -> {
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                if (bytes.length < 3 || (bytes[0] & 0xff) != 0xff || (bytes[1] & 0xff) != 0xd8) {
                    call.reject("SHARE_IMAGE_INVALID");
                    return;
                }
                // Um arquivo só, sempre substituído: o cartão compartilhado não se acumula no aparelho.
                File folder = new File(getContext().getCacheDir(), "compartilhar");
                if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("SHARE_FOLDER");
                File image = new File(folder, "operacao-nvu.jpg");
                try (FileOutputStream output = new FileOutputStream(image)) {
                    output.write(bytes);
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", image);
                Intent send = new Intent(Intent.ACTION_SEND)
                        .setType("image/jpeg")
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .putExtra(Intent.EXTRA_SUBJECT, title)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(ClipData.newRawUri("", uri));
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(Intent.createChooser(send, "Compartilhar").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        call.resolve();
                    } catch (ActivityNotFoundException error) {
                        call.reject("SHARE_UNAVAILABLE", error);
                    }
                });
            } catch (IOException | IllegalArgumentException error) {
                call.reject("SHARE_IMAGE_FAILED", error);
            }
        });
    }
}
