/**
 * B167: estado do arraste entre páginas, sem classe no <html>.
 *
 * Antes o arraste ligava `html.nvu-pager-active`. Uma classe na raiz invalida, no documento inteiro, todo elemento que
 * aparece à direita de uma regra que começa por ela — inclusive nas páginas guardadas (content-visibility: hidden), que
 * acumulavam o recálculo e o pagavam ao aparecer no arraste seguinte. Laboratório (CPU 4×, arraste já aquecido):
 * 70–141 ms de estilo para 250–683 elementos no primeiro quadro do arraste e mais 58–90 ms na chegada.
 *
 * Agora o "arraste em andamento" é um valor em JavaScript (para quem só precisa saber se há arraste) e o CSS do arraste
 * vale só para os elementos que se movem, marcados com `data-nvu-pager` (página atual, vizinha, cabeçalho e a área das
 * páginas). Os outros elementos e as páginas guardadas não são tocados.
 */
let active = false;
const marked = new Set<HTMLElement>();

export function isPagerActive(): boolean {
  return active;
}

export function setPagerActive(value: boolean): void {
  active = value;
  if (!value) unmarkPagerAll();
}

/** Marca um elemento que se move no arraste (atributo `data-nvu-pager`). */
export function markPager(node: HTMLElement | null | undefined): void {
  if (!node || marked.has(node)) return;
  marked.add(node);
  node.setAttribute("data-nvu-pager", "");
}

export function unmarkPager(node: HTMLElement | null | undefined): void {
  if (!node || !marked.delete(node)) return;
  node.removeAttribute("data-nvu-pager");
}

export function unmarkPagerAll(): void {
  for (const node of marked) node.removeAttribute("data-nvu-pager");
  marked.clear();
}
