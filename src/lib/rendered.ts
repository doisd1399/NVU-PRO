/**
 * True when the element is actually rendered: it has a box and is not inside a
 * `display: none` subtree or a parked workspace page (lib/workspaceParking).
 *
 * `getClientRects()` alone is not enough for parked pages: their content keeps its
 * layout (so it can be shown at once) and still answers geometry queries, and
 * `checkVisibility()` is true for the parked wrapper itself (only its descendants are
 * skipped). A page shown by the swipe preview (`data-nvu-preview`) counts as rendered.
 */
export function isRendered(node: Element | null | undefined): node is HTMLElement {
  if (!node || !node.isConnected) return false;
  if (node.closest('[data-nvu-park]:not([data-nvu-preview])')) return false;
  const check = (node as Element & { checkVisibility?: () => boolean }).checkVisibility;
  if (typeof check === "function") return check.call(node);
  return node.getClientRects().length > 0;
}
