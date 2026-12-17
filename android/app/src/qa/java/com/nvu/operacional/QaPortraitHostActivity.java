package com.nvu.operacional;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.widget.TextView;

/**
 * QA build only (src/qa). Stands for NVU left open upright in the background while the simulator is
 * in front: the process keeps following this stopped activity's configuration, which is what made
 * the temporary bubble size its capture upright. Never shipped in release.
 */
public final class QaPortraitHostActivity extends Activity {
    static volatile QaPortraitHostActivity current;
    static volatile boolean resumed;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        TextView label = new TextView(this);
        label.setText("NVU QA host");
        label.setTextColor(Color.WHITE);
        label.setBackgroundColor(Color.rgb(20, 24, 28));
        setContentView(label);
        current = this;
    }

    @Override protected void onResume() { super.onResume(); current = this; resumed = true; }
    @Override protected void onPause() { resumed = false; super.onPause(); }
    @Override protected void onDestroy() { if (current == this) current = null; super.onDestroy(); }
}
