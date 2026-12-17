package com.nvu.operacional;

/**
 * Size and orientation of the temporary capture's frames. Pure Java so it can be tested on the JVM.
 *
 * Why it exists: the temporary bubble's capture runs inside NVU's process while the simulator is in
 * front. Since Android 12 a context's display metrics come from the process configuration, and that
 * configuration follows NVU's own (stopped) activity, so it keeps the orientation NVU was left in.
 * With NVU left upright and the simulator lying down, the reader was sized upright and Android shrank
 * the whole landscape screen into a thin band in the middle of an upright frame. The result text then
 * became too small to read and the capture ended with "A tela de conclusão não foi confirmada".
 */
final class ProCaptureGeometry {
    private ProCaptureGeometry() {}

    /** A pixel whose brightest channel is at most this is part of a letterbox bar. */
    private static final int BAR_MAX_CHANNEL = 16;
    /** A pixel whose brightest channel is above this is visible content. */
    private static final int CONTENT_MIN_CHANNEL = 40;

    /**
     * Reader size for a receipt. A size chosen because a frame of this receipt proved the reader's
     * orientation wrong ({@code realigned}) wins: it comes from the pixels themselves. Next comes
     * Android's own report of the captured screen (the projection's captured-content size, Android
     * 14+). The display metrics are only the last fallback, since they can be the stale orientation
     * explained above.
     */
    static int[] receiptFrameSize(int reportedWidth, int reportedHeight,
                                  int realignedWidth, int realignedHeight,
                                  int metricsWidth, int metricsHeight) {
        if (realignedWidth > 0 && realignedHeight > 0) return new int[]{realignedWidth, realignedHeight};
        if (reportedWidth > 0 && reportedHeight > 0) return new int[]{reportedWidth, reportedHeight};
        return new int[]{Math.max(1, metricsWidth), Math.max(1, metricsHeight)};
    }

    /**
     * True when a mirrored frame holds the screen turned the other way: the reader was sized for one
     * orientation, the screen is in the other, and Android fitted the whole screen, aspect kept, into a
     * centered band with black bars (above and below for an upright frame, left and right for a lying
     * one). A real simulator frame never has bars of exactly that size made of black, and the band must
     * carry visible content, so a black or loading screen is not mistaken for it.
     *
     * @param argb   pixels of the frame, or of a uniformly downsampled copy, row by row
     * @param width  width of {@code argb}
     * @param height height of {@code argb}
     */
    static boolean isRotatedLetterbox(int[] argb, int width, int height) {
        if (argb == null || width <= 0 || height <= 0 || argb.length < width * height) return false;
        boolean upright = height > width;
        int longSide = Math.max(width, height);
        int shortSide = Math.min(width, height);
        if (longSide * 100 < shortSide * 115) return false; // nearly square: no meaningful bars
        // The rotated screen is longSide x shortSide; fitted into the short side it spans shortSide^2/longSide.
        double band = (double) shortSide * shortSide / longSide;
        double bar = (longSide - band) / 2.0;
        // Stay clear of the band edge: scaling filters and rounding blur a few pixels there.
        int margin = Math.max(2, (int) Math.ceil(longSide * 0.03));
        int barEnd = (int) Math.floor(bar) - margin;
        if (barEnd < 3) return false;
        int bandStart = (int) Math.ceil(bar) + margin;
        int bandEnd = longSide - bandStart;
        if (bandEnd - bandStart < 3) return false;

        long barPixels = 0, barBlack = 0, bandPixels = 0, bandVisible = 0;
        for (int along = 0; along < longSide; along++) {
            boolean inBar = along < barEnd || along >= longSide - barEnd;
            boolean inBand = along >= bandStart && along < bandEnd;
            if (!inBar && !inBand) continue;
            for (int across = 0; across < shortSide; across++) {
                int x = upright ? across : along;
                int y = upright ? along : across;
                int pixel = argb[y * width + x];
                int max = Math.max((pixel >> 16) & 0xff, Math.max((pixel >> 8) & 0xff, pixel & 0xff));
                if (inBar) {
                    barPixels++;
                    if (max <= BAR_MAX_CHANNEL) barBlack++;
                } else {
                    bandPixels++;
                    if (max > CONTENT_MIN_CHANNEL) bandVisible++;
                }
            }
        }
        if (barPixels == 0 || bandPixels == 0) return false;
        return barBlack * 1000 >= barPixels * 995 && bandVisible * 100 >= bandPixels * 5;
    }
}
