import { measureOperationalSpacing } from "../../lib/operationalSpacing";
import React, { useLayoutEffect } from "react";
import { ArrowRight, ClipboardList, History, UserRound, Wallet } from "lucide-react";
import "./DriverOperationalPanel.css";
import { afterFontsReady } from "../../hooks/useLandscapeBodyHeight";
import { isPagerActive } from "../../lib/pagerState";

export type OperationalAccess = {
  id: "works" | "history" | "wallet" | "competitions" | "profile" | "achievements";
  badge?: string | number;
  onSelect?: () => void;
};

type IconProps = { className?: string };
const svg = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

/** Símbolo universal de rota: não pressupõe caminhão, ônibus ou uma categoria de veículo. */
const PIN = (x: number, y: number) =>
  "M" + x + " " + (y - 7) +
  "a6.3 6.3 0 0 0-6.3 6.3c0 4.6 6.3 11.4 6.3 11.4s6.3-6.8 6.3-11.4A6.3 6.3 0 0 0 " +
  x + " " + (y - 7) + "Zm0 4.1a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Z";

function RouteMarks({ className }: IconProps) {
  return (
    <svg {...svg} viewBox="0 0 47 45" strokeWidth={2.2} className={className}>
      <path d="M13.5 14.5h8a6.25 6.25 0 0 1 0 12.5H10.75a5.25 5.25 0 0 0 0 10.5H31" />
      <path fill="currentColor" stroke="none" fillRule="evenodd" d={PIN(7.5, 7.5)} />
      <path fill="currentColor" stroke="none" fillRule="evenodd" d={PIN(39.5, 32.5)} />
    </svg>
  );
}

function ShieldStar({ className }: IconProps) {
  return (
    <svg {...svg} strokeWidth={1.6} className={className}>
      <path d="M12 2.6 4.4 5.4v6.1c0 4.9 3.2 8.4 7.6 9.9 4.4-1.5 7.6-5 7.6-9.9V5.4Z" />
      <path fill="currentColor" stroke="none" d="m12 7.4 1.37 2.78 3.07.45-2.22 2.16.52 3.06L12 14.4l-2.74 1.45.52-3.06-2.22-2.16 3.07-.45Z" />
    </svg>
  );
}

function MedalStar({ className }: IconProps) {
  return (
    <svg {...svg} strokeWidth={1.6} className={className}>
      <path d="M5.6 2.6h4.1L12 6.7l2.3-4.1h4.1l-4.2 7.3M5.6 2.6l4.2 7.3" />
      <path d="M12 9.2l1.6 1.05 1.9-.12.62 1.8 1.55 1.12-.6 1.82.6 1.82-1.55 1.12-.62 1.8-1.9-.12L12 21.5l-1.6-1.05-1.9.12-.62-1.8-1.55-1.12.6-1.82-.6-1.82 1.55-1.12.62-1.8 1.9.12Z" />
      <path fill="currentColor" stroke="none" d="m12 12.6.95 1.93 2.13.31-1.54 1.5.36 2.12L12 17.46l-1.9 1 .36-2.12-1.54-1.5 2.13-.31Z" />
    </svg>
  );
}

/** Grafismo de estrada em perspectiva, discreto e integrado ao fundo do acesso principal. */
function RoadLines() {
  const id = React.useId().replace(/:/g, "");
  return (
    <svg className="nvu-opg-road" viewBox="0 0 240 80" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" x2="1" y1="0" y2="0">
          <stop stopColor="currentColor" stopOpacity="0"/>
          <stop offset=".66" stopColor="currentColor" stopOpacity=".16"/>
          <stop offset=".84" stopColor="currentColor" stopOpacity=".68"/>
          <stop offset="1" stopColor="currentColor" stopOpacity=".04"/>
        </linearGradient>
      </defs>
      <path d="M0 80Q85 77 141 37T240 0Q191 6 156 38T42 80Z" fill={`url(#${id})`} stroke="none" opacity=".22"/>
      <path d="M0 80Q85 77 141 37T240 0M43 80C151 70 149 9 240 6" stroke={`url(#${id})`} strokeWidth=".85"/>
      <path d="M139 80Q177 78 184 58Q197 14 240 13V80Z" fill={`url(#${id})`} stroke="none" opacity=".32"/>
      <path d="M139 80Q177 78 184 58Q197 14 240 13" stroke={`url(#${id})`} strokeWidth="1.3"/>
    </svg>
  );
}

const ACCESS: Record<OperationalAccess["id"], {
  title: string;
  description?: string;
  Icon: React.ComponentType<IconProps>;
}> = {
  works: {
    title: "Trabalhos",
    description: "Gerencie suas operações",
    Icon: (props) => <ClipboardList {...props} strokeWidth={1.7} aria-hidden="true" />,
  },
  history: {
    title: "Histórico",
    description: "Consulte operações realizadas",
    Icon: (props) => <History {...props} strokeWidth={1.7} aria-hidden="true" />,
  },
  wallet: {
    title: "Carteira",
    Icon: (props) => <Wallet {...props} strokeWidth={1.65} aria-hidden="true" />,
  },
  competitions: { title: "Arena NVU", Icon: ShieldStar },
  profile: {
    title: "Perfil",
    Icon: (props) => <UserRound {...props} strokeWidth={1.65} aria-hidden="true" />,
  },
  achievements: { title: "Conquistas", Icon: MedalStar },
};

/**
 * Mede a área útil entre o Status e a dock fixa. O excedente é repartido entre
 * os três grupos de cartões e os cinco intervalos, com limites explícitos.
 * Em telas baixas o conteúdo conserva os tamanhos mínimos e a página rola.
 */
function useOperationalSpacing(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof window === "undefined") return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      if (!isPagerActive()) measureOperationalSpacing(node);
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };

    const panel = node.closest("[data-testid='driver-idle-panel']");
    const status = panel?.querySelector(":scope > .nvu-driver-status-row");
    const dock = document.querySelector(".nvu-workspace-dock-region > nav");
    // B171: a primeira medida sai no primeiro aviso do observador, que chega depois do layout e antes da pintura do
    // mesmo quadro. Medir aqui calculava estilo e layout da tela inteira no meio da montagem (e de novo no quadro).
    let measured = false;
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
      if (measured) { schedule(); return; }
      measured = true;
      measure();
    }) : null;
    if (!observer || (!status && !dock)) measure();
    if (status) observer?.observe(status);
    if (dock) observer?.observe(dock);

    window.addEventListener("resize", schedule);
    window.addEventListener("orientationchange", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    let disposed = false;
    afterFontsReady(() => {
      if (!disposed) schedule();
    });

    return () => {
      disposed = true;
      if (frame) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("orientationchange", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      // Activity suspende os efeitos ao ocultar a página, mas mantém o DOM.
      // Preservar os tamanhos para o próximo arraste até a próxima medição.
    };
  }, [ref]);
}

export function DriverOperationalPanel({ hasCurrent, currentHint, onCurrent, accesses }: {
  hasCurrent: boolean;
  /** Computador: a operação e o progresso no lugar do texto fixo. */
  currentHint?: string;
  onCurrent?: () => void;
  accesses: OperationalAccess[];
}) {
  const sectionRef = React.useRef<HTMLElement>(null);
  useOperationalSpacing(sectionRef);

  const getAccess = (id: OperationalAccess["id"]) => accesses.find((access) => access.id === id);
  const featureIds = ["works", "history"] as const;
  const shortcutIds = ["wallet", "competitions", "profile", "achievements"] as const;

  const features = featureIds.map((id) => {
    const access = getAccess(id);
    if (!access) return null;
    const item = ACCESS[id];
    const Icon = item.Icon;
    return (
      <button
        key={id}
        type="button"
        className="nvu-opg-card nvu-opg-feature"
        data-item={id}
        aria-label={item.description ? item.title + ". " + item.description : item.title}
        onClick={access.onSelect}
      >
        <span className="nvu-edge-light" aria-hidden="true" />
        <span className="nvu-opg-feature-icon" aria-hidden="true"><Icon className="nvu-opg-feature-icon-svg" /></span>
        <span className="nvu-opg-feature-copy">
          <span className="nvu-opg-feature-title">
            <strong>{item.title}</strong>
            {access.badge !== undefined ? <em className="nvu-opg-badge">{access.badge}</em> : null}
          </span>
          {item.description ? <small lang="pt-BR">{item.description}</small> : null}
        </span>
        <span className="nvu-opg-feature-go" aria-hidden="true"><ArrowRight strokeWidth={1.9} /></span>
      </button>
    );
  }).filter(Boolean);

  const shortcuts = shortcutIds.map((id) => {
    const access = getAccess(id);
    if (!access) return null;
    const item = ACCESS[id];
    const Icon = item.Icon;
    return (
      <button
        key={id}
        type="button"
        className="nvu-opg-card nvu-opg-shortcut"
        data-item={id}
        aria-label={item.title}
        onClick={access.onSelect}
      >
        <span className="nvu-edge-light" aria-hidden="true" />
        <span className="nvu-opg-shortcut-icon" aria-hidden="true"><Icon className="nvu-opg-shortcut-icon-svg" /></span>
        <strong>{item.title}</strong>
        <span className="nvu-opg-shortcut-accent" aria-hidden="true" />
      </button>
    );
  }).filter(Boolean);

  return (
    <section ref={sectionRef} className="nvu-opg" aria-label="Painel operacional">
      <h2 className="nvu-opg-heading">
        <span>Painel operacional</span>
        <i className="nvu-opg-heading-rule" aria-hidden="true" />
        <i className="nvu-opg-heading-slashes" aria-hidden="true"><span className="nvu-opg-slash" /><span className="nvu-opg-slash" /><span className="nvu-opg-slash" /></i>
      </h2>
      <div className="nvu-opg-body">
        <button
          type="button"
          className="nvu-opg-current"
          data-item="current"
          aria-label="Trabalho atual. Acesso à operação em andamento"
          disabled={!hasCurrent}
          onClick={onCurrent}
        >
          <span className="nvu-edge-light" aria-hidden="true" />
          <span className="nvu-opg-current-side" aria-hidden="true">
            <RouteMarks className="nvu-opg-current-icon" />
          </span>
          <RoadLines />
          <span className="nvu-opg-current-copy">
            <strong>Trabalho atual</strong>
            <small>{currentHint || "Acesso à operação em andamento"}</small>
            {hasCurrent ? null : <span className="nvu-opg-sr">Nenhum em andamento</span>}
          </span>
          <span className="nvu-opg-current-go" aria-hidden="true"><ArrowRight strokeWidth={2} /></span>
        </button>
        <div className="nvu-opg-feature-row">{features}</div>
        <div className="nvu-opg-shortcuts" style={{ "--opg-shortcut-count": shortcuts.length } as React.CSSProperties}>
          {shortcuts}
        </div>
      </div>
    </section>
  );
}
