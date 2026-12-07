package com.nvu.operacional;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.hardware.input.InputManager;
import android.os.Build;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Native two-row receipt in the approved NVU Rota visual (theme-aware). No WebView or bitmap text. */
final class NativeTripReceiptCardView extends LinearLayout {
    private static final int BODY = 0, SEMIBOLD = 1, DISPLAY = 3;
    final NativeTripReceipt receipt;
    private final LinearLayout header, identity, gains, footer, route, progress;
    private final TextView brand, heading, gainsLabel, amount, routeText, progressLabel, counter;
    private final View headerDivider, footerDivider;
    private final int dividerColor, sheenColor;
    private final Paint sheenPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path clip = new Path();
    private final java.util.Set<TextView> displayTexts = new java.util.HashSet<>();
    private float sheen = -1f;
    private ValueAnimator sheenAnimator;
    private boolean rowsPrepared, headerStacked, footerStacked;

    NativeTripReceiptCardView(Context context, NativeTripReceipt receipt) {
        super(context);
        this.receipt = receipt;
        RotaOverlayStyle.Palette palette = RotaOverlayStyle.palette(context);
        boolean confirmed = receipt.state == NativeTripReceipt.State.CONFIRMED;
        int accent = confirmed ? palette.accent : palette.warn;
        int accentDim = confirmed ? palette.accentDim : palette.warnDim;
        int accentLine = confirmed ? palette.accentLine : palette.warnLine;
        dividerColor = palette.line2;
        sheenColor = confirmed ? palette.sheen : Color.TRANSPARENT;
        setOrientation(VERTICAL);
        setPadding(dp(12), dp(11), dp(12), dp(10));
        setBackground(RotaOverlayStyle.chamfer(context, 16, palette.surface, accentLine));
        setElevation(dp(5));
        setWillNotDraw(false);

        header = row();
        identity = row();
        FrameLayout badge = new FrameLayout(context);
        badge.setBackground(RotaOverlayStyle.chamfer(context, 9, accentDim, accentLine));
        IconView check = new IconView(context, confirmed ? IconView.CHECK : IconView.CLOCK, accent);
        badge.addView(check, new FrameLayout.LayoutParams(dp(20), dp(20), Gravity.CENTER));
        identity.addView(badge, new LayoutParams(dp(34), dp(34)));

        LinearLayout title = new LinearLayout(context);
        title.setOrientation(VERTICAL);
        title.setPadding(dp(10), 0, dp(6), 0);
        brand = text("NVU PRO", 10f, palette.muted, DISPLAY);
        brand.setLetterSpacing(0.2f);
        heading = text(receipt.heading, 17f, palette.text, DISPLAY);
        title.addView(brand);
        LayoutParams headingParams = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        headingParams.topMargin = dp(4);
        title.addView(heading, headingParams);
        identity.addView(title, new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));
        header.addView(identity, new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));

        gains = new LinearLayout(context);
        gains.setOrientation(VERTICAL);
        gains.setGravity(Gravity.START);
        gainsLabel = text("Ganhos", 10.5f, palette.muted, SEMIBOLD);
        amount = text(receipt.earnings, 19f, accent, DISPLAY);
        gains.addView(gainsLabel);
        gains.addView(amount, amountParams(false));
        headerDivider = verticalDivider(30, 12);
        header.addView(headerDivider);
        header.addView(gains, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        addView(header, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        View line = RotaOverlayStyle.lane(context, palette);
        LayoutParams lineParams = new LayoutParams(LayoutParams.MATCH_PARENT, Math.max(1, dp(1)));
        lineParams.topMargin = dp(9);
        lineParams.bottomMargin = dp(8);
        addView(line, lineParams);

        footer = row();
        route = row();
        route.setPadding(dp(3), 0, 0, 0);
        route.addView(new IconView(context, IconView.LOCATION, palette.text), new LayoutParams(dp(13), dp(15)));
        routeText = text(receipt.route(), 12.5f, palette.text, SEMIBOLD);
        LayoutParams routeTextParams = new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f);
        routeTextParams.leftMargin = dp(7);
        route.addView(routeText, routeTextParams);
        footer.addView(route, new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));

        progress = row();
        progressLabel = text("Operação atual", 10f, palette.muted, SEMIBOLD);
        progress.addView(progressLabel);
        counter = text(receipt.counter(), 13f, palette.text, DISPLAY);
        LayoutParams counterParams = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        counterParams.leftMargin = dp(6);
        counterParams.rightMargin = dp(8);
        progress.addView(counter, counterParams);
        View bar = new RotaOverlayStyle.SkewBarView(context, receipt.fraction(), palette.line2, accent);
        bar.setContentDescription(receipt.total > 0
            ? Math.round(receipt.fraction() * 100) + "% confirmado" : "Progresso indisponível");
        LayoutParams barParams = new LayoutParams(dp(54), dp(5));
        barParams.rightMargin = dp(10);
        progress.addView(bar, barParams);
        footerDivider = verticalDivider(14, 9);
        footer.addView(footerDivider);
        LayoutParams progressParams = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        footer.addView(progress, progressParams);
        addView(footer, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        setContentDescription(receipt.heading + ". " + receipt.route() + ". Ganhos "
            + receipt.earnings + ". Operação atual " + receipt.counter());
    }

    private LayoutParams amountParams(boolean beside) {
        LayoutParams params = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        if (beside) params.leftMargin = dp(8);
        else params.topMargin = dp(4);
        return params;
    }

    @Override protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        RotaOverlayStyle.enterFromTop(this);
        if (Color.alpha(sheenColor) == 0 || !RotaOverlayStyle.animationsEnabled()) return;
        // Confirmada: um brilho atravessa o card uma vez.
        sheenAnimator = ValueAnimator.ofFloat(0f, 1f);
        sheenAnimator.setStartDelay(420L);
        sheenAnimator.setDuration(900L);
        sheenAnimator.setInterpolator(new android.view.animation.AccelerateDecelerateInterpolator());
        sheenAnimator.addUpdateListener(animation -> { sheen = (float) animation.getAnimatedValue(); invalidate(); });
        sheenAnimator.addListener(new android.animation.AnimatorListenerAdapter() {
            @Override public void onAnimationEnd(android.animation.Animator animation) { sheen = -1f; invalidate(); }
        });
        sheenAnimator.start();
    }

    @Override protected void onDetachedFromWindow() {
        if (sheenAnimator != null) sheenAnimator.cancel();
        sheenAnimator = null;
        sheen = -1f;
        super.onDetachedFromWindow();
    }

    @Override protected void dispatchDraw(Canvas canvas) {
        super.dispatchDraw(canvas);
        if (sheen < 0f) return;
        float w = getWidth(), h = getHeight(), band = dp(80), cut = dp(16);
        float left = sheen * (w + band) - band;
        clip.reset();
        clip.moveTo(cut, 0); clip.lineTo(w, 0); clip.lineTo(w, h - cut); clip.lineTo(w - cut, h);
        clip.lineTo(0, h); clip.lineTo(0, cut); clip.close();
        sheenPaint.setShader(new LinearGradient(left, 0, left + band, 0,
            new int[]{Color.TRANSPARENT, sheenColor, Color.TRANSPARENT}, null, Shader.TileMode.CLAMP));
        canvas.save();
        canvas.clipPath(clip);
        canvas.drawRect(left, 0, left + band, h, sheenPaint);
        canvas.restore();
    }

    @Override protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        if (View.MeasureSpec.getMode(widthMeasureSpec) != View.MeasureSpec.UNSPECIFIED) {
            int available = Math.max(1, View.MeasureSpec.getSize(widthMeasureSpec)
                - getPaddingLeft() - getPaddingRight());
            // Measure at the requested font sizes, not a previous auto-sized pass.
            // A long route or an accessibility font moves the progress below it
            // instead of wrapping either the route or the status heading.
            float headerWidth = dp(50) + Math.max(preferredWidth(brand, 10f), preferredWidth(heading, 17f))
                + dp(25) + Math.max(preferredWidth(gainsLabel, 10.5f), preferredWidth(amount, 19f));
            boolean stackHeader = headerWidth > available;
            if (!rowsPrepared || stackHeader != headerStacked) {
                headerStacked = stackHeader;
                header.setOrientation(stackHeader ? VERTICAL : HORIZONTAL);
                identity.setLayoutParams(new LayoutParams(stackHeader ? LayoutParams.MATCH_PARENT : 0,
                    LayoutParams.WRAP_CONTENT, stackHeader ? 0f : 1f));
                headerDivider.setVisibility(stackHeader ? GONE : VISIBLE);
                LayoutParams gainsParams = new LayoutParams(stackHeader ? LayoutParams.MATCH_PARENT : LayoutParams.WRAP_CONTENT,
                    LayoutParams.WRAP_CONTENT);
                // Título longo: os ganhos descem para a linha de baixo, alinhados ao título.
                gainsParams.topMargin = stackHeader ? dp(7) : 0;
                gainsParams.leftMargin = stackHeader ? dp(44) : 0;
                gains.setLayoutParams(gainsParams);
                gains.setOrientation(stackHeader ? HORIZONTAL : VERTICAL);
                amount.setLayoutParams(amountParams(stackHeader));
            }

            float footerWidth = dp(26) + preferredWidth(routeText, 12.5f) + dp(19 + 78)
                + preferredWidth(progressLabel, 10f) + preferredWidth(counter, 13f);
            boolean stackFooter = footerWidth > available;
            if (!rowsPrepared || stackFooter != footerStacked) {
                footerStacked = stackFooter;
                footer.setOrientation(stackFooter ? VERTICAL : HORIZONTAL);
                route.setLayoutParams(new LayoutParams(stackFooter ? LayoutParams.MATCH_PARENT : 0,
                    LayoutParams.WRAP_CONTENT, stackFooter ? 0f : 1f));
                footerDivider.setVisibility(stackFooter ? GONE : VISIBLE);
                LayoutParams progressParams = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
                progressParams.topMargin = stackFooter ? dp(6) : 0;
                progress.setLayoutParams(progressParams);
            }
            rowsPrepared = true;
        }
        super.onMeasure(widthMeasureSpec, heightMeasureSpec);
    }

    private float preferredWidth(TextView view, float sizeSp) {
        Paint measure = new Paint(view.getPaint());
        measure.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sizeSp,
            getResources().getDisplayMetrics()));
        String value = view.getText().toString();
        // Títulos em Saira aparecem em caixa alta: mede o que será desenhado.
        return measure.measureText(displayTexts.contains(view) ? RotaOverlayStyle.upper(value) : value);
    }

    private LinearLayout row() {
        LinearLayout row = new LinearLayout(getContext());
        row.setOrientation(HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        return row;
    }

    private View verticalDivider(int height, int margin) {
        View divider = new View(getContext());
        divider.setBackgroundColor(dividerColor);
        LayoutParams params = new LayoutParams(dp(1), dp(height));
        params.leftMargin = dp(margin);
        params.rightMargin = dp(margin);
        divider.setLayoutParams(params);
        return divider;
    }

    private TextView text(String value, float size, int color, int style) {
        TextView text = new TextView(getContext());
        text.setText(value);
        if (style == DISPLAY) { text.setAllCaps(true); displayTexts.add(text); }
        text.setTextSize(size);
        text.setTextColor(color);
        text.setTypeface(style == DISPLAY ? RotaOverlayStyle.displayFont(getContext())
            : style == SEMIBOLD ? RotaOverlayStyle.semiboldFont(getContext()) : RotaOverlayStyle.bodyFont(getContext()));
        if (style == DISPLAY) text.setPadding(0, 0, dp(2), 0);
        text.setIncludeFontPadding(false);
        text.setSingleLine(true);
        text.setMaxLines(1);
        text.setEllipsize(TextUtils.TruncateAt.END);
        text.setHorizontallyScrolling(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && size >= 12f) {
            text.setAutoSizeTextTypeUniformWithConfiguration(10, Math.round(size), 1, TypedValue.COMPLEX_UNIT_SP);
        }
        return text;
    }

    private int dp(float value) { return Math.max(1, Math.round(value * getResources().getDisplayMetrics().density)); }

    static void position(Context context, View view, WindowManager.LayoutParams params,
        DisplayMetrics screen, int safeLeft, int cutoutTop, int safeRightInset, int safeBottomInset) {
        params.gravity = Gravity.TOP | Gravity.LEFT;
        params.width = NativeReceiptCardLayoutPolicy.width(screen.widthPixels,
            safeLeft, safeRightInset, screen.density);
        params.x = NativeReceiptCardLayoutPolicy.x(screen.widthPixels, safeLeft, safeRightInset, params.width);
        int height = view.getHeight() > 0 ? view.getHeight() : Math.round(85 * screen.density);
        params.y = NativeReceiptCardLayoutPolicy.y(screen.heightPixels, cutoutTop, safeBottomInset, height, screen.density);
        applyPassThroughOpacity(context, params);
    }

    static int[] safeHorizontalInsets(WindowManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && manager != null) {
            try {
                Insets insets = manager.getCurrentWindowMetrics().getWindowInsets()
                    .getInsetsIgnoringVisibility(WindowInsets.Type.displayCutout() | WindowInsets.Type.navigationBars());
                return new int[]{Math.max(0, insets.left), Math.max(0, insets.right)};
            } catch (RuntimeException ignored) {}
        }
        return new int[]{0, 0};
    }

    static void applyPassThroughOpacity(Context context, WindowManager.LayoutParams params) {
        float limit = 0.8f;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            InputManager manager = (InputManager) context.getSystemService(Context.INPUT_SERVICE);
            if (manager != null) limit = Math.min(limit, manager.getMaximumObscuringOpacityForTouch());
        }
        params.alpha = Math.max(0f, limit);
    }

    static void addCloseControl(LinearLayout target, Runnable close) {
        LinearLayout row = new LinearLayout(target.getContext());
        row.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        TextView button = new TextView(target.getContext());
        button.setText("×");
        button.setTextColor(RotaOverlayStyle.palette(target.getContext()).text);
        button.setTextSize(20f);
        button.setGravity(Gravity.CENTER);
        button.setContentDescription("Fechar card NVU");
        button.setOnClickListener(v -> close.run());
        int size = Math.round(28 * target.getResources().getDisplayMetrics().density);
        row.addView(button, new LayoutParams(size, size));
        target.addView(row, new LayoutParams(LayoutParams.MATCH_PARENT, size));
    }

    static View dismissibleMessage(View message, Runnable close) {
        LinearLayout card = new LinearLayout(message.getContext());
        card.setOrientation(VERTICAL);
        RotaOverlayStyle.Palette palette = RotaOverlayStyle.palette(message.getContext());
        card.setBackground(RotaOverlayStyle.chamfer(message.getContext(), 12, palette.surface, palette.line));
        addCloseControl(card, close);
        card.addView(message, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        return card;
    }

    private static final class IconView extends View {
        static final int CHECK = 1, CLOCK = 2, ARROW = 3, LOCATION = 4;
        private final int kind, color;
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path(), partial = new Path();
        private final RectF oval = new RectF();
        private float progress = 1f, angle;
        private ValueAnimator animator;
        IconView(Context context, int kind, int color) { super(context); this.kind = kind; this.color = color; }

        @Override protected void onAttachedToWindow() {
            super.onAttachedToWindow();
            if (!RotaOverlayStyle.animationsEnabled() || (kind != CHECK && kind != CLOCK)) return;
            if (kind == CHECK) {
                // Confirmada: o círculo e o "✓" se desenham.
                progress = 0f;
                animator = ValueAnimator.ofFloat(0f, 1f);
                animator.setStartDelay(140L);
                animator.setDuration(640L);
                animator.setInterpolator(new android.view.animation.DecelerateInterpolator(1.4f));
                animator.addUpdateListener(animation -> { progress = (float) animation.getAnimatedValue(); invalidate(); });
            } else {
                // Enviando: o ponteiro gira até a confirmação chegar.
                animator = ValueAnimator.ofFloat(0f, 360f);
                animator.setDuration(2400L);
                animator.setRepeatCount(ValueAnimator.INFINITE);
                animator.setInterpolator(new android.view.animation.LinearInterpolator());
                animator.addUpdateListener(animation -> { angle = (float) animation.getAnimatedValue(); invalidate(); });
            }
            animator.start();
        }

        @Override protected void onDetachedFromWindow() {
            if (animator != null) animator.cancel();
            animator = null;
            progress = 1f;
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth(), h = getHeight();
            canvas.save();
            canvas.scale(w / 28f, h / 28f);
            paint.setColor(color);
            path.reset();
            if (kind == LOCATION) {
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(2.6f);
                paint.setStrokeJoin(Paint.Join.ROUND);
                path.moveTo(14, 26);
                path.cubicTo(10, 21, 5, 16, 5, 11);
                path.cubicTo(5, -1, 23, -1, 23, 11);
                path.cubicTo(23, 16, 18, 21, 14, 26);
                path.close();
                canvas.drawPath(path, paint);
                canvas.drawCircle(14, 10.5f, 3, paint);
            } else if (kind == ARROW) {
                paint.setStyle(Paint.Style.FILL);
                path.moveTo(2, 13); path.lineTo(26, 2); path.lineTo(15, 26);
                path.lineTo(12, 16); path.close();
                canvas.drawPath(path, paint);
            } else {
                paint.setStyle(Paint.Style.STROKE);
                paint.setStrokeWidth(2.6f);
                paint.setStrokeCap(Paint.Cap.ROUND);
                paint.setStrokeJoin(Paint.Join.ROUND);
                oval.set(2.5f, 2.5f, 25.5f, 25.5f);
                if (kind == CHECK) {
                    float ring = Math.min(1f, progress * 1.6f);
                    canvas.drawArc(oval, -90f, 360f * ring, false, paint);
                    path.moveTo(8.5f, 14.2f); path.lineTo(12.2f, 17.9f); path.lineTo(19.6f, 10.3f);
                    float mark = Math.max(0f, (progress - 0.45f) / 0.55f);
                    if (mark >= 1f) canvas.drawPath(path, paint);
                    else if (mark > 0f) {
                        android.graphics.PathMeasure measure = new android.graphics.PathMeasure(path, false);
                        partial.reset();
                        measure.getSegment(0f, measure.getLength() * mark, partial, true);
                        canvas.drawPath(partial, paint);
                    }
                } else {
                    canvas.drawOval(oval, paint);
                    canvas.save();
                    canvas.rotate(angle, 14, 14);
                    canvas.drawLine(14, 14, 14, 7.5f, paint);
                    canvas.restore();
                    canvas.drawLine(14, 14, 18.6f, 16.2f, paint);
                }
            }
            canvas.restore();
        }
    }
}
