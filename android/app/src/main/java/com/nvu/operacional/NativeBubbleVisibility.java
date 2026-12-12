package com.nvu.operacional;

import android.view.View;
import android.view.WindowManager;

/** Hides a window without detaching it or changing the user's coordinates. */
final class NativeBubbleVisibility {
    private View target;
    private int originalTouchFlag;
    private boolean layoutRetryPending;

    void apply(View view, WindowManager.LayoutParams params, WindowManager manager, boolean visible) {
        if (view == null || params == null) { target = null; layoutRetryPending = false; return; }
        if (target != view) {
            target = view;
            layoutRetryPending = false;
            originalTouchFlag = params.flags & WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        }
        int flags = visible
            ? (params.flags & ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE) | originalTouchFlag
            : params.flags | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        int visibility = visible ? View.VISIBLE : View.INVISIBLE;
        boolean changed = params.flags != flags || view.getVisibility() != visibility;
        params.flags = flags;
        if (view.getVisibility() != visibility) view.setVisibility(visibility);
        if ((changed || layoutRetryPending) && manager != null && view.isAttachedToWindow()) {
            try {
                manager.updateViewLayout(view, params);
                layoutRetryPending = false;
            } catch (RuntimeException ignored) {
                // OEM WindowManager can reject a layout while rotating or restoring a window.
                // Retry on the next existing visibility pass; do not create another bubble.
                layoutRetryPending = true;
            }
        }
    }
}
