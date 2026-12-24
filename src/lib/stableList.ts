/**
 * Partilha estrutural de listas vindas do cache ou do servidor.
 *
 * Reidratar uma página guardada (cache local, busca silenciosa, escuta ao vivo) cria objetos novos com o mesmo
 * conteúdo; os cartões memorizados comparam por referência e eram desenhados de novo por inteiro a cada volta à
 * página. Aqui cada item novo cujo conteúdo é igual ao do item já exibido (mesmo id) reaproveita o objeto exibido, e
 * a lista inteira é devolvida como estava quando nada mudou — o React então não desenha nada.
 *
 * A comparação é pelo conteúdo serializado (o mesmo formato do cache local), calculado uma vez por objeto.
 */
const signatures = new WeakMap<object, string>();

function signatureOf(item: object): string {
  let signature = signatures.get(item);
  if (signature === undefined) {
    try { signature = JSON.stringify(item); } catch { signature = ""; }
    signatures.set(item, signature);
  }
  return signature;
}

export function reuseEqualItems<T extends { id: string }>(previous: readonly T[], next: readonly T[]): T[] {
  if (previous === next) return next as T[];
  if (!previous.length || !next.length) return next as T[];
  const byId = new Map<string, T>();
  for (const item of previous) if (item && typeof item === "object" && item.id) byId.set(item.id, item);
  let changed = previous.length !== next.length;
  const result = next.map((item, index) => {
    const kept = item && typeof item === "object" && item.id ? byId.get(item.id) : undefined;
    const reused = kept && kept !== item && signatureOf(kept) !== "" && signatureOf(kept) === signatureOf(item) ? kept : item;
    if (reused !== previous[index]) changed = true;
    return reused;
  });
  return changed ? result : (previous as T[]);
}
