/**
 * B171: na troca de perfil/empresa as listas só são escritas quando mudam. A decisão usa a última ESCRITA, não o que está
 * desenhado: uma resposta do perfil anterior que chega no meio da montagem não pode sobreviver à troca.
 */
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
const dom = new JSDOM("<div id='root'></div>");
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
const React = await import("react");
const { createRoot } = await import("react-dom/client");
const { listWouldChange, useCountedState, useWrittenList } = await import("../src/lib/writtenState");
const settle = () => new Promise(resolve => setTimeout(resolve, 60));

const rows = ["a"];
assert.equal(listWouldChange([], []), false);
assert.equal(listWouldChange(rows, rows), false);
assert.equal(listWouldChange(rows, []), true);
assert.equal(listWouldChange([], rows), true);
assert.equal(listWouldChange(undefined, []), true, "escrita por função: não se sabe, escreve");

let list: any, renders = 0, setScope: any, counted: any;
const writes = { current: 0 };
function Probe() {
  renders += 1;
  const [scope, changeScope] = React.useState("A");
  setScope = changeScope;
  list = useWrittenList<string>();
  counted = useCountedState<string[]>([], writes);
  const [, setList, written] = list;
  React.useLayoutEffect(() => { if (listWouldChange(written.current, [])) setList([]); }, [scope]);
  return null;
}
createRoot(document.getElementById("root")!).render(React.createElement(Probe));
await settle();
const first = renders;

// Listas vazias dos dois lados: a troca desenha uma vez só.
list[1]([]); await settle();
const before = renders;
React.startTransition(() => setScope("B")); await settle();
assert.equal(renders - before, 1, "sem segundo desenho quando nada muda");

// A resposta da escuta anterior entra na fila depois da troca e antes de a tela nova montar: some do mesmo jeito.
for (const late of [(set: any) => set(["da empresa anterior"]), (set: any) => set((rows: string[]) => [...rows, "da empresa anterior"])]) {
  for (const wrap of [React.startTransition, (run: () => void) => run()]) {
    React.startTransition(() => setScope((scope: string) => `${scope}'`));
    wrap(() => late(list[1]));
    await settle();
    assert.deepEqual(list[0], [], "nada do escopo anterior fica na lista");
  }
}

// O contador vê toda escrita, na hora.
const count = writes.current;
counted[1](["x"]); counted[1]((value: string[]) => value);
assert.equal(writes.current, count + 2);
await settle();
assert.deepEqual(counted[0], ["x"]);
assert.ok(first >= 1);

// Com a troca ainda na fila, o React reexecuta as escritas seguintes a cada desenho. A lista tem de ser o mesmo objeto em
// todos eles: um objeto novo por desenho dispara os efeitos que dependem dela, e eles desenham de novo (React #185).
{
  const { flushSync } = await import("react-dom");
  let rows: any, setRows: any, setTick: any, bumps = 0;
  const seen = new Set<unknown>();
  function Loop() {
    const [tick, changeTick] = React.useState(0); setTick = changeTick; void tick;
    [rows, setRows] = useCountedState<string[]>(["a", "b", "c"], writes);
    seen.add(rows);
    React.useEffect(() => { if (bumps < 200) { bumps += 1; flushSyncLater(() => changeTick((value: number) => value + 1)); } }, [rows]);
    return null;
  }
  const flushSyncLater = (run: () => void) => queueMicrotask(() => flushSync(run));
  const host = document.createElement("div");
  createRoot(host).render(React.createElement(Loop));
  await settle();
  seen.clear(); bumps = 0;
  React.startTransition(() => setRows((value: string[]) => value.filter(row => row !== "c")));
  flushSync(() => setRows((value: string[]) => value.map(row => row)));
  const afterWrite = rows;
  for (let i = 0; i < 5; i++) { flushSync(() => setTick((value: number) => value + 1)); assert.equal(rows, afterWrite, "a lista não muda de objeto sem escrita nova"); }
  await settle();
  assert.deepEqual(rows, ["a", "b"], "no fim valem as duas escritas, na ordem");
  assert.ok(seen.size <= 3 && bumps <= 3, `sem laço de desenhos (${seen.size} listas, ${bumps} efeitos)`);
}
console.log("written-state: PASS");
process.exit(0);
