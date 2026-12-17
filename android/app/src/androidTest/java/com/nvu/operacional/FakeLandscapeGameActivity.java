package com.nvu.operacional;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.widget.ImageView;
import java.io.InputStream;

/**
 * Isolated Android QA only. A lying "simulator" in its own process showing the driver's GTO result
 * screen (src/androidTest/assets) edge to edge. When it is laid out lying down it tells the NVU test
 * its real window size, because NVU's own process may still believe the screen is upright.
 */
public final class FakeLandscapeGameActivity extends Activity {
    static final String ACTION_DRAWN = "com.nvu.operacional.qa.FAKE_GAME_DRAWN";

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Build.VERSION.SDK_INT >= 28) {
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        ImageView screen = new ImageView(this);
        screen.setScaleType(ImageView.ScaleType.FIT_XY);
        try (InputStream in = getAssets().open("gto-result-2712x1220.png")) {
            Bitmap bitmap = BitmapFactory.decodeStream(in);
            screen.setImageBitmap(bitmap);
        } catch (Exception error) {
            throw new IllegalStateException("QA asset missing", error);
        }
        setContentView(screen);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        }
        screen.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> report(v));
    }

    @Override public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) report(getWindow().getDecorView());
    }

    private void report(View view) {
        int width = view.getWidth(), height = view.getHeight();
        if (width <= 0 || height <= 0) return;
        view.postDelayed(() -> sendBroadcast(new Intent(ACTION_DRAWN)
            .setPackage("com.nvu.operacional.qa")
            .putExtra("width", view.getWidth())
            .putExtra("height", view.getHeight())), 300L);
    }
}
