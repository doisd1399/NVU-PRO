const EXPECTED_ENTRY_ACTIONS = ["Fazer Login", "Escolher perfil", "Pendências"];

export function inspectPortalUiXml(xml) {
  const source = String(xml || "");
  const texts = [...source.matchAll(/\btext="([^"]*)"/g)].map((match) => match[1]);
  const hasPackage = source.includes('package="com.nvu.operacional"');
  const hasPortalHeading = texts.includes("Acesse sua conta");
  const availableActions = EXPECTED_ENTRY_ACTIONS.filter((label) => texts.includes(label));
  return {
    ok: hasPackage && hasPortalHeading && availableActions.length > 0,
    hasPackage,
    hasPortalHeading,
    availableActions,
    observedTexts: texts.slice(0, 80),
  };
}
