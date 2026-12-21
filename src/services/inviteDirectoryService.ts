import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import { isCompanyListable, resolveCompanyLogo } from "../lib/companyCatalog";

/** Quem pode ser convidado: motorista (com a empresa dele) ou empresa. Só dados públicos (perfis públicos). */
export type InviteEntry = { kind: "driver" | "company"; id: string; name: string; photoURL: string; companyId: string; companyName: string; /** linha de apoio da empresa (descrição pública), quando existe */ subtitle?: string };
export type InviteDirectory = { drivers: InviteEntry[]; companies: InviteEntry[]; partial: boolean };

const INACTIVE = ["deleted", "archived", "disabled", "blocked", "inactive", "suspended", "rejected", "pending"];
const MAX_COMPANIES = 60, MAX_DRIVERS = 200, SCAN_COMPANIES = 200, IN_CHUNK = 10, TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: InviteDirectory }>();
const usable = (row: { get: (field: string) => unknown }, fallbackStatus = "") => row.get("deleted") !== true && !INACTIVE.includes(String(row.get("status") || fallbackStatus).toLowerCase());
const byName = (a: InviteEntry, b: InviteEntry) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });

/**
 * Lista para escolher quem convidar: as empresas do MESMO simulador (quem compete em outro simulador o servidor recusa) e os motoristas delas,
 * em ordem alfabética. A lista é limitada (a busca por nome continua achando qualquer pessoa); fica 5 minutos em memória.
 */
export async function loadInviteDirectory(cacheKey: string, sameSimulator: (company: Record<string, unknown>) => boolean, selfId: string): Promise<InviteDirectory> {
  const key = `${cacheKey}|${selfId}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const snapshot = await getDocs(query(collection(db, "public_companies"), limit(SCAN_COMPANIES)));
  const matching = snapshot.docs.filter(row => isCompanyListable(row.data()) && sameSimulator(row.data())).map(row => ({
    kind: "company" as const, id: row.id, name: String(row.get("companyName") || row.get("name") || row.get("fleetName") || "Empresa"),
    photoURL: resolveCompanyLogo(row.data()), companyId: row.id, companyName: String(row.get("companyName") || row.get("name") || row.get("fleetName") || "Empresa"), subtitle: String(row.get("profileDescription") || "").trim().slice(0, 120),
  })).sort(byName);
  const companies = matching.slice(0, MAX_COMPANIES), nameOf = new Map(companies.map(item => [item.id, item]));
  const ids = companies.map(item => item.id), drivers: InviteEntry[] = [];
  const chunks: string[][] = []; for (let i = 0; i < ids.length; i += IN_CHUNK) chunks.push(ids.slice(i, i + IN_CHUNK));
  const results = await Promise.all(chunks.map(chunk => getDocs(query(collection(db, "public_users"), where("companyId", "in", chunk), limit(100))).catch(() => null)));
  for (const result of results) for (const row of result?.docs ?? []) {
    const name = String(row.get("name") || "").trim();
    if (!name || row.id === selfId || !usable(row)) continue;
    const company = nameOf.get(String(row.get("companyId") || ""));
    drivers.push({ kind: "driver", id: row.id, name, photoURL: String(row.get("profilePhotoURL") || ""), companyId: company?.id || "", companyName: company?.name || "" });
  }
  drivers.sort(byName);
  const value: InviteDirectory = { drivers: drivers.slice(0, MAX_DRIVERS), companies, partial: snapshot.size >= SCAN_COMPANIES || matching.length > MAX_COMPANIES || drivers.length > MAX_DRIVERS };
  cache.set(key, { at: Date.now(), value });
  return value;
}
