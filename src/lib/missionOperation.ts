import { bodyLabel, labels, type Transport } from "../../functions/src/intelligenceModel";

/**
 * Operação criada pelo NVU Intelligence: o nome gravado é "Carreta · Rodotrem". Nos cartões o título é só o transporte e a
 * linha de baixo diz o reboque (carreta) ou a carroceria (truck). Operação renomeada à mão ou criada fora da missão não muda.
 */
export function operationTitle(contract: { name: string; intelligenceKind?: Transport }, trailerName?: string): { title: string; detail: string } {
  const kind = contract.intelligenceKind, label = kind && labels[kind];
  if (!kind || !label) return { title: contract.name, detail: trailerName || "Qualquer reboque" };
  const named = contract.name.startsWith(label + " · "), item = named ? bodyLabel(contract.name.slice(label.length + 3)) : "";
  return { title: named ? label : contract.name, detail: (kind === "carreta" && trailerName) || item || trailerName || label };
}
