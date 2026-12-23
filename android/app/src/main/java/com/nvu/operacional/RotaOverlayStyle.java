package com.nvu.operacional;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Outline;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.LayerDrawable;
import android.os.Build;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.animation.OvershootInterpolator;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.res.ResourcesCompat;
import java.util.Locale;

/**
 * Visual Rota da bolha NVU e dos cards nativos do Modo PRO (aprovado na prévia 1.0.679).
 * Segue o tema do app (claro/escuro), gravado pelo WebView em {@link #saveTheme}.
 * Formas: placas chanfradas (canto superior esquerdo e inferior direito cortados),
 * marcador inclinado em turquesa e faixas tracejadas de pista. Só aparência: nenhum
 * estado, texto ou regra do Modo PRO é decidido aqui.
 */
final class RotaOverlayStyle {
    private RotaOverlayStyle() {}

    static final String PREFS = "nvu_overlay_theme";
    private static final String KEY_THEME = "theme";
    private static final Locale PT_BR = new Locale("pt", "BR");
    private static final float SKEW = 0.2867f; // tan(16°), o mesmo marcador inclinado do app

    // ── tema ──────────────────────────────────────────────────────────────────

    static void saveTheme(Context context, String theme) {
        if (context == null) return;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_THEME, "light".equals(theme) ? "light" : "dark").apply();
    }

    /** Sem tema gravado (primeira abertura) a bolha mantém o escuro, como antes. */
    static boolean isDark(Context context) {
        if (context == null) return true;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            return !"light".equals(prefs.getString(KEY_THEME, "dark"));
        } catch (RuntimeException ignored) {
            return true;
        }
    }

    /** Tema gravado pelo app, ou null antes da primeira gravação (o app abre no claro). */
    static String savedTheme(Context context) {
        if (context == null) return null;
        try {
            return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_THEME, null);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    static Palette palette(Context context) { return new Palette(isDark(context)); }

    static final class Palette {
        final boolean dark;
        final int surface, surface2, soft, line, line2, text, muted;
        final int accent, accentDim, accentLine, onAccent;
        final int solidTop, solidBottom, onSolid, solidMarker;
        final int warn, warnDim, warnLine, bad, badDim, badLine, badSolid, idle, glow, sheen;

        Palette(boolean dark) {
            this.dark = dark;
            if (dark) {
                surface = Color.rgb(25, 27, 29); surface2 = Color.rgb(17, 18, 19); soft = Color.rgb(35, 37, 40);
                line = Color.rgb(44, 47, 50); line2 = Color.argb(36, 255, 255, 255);
                text = Color.rgb(238, 240, 241); muted = Color.rgb(163, 168, 172);
                accent = Color.rgb(94, 211, 199); accentDim = Color.argb(36, 94, 211, 199);
                accentLine = Color.argb(128, 94, 211, 199); onAccent = Color.rgb(11, 37, 35);
                solidTop = Color.rgb(244, 245, 246); solidBottom = Color.rgb(201, 206, 209);
                onSolid = Color.rgb(17, 18, 19); solidMarker = Color.rgb(15, 118, 128);
                warn = Color.rgb(234, 182, 70); warnDim = Color.argb(36, 234, 182, 70); warnLine = Color.argb(128, 234, 182, 70);
                bad = Color.rgb(255, 122, 115); badDim = Color.argb(26, 255, 122, 115); badLine = Color.argb(115, 255, 122, 115);
                badSolid = Color.rgb(192, 57, 43); idle = Color.rgb(82, 88, 95); glow = Color.argb(153, 94, 211, 199);
                sheen = Color.argb(20, 255, 255, 255);
            } else {
                surface = Color.WHITE; surface2 = Color.rgb(244, 244, 244); soft = Color.rgb(234, 234, 234);
                line = Color.argb(31, 23, 23, 23); line2 = Color.argb(41, 23, 23, 23);
                text = Color.rgb(23, 23, 23); muted = Color.argb(158, 23, 23, 23);
                accent = Color.rgb(15, 118, 128); accentDim = Color.argb(26, 15, 118, 128);
                accentLine = Color.argb(115, 15, 118, 128); onAccent = Color.WHITE;
                solidTop = Color.rgb(43, 46, 49); solidBottom = Color.rgb(23, 24, 25);
                onSolid = Color.WHITE; solidMarker = Color.rgb(94, 211, 199);
                warn = Color.rgb(168, 107, 0); warnDim = Color.argb(26, 168, 107, 0); warnLine = Color.argb(107, 168, 107, 0);
                bad = Color.rgb(192, 57, 43); badDim = Color.argb(20, 192, 57, 43); badLine = Color.argb(102, 192, 57, 43);
                badSolid = Color.rgb(192, 57, 43); idle = Color.rgb(154, 160, 166); glow = Color.argb(115, 15, 118, 128);
                sheen = Color.argb(18, 15, 118, 128);
            }
        }
    }

    // ── fontes (Saira itálica condensada nos títulos, Urbanist no texto) ─────────

    private static Typeface displayFace, bodyFace, semiboldFace, boldFace;

    static Typeface displayFont(Context context) {
        if (displayFace == null) displayFace = font(context, R.font.nvu_rota_display,
            Typeface.create("sans-serif-condensed", Typeface.BOLD_ITALIC));
        return displayFace;
    }

    static Typeface bodyFont(Context context) {
        if (bodyFace == null) bodyFace = font(context, R.font.nvu_rota_body, Typeface.create("sans-serif", Typeface.NORMAL));
        return bodyFace;
    }

    static Typeface semiboldFont(Context context) {
        if (semiboldFace == null) semiboldFace = font(context, R.font.nvu_rota_body_semibold,
            Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return semiboldFace;
    }

    static Typeface boldFont(Context context) {
        if (boldFace == null) boldFace = font(context, R.font.nvu_rota_body_bold, Typeface.create("sans-serif", Typeface.BOLD));
        return boldFace;
    }

    private static Typeface font(Context context, int id, Typeface fallback) {
        try {
            Typeface typeface = ResourcesCompat.getFont(context, id);
            return typeface == null ? fallback : typeface;
        } catch (RuntimeException ignored) {
            return fallback;
        }
    }

    static String upper(String value) { return value == null ? "" : value.toUpperCase(PT_BR); }

    static int dp(Context context, float value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    // ── textos ──────────────────────────────────────────────────────────────

    /** Título em Saira itálica, caixa alta e uma linha (como os títulos do app). */
    static TextView displayText(Context context, String value, float sp, int color) {
        TextView view = new TextView(context);
        styleDisplay(view, value, sp, color);
        view.setSingleLine(true);
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        return view;
    }

    static void styleDisplay(TextView view, String value, float sp, int color) {
        // O texto continua o original (leitores de tela e testes); a caixa alta é só de exibição.
        view.setText(value == null ? "" : value);
        view.setAllCaps(true);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setTypeface(displayFont(view.getContext()));
        view.setIncludeFontPadding(false);
        view.setLetterSpacing(0.03f);
        // A itálica passa um pouco do último caractere: um respiro evita o corte.
        view.setPadding(view.getPaddingLeft(), view.getPaddingTop(), Math.max(view.getPaddingRight(), dp(view.getContext(), 2)),
            view.getPaddingBottom());
    }

    static TextView bodyText(Context context, CharSequence value, float sp, int color, int weight) {
        TextView view = new TextView(context);
        view.setText(value);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setTypeface(weight >= 700 ? boldFont(context) : weight >= 600 ? semiboldFont(context) : bodyFont(context));
        view.setLineSpacing(0f, 1.12f);
        return view;
    }

    /** Primeira linha em negrito/cor do texto e as demais em tom secundário (cartões de pendência). */
    static CharSequence leadLine(String value, int leadColor, int restColor) {
        String text = value == null ? "" : value;
        int split = text.indexOf('\n');
        SpannableString spannable = new SpannableString(text);
        int end = split < 0 ? text.length() : split;
        spannable.setSpan(new StyleSpan(Typeface.BOLD), 0, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        spannable.setSpan(new ForegroundColorSpan(leadColor), 0, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (split >= 0) spannable.setSpan(new ForegroundColorSpan(restColor), split, text.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return spannable;
    }

    // ── blocos do card ─────────────────────────────────────────────────────────

    /** Cabeçalho: marcador + título (empresa) e, abaixo, a descrição sem moldura. */
    static LinearLayout header(Context context, Palette palette, String title, String description) {
        LinearLayout block = new LinearLayout(context);
        block.setOrientation(LinearLayout.VERTICAL);
        block.setPadding(dp(context, 2), dp(context, 2), dp(context, 2), 0);
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.TOP);
        // Nome da empresa sempre completo: quebra em linhas em vez de cortar.
        TextView titleView = new TextView(context);
        styleDisplay(titleView, title, 17f, palette.text);
        titleView.setMaxLines(Integer.MAX_VALUE);
        View marker = marker(context, palette.accent, 3, 14);
        LinearLayout.LayoutParams markerParams = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        markerParams.rightMargin = dp(context, 8);
        // Marcador na altura da primeira linha (nome longo em várias linhas não o leva para o meio).
        int markerHeight = marker.getBackground() == null ? 0 : marker.getBackground().getIntrinsicHeight();
        markerParams.topMargin = Math.max(0, (titleView.getLineHeight() - markerHeight) / 2);
        row.addView(marker, markerParams);
        row.addView(titleView, new LinearLayout.LayoutParams(0, -2, 1f));
        block.addView(row, new LinearLayout.LayoutParams(-1, -2));
        if (description != null && !description.trim().isEmpty()) {
            TextView desc = bodyText(context, description, 11.5f, palette.muted, 500);
            LinearLayout.LayoutParams descParams = new LinearLayout.LayoutParams(-1, -2);
            descParams.topMargin = dp(context, 4);
            block.addView(desc, descParams);
        }
        return block;
    }

    /** Rótulo de seção: marcador, texto em Saira e a faixa tracejada até a borda. */
    static LinearLayout sectionLabel(Context context, Palette palette, String title) {
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(context, 2), dp(context, 2), dp(context, 2), 0);
        LinearLayout.LayoutParams markerParams = new LinearLayout.LayoutParams(-2, -2);
        markerParams.rightMargin = dp(context, 8);
        row.addView(marker(context, palette.accent, 3, 12), markerParams);
        TextView label = displayText(context, title, 12f, palette.text);
        label.setLetterSpacing(0.07f);
        row.addView(label, new LinearLayout.LayoutParams(-2, -2));
        LinearLayout.LayoutParams laneParams = new LinearLayout.LayoutParams(0, dp(context, 1), 1f);
        laneParams.leftMargin = dp(context, 8);
        row.addView(lane(context, palette), laneParams);
        return row;
    }

    /** Faixa tracejada de pista (divisor). */
    static View lane(Context context, Palette palette) {
        return new DashLineView(context, palette.line2, dp(context, 9), dp(context, 7), false);
    }

    /** Faixa de estrada em turquesa, andando enquanto a viagem está em curso. */
    static View road(Context context, Palette palette) {
        DashLineView road = new DashLineView(context, palette.accent, dp(context, 10), dp(context, 8), true);
        road.setAlpha(0.75f);
        return road;
    }

    static View marker(Context context, int color, float widthDp, float heightDp) {
        return new MarkerView(context, new MarkerDrawable(dp(context, widthDp), dp(context, heightDp), color));
    }

    /**
     * Marcador com o tamanho do próprio desenho. Uma View comum em WRAP_CONTENT ocupa toda a largura
     * disponível (o título ao lado ficava com largura zero e o marcador sozinho no meio do card).
     */
    static final class MarkerView extends View {
        MarkerView(Context context, MarkerDrawable drawable) {
            super(context);
            setBackground(drawable);
        }

        @Override protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
            Drawable drawable = getBackground();
            int width = drawable == null ? 0 : Math.max(0, drawable.getIntrinsicWidth());
            int height = drawable == null ? 0 : Math.max(0, drawable.getIntrinsicHeight());
            setMeasuredDimension(resolveSize(width, widthMeasureSpec), resolveSize(height, heightMeasureSpec));
        }
    }

    /** Aviso com ícone (pendências, erros de captura): placa chanfrada em âmbar ou turquesa. */
    static LinearLayout note(Context context, Palette palette, CharSequence text, int icon, boolean accent) {
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.TOP);
        row.setPadding(dp(context, 9), dp(context, 7), dp(context, 9), dp(context, 7));
        row.setBackground(chamfer(context, 9, accent ? palette.accentDim : palette.warnDim,
            accent ? palette.accentLine : palette.warnLine));
        View iconView = new IconView(context, icon, accent ? palette.accent : palette.warn);
        LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(dp(context, 14), dp(context, 14));
        iconParams.topMargin = dp(context, 1);
        iconParams.rightMargin = dp(context, 8);
        row.addView(iconView, iconParams);
        row.addView(bodyText(context, text, 11.5f, palette.text, 700), new LinearLayout.LayoutParams(0, -2, 1f));
        return row;
    }

    /** Linha de chave/valor (Operação atual). */
    static LinearLayout keyValue(Context context, Palette palette, String key, String value) {
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.addView(bodyText(context, key, 11.5f, palette.muted, 500), new LinearLayout.LayoutParams(-2, -2));
        TextView valueView = bodyText(context, value, 12f, palette.text, 700);
        valueView.setGravity(Gravity.END);
        valueView.setSingleLine(true);
        valueView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams valueParams = new LinearLayout.LayoutParams(0, -2, 1f);
        valueParams.leftMargin = dp(context, 10);
        row.addView(valueView, valueParams);
        return row;
    }

    /** Rota com o pino: "Origem → Destino". */
    static LinearLayout route(Context context, Palette palette, String text) {
        LinearLayout row = new LinearLayout(context);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.addView(new IconView(context, IconView.PIN, palette.accent), new LinearLayout.LayoutParams(dp(context, 13), dp(context, 15)));
        TextView label = bodyText(context, text, 12.5f, palette.text, 700);
        label.setSingleLine(true);
        label.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams labelParams = new LinearLayout.LayoutParams(0, -2, 1f);
        labelParams.leftMargin = dp(context, 6);
        row.addView(label, labelParams);
        return row;
    }

    /** Operação atual em linhas de chave e valor, com a barra de progresso (mesmos textos do resumo). */
    static LinearLayout operationSummary(Context context, Palette palette, String summary) {
        String text = summary == null ? "" : summary;
        String[] lines = text.split("\n");
        LinearLayout block = new LinearLayout(context);
        block.setOrientation(LinearLayout.VERTICAL);
        block.setPadding(dp(context, 2), 0, dp(context, 2), 0);
        block.setContentDescription(text);
        int percentage = -1;
        for (int index = 0; index < lines.length; index++) {
            String line = lines[index].trim();
            if (line.isEmpty()) continue;
            if (index == 0) {
                block.addView(bodyText(context, line, 12.5f, palette.text, 700), fill(0, dp(context, 6)));
                continue;
            }
            int space = line.indexOf(' ');
            boolean keyValue = space > 0 && !line.equals(line.toUpperCase(Locale.ROOT));
            if (!keyValue) {
                block.addView(bodyText(context, line, 11.5f, palette.muted, 500), fill(dp(context, 4), 0));
                continue;
            }
            String key = line.substring(0, space), value = line.substring(space + 1).trim();
            if ("Progresso".equals(key) && value.endsWith("%")) {
                try { percentage = Integer.parseInt(value.substring(0, value.length() - 1).trim()); }
                catch (NumberFormatException ignored) {}
            }
            block.addView(keyValue(context, palette, key, value), fill(0, dp(context, 5)));
        }
        if (percentage >= 0) {
            LinearLayout.LayoutParams barParams = new LinearLayout.LayoutParams(-1, dp(context, 5));
            barParams.setMargins(0, dp(context, 3), 0, dp(context, 10));
            block.addView(new SkewBarView(context, percentage / 100f, palette.soft, palette.accent), barParams);
        }
        return block;
    }

    private static LinearLayout.LayoutParams fill(int topMargin, int bottomMargin) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = topMargin;
        params.bottomMargin = bottomMargin;
        return params;
    }

    /** Campo de texto (correção manual do frete): placa chanfrada rebaixada. */
    static void styleInput(EditText input, Palette palette) {
        Context context = input.getContext();
        input.setTextColor(palette.text);
        input.setHintTextColor(palette.muted);
        input.setTypeface(semiboldFont(context));
        input.setBackground(chamfer(context, 8, palette.surface2, palette.accentLine));
        input.setPadding(dp(context, 10), dp(context, 8), dp(context, 10), dp(context, 8));
    }

    /**
     * Cards do observador GTO: troca as cores fixas do grafite antigo pela paleta Rota
     * (claro/escuro) e aplica as fontes. Só mexe nos valores antigos conhecidos; o que já
     * nasceu com os blocos Rota (e os botões, estilizados na criação) fica como está.
     */
    static void restyleLegacyTree(View view, Palette palette) {
        if (view == null || palette == null) return;
        if (view instanceof EditText) {
            styleInput((EditText) view, palette);
            return;
        }
        if (view instanceof Button) return;
        if (view instanceof TextView) {
            TextView text = (TextView) view;
            int legacy = text.getCurrentTextColor();
            int mapped;
            if (legacy == Color.rgb(154, 164, 178) || legacy == Color.rgb(130, 138, 149)
                || legacy == Color.rgb(196, 205, 216)) {
                mapped = palette.muted;
            } else if (legacy == Color.rgb(245, 190, 86)) {
                mapped = palette.warn;
            } else if (legacy == Color.rgb(109, 188, 255)) {
                mapped = palette.accent;
            } else if (legacy == Color.WHITE || legacy == Color.rgb(248, 250, 252)
                || legacy == Color.rgb(245, 247, 250) || legacy == Color.rgb(242, 245, 248)
                || legacy == Color.rgb(222, 228, 235) || legacy == Color.rgb(210, 216, 224)) {
                mapped = palette.text;
            } else {
                return;
            }
            Typeface current = text.getTypeface();
            boolean bold = current != null && current.isBold();
            text.setTextColor(mapped);
            text.setTypeface(bold ? boldFont(text.getContext()) : bodyFont(text.getContext()));
            return;
        }
        if (view instanceof ViewGroup) {
            ViewGroup group = (ViewGroup) view;
            for (int index = 0; index < group.getChildCount(); index++) {
                restyleLegacyTree(group.getChildAt(index), palette);
            }
        }
    }

    /** Cartão de viagem do histórico (marcador à esquerda). */
    static LinearLayout tripCard(Context context, Palette palette, boolean warn) {
        LinearLayout card = new LinearLayout(context) {
            private final MarkerDrawable mark = new MarkerDrawable(dp(context, 3), dp(context, 13), warn ? palette.warn : palette.accent);
            @Override protected void dispatchDraw(Canvas canvas) {
                super.dispatchDraw(canvas);
                int left = dp(context, 4), top = dp(context, 8);
                mark.setBounds(left, top, left + mark.getIntrinsicWidth(), top + mark.getIntrinsicHeight());
                mark.draw(canvas);
            }
        };
        card.setOrientation(LinearLayout.VERTICAL);
        card.setWillNotDraw(false);
        card.setPadding(dp(context, 14), dp(context, 7), dp(context, 9), dp(context, 7));
        card.setBackground(chamfer(context, 9, warn ? palette.warnDim : palette.surface2, warn ? palette.warnLine : palette.line));
        return card;
    }

    // ── botões ──────────────────────────────────────────────────────────────

    /** Botão secundário: placa chanfrada, Urbanist em negrito. */
    static void styleButton(Button button, Palette palette) {
        Context context = button.getContext();
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        button.setTextColor(palette.text);
        button.setTypeface(boldFont(context));
        button.setTextSize(12.5f);
        button.setLetterSpacing(0f);
        button.setBackground(chamfer(context, 9, palette.surface2, palette.line2));
        button.setCompoundDrawablesRelative(null, null, null, null);
    }

    /**
     * Rótulo em uma linha que encolhe até caber (Android 8 ou mais novo, até 9 sp); antes disso, reticências
     * no fim. Para botões de altura fixa, onde uma segunda linha seria cortada.
     */
    static void fitOneLine(TextView view, float maxSp) {
        view.setMaxLines(1);
        view.setEllipsize(TextUtils.TruncateAt.END);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            DisplayMetrics metrics = view.getResources().getDisplayMetrics();
            int min = Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 9f, metrics));
            int max = Math.max(min + 1, Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, maxSp, metrics)));
            view.setAutoSizeTextTypeUniformWithConfiguration(min, max, 1, TypedValue.COMPLEX_UNIT_PX);
        }
    }

    /** Botão principal (Iniciar viagem, Finalizar, Tentar novamente): sólido, Saira e marcador. */
    static void stylePrimaryButton(Button button, Palette palette, String label) {
        Context context = button.getContext();
        button.setStateListAnimator(null);
        button.setAllCaps(true);
        button.setContentDescription(label);
        button.setTextColor(palette.onSolid);
        button.setTypeface(displayFont(context));
        button.setTextSize(13.5f);
        button.setLetterSpacing(0.05f);
        // Sempre uma linha: em meia largura (Iniciar viagem ao lado de Operação atual) o rótulo encolhe
        // até caber em vez de quebrar e ser cortado pela altura fixa do botão.
        fitOneLine(button, 13.5f);
        button.setCompoundDrawablesRelative(null, null, null, null);
        int markerWidth = dp(context, 3), markerHeight = dp(context, 11), gap = dp(context, 7);
        PrimaryPlateDrawable plate = new PrimaryPlateDrawable(button, dp(context, 9), palette.solidTop, palette.solidBottom,
            new MarkerDrawable(markerWidth, markerHeight, palette.solidMarker), gap);
        button.setBackground(plate);
        // O rótulo anda metade do marcador para a direita: marcador + texto ficam centralizados juntos.
        int shift = plate.markerSpace();
        button.setPadding(button.getPaddingLeft() + shift, button.getPaddingTop(), button.getPaddingRight(), button.getPaddingBottom());
    }

    /** Placa sólida em degradê que desenha o marcador logo antes do rótulo centralizado. */
    static final class PrimaryPlateDrawable extends Drawable {
        private final Button host;
        private final ChamferDrawable plate;
        private final MarkerDrawable marker;
        private final int gap;

        PrimaryPlateDrawable(Button host, float cut, int top, int bottom, MarkerDrawable marker, int gap) {
            this.host = host;
            this.plate = new ChamferDrawable(cut, top, Color.TRANSPARENT, 0f);
            this.plate.setGradient(top, bottom);
            this.marker = marker;
            this.gap = gap;
        }

        int markerSpace() { return marker.getIntrinsicWidth() + gap; }

        @Override protected void onBoundsChange(Rect bounds) {
            super.onBoundsChange(bounds);
            plate.setBounds(bounds);
        }

        @Override public void draw(Canvas canvas) {
            plate.draw(canvas);
            Rect bounds = getBounds();
            CharSequence text = host.getText();
            float textWidth = host.getPaint().measureText(upper(text == null ? "" : text.toString()));
            int contentLeft = host.getPaddingLeft(), contentRight = bounds.width() - host.getPaddingRight();
            float textLeft = contentLeft + Math.max(0f, (contentRight - contentLeft - textWidth) / 2f);
            int w = marker.getIntrinsicWidth(), h = marker.getIntrinsicHeight();
            int left = Math.max(bounds.left, Math.round(textLeft) - gap - w);
            int top = bounds.top + Math.round((bounds.height() - h) / 2f);
            marker.setBounds(left, top, left + w, top + h);
            marker.draw(canvas);
        }

        @Override public void getOutline(Outline outline) { plate.getOutline(outline); }
        @Override public void setAlpha(int alpha) { plate.setAlpha(alpha); marker.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { plate.setColorFilter(filter); marker.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Botão quadrado com ícone desenhado (histórico, operação atual). */
    static void styleIconButton(Button button, Palette palette, int icon, boolean active) {
        Context context = button.getContext();
        // O glifo antigo some: o ícone é desenhado na placa (a descrição de acessibilidade continua).
        button.setText("");
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        ChamferDrawable plate = chamfer(context, 8, active ? palette.accentDim : palette.soft, active ? palette.accent : palette.line);
        IconDrawable glyph = new IconDrawable(icon, active ? palette.accent : palette.text);
        LayerDrawable layers = new LayerDrawable(new Drawable[]{plate, glyph});
        int size = dp(context, 16);
        layers.setLayerGravity(1, Gravity.CENTER);
        layers.setLayerSize(1, size, size);
        button.setBackground(layers);
    }

    /** Letra do seletor de cidades. */
    static void styleLetterButton(Button button, Palette palette, boolean active) {
        Context context = button.getContext();
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        button.setTypeface(displayFont(context));
        button.setTextSize(13f);
        button.setTextColor(active ? palette.accent : palette.muted);
        button.setBackground(chamfer(context, 7, active ? palette.accentDim : palette.surface2, active ? palette.accent : palette.line));
    }

    /** Cidade do seletor: a escolhida fica preenchida em turquesa. */
    static void styleCityButton(Button button, Palette palette, boolean active) {
        Context context = button.getContext();
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        button.setTypeface(active ? boldFont(context) : semiboldFont(context));
        button.setTextSize(12.5f);
        button.setSingleLine(true);
        button.setEllipsize(TextUtils.TruncateAt.END);
        button.setTextColor(active ? palette.onAccent : palette.text);
        button.setBackground(chamfer(context, 8, active ? palette.accent : palette.surface2, active ? palette.accent : palette.line));
    }

    /** Toque: a placa encolhe levemente e volta (não consome o evento). */
    static void bindPress(View view) {
        view.setOnTouchListener((target, event) -> {
            int action = event == null ? MotionEvent.ACTION_CANCEL : event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN) {
                target.animate().scaleX(0.96f).scaleY(0.96f).alpha(0.82f).setDuration(110L).start();
            } else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
                target.animate().scaleX(1f).scaleY(1f).alpha(1f).setDuration(170L).start();
            }
            return false;
        });
    }

    // ── superfícies ────────────────────────────────────────────────────────────

    static ChamferDrawable chamfer(Context context, float cutDp, int fill, int stroke) {
        return new ChamferDrawable(dp(context, cutDp), fill, stroke, Math.max(1, dp(context, 1)));
    }

    /** Fundo do card (menu): placa chanfrada de 16 dp com contorno. */
    static ChamferDrawable cardSurface(Context context, Palette palette) {
        return chamfer(context, 16, palette.surface, palette.line);
    }

    /** Mensagem curta no topo (chip). */
    static TextView statusChip(Context context, Palette palette, String text) {
        TextView message = bodyText(context, text == null ? "" : text, 12.5f, palette.text, 600);
        message.setGravity(Gravity.CENTER_VERTICAL);
        message.setPadding(dp(context, 12), dp(context, 9), dp(context, 14), dp(context, 9));
        message.setMinHeight(dp(context, 40));
        message.setMaxWidth(dp(context, 340));
        message.setMaxLines(2);
        message.setEllipsize(TextUtils.TruncateAt.END);
        message.setBackground(chamfer(context, 12, palette.surface, palette.line));
        MarkerDrawable marker = new MarkerDrawable(dp(context, 3), dp(context, 16), palette.accent);
        marker.setBounds(0, 0, marker.getIntrinsicWidth(), marker.getIntrinsicHeight());
        message.setCompoundDrawablesRelative(marker, null, null, null);
        message.setCompoundDrawablePadding(dp(context, 10));
        message.setElevation(dp(context, 7));
        return message;
    }

    /** "Tudo preparado, podemos partir.": título em Saira e a estrada andando embaixo. */
    static View routeReadyChip(Context context, Palette palette, String text) {
        FrameLayout frame = new FrameLayout(context);
        frame.setBackground(chamfer(context, 12, palette.surface, palette.accentLine));
        frame.setElevation(dp(context, 7));
        frame.setContentDescription(text);
        TextView message = displayText(context, text, 14f, palette.text);
        message.setLetterSpacing(0.04f);
        message.setGravity(Gravity.CENTER_VERTICAL);
        message.setPadding(dp(context, 12), dp(context, 9), dp(context, 14), dp(context, 12));
        message.setMinHeight(dp(context, 40));
        message.setMaxWidth(dp(context, 340));
        MarkerDrawable marker = new MarkerDrawable(dp(context, 3), dp(context, 16), palette.accent);
        marker.setBounds(0, 0, marker.getIntrinsicWidth(), marker.getIntrinsicHeight());
        message.setCompoundDrawablesRelative(marker, null, null, null);
        message.setCompoundDrawablePadding(dp(context, 10));
        frame.addView(message, new FrameLayout.LayoutParams(-2, -2));
        DashLineView road = new DashLineView(context, palette.accent, dp(context, 10), dp(context, 8), true);
        road.setAlpha(0.8f);
        FrameLayout.LayoutParams roadParams = new FrameLayout.LayoutParams(-1, dp(context, 2), Gravity.BOTTOM);
        roadParams.bottomMargin = dp(context, 3);
        frame.addView(road, roadParams);
        return frame;
    }

    /** Alvo de remover a bolha (184×52): contorno vermelho; vermelho sólido com a bolha em cima. */
    static void styleRemoveTarget(TextView target, Palette palette, boolean inside) {
        Context context = target.getContext();
        target.setText(inside ? "Solte para remover" : "Remover e parar NVU");
        target.setAllCaps(true);
        target.setTypeface(displayFont(context));
        target.setTextSize(15f);
        target.setLetterSpacing(0.05f);
        target.setIncludeFontPadding(false);
        int color = inside ? Color.WHITE : palette.bad;
        target.setTextColor(color);
        target.setBackground(chamfer(context, 16, inside ? palette.badSolid : palette.surface, inside ? palette.badSolid : palette.badLine));
        IconDrawable icon = new IconDrawable(IconView.X, color);
        int size = dp(context, 16);
        icon.setBounds(0, 0, size, size);
        target.setCompoundDrawablesRelative(icon, null, null, null);
        target.setCompoundDrawablePadding(dp(context, 9));
    }

    // ── bolha NVU ───────────────────────────────────────────────────────────

    static void styleBubble(View frame, TextView label, View healthMarker, Palette palette, boolean active) {
        Context context = frame.getContext();
        frame.setBackground(chamfer(context, 10, palette.surface, active ? palette.accentLine : palette.line2));
        styleDisplay(label, "NVU", 16f, palette.text);
        label.setLetterSpacing(0.07f);
        if (healthMarker != null && healthMarker.getBackground() instanceof MarkerDrawable) {
            ((MarkerDrawable) healthMarker.getBackground()).setColor(palette.idle);
        }
    }

    /** Marcador de leitura da bolha: cinza parado, turquesa brilhando enquanto lê a tela. */
    static void setHealthMarker(View marker, Palette palette, boolean healthy) {
        if (marker == null || !(marker.getBackground() instanceof MarkerDrawable)) return;
        MarkerDrawable drawable = (MarkerDrawable) marker.getBackground();
        drawable.setColor(healthy ? palette.accent : palette.idle);
        drawable.setGlow(healthy ? dp(marker.getContext(), 4) : 0f, palette.glow);
        marker.setLayerType(healthy ? View.LAYER_TYPE_SOFTWARE : View.LAYER_TYPE_NONE, null);
        Object running = marker.getTag(R.id.nvu_rota_pulse);
        if (running instanceof ValueAnimator) ((ValueAnimator) running).cancel();
        marker.setTag(R.id.nvu_rota_pulse, null);
        if (marker.getTag(R.id.nvu_rota_pulse_listener) == null) {
            View.OnAttachStateChangeListener stopOnDetach = new View.OnAttachStateChangeListener() {
                @Override public void onViewAttachedToWindow(View v) {}
                @Override public void onViewDetachedFromWindow(View v) {
                    Object pulse = v.getTag(R.id.nvu_rota_pulse);
                    if (pulse instanceof ValueAnimator) ((ValueAnimator) pulse).cancel();
                    v.setTag(R.id.nvu_rota_pulse, null);
                }
            };
            marker.addOnAttachStateChangeListener(stopOnDetach);
            marker.setTag(R.id.nvu_rota_pulse_listener, stopOnDetach);
        }
        if (healthy && animationsEnabled()) {
            ValueAnimator pulse = ValueAnimator.ofFloat(1f, 0.55f);
            pulse.setDuration(900L);
            pulse.setRepeatMode(ValueAnimator.REVERSE);
            pulse.setRepeatCount(ValueAnimator.INFINITE);
            pulse.addUpdateListener(animation -> marker.setAlpha((float) animation.getAnimatedValue()));
            marker.setTag(R.id.nvu_rota_pulse, pulse);
            pulse.start();
        } else {
            marker.setAlpha(healthy ? 1f : 0.7f);
        }
    }

    /** Toque na bolha: um pequeno "pulo". */
    static void pulseBubble(View bubble) {
        if (bubble == null || !animationsEnabled()) return;
        bubble.animate().cancel();
        bubble.setScaleX(0.92f);
        bubble.setScaleY(0.92f);
        bubble.animate().scaleX(1f).scaleY(1f).setDuration(260L).setInterpolator(new OvershootInterpolator(2.2f)).start();
    }

    // ── animações ────────────────────────────────────────────────────────────

    static boolean animationsEnabled() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ValueAnimator.areAnimatorsEnabled();
    }

    /** Abertura do card: surge do lado da bolha e os blocos entram em sequência. */
    static void enterCard(View card, ViewGroup content, boolean refresh) {
        if (card == null || !animationsEnabled()) return;
        if (!refresh) {
            card.setAlpha(0f);
            card.setScaleX(0.95f);
            card.setScaleY(0.95f);
            card.setTranslationY(-dp(card.getContext(), 6));
            card.animate().alpha(1f).scaleX(1f).scaleY(1f).translationY(0f)
                .setDuration(240L).setInterpolator(new DecelerateInterpolator(1.6f)).start();
        }
        stagger(content, refresh ? 18L : 34L, refresh ? 140L : 210L, refresh ? 3f : 6f);
    }

    static void stagger(ViewGroup content, long stepMs, long durationMs, float offsetDp) {
        if (content == null || !animationsEnabled()) return;
        int count = content.getChildCount();
        float offset = dp(content.getContext(), offsetDp);
        for (int index = 0; index < count; index++) {
            View child = content.getChildAt(index);
            child.setAlpha(0f);
            child.setTranslationY(offset);
            child.animate().alpha(1f).translationY(0f)
                .setStartDelay(40L + Math.min(index, 8) * stepMs)
                .setDuration(durationMs).setInterpolator(new DecelerateInterpolator(1.4f)).start();
        }
    }

    /** Mensagens e recibo descem do topo. */
    static void enterFromTop(View view) {
        if (view == null || !animationsEnabled()) return;
        view.setAlpha(0f);
        view.setTranslationY(-dp(view.getContext(), 12));
        view.animate().alpha(1f).translationY(0f).setDuration(280L).setInterpolator(new DecelerateInterpolator(1.8f)).start();
    }

    // ── desenho ───────────────────────────────────────────────────────────────

    /** Placa com o canto superior esquerdo e o inferior direito cortados em 45°. */
    static final class ChamferDrawable extends Drawable {
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final float cut, strokeWidth;
        private int fillColor, strokeColor, gradientTop, gradientBottom;
        private boolean gradient;

        ChamferDrawable(float cut, int fillColor, int strokeColor, float strokeWidth) {
            this.cut = cut;
            this.fillColor = fillColor;
            this.strokeColor = strokeColor;
            this.strokeWidth = strokeWidth;
            fill.setStyle(Paint.Style.FILL);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(strokeWidth);
            stroke.setStrokeJoin(Paint.Join.MITER);
        }

        void setGradient(int top, int bottom) {
            gradient = true;
            gradientTop = top;
            gradientBottom = bottom;
            onBoundsChange(getBounds());
            invalidateSelf();
        }

        void setColors(int fillColor, int strokeColor) {
            this.fillColor = fillColor;
            this.strokeColor = strokeColor;
            invalidateSelf();
        }

        @Override protected void onBoundsChange(Rect bounds) {
            super.onBoundsChange(bounds);
            path.reset();
            float half = Color.alpha(strokeColor) > 0 ? strokeWidth / 2f : 0f;
            float left = bounds.left + half, top = bounds.top + half, right = bounds.right - half, bottom = bounds.bottom - half;
            float c = Math.max(0f, Math.min(cut, Math.min(right - left, bottom - top) / 2f));
            path.moveTo(left + c, top);
            path.lineTo(right, top);
            path.lineTo(right, bottom - c);
            path.lineTo(right - c, bottom);
            path.lineTo(left, bottom);
            path.lineTo(left, top + c);
            path.close();
            fill.setShader(gradient
                ? new LinearGradient(0, bounds.top, 0, bounds.bottom, gradientTop, gradientBottom, Shader.TileMode.CLAMP)
                : null);
        }

        @Override public void draw(Canvas canvas) {
            if (!gradient) fill.setColor(fillColor);
            canvas.drawPath(path, fill);
            if (Color.alpha(strokeColor) > 0 && strokeWidth > 0f) {
                stroke.setColor(strokeColor);
                canvas.drawPath(path, stroke);
            }
        }

        @Override public void getOutline(Outline outline) {
            if (path.isEmpty()) return;
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) outline.setPath(path);
                else outline.setConvexPath(path);
            } catch (RuntimeException ignored) {
                outline.setRect(getBounds());
            }
        }

        @Override public void setAlpha(int alpha) { fill.setAlpha(alpha); stroke.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { fill.setColorFilter(filter); stroke.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Marcador inclinado (paralelogramo), opcionalmente com brilho. */
    static final class MarkerDrawable extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final float width, height;
        private float glowRadius;

        MarkerDrawable(float width, float height, int color) {
            this.width = width;
            this.height = height;
            paint.setColor(color);
            paint.setStyle(Paint.Style.FILL);
        }

        void setColor(int color) { paint.setColor(color); invalidateSelf(); }

        void setGlow(float radius, int color) {
            glowRadius = radius;
            if (radius > 0f) paint.setShadowLayer(radius, 0f, 0f, color);
            else paint.clearShadowLayer();
            invalidateSelf();
        }

        @Override public int getIntrinsicWidth() { return Math.round(width + height * SKEW + glowRadius * 2f); }
        @Override public int getIntrinsicHeight() { return Math.round(height + glowRadius * 2f); }

        @Override public void draw(Canvas canvas) {
            Rect bounds = getBounds();
            float cx = bounds.exactCenterX(), cy = bounds.exactCenterY();
            float shift = height * SKEW / 2f;
            path.reset();
            path.moveTo(cx - width / 2f + shift, cy - height / 2f);
            path.lineTo(cx + width / 2f + shift, cy - height / 2f);
            path.lineTo(cx + width / 2f - shift, cy + height / 2f);
            path.lineTo(cx - width / 2f - shift, cy + height / 2f);
            path.close();
            canvas.drawPath(path, paint);
        }

        @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** Linha tracejada; com {@code moving} os traços andam como faixas de estrada. */
    static final class DashLineView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final float on, off;
        private final boolean moving;
        private float phase;
        private ValueAnimator animator;

        DashLineView(Context context, int color, float on, float off, boolean moving) {
            super(context);
            this.on = Math.max(1f, on);
            this.off = Math.max(1f, off);
            this.moving = moving;
            paint.setColor(color);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!moving || !animationsEnabled()) return;
            float period = on + off;
            animator = ValueAnimator.ofFloat(0f, period);
            animator.setDuration(900L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setInterpolator(new LinearInterpolator());
            animator.addUpdateListener(animation -> { phase = (float) animation.getAnimatedValue(); invalidate(); });
            animator.start();
        }

        @Override protected void onDetachedFromWindow() {
            if (animator != null) animator.cancel();
            animator = null;
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth(), h = getHeight(), period = on + off;
            for (float x = -period + (phase % period); x < w; x += period) {
                float start = Math.max(0f, x), end = Math.min(w, x + on);
                if (end > start) canvas.drawRect(start, 0f, end, h, paint);
            }
        }
    }

    /** Barra de progresso inclinada; preenche a partir de zero ao aparecer. */
    static final class SkewBarView extends View {
        private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final float target;
        private float shown;
        private ValueAnimator animator;

        SkewBarView(Context context, float fraction, int trackColor, int fillColor) {
            super(context);
            target = Math.max(0f, Math.min(1f, fraction));
            shown = animationsEnabled() ? 0f : target;
            track.setColor(trackColor);
            fill.setColor(fillColor);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (shown >= target) return;
            animator = ValueAnimator.ofFloat(0f, target);
            animator.setStartDelay(180L);
            animator.setDuration(650L);
            animator.setInterpolator(new DecelerateInterpolator(1.6f));
            animator.addUpdateListener(animation -> { shown = (float) animation.getAnimatedValue(); invalidate(); });
            animator.start();
        }

        @Override protected void onDetachedFromWindow() {
            if (animator != null) animator.cancel();
            animator = null;
            shown = target;
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth(), h = getHeight(), shift = h * SKEW / 2f;
            path.reset();
            path.moveTo(shift, 0f);
            path.lineTo(w, 0f);
            path.lineTo(w - shift, h);
            path.lineTo(0f, h);
            path.close();
            canvas.drawPath(path, track);
            if (shown > 0f) {
                canvas.save();
                canvas.clipRect(0f, 0f, w * shown, h);
                canvas.drawPath(path, fill);
                canvas.restore();
            }
        }
    }

    /** Barra indeterminada (validando a viagem / enviando). */
    static final class IndeterminateBarView extends View {
        private final Paint track = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float progress = 0.3f;
        private ValueAnimator animator;

        IndeterminateBarView(Context context, int trackColor, int fillColor) {
            super(context);
            track.setColor(trackColor);
            fill.setColor(fillColor);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!animationsEnabled()) return;
            animator = ValueAnimator.ofFloat(0f, 1f);
            animator.setDuration(1400L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setInterpolator(new android.view.animation.AccelerateDecelerateInterpolator());
            animator.addUpdateListener(animation -> { progress = (float) animation.getAnimatedValue(); invalidate(); });
            animator.start();
        }

        @Override protected void onDetachedFromWindow() {
            if (animator != null) animator.cancel();
            animator = null;
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth(), h = getHeight(), segment = w * 0.38f;
            canvas.drawRect(0f, 0f, w, h, track);
            float left = progress * (w + segment) - segment;
            canvas.drawRect(Math.max(0f, left), 0f, Math.min(w, left + segment), h, fill);
        }
    }

    /** Captura preparada: moldura tracejada com uma luz turquesa varrendo e o ícone de leitura. */
    static final class ScanView extends View {
        private final Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint band = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final int accent, accentDim;
        private final IconDrawable icon;
        private float progress = 0.45f;
        private ValueAnimator animator;

        ScanView(Context context, Palette palette) {
            super(context);
            accent = palette.accent;
            accentDim = palette.accentDim;
            border.setStyle(Paint.Style.STROKE);
            border.setStrokeWidth(Math.max(1, dp(context, 1)));
            border.setColor(palette.line2);
            border.setPathEffect(new android.graphics.DashPathEffect(new float[]{dp(context, 4), dp(context, 3)}, 0f));
            icon = new IconDrawable(IconView.SCAN, palette.muted);
        }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!animationsEnabled()) return;
            animator = ValueAnimator.ofFloat(0f, 1f);
            animator.setDuration(1600L);
            animator.setRepeatCount(ValueAnimator.INFINITE);
            animator.setInterpolator(new LinearInterpolator());
            animator.addUpdateListener(animation -> { progress = (float) animation.getAnimatedValue(); invalidate(); });
            animator.start();
        }

        @Override protected void onDetachedFromWindow() {
            if (animator != null) animator.cancel();
            animator = null;
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth(), h = getHeight(), c = dp(getContext(), 8), half = border.getStrokeWidth() / 2f;
            path.reset();
            path.moveTo(c, half);
            path.lineTo(w - half, half);
            path.lineTo(w - half, h - c);
            path.lineTo(w - c, h - half);
            path.lineTo(half, h - half);
            path.lineTo(half, c);
            path.close();
            canvas.save();
            canvas.clipPath(path);
            float bandWidth = dp(getContext(), 46);
            float left = progress * (w + bandWidth) - bandWidth;
            band.setShader(new LinearGradient(left, 0f, left + bandWidth, 0f,
                new int[]{Color.TRANSPARENT, accentDim, accent, accentDim, Color.TRANSPARENT},
                new float[]{0f, 0.4f, 0.5f, 0.6f, 1f}, Shader.TileMode.CLAMP));
            canvas.drawRect(left, 0f, left + bandWidth, h, band);
            canvas.restore();
            canvas.drawPath(path, border);
            int size = dp(getContext(), 18);
            int x = Math.round((w - size) / 2f), y = Math.round((h - size) / 2f);
            icon.setBounds(x, y, x + size, y + size);
            icon.draw(canvas);
        }
    }

    /** Ícones de traço (mesmos desenhos da prévia). */
    static final class IconView extends View {
        static final int LIST = 1, INFO = 2, PIN = 3, CLOCK = 4, ALERT = 5, X = 6, SCAN = 7;
        private final IconDrawable drawable;

        IconView(Context context, int kind, int color) {
            super(context);
            drawable = new IconDrawable(kind, color);
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            drawable.setBounds(0, 0, getWidth(), getHeight());
            drawable.draw(canvas);
        }
    }

    static final class IconDrawable extends Drawable {
        private final int kind;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();
        private final RectF oval = new RectF();

        IconDrawable(int kind, int color) {
            this.kind = kind;
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeJoin(Paint.Join.ROUND);
        }

        @Override public void draw(Canvas canvas) {
            Rect bounds = getBounds();
            if (bounds.width() <= 0 || bounds.height() <= 0) return;
            float box = kind == IconView.PIN ? 28f : 24f;
            canvas.save();
            canvas.translate(bounds.left, bounds.top);
            canvas.scale(bounds.width() / box, bounds.height() / box);
            path.reset();
            switch (kind) {
                case IconView.LIST:
                    paint.setStrokeWidth(2.2f);
                    canvas.drawLine(8, 6, 20, 6, paint);
                    canvas.drawLine(8, 12, 20, 12, paint);
                    canvas.drawLine(8, 18, 20, 18, paint);
                    paint.setStrokeWidth(3f);
                    canvas.drawPoint(3.5f, 6, paint);
                    canvas.drawPoint(3.5f, 12, paint);
                    canvas.drawPoint(3.5f, 18, paint);
                    break;
                case IconView.INFO:
                    paint.setStrokeWidth(2.2f);
                    canvas.drawCircle(12, 12, 9, paint);
                    canvas.drawLine(12, 11, 12, 17, paint);
                    paint.setStrokeWidth(2.6f);
                    canvas.drawPoint(12, 7.5f, paint);
                    break;
                case IconView.PIN:
                    paint.setStrokeWidth(2.6f);
                    path.moveTo(14, 26);
                    path.cubicTo(10, 21, 5, 16, 5, 11);
                    path.cubicTo(5, -1, 23, -1, 23, 11);
                    path.cubicTo(23, 16, 18, 21, 14, 26);
                    path.close();
                    canvas.drawPath(path, paint);
                    canvas.drawCircle(14, 10.5f, 3, paint);
                    break;
                case IconView.CLOCK:
                    paint.setStrokeWidth(2.4f);
                    canvas.drawCircle(12, 12, 9, paint);
                    path.moveTo(12, 7); path.lineTo(12, 12); path.lineTo(15.5f, 14);
                    canvas.drawPath(path, paint);
                    break;
                case IconView.ALERT:
                    paint.setStrokeWidth(2.4f);
                    path.moveTo(12, 3); path.lineTo(2.5f, 20); path.lineTo(21.5f, 20); path.close();
                    canvas.drawPath(path, paint);
                    canvas.drawLine(12, 10, 12, 14.5f, paint);
                    canvas.drawPoint(12, 17.5f, paint);
                    break;
                case IconView.X:
                    paint.setStrokeWidth(2.6f);
                    canvas.drawLine(6, 6, 18, 18, paint);
                    canvas.drawLine(18, 6, 6, 18, paint);
                    break;
                case IconView.SCAN:
                default:
                    paint.setStrokeWidth(2f);
                    path.moveTo(4, 8); path.lineTo(4, 5); path.lineTo(5, 4); path.lineTo(8, 4);
                    path.moveTo(16, 4); path.lineTo(19, 4); path.lineTo(20, 5); path.lineTo(20, 8);
                    path.moveTo(20, 16); path.lineTo(20, 19); path.lineTo(19, 20); path.lineTo(16, 20);
                    path.moveTo(8, 20); path.lineTo(5, 20); path.lineTo(4, 19); path.lineTo(4, 16);
                    canvas.drawPath(path, paint);
                    break;
            }
            canvas.restore();
        }

        @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }
}
