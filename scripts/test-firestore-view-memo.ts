import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { memoizeFirestoreViews, isFirestoreCore } from "./lib/firestoreViewMemo";

// 1. O SDK instalado tem exatamente um arquivo central e o trecho esperado, uma vez.
const dist = path.resolve("node_modules/@firebase/firestore/dist");
const cores = fs.readdirSync(dist).filter((file) => isFirestoreCore(`${dist}/${file}`));
assert.equal(cores.length, 1, `arquivos centrais: ${cores.join(", ")}`);
const original = fs.readFileSync(path.join(dist, cores[0]), "utf8");
const patched = memoizeFirestoreViews(original);
assert.equal(patched.length - original.length, patched.match(/ *if \(this\.nvuDocs[^\n]*\n[^\n]*nvuSynced = this\.zu;\n/)![0].length, "só as duas linhas novas");
assert.throws(() => memoizeFirestoreViews(original.replace("this.uc(e.key) &&", "this.ud(e.key) &&")), /trecho esperado mudou/);
assert.throws(() => memoizeFirestoreViews(patched.replace("oc() {", "od() {")), /trecho esperado mudou/);

// 2. O método de verdade do SDK (recortado do arquivo), com e sem a memória, na mesma sequência aleatória de mudanças.
const method = (code: string, name: string) => {
  const start = code.indexOf(`    ${name}(`, code.indexOf("class __PRIVATE_View {"));
  const end = code.indexOf("\n    }\n", start);
  return code.slice(start, end + 7);
};
type Doc = { key: string; hasLocalMutations: boolean };
class Keys { constructor(readonly set = new Set<string>()) {} has(k: string) { return this.set.has(k); }
  add(k: string) { return new Keys(new Set([...this.set, k])); } delete(k: string) { const next = new Set(this.set); next.delete(k); return new Keys(next); }
  forEach(run: (k: string) => void) { [...this.set].sort().forEach(run); } }
class Docs { constructor(readonly map = new Map<string, Doc>()) {} has(k: string) { return this.map.has(k); } get(k: string) { return this.map.get(k); }
  put(doc: Doc) { return new Docs(new Map([...this.map, [doc.key, doc]])); } drop(k: string) { const next = new Map(this.map); next.delete(k); return new Docs(next); }
  forEach(run: (doc: Doc) => void) { [...this.map.values()].forEach(run); } }
let walks = 0;
const viewClass = (code: string) => new Function("__PRIVATE_documentKeySet", "__PRIVATE_AddedLimboDocument", "__PRIVATE_RemovedLimboDocument",
  `return class { constructor() { this.Yu = null; this.zu = null; this.Hu = __PRIVATE_documentKeySet(); this.current = false; }\n${method(code, "uc")}\n${method(code, "oc")} }`)(
  () => new Keys(), class { kind = "added"; constructor(readonly key: string) {} }, class { kind = "removed"; constructor(readonly key: string) {} });
const Plain = viewClass(original), Memo = viewClass(patched);
let seed = 7; const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
let repeated = 0, changes = 0;
for (let round = 0; round < 300; round++) {
  const plain = new Plain(), memo = new Memo();
  let docs = new Docs(), synced = new Keys(), current = false;
  for (let step = 0; step < 40; step++) {
    const key = `v${Math.floor(random() * 6)}`, dice = random();
    if (dice < 0.2) docs = docs.put({ key, hasLocalMutations: random() < 0.3 });
    else if (dice < 0.3) docs = docs.drop(key);
    else if (dice < 0.45) synced = synced.add(key);
    else if (dice < 0.55) synced = synced.delete(key);
    else if (dice < 0.65) current = !current;
    else repeated++;
    for (const view of [plain, memo]) { view.Yu = docs; view.zu = synced; view.current = current; }
    const list = (view: any) => view.oc().map((change: any) => `${change.kind}:${change.key}`);
    const expected = list(plain);
    assert.deepEqual(list(memo), expected, `rodada ${round}, passo ${step}`);
    assert.deepEqual([...memo.Hu.set].sort(), [...plain.Hu.set].sort());
    changes += expected.length;
  }
}
assert.ok(changes > 1000 && repeated > 1000);

// 3. Sem mudança, nenhum documento é repassado de novo.
const view = new Memo(); const many = new Docs(new Map(Array.from({ length: 900 }, (_, i) => [`d${i}`, { key: `d${i}`, hasLocalMutations: false }])));
view.Yu = { ...many, forEach: (run: (doc: Doc) => void) => { walks++; many.forEach(run); }, has: many.has.bind(many), get: many.get.bind(many) };
view.zu = new Keys(new Set(many.map.keys())); view.current = true;
for (let answer = 0; answer < 15; answer++) view.oc();
assert.equal(walks, 1, `15 respostas repassaram os documentos ${walks} vezes`);
console.log(`mudanças comparadas: ${changes}, respostas sem mudança: ${repeated}`);
console.log("firestore-view-memo: PASS");
