import { resolveSimulatorCurrency, type SimulatorCurrency } from "../../functions/src/simulatorCurrencyRegistry";

/**
 * Dinheiro do JOGO x dinheiro REAL.
 * - Do jogo (ganhos das viagens, metas, ranking, resultados): a moeda interna do simulador, sem conversão.
 *   ETS2 paga em euro (€), ATS em dólar (US$); GTO, WTDS e WBDS em real; TOE3 em euro.
 * - Real (pagamento por Pix entre empresa e motorista, valor do acordo entre empresas): sempre R$.
 */
export type GameCurrency = SimulatorCurrency;

/** Moeda de pagamentos reais (Pix). Nunca muda com o simulador. */
export const PIX_CURRENCY: GameCurrency = "BRL";

/** Moeda do jogo a partir de qualquer identificação do simulador (id, código, nome ou chave); desconhecido = real. */
export function gameCurrencyOf(...refs: unknown[]): GameCurrency {
  for (const ref of refs) {
    const text = String(ref ?? "").trim();
    if (!text) continue;
    const resolved = resolveSimulatorCurrency({ simulatorId: text, simulatorCode: text, simulatorName: text });
    if (resolved.status === "known" && resolved.currency) return resolved.currency;
  }
  return "BRL";
}

export const gameCurrencySymbol = (currency: GameCurrency): string => currency === "EUR" ? "€" : currency === "USD" ? "US$" : "R$";

/** "€ 10.595,00" / "US$ 1.000,00" / "R$ 8,50": mesmo formato (pt-BR) em todo o app. */
export function formatGameAmount(value: number, currency: GameCurrency): string {
  const amount = Number.isFinite(value) ? value : 0;
  try { return new Intl.NumberFormat("pt-BR", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount); }
  catch { return `${gameCurrencySymbol(currency)} ${amount.toFixed(2).replace(".", ",")}`; }
}

export const formatGameCents = (cents: number, currency: GameCurrency): string => formatGameAmount(Math.round(Number(cents) || 0) / 100, currency);
