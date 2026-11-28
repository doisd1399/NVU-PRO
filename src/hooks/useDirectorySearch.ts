import { useEffect, useState } from "react";
import { directorySearchKey, searchDirectory, type DirectoryResult } from "../services/chatDirectoryService";

const EMPTY: DirectoryResult = { people: [], companies: [] };
/** Busca no diretório com espera de 300 ms depois da última tecla; só consulta com 2 letras ou mais. */
export function useDirectorySearch(term: string, selfId: string) {
  const [state, setState] = useState<{ term: string; result: DirectoryResult; loading: boolean; error: boolean }>({ term: "", result: EMPTY, loading: false, error: false });
  useEffect(() => {
    if (!directorySearchKey(term)) { setState({ term: "", result: EMPTY, loading: false, error: false }); return; }
    let active = true;
    setState(previous => ({ ...previous, loading: true, error: false }));
    const timer = window.setTimeout(() => {
      searchDirectory(term, selfId).then(result => { if (active) setState({ term, result, loading: false, error: false }); })
        .catch(() => { if (active) setState({ term, result: EMPTY, loading: false, error: true }); });
    }, 300);
    return () => { active = false; window.clearTimeout(timer); };
  }, [term, selfId]);
  return state;
}
