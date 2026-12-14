import { useEffect, useState } from "react";
import { isWorkModeVisibleToDrivers } from "../lib/workModeAvailability";
import { onWorkModeAvailabilityChange, readCachedWorkModeAvailability } from "../services/workModeAvailabilityCache";
import { prefetchWorkModeAvailability } from "../services/workModeAvailabilityService";

/**
 * Whether the driver's work-mode chooser shows "Modo print". The Senior panel sets it
 * in Controle de envio de viagens (print.driverVisible). It only hides the card: print
 * maintenance (enabled/simulators) is still enforced by the existing checks.
 * Starts from the last snapshot saved on the device so the card does not flash, asks the
 * service for a fresh one while the chooser is open, and follows every confirmed value.
 */
export function usePrintModeVisible(active = true): boolean {
  const [visible, setVisible] = useState(() => isWorkModeVisibleToDrivers(readCachedWorkModeAvailability(), "print"));

  useEffect(() => onWorkModeAvailabilityChange(value => setVisible(isWorkModeVisibleToDrivers(value, "print"))), []);

  useEffect(() => {
    if (!active) return;
    setVisible(isWorkModeVisibleToDrivers(readCachedWorkModeAvailability(), "print"));
    prefetchWorkModeAvailability();
  }, [active]);

  return visible;
}
