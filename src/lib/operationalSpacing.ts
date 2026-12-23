import { isRendered } from "./rendered";

/** A mesma geometria para a página ativa e a pré-renderizada (sem efeitos React enquanto oculta). */
export function measureOperationalSpacing(node: HTMLElement) {
  const setPx = (name: string, value: number) => {
    const rounded = Math.round(value * 10) / 10;
    node.style.setProperty(name, String(rounded) + "px");
  };

  const findScroller = () => {
    for (let parent = node.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const style = window.getComputedStyle(parent);
      if ((style.overflowY === "auto" || style.overflowY === "scroll") && parent.scrollHeight > parent.clientHeight + 1) {
        return parent as HTMLElement;
      }
    }
    return document.scrollingElement as HTMLElement | null;
  };

  if (!isRendered(node)) return;

  const panel = node.closest("[data-testid='driver-idle-panel']") as HTMLElement | null;
  const status = panel?.querySelector(":scope > .nvu-driver-status-row") as HTMLElement | null;
  const dock = document.querySelector(".nvu-workspace-dock-region > nav") as HTMLElement | null;
  if (!panel || !status || !dock) return;

  const scroller = findScroller();
  // A vizinha ainda compartilha a rolagem da tela atual. Calcular a posição no início da página.
  const scroll = scroller?.scrollTop || 0;

  const statusRect = status.getBoundingClientRect();
  const dockRect = dock.getBoundingClientRect();
  const surface = node.closest(".nvu-driver-surface") as HTMLElement | null;
  const panelBottom = parseFloat(window.getComputedStyle(panel).paddingBottom) || 0;
  const surfaceBottom = surface ? (parseFloat(window.getComputedStyle(surface).paddingBottom) || 0) : 0;
  const room = Math.max(0, dockRect.top - (statusRect.bottom + scroll) - panelBottom - surfaceBottom);


  const scale = Math.min(1, window.innerWidth / 412);
  const baseComposition = 322 * scale;
  const growth = Math.max(0, Math.min(38 * scale, (room - baseComposition) / 4));

  setPx("--opg-room", room);
  setPx("--opg-grow", growth);
  setPx("--opg-top-gap", 14 * scale + growth * 0.2);
  setPx("--opg-gap", Math.max(8 * scale, 12 * scale + growth * 0.2 - 1.2 * scale));
  setPx("--opg-bottom-gap", Math.max(6 * scale, 14 * scale + growth * 0.2 - 7 * scale));
  setPx("--opg-current-height", 76 * scale + growth);
  setPx("--opg-feature-height", 78 * scale + growth);
  setPx("--opg-shortcut-height", 82 * scale + growth);

  // Remove apenas o gap natural do contêiner; a distância final passa a ser a medida acima.
  const naturalTop = node.getBoundingClientRect().top - (parseFloat(window.getComputedStyle(node).marginTop) || 0);
  setPx("--opg-lead", naturalTop - statusRect.bottom);
}
