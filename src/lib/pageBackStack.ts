type Step = { token: symbol; back: () => void };
const steps: Step[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/**
 * Telas internas de uma página (etapas, detalhes, formulários) que não são uma rota nova. O voltar do Android, a seta do
 * cabeçalho do Windows, Alt+← e o botão do mouse voltam um passo aqui antes de sair da página.
 */
export function registerPageBack(back: () => void): () => void {
  const token = Symbol("page-back");
  steps.push({ token, back });
  changed();
  return () => {
    const index = steps.findIndex((step) => step.token === token);
    if (index !== -1) { steps.splice(index, 1); changed(); }
  };
}
/** Volta um passo dentro da página; `false` quando não há passo aberto e o voltar deve seguir para a rota anterior. */
export function runPageBack(): boolean {
  const step = steps.at(-1);
  if (!step) return false;
  step.back();
  return true;
}
export const hasPageBack = () => steps.length > 0;
export function subscribePageBack(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
