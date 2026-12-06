import { useCallback, useEffect, useState } from "react";
import { onAuthTeardown } from "../../lib/authLifecycle";
import { competitionService } from "../../services/competitionService";
import { EMPTY_MONEY_CONFIG, type MoneyConfig } from "../../lib/competitionMoney";

/** Última configuração lida por pessoa: a tela abre já com ela e o servidor confere de novo em segundo plano. */
const cache = new Map<string, { at: number; config: MoneyConfig }>();
const FRESH_MS = 30_000;
onAuthTeardown(() => cache.clear());
/** Esquenta a leitura (ex.: ao abrir a Arena) para a tela do desafio abrir sem esperar o servidor. */
export function prefetchMoneyConfig(uid: string): void {
  const hit = cache.get(uid);
  if (!uid || (hit && Date.now() - hit.at < FRESH_MS)) return;
  competitionService.moneyConfig().then(config => { cache.set(uid, { at: Date.now(), config }); }, () => undefined);
}

/**
 * Configuração do dinheiro da Arena para a pessoa (liberada ou não, ambiente, saldo da carteira, níveis e valores). Vem do servidor, que
 * decide quem está liberado (chave geral desligada por padrão): sem liberação, `available` é false e as telas seguem como sempre foram.
 * Falha de rede = "não liberado" (nada de dinheiro aparece), nunca um valor inventado.
 */
export function useMoneyConfig(uid: string): { config: MoneyConfig; loaded: boolean; reload: () => void } {
  const [config, setConfig] = useState<MoneyConfig>(() => cache.get(uid)?.config ?? EMPTY_MONEY_CONFIG), [loaded, setLoaded] = useState(() => cache.has(uid)), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!uid) return;
    const hit = cache.get(uid);
    if (hit) { setConfig(hit.config); setLoaded(true); } // a tela abre com o que já se sabe e o servidor confere logo depois (saldo e liberação sempre atuais)
    let alive = true;
    competitionService.moneyConfig().then(result => { cache.set(uid, { at: Date.now(), config: result }); if (alive) { setConfig(result); setLoaded(true); } }, () => { if (alive && !hit) { setConfig(EMPTY_MONEY_CONFIG); setLoaded(true); } });
    return () => { alive = false; };
  }, [uid, tick]);
  const reload = useCallback(() => setTick(value => value + 1), []);
  return { config, loaded, reload };
}
