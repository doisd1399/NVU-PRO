import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

const PREFIX = "nvu.ui-state.v1:";
const LOAD_ID = Math.random().toString(36).slice(2, 10);
const read = <T,>(key: string): T | undefined => { try { const raw = sessionStorage.getItem(key); return raw === null ? undefined : JSON.parse(raw) as T; } catch { return undefined; } };
const write = (key: string, value: unknown) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento: o estado só não é restaurado */ } };

/**
 * Estado de tela que sobrevive a "ir para outra página e voltar": fica guardado na entrada de histórico atual (location.key é
 * o mesmo ao voltar com o gesto/botão do Android). Cada entrada tem o seu; abrir a página de novo começa do padrão.
 */
export function useRestorableState<T>(name: string, initial: T): [T, (value: T | ((previous: T) => T)) => void] {
  const { key } = useLocation();
  // "default" é a chave da entrada que o roteador não criou (abertura direta/recarga): seria compartilhada entre aberturas
  // diferentes. Escopo por carga da página: voltar dentro da sessão restaura; recarregar o app começa do padrão.
  const scope = key === "default" ? `default-${LOAD_ID}` : key;
  const storageKey = `${PREFIX}${scope}:${name}`;
  const [value, setValue] = useState<T>(() => { const saved = read<T>(storageKey); return saved === undefined ? initial : saved; });
  const keyRef = useRef(storageKey);
  keyRef.current = storageKey;
  useEffect(() => { write(storageKey, value); }, [storageKey, value]);
  const update = useCallback((next: T | ((previous: T) => T)) => setValue(next), []);
  return [value, update];
}
