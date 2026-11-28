import { Capacitor, registerPlugin } from "@capacitor/core";

export type ProOverlayProbeStage =
  | "NOT_RUN"
  | "WAITING_CONSENT"
  | "STARTING"
  | "OVERLAY_OK"
  | "NOT_GRANTED"
  | "ADD_VIEW_FAILED"
  | "DENIED"
  | "CAPTURE_FAILED"
  | "SERVICE_ERROR"
  | "CONSENT_ERROR"
  | "STOPPED"
  | "UNAVAILABLE"
  | string;

export interface ProOverlayProbeStatus {
  stage: ProOverlayProbeStage;
  active?: boolean;
  detail?: string;
  checkedAt?: number;
  /** The driver's own "Sobrepor a outros apps" permission; never the grant lent by a live capture. */
  persistentOverlay?: boolean;
}

export interface ProOverlayProbeRunOptions {
  /**
   * Request the capture on purpose even when the permanent permission is already on: one
   * authorization then covers the whole Pro session and every receipt is read from it.
   */
  allowPersistentOverlay?: boolean;
}

interface ProOverlayProbePlugin {
  run(options?: ProOverlayProbeRunOptions): Promise<ProOverlayProbeStatus>;
  stop(): Promise<ProOverlayProbeStatus>;
  getStatus(): Promise<ProOverlayProbeStatus>;
}

export const ProOverlayProbe = registerPlugin<ProOverlayProbePlugin>("ProOverlayProbe");

export const isProOverlayProbeAvailable = (): boolean =>
  Capacitor.isNativePlatform()
  && Capacitor.getPlatform() === "android"
  && Capacitor.isPluginAvailable("ProOverlayProbe");
