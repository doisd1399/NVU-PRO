import { WORKSPACE_FRAME_CLASSES } from "./workspaceFrame";

/**
 * Regras de CSS que dependem da moldura do layout passam a valer pela moldura da própria página (1.0.699+).
 *
 * Uma regra como `.nvu-landscape-dashboard .nvu-driver-status-row label` vale para tudo dentro do shell enquanto a rota é
 * o Painel deitado. No arraste lateral a página vizinha está no mesmo shell, então ela era desenhada com a moldura da
 * página atual (o Painel aparecia com o layout das outras abas e mudava ao concluir).
 *
 * Cada seletor que tem uma classe de moldura fora de parênteses vira dois, com a mesma especificidade:
 *  1. o original, que não vale dentro de uma página cuja moldura (`data-nvu-frame`) não tem essas classes;
 *  2. a mesma regra com a classe de moldura procurada na página (`[data-nvu-frame~="…"]`), não no shell.
 * Em repouso a página ativa tem a mesma moldura do shell, então as duas formas valem juntas e nada muda; no arraste cada
 * página fica com a própria moldura. Elementos fora das páginas (cabeçalho, shell, dock) só casam com a forma 1, igual a
 * antes. Seletores em que a classe aparece dentro de `:has()`, `:not()` etc. ficam como estão.
 */

const FRAME = new Set<string>(WORKSPACE_FRAME_CLASSES);
const FRAME_PATTERN = `\\.(${WORKSPACE_FRAME_CLASSES.join("|")})(?![\\w-])`;
const FRAME_ALL = new RegExp(FRAME_PATTERN, "g");
const FRAME_ANY = new RegExp(FRAME_PATTERN);
const FUNCTIONAL = /^:(has|not|is|where|matches)\(/i;
const PSEUDO_ELEMENT = /^(::|:(before|after|first-line|first-letter)$)/i;

type Part = { compound: string } | { combinator: string };

/** Divide um seletor complexo em compostos e combinadores, fora de parênteses, colchetes e textos entre aspas. */
function splitComplex(selector: string): Part[] {
  const parts: Part[] = [];
  let depth = 0, current = "", quote = "";
  const push = () => { if (current) parts.push({ compound: current }); current = ""; };
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index];
    if (char === "\\") { current += char + (selector[index + 1] ?? ""); index += 1; continue; }
    if (quote) { current += char; if (char === quote) quote = ""; continue; }
    if (char === '"' || char === "'") { quote = char; current += char; continue; }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (depth === 0 && /[\s>+~]/.test(char)) {
      let combinator = /\s/.test(char) ? " " : char;
      while (index + 1 < selector.length && /[\s>+~]/.test(selector[index + 1])) {
        index += 1;
        if (!/\s/.test(selector[index])) combinator = selector[index];
      }
      push();
      if (parts.length) parts.push({ combinator });
      continue;
    }
    current += char;
  }
  push();
  return parts;
}

/** Seletores simples de um composto: tipo, .classe, #id, [atributo], :pseudo(…), ::pseudo-elemento. */
function splitCompound(compound: string): string[] {
  const simples: string[] = [];
  let depth = 0, current = "", quote = "";
  for (let index = 0; index < compound.length; index += 1) {
    const char = compound[index];
    if (char === "\\") { current += char + (compound[index + 1] ?? ""); index += 1; continue; }
    if (quote) { current += char; if (char === quote) quote = ""; continue; }
    if (char === '"' || char === "'") { quote = char; current += char; continue; }
    const starts = depth === 0 && current && (char === "." || char === "#" || char === "[" || (char === ":" && current !== ":"));
    if (starts) { simples.push(current); current = ""; }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    current += char;
  }
  if (current) simples.push(current);
  return simples;
}

/** Argumentos de um `:is(…)` separados por vírgula no primeiro nível. */
function splitArguments(inner: string): string[] {
  const args: string[] = [];
  let depth = 0, current = "", quote = "";
  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index];
    if (char === "\\") { current += char + (inner[index + 1] ?? ""); index += 1; continue; }
    if (quote) { current += char; if (char === quote) quote = ""; continue; }
    if (char === '"' || char === "'") { quote = char; current += char; continue; }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) { args.push(current.trim()); current = ""; continue; }
    current += char;
  }
  if (current.trim()) args.push(current.trim());
  return args;
}

const frameOf = (simple: string) => (simple.startsWith(".") && FRAME.has(simple.slice(1)) ? simple.slice(1) : null);
const attrs = (tokens: string[]) => tokens.map(token => `[data-nvu-frame~="${token}"]`).join("");

/** Composto com classes de moldura → parte do shell + parte da página (moldura e pseudo-classes funcionais). */
function pageCompound(simples: string[], previous: string | null): string | null {
  const tokens = simples.map(frameOf).filter((token): token is string => Boolean(token));
  const rest = simples.filter(simple => !frameOf(simple));
  if (rest.some(simple => PSEUDO_ELEMENT.test(simple))) return null;
  const shell = rest.filter(simple => !FUNCTIONAL.test(simple)).join("");
  const page = attrs(tokens) + rest.filter(simple => FUNCTIONAL.test(simple)).join("");
  if (shell) return `${shell} ${page}`;
  // `body > .shell .x`: a página não é filha direta; algum filho do body a contém.
  return previous && previous !== " " ? `* ${page}` : page;
}

/** Acrescenta uma condição ao composto do sujeito, antes de um pseudo-elemento. */
function appendToSubject(compound: string, condition: string): string {
  const simples = splitCompound(compound);
  const at = simples.findIndex(simple => PSEUDO_ELEMENT.test(simple));
  if (at < 0) return compound + condition;
  return simples.slice(0, at).join("") + condition + simples.slice(at).join("");
}

const join = (parts: Part[]) => parts.map(part => ("compound" in part ? part.compound : part.combinator === " " ? " " : ` ${part.combinator} `)).join("");

/** Os seletores equivalentes (ver o comentário do módulo); o próprio seletor quando não há o que reescrever. */
export function scopeFrameSelector(selector: string): string[] {
  const trimmed = selector.trim();
  const found = trimmed.match(FRAME_ALL)?.length ?? 0;
  if (!found || trimmed.includes("data-nvu-frame")) return [selector];
  const parts = splitComplex(trimmed);
  const compounds = parts.flatMap((part, index) => ("compound" in part ? [index] : []));
  const subjectIndex = compounds[compounds.length - 1];
  let handled = 0;
  const direct: string[] = [];
  let alternatives: string[][] | null = null;
  const replaced = new Map<number, string | null>();
  for (const index of compounds) {
    const part = parts[index] as { compound: string };
    const simples = splitCompound(part.compound);
    const tokens = simples.map(frameOf).filter((token): token is string => Boolean(token));
    const previous = index > 0 ? (parts[index - 1] as { combinator: string }).combinator : null;
    const next = index + 1 < parts.length ? (parts[index + 1] as { combinator: string }).combinator : null;
    if (tokens.length) {
      if (index === subjectIndex) return [selector];
      handled += tokens.length;
      direct.push(...tokens);
      replaced.set(index, next === " " ? pageCompound(simples, previous) : null);
      continue;
    }
    // `:is(.a:has(…), .b:has(…)) .x`: cada alternativa é um composto com uma classe de moldura.
    if (simples.length === 1 && /^:is\(/i.test(simples[0]) && FRAME_ANY.test(simples[0])) {
      if (index === subjectIndex || alternatives) return [selector];
      const args = splitArguments(simples[0].slice(4, -1));
      const altTokens: string[][] = [];
      const altPage: string[] = [];
      for (const arg of args) {
        const argParts = splitComplex(arg);
        if (argParts.length !== 1) return [selector];
        const argSimples = splitCompound((argParts[0] as { compound: string }).compound);
        const argTokens = argSimples.map(frameOf).filter((token): token is string => Boolean(token));
        if (!argTokens.length) return [selector];
        handled += argTokens.length;
        altTokens.push(argTokens);
        const page = pageCompound(argSimples, null);
        if (!page) return [selector];
        altPage.push(page);
      }
      alternatives = altTokens;
      replaced.set(index, next === " " ? `:is(${altPage.join(", ")})` : null);
      continue;
    }
  }
  // Alguma classe de moldura ficou dentro de :has()/:not()/… ou misturada: o seletor fica como está.
  if (handled !== found || (direct.length && alternatives)) return [selector];
  const missing = alternatives ? alternatives.map(tokens => `:not(${attrs(tokens)})`).join("") : `:not(${attrs([...new Set(direct)])})`;
  const exclusion = `:not(:where([data-nvu-frame]${missing} *))`;
  const shellScoped = [...parts];
  shellScoped[subjectIndex] = { compound: appendToSubject((parts[subjectIndex] as { compound: string }).compound, exclusion) };
  const out = [join(shellScoped)];
  if ([...replaced.values()].every(value => value !== null)) {
    const pageScoped = parts.map((part, index) => (replaced.has(index) ? { compound: replaced.get(index)! } : part));
    out.push(join(pageScoped));
  }
  return out;
}

/** Plugin do PostCSS (vite.config): reescreve as regras do app; animações (@keyframes) ficam como estão. */
export function workspaceFrameScope() {
  return {
    postcssPlugin: "nvu-workspace-frame-scope",
    Once(root: { walkRules: (callback: (rule: { selector: string; selectors: string[]; parent?: { type?: string; name?: string } }) => void) => void }) {
      root.walkRules(rule => {
        if (rule.parent?.type === "atrule" && /keyframes$/i.test(rule.parent.name ?? "")) return;
        if (!FRAME_ANY.test(rule.selector)) return;
        const selectors = rule.selectors.flatMap(scopeFrameSelector);
        if (selectors.join(",") !== rule.selectors.join(",")) rule.selectors = selectors;
      });
    },
  };
}
