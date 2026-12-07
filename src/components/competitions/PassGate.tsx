import { useEffect, useMemo, useState } from "react";
import { competitionService } from "../../services/competitionService";
import { passTierOf, type Pass, type PassOrder, type Settings } from "../../lib/competitions";
import { useCompetitionsData } from "../../pages/competitions/useCompetitionsData";
import { PassCheckoutScreen } from "./PassCheckout";
import { PassObtainedScreen, type PassObtainedInfo } from "./PassObtained";

/**
 * Passe de quem ACEITA um desafio ou ENTRA numa sala sem valor (1.0.678). Quem aceita também usa um passe, como quem criou: o convite pode ser
 * recebido sem passe, mas aceitar leva a pessoa a obter o passe (Pix ou saldo) e volta para o MESMO convite, que continua esperando.
 * `needed` liga a leitura dos pedidos Pix em aberto só quando a tela realmente pede passe.
 */
export type PassGateState = {
  ready: boolean; passes: Pass[]; settings: Settings | null;
  /** Quantos passes disponíveis a pessoa tem. */
  available: number;
  /** O passe que será usado: o disponível de menor valor (e mais antigo), já que qualquer passe vale para qualquer desafio. */
  pass: Pass | undefined;
  /** Pedido de passe por Pix ainda em aberto (aguardando pagamento ou em conferência pela NVU), o mais recente. */
  order: PassOrder | null;
};

export function usePassGate(uid: string, organization: boolean, needed: boolean): PassGateState {
  const data = useCompetitionsData(uid, organization), [orders, setOrders] = useState<PassOrder[]>([]);
  useEffect(() => {
    if (!needed || !uid) { setOrders([]); return; }
    return competitionService.subscribeMyOpenOrders(uid, { onData: rows => setOrders(rows), onError: () => undefined });
  }, [needed, uid]);
  const free = useMemo(() => data.passes.filter(item => item.state === "available").sort((a, b) => (passTierOf(a.tierId)?.cents ?? 1000) - (passTierOf(b.tierId)?.cents ?? 1000) || a.createdAtMs - b.createdAtMs || a.id.localeCompare(b.id)), [data.passes]);
  return { ready: data.ready, passes: data.passes, settings: data.settings, available: free.length, pass: free[0], order: orders[0] ?? null };
}

/** Texto do estado do pedido Pix de passe em aberto (nunca some enquanto o passe não chega: é o que impede de aceitar). */
export const passOrderNote = (order: PassOrder | null): string => order
  ? order.buyerDeclaredAtMs > 0 ? "Seu Pix do passe está em conferência pela NVU. Assim que o passe chegar, o botão libera e você aceita aqui mesmo." : "Seu pedido de passe ainda espera o pagamento do Pix. Conclua o pagamento e envie o comprovante para aceitar."
  : "";

/** Telas por cima da página: obter o passe e a confirmação "você ganhou um passe", que devolve a pessoa ao convite/sala em que estava. */
export function PassGateScreens({ gate, open, resume, onClose, backLabel }: { gate: PassGateState; open: boolean; resume?: PassOrder | null; onClose: () => void; backLabel: string }) {
  const [obtained, setObtained] = useState<PassObtainedInfo | null>(null);
  return <>
    {open ? <PassCheckoutScreen settings={gate.settings} passes={gate.passes} resume={resume ?? null} onClose={onClose} onObtained={info => { onClose(); setObtained(info); }} /> : null}
    {obtained ? <PassObtainedScreen info={obtained} available={gate.available} onClose={() => setObtained(null)} primary={{ label: backLabel, onClick: () => setObtained(null) }} /> : null}
  </>;
}
