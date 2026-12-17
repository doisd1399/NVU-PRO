package com.nvu.operacional;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import org.junit.Test;

/**
 * Frame geometry of the temporary bubble's capture, checked on the driver's real GTO result screen
 * (a 339x153 RGB copy of src/androidTest/assets/gto-result-2712x1220.png, NVU's banner removed).
 * The emulator test proves the same on real MediaProjection frames; this keeps the detector honest
 * on every unit run. Plain Java only: unit tests run against android.jar, without java.awt.
 */
public class ProCaptureGeometryTest {
    private static final int SCREEN_W = 339, SCREEN_H = 153;

    @Test public void readerSizePrefersFramesThenAndroidReportThenMetrics() {
        // Stale upright metrics, Android reports the lying screen: the report wins.
        assertArrayEquals(new int[]{2712, 1220}, ProCaptureGeometry.receiptFrameSize(2712, 1220, 0, 0, 1220, 2712));
        // A frame of this receipt proved the orientation: it wins over everything.
        assertArrayEquals(new int[]{2712, 1220}, ProCaptureGeometry.receiptFrameSize(1220, 2712, 2712, 1220, 1220, 2712));
        // Nothing else known (Android 13 and older): metrics.
        assertArrayEquals(new int[]{1220, 2712}, ProCaptureGeometry.receiptFrameSize(0, 0, 0, 0, 1220, 2712));
        assertArrayEquals(new int[]{1, 1}, ProCaptureGeometry.receiptFrameSize(0, 0, 0, 0, 0, 0));
    }

    @Test public void lyingResultMirroredIntoAnUprightReaderIsDetected() throws Exception {
        int[] screen = screen();
        // What Android writes into a 1220x2712 reader while the 2712x1220 screen lies down (sampled 1/7).
        assertTrue(ProCaptureGeometry.isRotatedLetterbox(letterbox(screen, SCREEN_W, SCREEN_H, 174, 387), 174, 387));
        // Same on a 1080x2400 phone (sampled 1/6).
        assertTrue(ProCaptureGeometry.isRotatedLetterbox(letterbox(screen, SCREEN_W, SCREEN_H, 180, 400), 180, 400));
    }

    @Test public void uprightResultMirroredIntoALyingReaderIsDetected() throws Exception {
        int[] upright = rotate(screen(), SCREEN_W, SCREEN_H);
        assertTrue(ProCaptureGeometry.isRotatedLetterbox(letterbox(upright, SCREEN_H, SCREEN_W, 387, 174), 387, 174));
    }

    @Test public void realFramesAreNeverTakenForALetterbox() throws Exception {
        int[] screen = screen();
        assertFalse("correct lying frame", ProCaptureGeometry.isRotatedLetterbox(screen, SCREEN_W, SCREEN_H));
        assertFalse("correct upright frame",
            ProCaptureGeometry.isRotatedLetterbox(rotate(screen, SCREEN_W, SCREEN_H), SCREEN_H, SCREEN_W));
        assertFalse("black or loading screen", ProCaptureGeometry.isRotatedLetterbox(solid(174, 387, 0x000000), 174, 387));
        assertFalse("very dark scene", ProCaptureGeometry.isRotatedLetterbox(solid(387, 174, 0x0c0c0c), 387, 174));
        // A lying frame with black bands at the top and bottom (cinematic bars) is not the rotated mirror.
        int[] cinematic = screen.clone();
        fill(cinematic, SCREEN_W, 0, 0, SCREEN_W, 19, 0x000000);
        fill(cinematic, SCREEN_W, 0, SCREEN_H - 19, SCREEN_W, SCREEN_H, 0x000000);
        assertFalse("cinematic bars", ProCaptureGeometry.isRotatedLetterbox(cinematic, SCREEN_W, SCREEN_H));
        // Bars that are not black (a gray UI around the band) are not a letterbox either.
        int[] grayBars = letterbox(screen, SCREEN_W, SCREEN_H, 174, 387);
        fill(grayBars, 174, 0, 0, 174, 143, 0x282828);
        assertFalse("gray bars", ProCaptureGeometry.isRotatedLetterbox(grayBars, 174, 387));
    }

    private static int[] screen() throws Exception {
        try (InputStream in = ProCaptureGeometryTest.class.getClassLoader().getResourceAsStream("gto-result-339x153.rgb")) {
            if (in == null) throw new IllegalStateException("fixture missing");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
            byte[] rgb = out.toByteArray();
            if (rgb.length != SCREEN_W * SCREEN_H * 3) throw new IllegalStateException("fixture size " + rgb.length);
            int[] pixels = new int[SCREEN_W * SCREEN_H];
            for (int i = 0; i < pixels.length; i++) {
                pixels[i] = 0xff000000 | (rgb[i * 3] & 0xff) << 16 | (rgb[i * 3 + 1] & 0xff) << 8 | (rgb[i * 3 + 2] & 0xff);
            }
            return pixels;
        }
    }

    // Fit the whole screen, aspect kept and centered, into a black reader (what the mirror does).
    private static int[] letterbox(int[] src, int sw, int sh, int rw, int rh) {
        double scale = Math.min((double) rw / sw, (double) rh / sh);
        int w = (int) Math.round(sw * scale), h = (int) Math.round(sh * scale);
        int left = (rw - w) / 2, top = (rh - h) / 2;
        int[] out = new int[rw * rh];
        java.util.Arrays.fill(out, 0xff000000);
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
                out[(top + y) * rw + left + x] = src[Math.min(sh - 1, (int) (y / scale)) * sw + Math.min(sw - 1, (int) (x / scale))];
        return out;
    }

    private static int[] rotate(int[] src, int w, int h) {
        int[] out = new int[w * h]; // becomes h wide, w high
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) out[x * h + (h - 1 - y)] = src[y * w + x];
        return out;
    }

    private static int[] solid(int w, int h, int rgb) {
        int[] out = new int[w * h];
        java.util.Arrays.fill(out, 0xff000000 | rgb);
        return out;
    }

    private static void fill(int[] pixels, int width, int x0, int y0, int x1, int y1, int rgb) {
        for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) pixels[y * width + x] = 0xff000000 | rgb;
    }
}
