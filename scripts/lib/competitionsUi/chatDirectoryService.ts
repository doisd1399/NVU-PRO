export async function searchDirectory(term: string) {
  const all = (globalThis as unknown as { __ctx: { directory: { people: any[]; companies: any[] } } }).__ctx.directory;
  const t = term.toLowerCase();
  return { people: all.people.filter(p => p.name.toLowerCase().includes(t)), companies: all.companies.filter(c => c.name.toLowerCase().includes(t)) };
}
export const directorySearchKey = () => "";
