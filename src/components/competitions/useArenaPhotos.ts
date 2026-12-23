import { useCallback, useEffect, useMemo, useState } from "react";
import { db } from "../../lib/firebase";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { resolveVehiclePhotoSimulatorId } from "../../lib/vehiclePhotoIdentity";
import { cachedVehiclePhoto, peekVehiclePhoto, photoRefKey, refreshVehiclePhoto, type PhotoRef } from "../../services/arenaPhotoCache";

export type { PhotoRef };

/**
 * Códigos prováveis do simulador de uma foto, o canônico primeiro. A foto é gravada com o simulador canônico da Garagem (gto, wtds, ets2…);
 * o servidor e a prova podem trazer o id interno do catálogo. Resolver pelo catálogo evita procurar a foto no lugar errado.
 */
export function useSimulatorGuesses(): (...ids: (string | undefined | null)[]) => string[] {
  const { simulators } = useOperationalStore("simulators");
  const { allCompanies } = useCompanyStore();
  return useCallback((...ids) => {
    const out = new Set<string>();
    for (const id of ids) {
      const raw = String(id || "").trim();
      if (!raw) continue;
      const canonical = resolveVehiclePhotoSimulatorId({ simulatorId: raw }, simulators as never[], allCompanies as never[]);
      if (canonical) out.add(canonical);
      out.add(raw);
    }
    return [...out];
  }, [simulators, allCompanies]);
}

type State = { key: string; srcs: (string | null)[]; done: boolean[] };
const keyOf = (refs: readonly (PhotoRef | null)[]) => JSON.stringify(refs.map(ref => ref ? [photoRefKey(ref), ref.simulatorIds] : null));

/**
 * Fotos de vários veículos de uma vez (a capa do desafio alterna até 4). Na primeira renderização já devolve o que está na memória (visita
 * repetida = imagem na hora, sem piscar); depois completa com o aparelho (cofre/Garagem) e, por último, confere na rede em segundo plano.
 * `ready` fica verdadeiro quando cada foto está pronta ou foi dada como inexistente: é o sinal para a capa escolher entre foto, troca e imagem neutra.
 */
export function useArenaPhotos(refs: readonly (PhotoRef | null)[]): { srcs: (string | null)[]; ready: boolean } {
  const key = keyOf(refs);
  const stable = useMemo(() => refs, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [state, setState] = useState<State>(() => ({ key, srcs: stable.map(ref => ref ? peekVehiclePhoto(ref) || null : null), done: stable.map(ref => !ref) }));
  useEffect(() => {
    let alive = true;
    // a primeira leitura da memória vale também quando a lista mudou (outro card, outro veículo)
    setState(current => current.key === key ? current : { key, srcs: stable.map(ref => ref ? peekVehiclePhoto(ref) || null : null), done: stable.map(ref => !ref) });
    const set = (index: number, src: string | null, finished: boolean) => setState(current => {
      if (!alive || current.key !== key) return current;
      if (current.srcs[index] === src && (current.done[index] || !finished)) return current;
      const srcs = current.srcs.slice(), done = current.done.slice();
      srcs[index] = src; if (finished) done[index] = true;
      return { key, srcs, done };
    });
    stable.forEach((ref, index) => {
      if (!ref) return;
      void (async () => {
        // a conferência na rede começa JUNTO com a leitura do aparelho (não depois): quem não tem nada guardado não espera à toa
        const pending = refreshVehiclePhoto(db, ref).catch(() => null);
        const fast = await cachedVehiclePhoto(ref).catch(() => "");
        if (!alive) return;
        if (fast) set(index, fast, false);
        const fresh = await pending;
        if (!alive) return;
        if (fresh) set(index, fresh, true);
        else if (fresh === "") set(index, (await cachedVehiclePhoto(ref).catch(() => "")) || null, true); // confirmado sem foto publicada: só vale a cópia do aparelho
        else set(index, fast || null, true);                                                              // sem rede/tempo esgotado: fica o que havia no aparelho
      })();
    });
    return () => { alive = false; };
  }, [key, stable]);
  // com a lista nova ainda sem estado (a troca só entra depois da renderização), vale a leitura da memória: nunca um quadro vazio
  const current = state.key === key ? state : { key, srcs: stable.map(ref => ref ? peekVehiclePhoto(ref) || null : null), done: stable.map(ref => !ref) };
  const ready = stable.every((ref, index) => !ref || Boolean(current.srcs[index]) || current.done[index]);
  return { srcs: current.srcs, ready };
}

/** Foto de um veículo: `undefined` enquanto carrega, `null` quando não há foto, ou o endereço pronto para exibir. */
export function useArenaPhoto(ref: PhotoRef | null): string | null | undefined {
  const { srcs, ready } = useArenaPhotos(useMemo(() => [ref], [ref ? photoRefKey(ref) + ref.simulatorIds.join(",") : ""])); // eslint-disable-line react-hooks/exhaustive-deps
  return srcs[0] || (ready ? null : undefined);
}
