import React, { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { Swords } from "lucide-react";
import { registerOptionModal } from "../../lib/optionModalStack";

export type PassObtainedInfo = { count: number; environment: "test" | "live" };

/**
 * Bilhete 3D do passe: CSS puro (transform/opacity, sem imagens nem bibliotecas). Camadas: laje de espessura (translateZ), face com
 * acabamento grafite/petróleo, borda em folha turquesa, entalhes laterais na perfuração, brilho que cruza uma vez e sombra de contato.
 * Os dados mostrados são os reais da compra confirmada; nada aqui cobra, credita ou altera valores.
 */
export function Ticket({ count, test, size }: { count: number; test: boolean; size?: "sm" }) {
  return <div className="pass-ticket" data-size={size} data-testid={size ? undefined : "pass-ticket"} aria-hidden="true">
    <span className="pass-slab" data-d="3" /><span className="pass-slab" data-d="2" /><span className="pass-slab" data-d="1" />
    <div className="pass-face">
      <span className="pass-gloss" /><span className="pass-shine" />
      <div className="pass-top"><Swords size={15} strokeWidth={1.6} /><b>ARENA NVU</b></div>
      <div className="pass-main"><strong>PASSE</strong><small>de organização</small></div>
      <div className="pass-hair" />
      <div className="pass-note"><span>Vale para organizar</span><b>1 desafio</b></div>
      <div className="pass-perf" />
      <div className="pass-stub"><span>{count === 1 ? "1 passe" : `${count} passes`}</span><i data-test={test ? "1" : "0"}>{test ? "Teste" : "Arena NVU"}</i></div>
    </div>
  </div>;
}

/**
 * Confirmação de obtenção do passe. Abre sobre a Arena (retrato, claro e escuro), fecha com Esc ou com o voltar do Android
 * (mesma pilha dos demais painéis) e respeita "reduzir movimento".
 */
export function PassObtainedScreen({ info, available, primary, secondary, onClose }: {
  info: PassObtainedInfo; available: number;
  primary: { label: string; onClick: () => void };
  secondary?: { label: string; onClick: () => void };
  onClose: () => void;
}) {
  const id = useId(), ref = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const modal = registerOptionModal(() => closeRef.current());
    const timer = window.setTimeout(() => ref.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && modal.isTop()) { event.preventDefault(); event.stopImmediatePropagation(); closeRef.current(); } };
    document.addEventListener("keydown", onKey, true);
    return () => { window.clearTimeout(timer); document.removeEventListener("keydown", onKey, true); modal.dispose(); };
  }, []);

  // Inclinação ao tocar/arrastar: só duas variáveis CSS por quadro; o resto é compositor.
  useEffect(() => {
    const element = stage.current;
    if (!element || (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    let frame = 0, next: [number, number] | null = null;
    const apply = () => { frame = 0; if (!next) return; element.style.setProperty("--pass-ry", `${next[0]}deg`); element.style.setProperty("--pass-rx", `${next[1]}deg`); };
    const move = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width))), y = Math.max(0, Math.min(1, (event.clientY - box.top) / Math.max(1, box.height)));
      next = [(x - 0.5) * 20, (0.5 - y) * 14]; if (!frame) frame = window.requestAnimationFrame(apply);
    };
    const leave = () => { next = [0, 0]; if (!frame) frame = window.requestAnimationFrame(apply); };
    element.addEventListener("pointermove", move); element.addEventListener("pointerleave", leave); element.addEventListener("pointercancel", leave);
    return () => { element.removeEventListener("pointermove", move); element.removeEventListener("pointerleave", leave); element.removeEventListener("pointercancel", leave); if (frame) window.cancelAnimationFrame(frame); };
  }, []);

  // a lista ao vivo pode chegar depois da confirmação: nunca mostra menos do que acabou de ser creditado
  const shown = Math.max(available, info.count), plural = info.count !== 1;
  const title = plural ? `Você ganhou ${info.count} novos passes!` : "Você ganhou um novo passe!";
  return createPortal(<div className="arena arena-pass" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref} data-testid="pass-obtained">
    <div className="pass-glow" aria-hidden="true" />
    <div className="pass-content">
      <div className="pass-stage" ref={stage}>
        <div className="pass-fly"><div className="pass-tilt"><Ticket count={info.count} test={info.environment === "test"} /></div></div>
        <span className="pass-shadow" aria-hidden="true" />
      </div>
      <header className="pass-copy">
        <h1 id={id}>{title}</h1>
        <p>{plural ? "Eles já estão na sua conta." : "Ele já está na sua conta."} O passe fica reservado quando você envia os convites e só é usado quando o desafio começa.</p>
        <small className="pass-count" role="status">Você tem <b>{shown}</b> {shown === 1 ? "passe disponível" : "passes disponíveis"}.</small>
        {info.environment === "test" ? <small className="pass-test"><b>Ambiente de testes</b> · passe simulado, nenhuma cobrança real foi feita.</small> : null}
      </header>
      <div className="pass-actions">
        <button type="button" className="pass-btn" data-v="primary" onClick={primary.onClick}>{primary.label}</button>
        {secondary ? <button type="button" className="pass-btn" data-v="quiet" onClick={secondary.onClick}>{secondary.label}</button> : null}
      </div>
    </div>
  </div>, document.body);
}
