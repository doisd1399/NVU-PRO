import { useEffect, useRef } from "react";
import { usePageBack } from "../../hooks/usePageBack";
import { registerOptionModal } from "../../lib/optionModalStack";

/** Tela interna da página (detalhe, etapa, formulário): o voltar do aparelho faz o mesmo que a seta dela. Não desenha nada. */
export function PageBack({ onBack }: { onBack: () => void }) {
  usePageBack(onBack);
  return null;
}
/** Janela sobre a página: o voltar do aparelho fecha a janela, não a página. Fica dentro da janela e não desenha nada.
 *  `busy`: gravação em andamento; o voltar não fecha nem sai da página. */
export function BackClose({ onClose, busy = false }: { onClose: () => void; busy?: boolean }) {
  const latest = useRef({ onClose, busy });
  latest.current = { onClose, busy };
  useEffect(() => {
    const modal = registerOptionModal(() => { if (!latest.current.busy) latest.current.onClose(); }, { lock: false });
    return () => modal.dispose();
  }, []);
  return null;
}
