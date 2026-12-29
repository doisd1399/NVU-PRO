import type { TripReward } from "../../../functions/src/intelligenceModel";
import type { OperationFact } from "./OperationSheet";

const money = (cents: number) => (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
/** null = sem pagamento; undefined = não informado aqui. */
export const payFacts = (pay?: TripReward | null): OperationFact[] => pay === undefined ? [] : [{ label: "Pix por viagem", value: pay?.on && pay.cents ? money(pay.cents) : "Sem pagamento", note: pay?.on && pay.cents ? pay.freq : undefined, tone: pay?.on && pay.cents ? "gain" : undefined },
  ...(pay?.floor ? [{ label: "Frete no jogo", value: `R$ ${pay.floor.toLocaleString("pt-BR")} ou mais` }] : [])];
