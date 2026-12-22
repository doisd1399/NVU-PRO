import { workspaceDockActive, workspaceDockTarget, type WorkspaceDockId, type WorkspaceDockRole } from "./workspaceDock";

/**
 * Navegação lateral entre as páginas da dock (1.0.699+).
 *
 * Regras puras (sem DOM) usadas pelo RetainedWorkspaceOutlet e pelo WorkspaceSwipeNavigation:
 * - cada página da dock tem a própria instância retida (chave = caminho + página da dock), para que a página vizinha
 *   já exista pronta (pré-renderizada) quando o dedo começa a arrastar;
 * - a decisão ao soltar usa distância e velocidade; a animação de conclusão parte da velocidade do dedo.
 */
export const WORKSPACE_PAGES: readonly WorkspaceDockId[] = ["dashboard", "activity", "results", "news", "ranking", "profile"];

export function workspacePageIndex(id: string | null | undefined): number {
  return id ? WORKSPACE_PAGES.indexOf(id as WorkspaceDockId) : -1;
}

/** Página vizinha no sentido do arraste: dedo para a esquerda (dx < 0) mostra a próxima; para a direita, a anterior. */
export function workspaceNeighbor(active: string | null | undefined, dx: number): WorkspaceDockId | null {
  const index = workspacePageIndex(active);
  if (index < 0 || !dx) return null;
  return WORKSPACE_PAGES[index + (dx < 0 ? 1 : -1)] ?? null;
}

/** Chave da instância retida: as abas do Painel do motorista e a Central/Perfil da empresa são páginas distintas da dock. */
export function workspaceEntryKey(pathname: string, state: unknown, role: WorkspaceDockRole): string {
  return `${pathname}|${workspaceDockActive(pathname, state, role) ?? ""}`;
}

export type WorkspacePrerenderTarget = { id: WorkspaceDockId; pathname: string; state?: Record<string, unknown>; key: string };

/** Páginas da dock que vivem dentro do layout (o Ranking é a sobreposição do App), da mais próxima para a mais distante. */
export function workspacePrerenderOrder(role: WorkspaceDockRole, active: string | null | undefined): WorkspacePrerenderTarget[] {
  const from = Math.max(0, workspacePageIndex(active));
  return WORKSPACE_PAGES
    .map((id, index) => ({ id, index }))
    .filter(({ id }) => id !== "ranking")
    .sort((a, b) => Math.abs(a.index - from) - Math.abs(b.index - from) || a.index - b.index)
    .flatMap(({ id }) => {
      const target = workspaceDockTarget(role, id);
      return target ? [{ id, pathname: target.pathname, state: target.state, key: workspaceEntryKey(target.pathname, target.state, role) }] : [];
    });
}

/** 1.0.713: destinos da Central retidos como as páginas da dock. Antes, cada toque em Trabalhos ativos ou na Carteira
 * montava a página inteira (renderização, estilo e layout de todos os cartões) no próprio toque, e ela era desmontada na
 * volta; no aparelho isso era a "travada" entre o toque e a página. Retidas e pré-renderizadas ocultas em tempo ocioso,
 * o toque só torna visível uma árvore pronta. Ficam fora as páginas que dependem do estado de cada abertura (Atribuir,
 * um formulário; Parcerias, que abre um item pelo estado da rota). */
export const WORKSPACE_RETAINED_SUBPAGES: Readonly<Record<WorkspaceDockRole, readonly string[]>> = {
  admin: ["/admin/trabalhos-ativos", "/admin/recompensas"],
  driver: [],
};

/** Ordem da pré-renderização: na Central, a página vizinha do arraste primeiro, depois os destinos mais tocados da Central
 * e então o resto da dock; nas outras páginas, as subpáginas por último. */
export function workspacePrerenderQueue(role: WorkspaceDockRole, active: string | null | undefined): WorkspacePrerenderTarget[] {
  const dock = workspacePrerenderOrder(role, active);
  const subpages = WORKSPACE_RETAINED_SUBPAGES[role].map(pathname => ({ id: "dashboard" as WorkspaceDockId, pathname, key: workspaceEntryKey(pathname, null, role) }));
  if (active !== "dashboard" || !subpages.length) return [...dock, ...subpages];
  return [...dock.slice(0, 2), ...subpages, ...dock.slice(2)];
}

/** Velocidade (px/ms) do dedo nos últimos ~100 ms de movimento; positiva para a direita. `releasedAt` é o instante em
 * que o dedo saiu da tela: se ele ficou parado antes de soltar (mais de 100 ms sem mover), a velocidade é zero. */
export function releaseVelocity(samples: ReadonlyArray<{ x: number; t: number }>, releasedAt?: number, windowMs = 100): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  if (releasedAt !== undefined && releasedAt - last.t > windowMs) return 0;
  let first = samples[samples.length - 2];
  for (let index = samples.length - 2; index >= 0 && last.t - samples[index].t <= windowMs; index -= 1) first = samples[index];
  const elapsed = last.t - first.t;
  // Um único movimento sintético (sem tempo entre amostras) conta como gesto rápido no sentido do movimento.
  return elapsed > 0 ? (last.x - first.x) / elapsed : Math.sign(last.x - first.x) * 2;
}

export const PAGER_COMMIT_DISTANCE = 0.4;
export const PAGER_FLING_VELOCITY = 0.35;
export const PAGER_MIN_FLING_DISTANCE = 24;

/** Concluir ou voltar: passou de 40 % da largura, ou o dedo saiu rápido no mesmo sentido do arraste. Um gesto que volta
 * rápido no sentido contrário sempre cancela, mesmo depois de 40 %. */
export function pagerShouldCommit({ dx, velocity, width, hasNeighbor }: { dx: number; velocity: number; width: number; hasNeighbor: boolean }): boolean {
  if (!hasNeighbor || !dx || !width) return false;
  const sameDirection = Math.sign(velocity) === Math.sign(dx);
  if (!sameDirection && Math.abs(velocity) >= PAGER_FLING_VELOCITY) return false;
  if (sameDirection && Math.abs(velocity) >= PAGER_FLING_VELOCITY && Math.abs(dx) >= PAGER_MIN_FLING_DISTANCE) return true;
  return Math.abs(dx) >= width * PAGER_COMMIT_DISTANCE;
}

/** Arraste além da primeira/última página: resistência leve e curta (sem efeito elástico exagerado). */
export function pagerEdgeResistance(dx: number, width: number): number {
  const limit = Math.max(24, Math.min(48, width * 0.1));
  return Math.sign(dx) * limit * (1 - Math.exp(-Math.abs(dx) * 0.2 / limit));
}

/** Duração e curva da conclusão: curta (120–260 ms) e começando na velocidade em que o dedo soltou. */
export function pagerSettle(remaining: number, velocity: number): { duration: number; easing: string } {
  const distance = Math.abs(remaining);
  const speed = Math.abs(velocity);
  if (distance < 1) return { duration: 0, easing: "linear" };
  const duration = Math.round(Math.min(260, Math.max(120, distance / Math.max(speed, 1.1))));
  // Inclinação inicial da curva = velocidade do dedo × duração ÷ distância (continuidade, sem tranco ao soltar).
  const slope = speed > 0 ? speed * duration / distance : 1;
  const y1 = Math.min(1, Math.max(0.3, 0.25 * slope));
  return { duration, easing: `cubic-bezier(0.25, ${y1.toFixed(3)}, 0.25, 1)` };
}
