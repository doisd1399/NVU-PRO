export type InviteEntry = { kind: "driver" | "company"; id: string; name: string; photoURL: string; companyId: string; companyName: string; subtitle?: string };
export type InviteDirectory = { drivers: InviteEntry[]; companies: InviteEntry[]; partial: boolean };
/** Dados simulados: a mesma lista do diretório do teste, com a empresa de cada motorista. */
export async function loadInviteDirectory(_key: string, _same: unknown, selfId: string): Promise<InviteDirectory> {
  const ctx = (globalThis as unknown as { __ctx: { directory: { people: any[]; companies: any[] } } }).__ctx.directory;
  return {
    drivers: ctx.people.filter(p => p.id !== selfId).map(p => ({ kind: "driver" as const, id: p.id, name: p.name, photoURL: p.photoURL || "", companyId: p.companyId || "B", companyName: p.companyName || "Transportes Beta" })),
    companies: ctx.companies.map(c => ({ kind: "company" as const, id: c.id, name: c.name, photoURL: c.photoURL || "", companyId: c.id, companyName: c.name, subtitle: c.description || "" })),
    partial: false,
  };
}
