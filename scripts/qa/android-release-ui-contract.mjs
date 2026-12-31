const EXPECTED_ENTRY_ACTIONS = ["Fazer Login", "Escolher perfil", "Pendências"];

export function inspectPortalUiXml(xml) {
  const source = String(xml || "");
  const texts = [...source.matchAll(/\btext="([^"]*)"/g)].map((match) => match[1]);
  const hasPackage = source.includes('package="com.nvu.operacional"');
  const hasPortalHeading = texts.includes("Gestão Operacional de Logística");
  const availableActions = EXPECTED_ENTRY_ACTIONS.filter((label) => texts.includes(label));
  return {
    ok: hasPackage && hasPortalHeading && availableActions.length > 0,
    hasPackage,
    hasPortalHeading,
    availableActions,
    observedTexts: texts.slice(0, 80),
  };
}

export function inspectSystemAnrDialog(xml) {
  const source = String(xml || "");
  const hasAndroidSystemWindow = /<node\b[^>]*\bpackage="android"/i.test(source);
  const kind = hasAndroidSystemWindow && /Quickstep isn't responding|Quickstep não está respondendo/i.test(source)
    ? "quickstep"
    : hasAndroidSystemWindow && /Pixel Launcher isn't responding|Pixel Launcher não está respondendo/i.test(source)
      ? "pixel-launcher"
      : hasAndroidSystemWindow && /System UI isn't responding|System UI não está respondendo/i.test(source)
        ? "system-ui"
        : hasAndroidSystemWindow && /Android System isn't responding|O sistema Android não está respondendo/i.test(source)
          ? "android-system"
          : null;
  const launcherPackage = kind === "quickstep"
    ? "com.android.launcher3"
    : kind === "pixel-launcher"
      ? "com.google.android.apps.nexuslauncher"
      : null;
  const waitNode = source.match(/<node\b[^>]*\btext="Wait"[^>]*>/i)
    || source.match(/<node\b[^>]*\btext="Aguardar"[^>]*>/i);
  const bounds = waitNode?.[0].match(/\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
  const waitTap = bounds
    ? {
        x: Math.round((Number(bounds[1]) + Number(bounds[3])) / 2),
        y: Math.round((Number(bounds[2]) + Number(bounds[4])) / 2),
      }
    : null;
  return { isSystemAnr: Boolean(kind), kind, launcherPackage, waitTap };
}
