/**
 * B172: comparações do Firestore sem trabalho repetido, com o mesmo resultado.
 *
 * Ao abrir o app e navegar logo em seguida, o Firestore ocupava ~6 s da thread principal (laboratório, CPU 4×, 2.400
 * viagens), mais do que qualquer tela: para cada escuta ele confere cada viagem guardada, e cada conferência comparava
 * textos letra por letra (mesmo textos iguais, como o nome da coleção em toda chave) e interpretava de novo a mesma data
 * em texto. Nada disso depende do aparelho nem da tela; é o mesmo cálculo refeito.
 *
 * - Textos e partes de caminho iguais respondem na hora; diferentes comparam por número de letra, na mesma ordem.
 * - Cada data em texto é interpretada uma vez (até 20 mil guardadas; ao encher, começa de novo).
 * - O tipo do valor é reconhecido primeiro nos dois casos comuns (texto e data). Um valor tem sempre um único tipo.
 * - A fila interna roda uma operação por vez, na ordem em que chegaram, mas todas emendadas na mesma tarefa: um pacote da
 *   rede com o histórico prendia a tela por 250–350 ms. Agora, a cada 8 ms ela devolve a vez; ordem e erros são os mesmos.
 *
 * Cada trecho original é conferido por inteiro: se uma atualização do SDK mudar o código, o build falha em vez de aplicar
 * errado. scripts/test-firestore-fast-compare.ts compara as funções originais com as novas.
 */
const plain = (code: string) => code.replace(/^\s*\/\/[^\n]*\n/gm, "").replace(/\s+/g, " ");

type Patch = { name: string; from: string; to: string; expected: string; body: string };
const PATCHES: Patch[] = [
  {
    name: "compareUtf8Strings",
    from: "function __PRIVATE_compareUtf8Strings(e, t) {", to: "\n}\n",
    expected: "function __PRIVATE_compareUtf8Strings(e, t) { const n = Math.min(e.length, t.length); for (let r = 0; r < n; r++) { const n = e.charAt(r), i = t.charAt(r); if (n !== i) return __PRIVATE_isSurrogate(n) === __PRIVATE_isSurrogate(i) ? __PRIVATE_primitiveComparator(n, i) : __PRIVATE_isSurrogate(n) ? 1 : -1; } return __PRIVATE_primitiveComparator(e.length, t.length); }",
    body: `function __PRIVATE_compareUtf8Strings(e, t) {
    if (e === t) return 0;
    const n = Math.min(e.length, t.length);
    for (let r = 0; r < n; r++) {
        const n = e.charCodeAt(r), i = t.charCodeAt(r);
        if (n !== i) {
            const e = n >= 55296 && n <= 57343;
            return e === (i >= 55296 && i <= 57343) ? n < i ? -1 : 1 : e ? 1 : -1;
        }
    }
    return __PRIVATE_primitiveComparator(e.length, t.length);
}
`,
  },
  {
    name: "BasePath.comparator",
    from: "static comparator(e, t) {\n        const n = Math.min(e.length, t.length);\n        for (let r = 0; r < n; r++) {\n            const n = BasePath.compareSegments", to: "\n    }\n",
    expected: "static comparator(e, t) { const n = Math.min(e.length, t.length); for (let r = 0; r < n; r++) { const n = BasePath.compareSegments(e.get(r), t.get(r)); if (0 !== n) return n; } return __PRIVATE_primitiveComparator(e.length, t.length); }",
    body: `static comparator(e, t) {
        if (e === t) return 0;
        const n = Math.min(e.length, t.length);
        for (let r = 0; r < n; r++) {
            const n = e.get(r), i = t.get(r);
            if (n === i) continue;
            const s = BasePath.compareSegments(n, i);
            if (0 !== s) return s;
        }
        return __PRIVATE_primitiveComparator(e.length, t.length);
    }
`,
  },
  {
    name: "normalizeTimestamp",
    from: "function __PRIVATE_normalizeTimestamp(e) {", to: "\n}\n",
    expected: "function __PRIVATE_normalizeTimestamp(e) { if (__PRIVATE_hardAssert(!!e, 39018), \"string\" == typeof e) { let t = 0; const n = Le.exec(e); if (__PRIVATE_hardAssert(!!n, 46558, { timestamp: e }), n[1]) { let e = n[1]; e = (e + \"000000000\").substr(0, 9), t = Number(e); } const r = new Date(e); return { seconds: Math.floor(r.getTime() / 1e3), nanos: t }; } return { seconds: __PRIVATE_normalizeNumber(e.seconds), nanos: __PRIVATE_normalizeNumber(e.nanos) }; }",
    body: `function __PRIVATE_normalizeTimestamp(e) {
    if ("string" != typeof e) return nvuParseTimestamp(e);
    let t = nvuTimes.get(e);
    return void 0 === t && (nvuTimes.size >= 2e4 && nvuTimes.clear(), t = Object.freeze(nvuParseTimestamp(e)), nvuTimes.set(e, t)),
    t;
}

const nvuTimes = new Map;

`,
  },
  {
    name: "typeOrder",
    from: "function __PRIVATE_typeOrder(e) {", to: "\n}\n",
    expected: "",
    body: `function __PRIVATE_typeOrder(e) {
    return void 0 !== e.stringValue ? 5 : void 0 !== e.timestampValue ? 3 : nvuTypeOrder(e);
}

`,
  },
  {
    name: "AsyncQueue",
    from: "    Zc(e) {\n        const t = this.Jc.then((", to: "\n    }\n",
    expected: "Zc(e) { const t = this.Jc.then((() => (this.Gc = true, e().catch((e => { this.Wc = e, this.Gc = false; throw __PRIVATE_logError(\"INTERNAL UNHANDLED ERROR: \", __PRIVATE_getMessageOrStack(e)), e; })).then((e => (this.Gc = false, e)))))); return this.Jc = t, t; }",
    body: `    Zc(e) {
        const n = () => (this.Gc = true, e().catch((e => {
            this.Wc = e, this.Gc = false;
            throw __PRIVATE_logError("INTERNAL UNHANDLED ERROR: ", __PRIVATE_getMessageOrStack(e)),
            e;
        })).then((e => (this.Gc = false, e))));
        const t = this.Jc.then((() => {
            const e = nvuQueueTurn();
            return e ? e.then(n) : n();
        }));
        return this.Jc = t, t;
    }
`,
  },
];
/** Vez da fila, depois da primeira tela (src/lib/bootScheduler.ts): as operações seguem juntas por até 8 ms; passou disso, a tela e o toque passam antes da próxima. */
const QUEUE_TURN = `
let nvuBurst = 0;
const nvuWaiting = [], nvuChannel = "undefined" == typeof MessageChannel ? null : new MessageChannel;
const nvuNextTask = e => {
    nvuWaiting.push(e), nvuChannel ? nvuChannel.port2.postMessage(0) : setTimeout(nvuRunTask, 0);
};
const nvuRunTask = () => {
    const e = nvuWaiting.shift();
    e && e();
};
nvuChannel && (nvuChannel.port1.onmessage = nvuRunTask, nvuChannel.port1.unref && nvuChannel.port1.unref());
function nvuQueueTurn() {
    if (!globalThis.__nvuFirstScreen) return null;
    const e = performance.now();
    if (!nvuBurst) return nvuBurst = e, nvuNextTask((() => nvuBurst = 0)), null;
    return e - nvuBurst < 8 ? null : new Promise((e => nvuNextTask(e)));
}
`;
/** O começo de typeOrder: a ordem dos tipos que os atalhos devolvem (texto 5, data 3). */
const TYPE_ORDER = "function __PRIVATE_typeOrder(e) { return \"nullValue\" in e ? 0 /* TypeOrder.NullValue */ : \"booleanValue\" in e ? 1 /* TypeOrder.BooleanValue */ : \"integerValue\" in e || \"doubleValue\" in e ? 2 /* TypeOrder.NumberValue */ : \"timestampValue\" in e ? 3 /* TypeOrder.TimestampValue */ : \"stringValue\" in e ? 5 /* TypeOrder.StringValue */ : ";
/** As versões originais que continuam em uso, com outro nome. */
const KEPT: Record<string, string> = { normalizeTimestamp: "nvuParseTimestamp", typeOrder: "nvuTypeOrder" };

export function speedUpFirestoreComparisons(code: string): string {
  let out = code;
  for (const patch of PATCHES) {
    const start = out.indexOf(patch.from);
    const end = start < 0 ? -1 : out.indexOf(patch.to, start);
    const original = end < 0 ? "" : out.slice(start, end + patch.to.length);
    const text = plain(original).trim();
    const known = patch.name === "typeOrder" ? text.startsWith(TYPE_ORDER) : text === patch.expected;
    if (!original || out.indexOf(patch.from, start + 1) >= 0 || !known) {
      throw new Error(`Firestore: o trecho ${patch.name} mudou. Reveja scripts/lib/firestoreFastCompare.ts.`);
    }
    const kept = KEPT[patch.name];
    out = out.slice(0, start) + patch.body + (kept ? original.replace(`__PRIVATE_${patch.name}`, kept) : "") + out.slice(end + patch.to.length);
  }
  return out + QUEUE_TURN;
}
