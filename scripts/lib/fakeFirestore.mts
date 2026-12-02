/**
 * Banco simulado em memória, só com o que as operações de Competições usam (documentos, subcoleções, consultas simples e transações).
 * NÃO substitui o emulador do Firestore: serve para testar a lógica de transação, idempotência e ordem de leitura/escrita.
 * Imita uma regra importante do Firestore: dentro da transação, toda LEITURA vem antes da primeira ESCRITA (senão lança erro).
 */
type Data = Record<string, any>;
const clone = <T,>(value: T): T => value === undefined ? value : JSON.parse(JSON.stringify(value));
const getPath = (data: Data | undefined, path: string): any => path.split(".").reduce((acc: any, key) => acc == null ? undefined : acc[key], data);

class Snap {
  constructor(readonly ref: DocRef, private readonly value: Data | undefined) {}
  get exists() { return this.value !== undefined; }
  get id() { return this.ref.id; }
  data() { return this.value === undefined ? undefined : clone(this.value); }
  get(field: string) { return clone(getPath(this.value, field)); }
}
class QuerySnap { constructor(readonly docs: Snap[]) {} get size() { return this.docs.length; } get empty() { return !this.docs.length; } }

export class FakeDb {
  store = new Map<string, Data>();
  writes = 0;
  collection(path: string) { return new CollectionRef(this, path); }
  doc(path: string) { const i = path.lastIndexOf("/"); return new DocRef(this, path.slice(0, i), path.slice(i + 1)); }
  seed(path: string, data: Data) { this.store.set(path, clone(data)); }
  read(path: string) { return this.store.get(path); }
  async runTransaction<T>(work: (tx: FakeTx) => Promise<T>): Promise<T> {
    const tx = new FakeTx(this);
    const result = await work(tx);
    tx.commit();
    return result;
  }
  batch() { const ops: (() => void)[] = []; return { set: (ref: DocRef, data: Data) => ops.push(() => ref.apply("set", data)), update: (ref: DocRef, data: Data) => ops.push(() => ref.apply("update", data)), commit: async () => ops.forEach(op => op()) }; }
}
export class DocRef {
  constructor(readonly db: FakeDb, readonly parent: string, readonly id: string) {}
  get path() { return `${this.parent}/${this.id}`; }
  collection(name: string) { return new CollectionRef(this.db, `${this.path}/${name}`); }
  async get() { return new Snap(this, this.db.read(this.path)); }
  async set(data: Data, _options?: Data) { this.apply("set", data); }
  async update(data: Data) { this.apply("update", data); }
  async delete() { this.apply("delete"); }
  apply(kind: "set" | "update" | "create" | "delete", data?: Data) {
    const existing = this.db.read(this.path);
    if (kind === "create" && existing !== undefined) throw Object.assign(new Error(`ALREADY_EXISTS ${this.path}`), { code: 6 });
    if (kind === "update" && existing === undefined) throw Object.assign(new Error(`NOT_FOUND ${this.path}`), { code: 5 });
    this.db.writes += 1;
    if (kind === "delete") { this.db.store.delete(this.path); return; }
    if (kind === "update") { const next = clone(existing)!; for (const [key, value] of Object.entries(data!)) { if (key.includes(".")) { const parts = key.split("."); let cur = next; for (const part of parts.slice(0, -1)) { cur[part] = cur[part] ?? {}; cur = cur[part]; } cur[parts.at(-1)!] = clone(value); } else next[key] = clone(value); } this.db.store.set(this.path, next); return; }
    this.db.store.set(this.path, clone(data!));
  }
}
type Filter = { field: string; op: string; value: any };
type Cursor = { byId: boolean; after: string | null };
export class CollectionRef {
  constructor(readonly db: FakeDb, readonly path: string, readonly filters: Filter[] = [], readonly max = Infinity, readonly cursor: Cursor = { byId: false, after: null }) {}
  doc(id?: string) { return new DocRef(this.db, this.path, id ?? `auto_${Math.random().toString(36).slice(2, 12)}`); }
  where(field: string, op: string, value: any) { return new CollectionRef(this.db, this.path, [...this.filters, { field, op, value }], this.max, this.cursor); }
  limit(n: number) { return new CollectionRef(this.db, this.path, this.filters, n, this.cursor); }
  /** Só a ordenação por id do documento (FieldPath.documentId() / "__name__") é imitada, como na paginação real; outros campos são ignorados. */
  orderBy(field?: unknown) { return typeof field === "string" && field !== "__name__" ? this : new CollectionRef(this.db, this.path, this.filters, this.max, { ...this.cursor, byId: true }); }
  startAfter(snap: { id: string } | string) { return new CollectionRef(this.db, this.path, this.filters, this.max, { ...this.cursor, after: typeof snap === "string" ? snap : snap.id }); }
  async get() { return this.run(); }
  run(): QuerySnap {
    const prefix = `${this.path}/`;
    let docs: Snap[] = [];
    for (const [path, value] of this.db.store) {
      if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) continue;
      if (!this.filters.every(f => match(getPath(value, f.field), f.op, f.value))) continue;
      docs.push(new Snap(new DocRef(this.db, this.path, path.slice(prefix.length)), value));
    }
    if (this.cursor.byId) docs.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (this.cursor.after != null) docs = docs.filter(d => d.id > this.cursor.after!);
    return new QuerySnap(docs.slice(0, this.max));
  }
}
function match(actual: any, op: string, expected: any): boolean {
  if (op === "==") return actual === expected;
  if (op === "in") return Array.isArray(expected) && expected.includes(actual);
  if (op === "array-contains") return Array.isArray(actual) && actual.includes(expected);
  if (op === "<=") return typeof actual === "number" && actual <= expected;
  if (op === ">=") return typeof actual === "number" && actual >= expected;
  if (op === "<") return typeof actual === "number" && actual < expected;
  throw new Error(`Operador não suportado no banco simulado: ${op}`);
}
export class FakeTx {
  private ops: (() => void)[] = [];
  private wrote = false;
  constructor(private readonly db: FakeDb) {}
  async get(target: DocRef | CollectionRef) {
    if (this.wrote) throw new Error("Firestore transactions require all reads to be executed before all writes.");
    return target instanceof DocRef ? target.get() : (target as CollectionRef).run();
  }
  private queue(fn: () => void) { this.wrote = true; this.ops.push(fn); return this; }
  set(ref: DocRef, data: Data) { return this.queue(() => ref.apply("set", data)); }
  update(ref: DocRef, data: Data) { return this.queue(() => ref.apply("update", data)); }
  create(ref: DocRef, data: Data) { return this.queue(() => ref.apply("create", data)); }
  delete(ref: DocRef) { return this.queue(() => ref.apply("delete")); }
  commit() { for (const op of this.ops) op(); }
}
