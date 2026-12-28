import React, { useContext, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { BackClose } from "../common/BackStep";
import { NightSheets } from "../common/nightSheets";
import "./BottomSheet.css";

/**
 * 1.0.712: folha inferior compartilhada no padrão de "Opções da operação" (1.0.710):
 * camada em portal (`nvu-gx-portal`, recebe o visual da gestão), véu, cartão de prévia opcional
 * acima e painel com alça, rótulo e botão fechar. Usada pelas opções da operação e pelos
 * formulários de pasta, veículo e reboque, para que todos abram da mesma forma.
 */
export interface BottomSheetPreview {
  icon: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  ariaLabel?: string;
}

interface BottomSheetProps {
  kicker: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  preview?: BottomSheetPreview;
  /** "menu" para listas de ações; "dialog" (padrão) para formulários. */
  role?: "menu" | "dialog";
  ariaLabel: string;
  closeLabel?: string;
}

export function BottomSheet({ kicker, onClose, children, preview, role = "dialog", ariaLabel, closeLabel = "Fechar" }: BottomSheetProps) {
  const night = useContext(NightSheets);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={`nvu-gx-portal nvu-contract-options-layer${night ? " dark nvu-night" : ""}`}><BackClose onClose={onClose} />
      <div className="nvu-contract-options-scrim fixed inset-0" onClick={onClose}></div>
      <div className="nvu-contract-options-dock fixed inset-x-0 bottom-0 flex flex-col items-center pointer-events-none">
        {preview && (
          <section className="nvu-contract-options-preview pointer-events-auto w-full" aria-label={preview.ariaLabel}>
            <span className="nvu-contract-options-preview-icon" aria-hidden="true">{preview.icon}</span>
            <div className="min-w-0 flex-1">
              <h3 className="nvu-contract-options-title truncate">{preview.title}</h3>
              {preview.meta && <p className="nvu-contract-options-meta">{preview.meta}</p>}
            </div>
          </section>
        )}
        <div
          role={role}
          aria-modal={role === "dialog" ? true : undefined}
          aria-label={ariaLabel}
          className="nvu-contract-options pointer-events-auto relative w-full bg-white dark:bg-nvu-surface border border-gray-200 dark:border-nvu-line shadow-2xl dark:shadow-none"
        >
          <span className="nvu-contract-options-grip" aria-hidden="true" />
          <div className="nvu-contract-options-head flex items-center gap-3 px-5 pt-2 pb-2.5 mb-1 border-b border-gray-100 dark:border-nvu-line">
            <p className="nvu-contract-options-kicker min-w-0 flex-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-nvu-muted">{kicker}</p>
            <button type="button" aria-label={closeLabel} onClick={onClose} className="nvu-contract-options-close -mr-1 flex h-8 w-8 flex-none items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 dark:text-nvu-muted dark:hover:bg-nvu-strip">
              <X size={16} />
            </button>
          </div>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default BottomSheet;
