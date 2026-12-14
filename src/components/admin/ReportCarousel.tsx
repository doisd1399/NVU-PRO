import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../../lib/utils";

/**
 * Relatórios deitados (1.0.691): os fechamentos deslizam na horizontal, dois por vez (três em telas largas, um nas
 * estreitas), com o contador "1–2 de 9", um indicador de página (pontos, ou uma barra quando são muitas páginas) e as
 * setas. Todos os fechamentos ficam no trilho (são poucos cartões e já estão calculados em memória). Em pé a página
 * continua com a lista vertical e o "Carregar mais registros".
 */
type ReportCarouselProps = {
  /** Cartões, na ordem (o mais recente primeiro). */
  children: React.ReactNode;
  /** Quantos cartões estão no trilho. */
  count: number;
  label: string;
};

type CarouselState = { first: number; perView: number; atStart: boolean; atEnd: boolean };

/** Acima disso o indicador vira uma barra de progresso (pontos demais não se leem). */
const MAX_DOTS = 10;

function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

export function ReportCarousel({ children, count, label }: ReportCarouselProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<CarouselState>({ first: 0, perView: 1, atStart: true, atEnd: count <= 1 });

  const step = useCallback(() => {
    const track = trackRef.current;
    const cards = track ? (Array.from(track.children) as HTMLElement[]) : [];
    if (!track || cards.length === 0) return 0;
    return cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : cards[0].offsetWidth;
  }, []);

  const measure = useCallback(() => {
    const track = trackRef.current;
    const size = step();
    if (!track || size <= 0) return;
    const perView = Math.max(1, Math.round(track.clientWidth / size));
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const left = Math.min(Math.max(track.scrollLeft, 0), max);
    const first = Math.min(Math.round(left / size), Math.max(0, count - perView));
    const next = { first, perView, atStart: left <= 2, atEnd: left >= max - 2 };
    setState((current) => (
      current.first === next.first && current.perView === next.perView && current.atStart === next.atStart && current.atEnd === next.atEnd
        ? current : next
    ));
  }, [count, step]);

  useLayoutEffect(() => { measure(); }, [measure]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return undefined;
    let frame = 0;
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    track.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(onScroll) : null;
    observer?.observe(track);
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      track.removeEventListener("scroll", onScroll);
      observer?.disconnect();
      window.removeEventListener("resize", onScroll);
    };
  }, [measure]);

  const goTo = (index: number) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollTo({ left: Math.max(0, index) * step(), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };
  const move = (direction: -1 | 1) => goTo(state.first + direction * state.perView);

  const pages = Math.max(1, Math.ceil(count / state.perView));
  const page = state.atEnd ? pages - 1 : Math.min(pages - 1, Math.floor(state.first / state.perView));
  const lastVisible = Math.min(count, state.first + state.perView);
  const rangeText = count === 0 ? "" : state.perView === 1 || lastVisible === state.first + 1
    ? `${state.first + 1} de ${count}`
    : `${state.first + 1}–${lastVisible} de ${count}`;

  return (
    <section className="nvu-report-carousel" aria-roledescription="carrossel" aria-label={label}>
      <div
        ref={trackRef}
        className="nvu-report-carousel-track"
        tabIndex={0}
        aria-live="off"
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
          if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
        }}
      >
        {children}
      </div>
      {count > 1 && (
        <div className="nvu-report-carousel-nav">
          <span className="nvu-report-carousel-count" aria-live="polite">{rangeText}</span>
          {pages > 1 && (
            pages <= MAX_DOTS ? (
              <div className="nvu-report-carousel-dots" role="group" aria-label="Páginas">
                {Array.from({ length: pages }, (_, index) => (
                  <button
                    key={index}
                    type="button"
                    className={cn("nvu-report-carousel-dot", index === page && "is-active")}
                    aria-label={`Página ${index + 1} de ${pages}`}
                    aria-current={index === page ? "true" : undefined}
                    onClick={() => goTo(index * state.perView)}
                  />
                ))}
              </div>
            ) : (
              <div className="nvu-report-carousel-bar" role="progressbar" aria-label="Posição" aria-valuemin={1} aria-valuemax={pages} aria-valuenow={page + 1}>
                <span style={{ width: `${100 / pages}%`, left: `${(page / pages) * 100}%` }} />
              </div>
            )
          )}
          <div className="nvu-report-carousel-arrows">
            <button type="button" aria-label="Anteriores" disabled={state.atStart} onClick={() => move(-1)}><ChevronLeft size={16} /></button>
            <button type="button" aria-label="Próximos" disabled={state.atEnd} onClick={() => move(1)}><ChevronRight size={16} /></button>
          </div>
        </div>
      )}
    </section>
  );
}
