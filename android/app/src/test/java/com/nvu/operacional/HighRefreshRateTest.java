package com.nvu.operacional;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class HighRefreshRateTest {
    private static final int[] IDS = {1, 2, 3, 4, 5};
    private static final int[] W = {1080, 1080, 1080, 1440, 1080};
    private static final int[] H = {2400, 2400, 2400, 3200, 2400};
    private static final float[] HZ = {60f, 90f, 120.00001f, 120f, 144f};

    private static int id(int w, int h, boolean powerSave) { return HighRefreshRate.choose(w, h, IDS, W, H, HZ, powerSave).modeId; }

    @Test public void escolheAMaiorTaxaAte120NaMesmaResolucao() { assertEquals(3, id(1080, 2400, false)); }
    @Test public void nuncaTrocaAResolucao() { assertEquals(4, id(1440, 3200, false)); }
    @Test public void economiaDeBateriaRetiraOPedido() { assertEquals(HighRefreshRate.KEEP_SYSTEM_CHOICE, id(1080, 2400, true)); }
    @Test public void telaSoDe60HzFicaComOSistema() {
        assertEquals(HighRefreshRate.KEEP_SYSTEM_CHOICE,
            HighRefreshRate.choose(720, 1600, new int[] {1}, new int[] {720}, new int[] {1600}, new float[] {60.000004f}, false).modeId);
    }
}
