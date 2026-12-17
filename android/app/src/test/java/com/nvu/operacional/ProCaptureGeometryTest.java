package com.nvu.operacional;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.File;
import javax.imageio.ImageIO;
import org.junit.Test;

/**
 * Frame geometry of the temporary bubble's capture, checked on the driver's real GTO result screen
 * (src/androidTest/assets, NVU's own banner removed). The emulator test proves the same on real
 * MediaProjection frames; this keeps the detector honest on every unit run.
 */
public class ProCaptureGeometryTest {
    private static final File SCREEN = new File("src/androidTest/assets/gto-result-2712x1220.png");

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
        BufferedImage screen = ImageIO.read(SCREEN);
        // What Android writes into a 1220x2712 reader while the 2712x1220 screen lies down.
        BufferedImage frame = letterbox(screen, 1220, 2712);
        assertTrue(detect(sample(frame)));
        // Same on an Android 13 phone with a smaller reader.
        assertTrue(detect(sample(letterbox(screen, 1080, 2400))));
    }

    @Test public void uprightResultMirroredIntoALyingReaderIsDetected() throws Exception {
        BufferedImage upright = rotate(ImageIO.read(SCREEN));
        assertTrue(detect(sample(letterbox(upright, 2712, 1220))));
    }

    @Test public void realFramesAreNeverTakenForALetterbox() throws Exception {
        BufferedImage screen = ImageIO.read(SCREEN);
        assertFalse("correct lying frame", detect(sample(screen)));
        assertFalse("correct upright frame", detect(sample(rotate(screen))));
        assertFalse("black or loading screen", detect(sample(solid(1220, 2712, 0x000000))));
        assertFalse("very dark scene", detect(sample(solid(2712, 1220, 0x0c0c0c))));
        // A lying frame with a black band at the top only (cinematic bars) is not the rotated mirror.
        BufferedImage cinematic = copy(screen);
        Graphics2D g = cinematic.createGraphics();
        g.setColor(java.awt.Color.BLACK);
        g.fillRect(0, 0, 2712, 150);
        g.fillRect(0, 1070, 2712, 150);
        g.dispose();
        assertFalse("cinematic bars", detect(sample(cinematic)));
        // Bars that are not black (a gray UI around the band) are not a letterbox either.
        BufferedImage grayBars = letterbox(screen, 1220, 2712);
        Graphics2D bars = grayBars.createGraphics();
        bars.setColor(new java.awt.Color(40, 40, 40));
        bars.fillRect(0, 0, 1220, 1000);
        bars.dispose();
        assertFalse("gray bars", detect(sample(grayBars)));
    }

    // Fit the whole screen, aspect kept and centered, into a black reader (what the mirror does).
    private static BufferedImage letterbox(BufferedImage screen, int readerWidth, int readerHeight) {
        double scale = Math.min((double) readerWidth / screen.getWidth(), (double) readerHeight / screen.getHeight());
        int w = (int) Math.round(screen.getWidth() * scale), h = (int) Math.round(screen.getHeight() * scale);
        BufferedImage out = new BufferedImage(readerWidth, readerHeight, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        g.drawImage(screen, (readerWidth - w) / 2, (readerHeight - h) / 2, w, h, null);
        g.dispose();
        return out;
    }

    private static BufferedImage rotate(BufferedImage in) {
        BufferedImage out = new BufferedImage(in.getHeight(), in.getWidth(), BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < in.getHeight(); y++)
            for (int x = 0; x < in.getWidth(); x++) out.setRGB(in.getHeight() - 1 - y, x, in.getRGB(x, y));
        return out;
    }

    private static BufferedImage solid(int w, int h, int rgb) {
        BufferedImage out = new BufferedImage(w, h, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) out.setRGB(x, y, rgb);
        return out;
    }

    private static BufferedImage copy(BufferedImage in) {
        BufferedImage out = new BufferedImage(in.getWidth(), in.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        g.drawImage(in, 0, 0, null);
        g.dispose();
        return out;
    }

    // Same uniform sampling as SimpleAutomationService.isRotatedLetterbox(Bitmap).
    private static int[][] sample(BufferedImage frame) {
        int width = frame.getWidth(), height = frame.getHeight();
        int step = Math.max(1, Math.min(width, height) / 160);
        int sw = (width + step - 1) / step, sh = (height + step - 1) / step;
        int[] pixels = new int[sw * sh];
        for (int sy = 0; sy < sh; sy++)
            for (int sx = 0; sx < sw; sx++)
                pixels[sy * sw + sx] = frame.getRGB(Math.min(width - 1, sx * step), Math.min(height - 1, sy * step));
        return new int[][]{pixels, {sw, sh}};
    }

    private static boolean detect(int[][] sampled) {
        return ProCaptureGeometry.isRotatedLetterbox(sampled[0], sampled[1][0], sampled[1][1]);
    }
}
