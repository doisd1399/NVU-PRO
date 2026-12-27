import { Pencil, Trash2 } from "lucide-react";
import { BottomSheet, type BottomSheetPreview } from "../ui/BottomSheet";

const row = "w-full text-left px-5 py-3.5 text-[15px] font-medium flex items-center gap-3";

/** Opções de um veículo ou reboque da frota: o lápis do cartão abre esta folha; editar e excluir ficam aqui. */
export function FleetAssetOptions({ noun, preview, onEdit, onDelete, onClose }: { noun: "veículo" | "reboque"; preview: BottomSheetPreview; onEdit: () => void; onDelete: () => void; onClose: () => void }) {
  const run = (action: () => void) => () => { onClose(); action(); };
  return <BottomSheet role="menu" kicker={`Opções do ${noun}`} ariaLabel={`Opções do ${noun}`} preview={preview} onClose={onClose}>
    <button type="button" role="menuitem" onClick={run(onEdit)} className={`${row} text-gray-700 dark:text-nvu-text-soft hover:bg-gray-50 dark:bg-nvu-surface dark:hover:bg-nvu-strip`}><Pencil size={14} className="text-gray-500" />Editar {noun}</button>
    <button type="button" role="menuitem" onClick={run(onDelete)} className={`${row} text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10`}><Trash2 size={14} />Excluir {noun}</button>
  </BottomSheet>;
}
