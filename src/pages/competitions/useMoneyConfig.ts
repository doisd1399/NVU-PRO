import { useCallback, useEffect, useState } from "react";
import { competitionService } from "../../services/competitionService";
import { EMPTY_MONEY_CONFIG, type MoneyConfig } from "../../lib/competitionMoney";

/**
 * Configuração do dinheiro da Arena para a pessoa (liberada ou não, ambiente, saldo da carteira, níveis e valores). Vem do servidor, que
 * decide quem está liberado (chave geral desligada por padrão): sem liberação, `available` é false e as telas seguem como sempre foram.
 * Falha de rede = "não liberado" (nada de dinheiro aparece), nunca um valor inventado.
 */
export function useMoneyConfig(uid: string): { config: MoneyConfig; loaded: boolean; reload: () => void } {
  const [config, setConfig] = useState<MoneyConfig>(EMPTY_MONEY_CONFIG), [loaded, setLoaded] = useState(false), [tick, setTick] = useState(0);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    competitionService.moneyConfig().then(result => { if (alive) { setConfig(result); setLoaded(true); } }, () => { if (alive) { setConfig(EMPTY_MONEY_CONFIG); setLoaded(true); } });
    return () => { alive = false; };
  }, [uid, tick]);
  const reload = useCallback(() => setTick(value => value + 1), []);
  return { config, loaded, reload };
}
