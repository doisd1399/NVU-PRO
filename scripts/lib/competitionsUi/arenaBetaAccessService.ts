export const arenaBetaAccessService = {
  subscribeAccess(targetType, targetId, handlers) {
    queueMicrotask(() => handlers.onData({
      id: targetId,
      targetType,
      targetId,
      status: "active",
      schema: "arena_beta_access_v1",
    }));
    return () => {};
  },
  async list() { return { success: true, passes: [], audits: [] }; },
  async searchTargets() { return { success: true, targets: [] }; },
  async grant() { return { success: true, action: "granted", passId: "test" }; },
  async revoke() { return { success: true }; },
};
export function getArenaAccessProfile() {
  return { type: "driver" };
}
