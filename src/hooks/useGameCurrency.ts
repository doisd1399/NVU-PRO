import { useMemo } from "react";
import { useCompanyStore } from "../context/CompanyContext";
import { useOperationalStore } from "../context/AppContext";
import { resolveSimulatorId } from "../lib/resolveSimulator";
import { formatGameAmount, formatGameCents, gameCurrencyOf, gameCurrencySymbol, type GameCurrency } from "../lib/gameCurrency";

/** Moeda do jogo da empresa ativa (a do simulador dela), com formatadores prontos. */
export function useGameCurrency(): { currency: GameCurrency; symbol: string; cents: (value: number) => string; amount: (value: number) => string } {
  const { companies, activeCompanyId } = useCompanyStore();
  const { simulators } = useOperationalStore("simulators");
  return useMemo(() => {
    const company = companies.find(item => item.id === activeCompanyId);
    const simulatorId = company ? resolveSimulatorId(company, simulators, companies) : "";
    const catalog = (simulators as Record<string, unknown>[]).find(item => String(item.id ?? "") === simulatorId);
    const currency = gameCurrencyOf(simulatorId, catalog?.code, catalog?.slug, catalog?.key, catalog?.name, (company as Record<string, unknown> | undefined)?.simulatorName);
    return { currency, symbol: gameCurrencySymbol(currency), cents: (value: number) => formatGameCents(value, currency), amount: (value: number) => formatGameAmount(value, currency) };
  }, [companies, activeCompanyId, simulators]);
}
