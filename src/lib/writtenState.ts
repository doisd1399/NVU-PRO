import { useCallback, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

/**
 * Durante uma transição o que está desenhado pode estar atrás do que já foi escrito (uma resposta das escutas que ainda
 * vai entrar). Decidir "não precisa limpar" pelo desenhado deixaria passar dados do perfil ou da empresa anterior.
 * Os dois estados abaixo registram as ESCRITAS, na hora em que acontecem.
 */

/**
 * Com uma transição na fila, o React reexecuta as escritas seguintes a cada desenho. `lista => lista.filter(…)` criaria um
 * objeto novo por desenho, e os efeitos que dependem dela desenhariam de novo, sem fim (React #185). A mesma escrita sobre
 * a mesma entrada devolve sempre o mesmo resultado.
 */
function stableWrite<T>(next: SetStateAction<T>): SetStateAction<T> {
  if (typeof next !== "function") return next;
  const run = next as (current: T) => T;
  let last: { input: T; output: T } | null = null;
  return (current: T) => {
    if (!last || last.input !== current) last = { input: current, output: run(current) };
    return last.output;
  };
}

/** Estado que soma cada escrita em `writes` (um contador comum a várias listas). */
export function useCountedState<T>(initial: T, writes: MutableRefObject<number>): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(initial);
  const set = useCallback((next: SetStateAction<T>) => { writes.current += 1; setValue(stableWrite(next)); }, [writes]);
  return [value, set];
}

/** Lista que sabe a última escrita: `written.current` é o último valor, ou `undefined` se ele veio de uma função. */
export function useWrittenList<T>(): [T[], Dispatch<SetStateAction<T[]>>, MutableRefObject<T[] | undefined>] {
  const [value, setValue] = useState<T[]>([]);
  const written = useRef<T[] | undefined>(value);
  const set = useCallback((next: SetStateAction<T[]>) => { written.current = typeof next === "function" ? undefined : next; setValue(stableWrite(next)); }, []);
  return [value, set, written];
}

/** Escrever `next` mudaria a lista? Listas vazias são iguais entre si. */
export const listWouldChange = <T,>(written: T[] | undefined, next: T[]) =>
  written === undefined || (written !== next && (written.length > 0 || next.length > 0));
