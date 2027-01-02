package com.nvu.operacional;

import android.content.Intent;
import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.RenderProcessGoneDetail;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import com.google.firebase.auth.FirebaseAuth;
import io.capawesome.capacitorjs.plugins.firebase.authentication.FirebaseAuthenticationPlugin;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static final String EXTRA_NATIVE_ROUTE = "nvuNativeRoute";
    public static final String EXTRA_NATIVE_PROFILE_TAB = "nvuNativeProfileTab";
    private static final String WEB_ASSET_RELEASE_KEY = BuildConfig.VERSION_CODE + ":" + BuildConfig.VERSION_NAME;
    private FirebaseAuth.AuthStateListener proQueueAuthListener;
    private boolean webViewRecoveryRequested;
    private static long lastWebViewRecoveryAt;
    /** Cor da abertura: a mesma de styles.xml e do index.html enquanto a primeira tela é preparada. */
    private static final int OPENING_COLOR = 0xFF0D1011;
    private static final long OPENING_LIMIT_MS = 4_000;
    private boolean opening = true;
    /** Abertura do Android 12+, que passa para a janela do app no primeiro quadro (SplashScreenView). */
    private View openingView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(GtoObserverPlugin.class);
        registerPlugin(SimpleAutomationPlugin.class);
        registerPlugin(ProOverlayProbePlugin.class);
        registerPlugin(PrintDiagnosticsPlugin.class);
        registerPlugin(NvuVoicePlugin.class);
        registerPlugin(GooglePlayServicesStatusPlugin.class);
        registerPlugin(NvuFrameMetricsPlugin.class);
        registerPlugin(NvuSharePlugin.class);
        registerPlugin(NvuOpeningPlugin.class);
        super.onCreate(savedInstanceState);
        holdOpening();
        invalidateWebAssetCacheForCurrentRelease();
        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public void onPageLoaded(WebView view) {
                    lastViewportInsets = "";
                    publishViewportInsets();
                }
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    // Android can discard only the WebView renderer while NVU
                    // is in the background. Recreate the bridge once instead of
                    // retaining a dead white surface. Auth, routes and durable
                    // pending commands remain in their existing local stores.
                    if (!webViewRecoveryRequested && !isFinishing() && !isDestroyed()) {
                        webViewRecoveryRequested = true;
                        long now = android.os.SystemClock.elapsedRealtime();
                        boolean repeated = lastWebViewRecoveryAt > 0 && now - lastWebViewRecoveryAt < 30_000;
                        lastWebViewRecoveryAt = now;
                        getWindow().getDecorView().post(() -> {
                            if (isFinishing() || isDestroyed()) return;
                            if (repeated) {
                                // A repeatedly failing renderer must not cause
                                // an automatic recreation loop or a dead page.
                                new AlertDialog.Builder(MainActivity.this)
                                    .setTitle("Não foi possível retomar a tela")
                                    .setMessage("Seus registros foram preservados. Reabra a tela para continuar.")
                                    .setPositiveButton("Reabrir", (dialog, which) -> recreate())
                                    .setCancelable(false)
                                    .show();
                            } else recreate();
                        });
                    }
                    return true;
                }
            });
        }
        // Profile hero must render underneath a transparent status bar. Disable
        // framework inset fitting here; the Web route applies its own safe-area
        // padding and contrast without changing any business flow.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
        }
        // Opaque native surface in the NVU page color. The WebView covers the
        // whole window, so this is only seen in a frame the WebView has not
        // drawn yet (returning from background, resize): it must match the app
        // instead of flashing black/white. Status bar stays transparent above.
        applyThemeSurface();
        keepRendererImportant();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            );
        }
        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        // NVU starts in its own light theme unless localStorage says otherwise.
        // The Web controller immediately applies the persisted NVU theme; this
        // native default prevents Android's system theme from forcing white icons
        // during login/selector first paint.
        insetsController.setAppearanceLightStatusBars(true);
        // Read, rather than consume, insets: Capacitor retains ownership of its
        // own listener. Re-publish after every size/cutout/system-bar change.
        WebView insetView = getBridge() == null ? null : getBridge().getWebView();
        // index.html escolhe a largura da página pelo <meta viewport> (deitado: a de um computador, desenhada menor).
        if (insetView != null) insetView.getSettings().setUseWideViewPort(true);
        if (insetView != null) {
            insetView.getViewTreeObserver().addOnGlobalLayoutListener(this::publishViewportInsets);
            insetView.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> {
                if (l != ol || t != ot || r != or || b != ob) publishViewportInsets();
            });
            insetView.post(this::publishViewportInsets);
        }
        // Native Google login is mandatory on Android. The generated registry is
        // normally sufficient; this conditional guard repairs installations in
        // which a stale/partial registry omitted FirebaseAuthentication.
        if (getBridge() != null && getBridge().getPlugin("FirebaseAuthentication") == null) {
            getBridge().registerPlugin(FirebaseAuthenticationPlugin.class);
        }
    }

    private String lastViewportInsets = "";

    /** NVU page colors (workspaceTheme.css --nvu-page): light #F4F4F4, dark #111313. */
    void applyThemeSurface() {
        if (isFinishing() || isDestroyed()) return;
        int color = opening ? OPENING_COLOR : "dark".equals(RotaOverlayStyle.savedTheme(this)) ? 0xFF111313 : 0xFFF4F4F4;
        getWindow().getDecorView().setBackgroundColor(color);
        WebView view = getBridge() == null ? null : getBridge().getWebView();
        if (view != null) view.setBackgroundColor(color);
    }

    /**
     * A abertura do Android fica por cima até a página avisar (NvuOpening.ready) que a primeira tela está inteira. O WebView
     * desenha normalmente por baixo dela: nada é bloqueado, e a placa de vídeo já está aquecida quando a tela aparece.
     */
    private void holdOpening() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            getSplashScreen().setOnExitAnimationListener(view -> {
                openingView = view;
                if (!opening) removeOpeningView();
            });
        }
        getWindow().getDecorView().postDelayed(this::finishOpening, OPENING_LIMIT_MS);
    }

    // O aviso do JS chega antes da composição da WebView. Mantenha a
    // abertura do sistema até o quadro do app estar pronto para desenhar.
    void onEntryReady() {
        if (!opening || isFinishing() || isDestroyed()) return;
        WebView web = getBridge() == null ? null : getBridge().getWebView();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || web == null) {
            finishOpening();
            return;
        }
        web.postVisualStateCallback(0L, new WebView.VisualStateCallback() {
            @Override public void onComplete(long requestId) {
                web.postOnAnimation(MainActivity.this::finishOpening);
            }
        });
    }

    void finishOpening() {
        if (!opening || isFinishing() || isDestroyed()) return;
        opening = false;
        applyThemeSurface();
        removeOpeningView();
    }

    private void removeOpeningView() {
        View view = openingView;
        if (view == null) return;
        openingView = null;
        view.animate().alpha(0f).setDuration(340).withEndAction(() -> {
            if (isFinishing() || isDestroyed()) return;
            // Ao sair, a abertura devolve às barras a cor de antes dela: vale a que a página pediu nesse meio tempo.
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            boolean lightStatus = bars.isAppearanceLightStatusBars();
            boolean lightNavigation = bars.isAppearanceLightNavigationBars();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && view instanceof android.window.SplashScreenView) {
                ((android.window.SplashScreenView) view).remove();
            }
            bars.setAppearanceLightStatusBars(lightStatus);
            bars.setAppearanceLightNavigationBars(lightNavigation);
        }).start();
    }

    /**
     * Keep the WebView renderer at foreground priority while NVU is in the
     * background, so Android is less likely to discard it and force a full
     * reload (white screen + restart) when the driver returns to the app.
     */
    private void keepRendererImportant() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            WebView view = getBridge() == null ? null : getBridge().getWebView();
            if (view != null) view.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        } catch (RuntimeException error) {
            android.util.Log.w("NVU", "Prioridade do WebView não aplicada", error);
        }
    }

    private void publishViewportInsets() {
        WebView view = getBridge() == null ? null : getBridge().getWebView();
        if (view == null || isFinishing() || isDestroyed()) return;
        androidx.core.view.WindowInsetsCompat windowInsets = androidx.core.view.ViewCompat.getRootWindowInsets(view);
        if (windowInsets == null) return;
        androidx.core.graphics.Insets insets = windowInsets.getInsets(
            androidx.core.view.WindowInsetsCompat.Type.systemBars()
                | androidx.core.view.WindowInsetsCompat.Type.displayCutout());
        float density = getResources().getDisplayMetrics().density;
        String values = Math.round(insets.top / density) + "," + Math.round(insets.right / density)
            + "," + Math.round(insets.bottom / density) + "," + Math.round(insets.left / density);
        String geometry = values + ":" + view.getWidth() + ":" + view.getHeight();
        if (geometry.equals(lastViewportInsets)) return;
        lastViewportInsets = geometry;
        // Deitado, index.html pede uma página mais larga que a tela: as margens acompanham essa escala, também quando ela muda depois.
        int width = Math.max(1, Math.round(view.getWidth() / density));
        String script = "(()=>{const v=[" + values + "];const r=document.documentElement;"
            + "const put=()=>{const active=matchMedia('(orientation: landscape)').matches,k=Math.max(1,r.clientWidth/" + width + ");"
            + "['top','right','bottom','left'].forEach((s,i)=>{if(active)r.style.setProperty('--nvu-safe-'+s,Math.round(v[i]*k)+'px');else r.style.removeProperty('--nvu-safe-'+s);});};"
            + "removeEventListener('resize',window.__nvuSafeArea);window.__nvuSafeArea=put;addEventListener('resize',put);put();"
            + "window.dispatchEvent(new CustomEvent('nvu:viewport-insets'));})()";
        view.post(() -> view.evaluateJavascript(script, null));
    }

    /**
     * Local Capacitor assets keep stable hashed filenames between hotfixes.
     * Clear only the WebView cache once per native release so an APK update
     * cannot render a cached JS/CSS chunk from the previous APK.
     */
    private void invalidateWebAssetCacheForCurrentRelease() {
        try {
            WebView webView = getBridge() == null ? null : getBridge().getWebView();
            if (webView == null) return;
            android.content.SharedPreferences prefs = getSharedPreferences("nvu_web_release", MODE_PRIVATE);
            String previousKey = prefs.getString("asset_cache_release", "");
            if (!WEB_ASSET_RELEASE_KEY.equals(previousKey)) {
                webView.clearCache(true);
                webView.clearHistory();
                prefs.edit().putString("asset_cache_release", WEB_ASSET_RELEASE_KEY).apply();
            }
            // Release invalidation is one-time. Normal HTTP/image caching must
            // remain available during the first session after an APK update.
            webView.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT);
        } catch (Exception error) {
            android.util.Log.w("NVU", "Não foi possível invalidar o cache dos assets Web", error);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        HighRefreshRate.apply(this, getBridge() == null ? null : getBridge().getWebView());
        // The controller performs the only permission refresh on initial resume
        // or after returning from the Android overlay settings it opened.
        ProModeController.onActivityResume(this);
        GtoObserverService.reportMainActivityForeground(true);
        GtoObserverService.recoverIfEnabled(this);
    }

    @Override
    public void onPause() {
        GtoObserverService.reportMainActivityForeground(false);
        super.onPause();
    }

    @Override
    public void onStart() {
        super.onStart();
        // Recover durable Pro receipts even if the overlay was closed before
        // network or native authentication became available.
        ProPendingTripJobService.scheduleImmediate(this);
        FirebaseAuth nativeAuth = GtoFirebaseRuntime.auth(this);
        if (nativeAuth != null) {
            proQueueAuthListener = auth -> {
                android.content.SharedPreferences pendingIndex = getSharedPreferences(
                    SimpleAutomationService.PREFS_NAME, MODE_PRIVATE);
                if (!ProPendingTripStore.ids(pendingIndex).isEmpty()) {
                    SimpleAutomationService.triggerPendingProcessing(this);
                }
            };
            nativeAuth.addAuthStateListener(proQueueAuthListener);
        }
        android.content.SharedPreferences gtoPrefs = getSharedPreferences(GtoObserverService.PREFS_NAME, MODE_PRIVATE);
        // HF54: recover HF51/HF52 legacy queue state before the observer/menu can render
        // a sticky previous-sync status. The recovery never deletes a sealed trip.
        GtoAutoTripSync.recoverLegacyPendingStateOnAuthenticatedStart(this, gtoPrefs);
        // Durable completed deliveries must be retried even when the driver has
        // temporarily disabled the floating observer. Authentication is checked
        // before touching the queue so the login screen does not inherit another
        // user's pending status on shared devices.
        if (GtoFirebaseRuntime.currentUser(this) != null) {
            GtoTripSubmissionCoordinator.flushPending(this, gtoPrefs, null);
        }
    }

    @Override
    public void onStop() {
        if (proQueueAuthListener != null) {
            FirebaseAuth nativeAuth = GtoFirebaseRuntime.auth(this);
            if (nativeAuth != null) nativeAuth.removeAuthStateListener(proQueueAuthListener);
            proQueueAuthListener = null;
        }
        super.onStop();
    }

    @Override
    public void onDestroy() {
        if (isFinishing()) {
            SimpleAutomationService.stopForAppClosure(this);
        }
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchNativeNavigation(intent);
    }

    private void dispatchNativeNavigation(Intent intent) {
        if (intent == null || bridge == null || bridge.getWebView() == null) return;
        String route = intent.getStringExtra(EXTRA_NATIVE_ROUTE);
        if (route == null || route.trim().isEmpty()) return;

        String profileTab = intent.getStringExtra(EXTRA_NATIVE_PROFILE_TAB);
        String safeRoute = JSONObject.quote(route);
        String safeTab = JSONObject.quote(profileTab == null ? "" : profileTab);

        String script = "window.__NVU_NATIVE_ROUTE__={path:"
            + safeRoute
            + ",profileTab:"
            + safeTab
            + "};window.dispatchEvent(new CustomEvent('nvu:native-navigation',{detail:window.__NVU_NATIVE_ROUTE__}));";

        bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(script, null));
        intent.removeExtra(EXTRA_NATIVE_ROUTE);
        intent.removeExtra(EXTRA_NATIVE_PROFILE_TAB);
    }
}
