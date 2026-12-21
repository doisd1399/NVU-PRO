import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../lib/firebase";
import type { ChatTarget } from "../lib/chat";
import { isCompanyListable, resolveCompanyLogo } from "../lib/companyCatalog";

/** Chave de busca (mesma regra do servidor): sem acento, minúscula, prefixo da PRIMEIRA palavra digitada (2 a 10 letras). */
export function directorySearchKey(term: string): string {
  const first = term.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0] || "";
  return first.length >= 2 ? first.slice(0, 10) : "";
}
const fold = (value: unknown) => String(value || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const INACTIVE = ["deleted", "archived", "disabled", "blocked", "inactive", "suspended", "rejected", "pending"];

export type DirectoryResult = { people: ChatTarget[]; companies: ChatTarget[] };
const cache = new Map<string, { at: number; value: DirectoryResult }>();
const TTL_MS = 60_000;

/** Busca por nome entre TODOS os motoristas e empresas (perfis públicos): uma leitura de até 20 documentos por tipo. */
export async function searchDirectory(term: string, selfId = ""): Promise<DirectoryResult> {
  const key = directorySearchKey(term);
  if (!key) return { people: [], companies: [] };
  const words = fold(term).split(/[^a-z0-9]+/).filter(Boolean);
  const cached = cache.get(key);
  const rows = cached && Date.now() - cached.at < TTL_MS ? cached.value : await (async () => {
    const [users, companies] = await Promise.all([
      getDocs(query(collection(db, "public_users"), where("searchKeys", "array-contains", key), limit(20))),
      getDocs(query(collection(db, "public_companies"), where("searchKeys", "array-contains", key), limit(20))),
    ]);
    const value: DirectoryResult = {
      // Only drivers linked to a company and business accounts are listed (accounts without a company are not offered).
      people: users.docs.filter(row => row.get("deleted") !== true && !INACTIVE.includes(String(row.get("status") || "").toLowerCase()) && String(row.get("name") || "").trim() && String(row.get("companyId") || "").trim())
        .map(row => ({ kind: "driver" as const, id: row.id, name: String(row.get("name")), photoURL: String(row.get("profilePhotoURL") || ""), subtitle: "Motorista" })),
      companies: companies.docs.filter(row => isCompanyListable(row.data()))
        .map(row => ({ kind: "company" as const, id: row.id, name: String(row.get("companyName") || row.get("name") || "Empresa"), photoURL: resolveCompanyLogo(row.data()), subtitle: "Empresa" })),
    };
    cache.set(key, { at: Date.now(), value });
    return value;
  })();
  const matches = (item: ChatTarget) => words.every(word => fold(item.name).includes(word));
  return { people: rows.people.filter(item => item.id !== selfId && matches(item)), companies: rows.companies.filter(matches) };
}
