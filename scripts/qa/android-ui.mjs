/**
 * Small, dependency-free UIAutomator XML reader used by the Android smoke test.
 * Prefer a clickable exact-text node when duplicate labels (e.g. a page title
 * and its button) are present. Never tap a partial text match.
 */
export function findUiNodeCenter(xml, expectedText) {
  if (typeof xml !== "string" || typeof expectedText !== "string") return null;
  const nodes = xml.match(/<node\b[^>]*>/g) ?? [];
  let fallback = null;

  for (const node of nodes) {
    const text = node.match(/\btext="([^"]*)"/)?.[1];
    if (text !== expectedText) continue;

    const bounds = node.match(/\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
    if (!bounds) continue;

    const center = {
      x: Math.round((Number(bounds[1]) + Number(bounds[3])) / 2),
      y: Math.round((Number(bounds[2]) + Number(bounds[4])) / 2),
    };
    if (/\bclickable="true"/.test(node)) return center;
    fallback ??= center;
  }

  return fallback;
}
