// The same ID in both profiles resolves to exactly the same command in config.steps.
export function webExtras({ profiles, steps }) {
  for (const ids of [profiles.web, profiles.release]) {
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
        ids.some(id => !Object.hasOwn(steps, id))) throw Error('Catálogo de QA inconsistente');
  }
  if (!profiles.release.includes('android-device')) throw Error('Falta Android no perfil release');
  const release = new Set(profiles.release);
  return profiles.web.filter(id => !release.has(id));
}
