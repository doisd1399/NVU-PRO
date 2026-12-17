package com.nvu.operacional;

import android.media.ImageReader;
import android.os.Handler;

/**
 * Reader of the temporary capture's frames while a receipt is being read. The Pro service is the
 * only production implementation; the isolated Android QA test uses its own to drive the same
 * virtual display, reader sizing and realignment on a real emulator.
 */
interface ProReceiptFrameSink {
    Handler getReceiptCaptureHandler();
    void consumeTemporaryCaptureFrame(ImageReader reader, int width, int height);
}
