import type { Plugin } from "vite";
import { speedUpFirestoreComparisons } from "./firestoreFastCompare";

/**
 * B171: a cada resposta do servidor o Firestore repassa TODOS os documentos de TODAS as escutas abertas, para achar os que
 * ficaram sem confirmação ("limbo"), mesmo nas escutas em que nada mudou (o próprio SDK marca: "TODO: Do this incrementally
 * so that it's not quadratic"). Na troca de perfil chegam ~15 respostas juntas: ~900 documentos repassados 15 vezes.
 *
 * O resultado depende só de dois conjuntos imutáveis da escuta: os documentos (`Yu`) e os confirmados pelo servidor (`zu`).
 * Os mesmos dois objetos dão o mesmo resultado, então nada mudou e a lista de mudanças é vazia, que é o que o cálculo
 * completo devolveria. Nenhuma leitura, regra ou dado muda.
 *
 * O trecho é conferido por inteiro: se uma atualização do SDK mudar o código, o build falha em vez de aplicar errado.
 */
const COMPUTE = /( +)oc\(\) \{\n(?:\s*\/\/[^\n]*\n)*\s*if \(!this\.current\) return \[\];\n/g;
/** O cálculo inteiro e as entradas dele, sem comentários e com os espaços unificados. */
const EXPECTED = [
  "oc() { if (!this.current) return []; const e = this.Hu; this.Hu = __PRIVATE_documentKeySet(), this.Yu.forEach((e => { this.uc(e.key) && (this.Hu = this.Hu.add(e.key)); })); const t = [];",
  "uc(e) { return !this.zu.has(e) && ( !!this.Yu.has(e) && !this.Yu.get(e).hasLocalMutations); }",
];
const plain = (code: string) => code.replace(/^\s*\/\/[^\n]*\n/gm, "").replace(/\s+/g, " ");

export function memoizeFirestoreViews(code: string): string {
  const found = code.match(COMPUTE)?.length ?? 0;
  const text = plain(code);
  if (found !== 1 || EXPECTED.some((part) => text.split(part).length !== 2)) {
    throw new Error(`Firestore: o trecho esperado mudou (${found} ocorrências). Reveja scripts/lib/firestoreViewMemo.ts.`);
  }
  return code.replace(COMPUTE, (head, indent: string) =>
    `${head}${indent}    if (this.nvuDocs === this.Yu && this.nvuSynced === this.zu) return [];\n${indent}    this.nvuDocs = this.Yu, this.nvuSynced = this.zu;\n`);
}

export const isFirestoreCore = (id: string) => /@firebase\/firestore\/dist\/common-[\w-]+\.esm\.js$/.test(id.split("?")[0].replace(/\\/g, "/"));

export function firestoreViewMemoPlugin(): Plugin {
  let applied = 0;
  return {
    name: "nvu-firestore-view-memo",
    apply: "build",
    enforce: "pre",
    buildStart() { applied = 0; },
    transform(code, id) {
      if (!isFirestoreCore(id)) return null;
      applied += 1;
      return { code: speedUpFirestoreComparisons(memoizeFirestoreViews(code)), map: null };
    },
    generateBundle() {
      const usesFirestore = [...this.getModuleIds()].some((id) => id.replace(/\\/g, "/").includes("@firebase/firestore/dist/index"));
      if (usesFirestore && applied !== 1) this.error(`Firestore: ${applied} arquivos centrais encontrados (esperado: 1). Reveja scripts/lib/firestoreViewMemo.ts.`);
    },
  };
}
