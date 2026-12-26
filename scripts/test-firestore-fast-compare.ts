/** B172: as comparações aceleradas do Firestore devolvem exatamente o que as do SDK devolvem. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isFirestoreCore } from "./lib/firestoreViewMemo";
import { speedUpFirestoreComparisons } from "./lib/firestoreFastCompare";

const dir = "node_modules/@firebase/firestore/dist";
const files = fs.readdirSync(dir).map(name => path.join(dir, name)).filter(isFirestoreCore);
assert.equal(files.length, 1);
const source = fs.readFileSync(files[0], "utf8");
const fast = speedUpFirestoreComparisons(source);
assert.notEqual(fast, source);
assert.throws(() => speedUpFirestoreComparisons(source.replace("const n = e.charAt(r), i = t.charAt(r);", "const n = e.charAt(r), i = t.at(r);")), /compareUtf8Strings mudou/);
assert.throws(() => speedUpFirestoreComparisons(source.replace('"timestampValue" in e ? 3', '"timestampValue" in e ? 4')), /typeOrder mudou/);
assert.throws(() => speedUpFirestoreComparisons(fast), /mudou/);

/** Só as funções envolvidas, tiradas de cada versão do arquivo. */
function pick(code: string) {
  const block = (from: string, to = "\n}\n") => { const at = code.indexOf(from); if (at < 0) return ""; return code.slice(at, code.indexOf(to, at) + to.length); };
  const times = /const Le = [^\n]+/.exec(code);
  assert.ok(times, "expressão das datas");
  const parts = ["function __PRIVATE_primitiveComparator(", "function __PRIVATE_compareUtf8Strings(", "function __PRIVATE_isSurrogate(", "function __PRIVATE_normalizeTimestamp(", "function nvuParseTimestamp(",
    "function __PRIVATE_normalizeNumber(", "function __PRIVATE_compareTimestamps(", "function __PRIVATE_typeOrder(", "function nvuTypeOrder("].map(from => block(from)).join("\n");
  const comparator = block("static comparator(e, t) {", "\n    }\n");
  return new Function(`${times[0].replace(/,$/, ";")}\nconst De = 55296, xe = 57343;\nconst nvuTimes = new Map;\nconst __PRIVATE_hardAssert = ok => { if (!ok) throw new Error("INTERNAL"); };
    const l = () => { throw new Error("INTERNAL"); };\nconst __PRIVATE_isServerTimestamp = e => e.mapValue.kind === "server", __PRIVATE_isMaxValue = e => e.mapValue.kind === "max", __PRIVATE_isVectorValue = e => e.mapValue.kind === "vector";
    const Integer = { fromString: v => ({ v: BigInt(v), compare(o) { return this.v < o.v ? -1 : this.v > o.v ? 1 : 0; } }) };
    ${parts}
    class BasePath { constructor(s) { this.s = s; } get length() { return this.s.length; } get(i) { return this.s[i]; }
      ${comparator} ${block("static compareSegments(e, t) {", "\n    }\n")} ${block("static isNumericId(e) {", "\n    }\n")} ${block("static extractNumericId(e) {", "\n    }\n")} }
    return { text: __PRIVATE_compareUtf8Strings, time: __PRIVATE_compareTimestamps, parse: __PRIVATE_normalizeTimestamp, order: __PRIVATE_typeOrder, path: (a, b) => BasePath.comparator(new BasePath(a), new BasePath(b)) };`)() as {
      text: (a: string, b: string) => number; time: (a: unknown, b: unknown) => number; parse: (a: unknown) => { seconds: number; nanos: number };
      order: (value: object) => number; path: (a: string[], b: string[]) => number };
}
const before = pick(source), after = pick(fast);
assert.match(fast, /nvuTimes\.get\(e\)/);

let seed = 172; const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const choose = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
const sign = Math.sign;

// 1. Textos: letras comuns, acentos, emojis (pares substitutos), metades de par soltas e prefixos.
const letters = ["a", "b", "A", "z", "0", "9", "-", "_", "é", "ç", "\uFFFD", "\u4E2D", "😀", "🚚", "\uD83D", "\uDE00", "\uD7FF", "\uE000", "", ""];
const word = () => Array.from({ length: Math.floor(random() * 9) }, () => choose(letters)).join("");
const words = Array.from({ length: 700 }, word);
let equal = 0;
for (let i = 0; i < 60_000; i++) {
  const a = choose(words), b = random() < 0.15 ? a.slice(0, Math.floor(random() * a.length)) + word() : random() < 0.1 ? a : choose(words);
  if (a === b) equal++;
  assert.equal(sign(after.text(a, b)), sign(before.text(a, b)), JSON.stringify([a, b]));
}
assert.ok(equal > 1000);

// 2. Caminhos: coleção igual, tamanhos diferentes e identificadores numéricos (__id123__).
const segment = () => random() < 0.25 ? `__id${Math.floor(random() * 40) - 20}__` : choose(["trips", "trabalhos", "users", choose(words) || "x"]);
const paths = Array.from({ length: 500 }, () => Array.from({ length: 1 + Math.floor(random() * 4) }, segment));
for (let i = 0; i < 60_000; i++) {
  const a = choose(paths), b = random() < 0.2 ? [...a.slice(0, -1), segment()] : choose(paths);
  assert.equal(sign(after.path(a, b)), sign(before.path(a, b)), JSON.stringify([a, b]));
}

// 3. Datas: precisões diferentes (nenhuma, 3, 6 e 9 casas), objetos {seconds, nanos}, antes de 1970; mais datas do que o limite guardado.
const iso = () => new Date(Math.floor(random() * 4e12) - 1e12).toISOString().replace(/\.\d+Z$/, choose(["Z", ".5Z", ".120Z", ".123456Z", ".123456789Z", ".000000001Z", ".000000000Z"]));
const times: unknown[] = Array.from({ length: 900 }, iso);
times.push({ seconds: 12, nanos: 5 }, { seconds: "12", nanos: 5 }, { seconds: 12, nanos: "7" });
for (let i = 0; i < 60_000; i++) {
  const a = choose(times), b = random() < 0.1 ? a : choose(times);
  assert.equal(sign(after.time(a, b)), sign(before.time(a, b)), JSON.stringify([a, b]));
}
for (let i = 0; i < 45_000; i++) { const t = iso(); const got = after.parse(t); assert.deepEqual({ ...got }, before.parse(t)); assert.equal(after.parse(t), got, "a mesma data não é interpretada de novo"); }
for (const bad of ["", "ontem", "2026-13"]) { let failed = 0; for (const version of [before, after]) for (let n = 0; n < 2; n++) try { version.parse(bad); } catch { failed++; } assert.equal(failed, 4, `data inválida continua recusada: ${bad}`); }

// 4. Tipos: cada tipo de valor do Firestore, inclusive texto vazio e zero.
const values: object[] = [{ nullValue: "NULL_VALUE" }, { booleanValue: false }, { integerValue: "0" }, { doubleValue: 0 }, { timestampValue: "2026-01-01T00:00:00Z" }, { timestampValue: { seconds: 0, nanos: 0 } }, { stringValue: "" }, { stringValue: "x" },
  { bytesValue: "" }, { referenceValue: "p/d" }, { geoPointValue: {} }, { arrayValue: {} }, { mapValue: {} }, { mapValue: { kind: "server" } }, { mapValue: { kind: "max" } }, { mapValue: { kind: "vector" } }];
for (const value of values) assert.equal(after.order(value), before.order(value), JSON.stringify(value));

console.log("firestore-fast-compare: PASS");

// A fila interna: mesma ordem, mesmos resultados e mesmos erros; e a tela passa entre blocos de 8 ms.
type Queue = { enqueue: <T>(op: () => Promise<T>) => Promise<T>; Wc: unknown };
function queueOf(code: string): new () => Queue {
  const at = code.indexOf("class __PRIVATE_AsyncQueueImpl {"), end = code.indexOf("\n}\n", at) + 3;
  const turn = code.indexOf("\nlet nvuBurst = 0;");
  return new Function(`const gr = "", getDocument = () => null, __PRIVATE_logDebug = () => {}, __PRIVATE_logError = m => m, __PRIVATE_getMessageOrStack = e => String(e);
    const l = () => { throw new Error("fila parada"); };
    class __PRIVATE_ExponentialBackoff {} class __PRIVATE_Deferred { constructor() { this.promise = new Promise((a, b) => { this.resolve = a; this.reject = b; }); } }
    ${turn < 0 ? "" : code.slice(turn)}\n${code.slice(at, end)}\nreturn __PRIVATE_AsyncQueueImpl;`)() as new () => Queue;
}
const busy = (ms: number) => { const until = performance.now() + ms; while (performance.now() < until); };
async function run(code: string) {
  const queue = new (queueOf(code))(), log: string[] = [], waits: Promise<unknown>[] = [];
  let turns = 0, running = true, inside = 0;
  const other = () => { if (running) { turns += 1; setTimeout(other, 0); } };
  setTimeout(other, 0);
  for (let i = 0; i < 60; i++) waits.push(queue.enqueue(async () => {
    assert.equal(inside++, 0); log.push(`início ${i}`);
    if (i % 9 === 0) await new Promise(done => setTimeout(done, 1));
    busy(3); if (i === 7) waits.push(queue.enqueue(async () => { log.push("de dentro"); return "d"; }).then(value => log.push(`= ${value}`)));
    log.push(`fim ${i}`); inside--;
    return i;
  }).then(value => log.push(`= ${value}`), error => log.push(`x ${(error as Error).message}`)));
  await Promise.all(waits); await Promise.all(waits); running = false;
  // Uma operação que falha para a fila (já era assim): a seguinte recebe o mesmo erro sem rodar.
  await assert.rejects(queue.enqueue(async () => { throw new Error("falhou"); }), /falhou/);
  assert.throws(() => queue.enqueue(async () => { log.push("não devia rodar"); }), /fila parada/);
  return { log: log.filter(line => !/^[=x]/.test(line)), answers: log.filter(line => /^[=x]/.test(line)), turns };
}
const old = await run(source), opening = await run(fast);
assert.deepEqual([opening.log, opening.answers], [old.log, old.answers]);
(globalThis as { __nvuFirstScreen?: boolean }).__nvuFirstScreen = true;
const sliced = await run(fast);
assert.deepEqual(sliced.log, old.log);
assert.deepEqual(sliced.answers, old.answers);
assert.ok(sliced.turns > old.turns, `vezes para a tela: ${old.turns} → ${sliced.turns}`);
console.log(`firestore-queue: PASS (vezes para a tela em 60 operações: ${old.turns} → ${sliced.turns})`);
