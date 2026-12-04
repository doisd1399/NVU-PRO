/** Capa do perfil simulada (só para a captura das telas reais de Competições): vem de `__ctx.covers["driver:u1"]`. */
const w = () => (globalThis as unknown as { __ctx: Record<string, any> }).__ctx;
export const useProfileCover = (_viewerId: string, target: { scope: string; profileId: string }, _known: unknown, options: { publicSource?: boolean } = {}) => {
  const src = String(w().covers?.[`${target.scope}:${target.profileId}`] || "");
  (globalThis as unknown as { __coverCalls?: unknown[] }).__coverCalls?.push({ scope: target.scope, profileId: target.profileId, publicSource: Boolean(options.publicSource) });
  return { src, pending: false, failed: false, failureMessage: "", retry: () => undefined };
};
