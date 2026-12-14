import { useEffect, useState } from "react";
import { isWorkModeVisibleToDrivers } from "../lib/workModeAvailability";
import { onWorkModeAvailabilityChange, readCachedWorkModeAvailability } from "../services/workModeAvailabilityCache";

/**
 * Whether the driver's work-mode chooser shows "Modo print". The Senior panel sets it
 * in Controle de envio de viagens (print.driverVisible). It only hides the card: print
 * maintenance (enabled/simulators) is still enforced by the existing checks.
 * Starts from the last snapshot saved on the device so the card does not flash and
 * follows every confirmed value. It does no network itself: the screens that open the
 * chooser (Painel, Perfil, Registrar viagem) already ask the service for a fresh value,
 * and the service publishes it here.
 */
export function usePrintModeVisible(active = true): boolean {
  const [visible, setVisible] = useState(() => isWorkModeVisibleToDrivers(readCachedWorkModeAvailability(), "print"));

  useEffect(() => onWorkModeAvailabilityChange(value => setVisible(isWorkModeVisibleToDrivers(value, "print"))), []);

  useEffect(() => {
    if (active) setVisible(isWorkModeVisibleToDrivers(readCachedWorkModeAvailability(), "print"));
  }, [active]);

  return visible;
}
