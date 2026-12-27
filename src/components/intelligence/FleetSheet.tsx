import { useEffect, useRef } from "react";
import { labels, type Transport } from "../../../functions/src/intelligenceModel";
import { registerOptionModal } from "../../lib/optionModalStack";
import { VehicleSilhouette } from "../fleet/VehicleType";
import { BottomSheet } from "../ui/BottomSheet";

/** Veículos escolhidos para a missão, por tipo (só leitura: a escolha é feita na etapa 2). */
export function FleetSheet({ groups, onClose }: { groups: { kind: Transport; rule: string; names: string[] }[]; onClose: () => void }) {
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => { const modal = registerOptionModal(() => closeRef.current()); return () => modal.dispose(); }, []);
  return <BottomSheet kicker="Veículos da missão" ariaLabel="Veículos selecionados" closeLabel="Fechar veículos selecionados" onClose={() => closeRef.current()}>
    <div className="nk nk-ask nk-fleet">
      <h3 className="nk-h">Veículos selecionados</h3>
      {groups.map(({ kind, rule, names }) => <section key={kind} aria-label={labels[kind]}>
        <header><VehicleSilhouette type={kind} /><span><b>{labels[kind]}</b><small>{rule}</small></span></header>
        <ul>{names.map((name, i) => <li key={i}>{name}</li>)}</ul>
      </section>)}
    </div>
  </BottomSheet>;
}
