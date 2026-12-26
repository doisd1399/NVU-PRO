import React from "react";
import { Navigation, FileText, ChartNoAxesColumnIncreasing, Newspaper, Trophy, UserRound, LayoutGrid, Building2 } from "lucide-react";

const destinations = [
  { id: "dashboard", label: "Trabalho", icon: Navigation },
  { id: "activity", label: "Atividade", icon: FileText },
  { id: "results", label: "Resultados", icon: ChartNoAxesColumnIncreasing },
  { id: "news", label: "NVU News", icon: Newspaper },
  { id: "ranking", label: "Ranking", icon: Trophy },
  { id: "profile", label: "Perfil", icon: UserRound },
] as const;

export type DockDestination = { id: string; label: string; icon: React.ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean | "true" | "false"; className?: string }> };

/** A dock do NVU. `items` e `label` permitem outra área usar a mesma dock (a Arena NVU, desde a 1.0.682) com os próprios destinos. */
export function DriverDock({ active, onSelect, onIntent, variant = "driver", items: customItems, label: customLabel }: { active: string; onSelect: (id: string) => void; onIntent?: (id: string) => void; variant?: "driver" | "company"; items?: readonly DockDestination[]; label?: string }) {
  const items: readonly DockDestination[] = customItems ?? (variant === "company" ? destinations.map(item => item.id === "dashboard"
    ? { ...item, label: "Gestão", icon: LayoutGrid }
    : item.id === "profile" ? { ...item, label: "Empresa", icon: Building2 } : item) : destinations);
  return (
    <nav className="nvu-driver-dock nvu-workspace-theme" style={{ "--nvu-dock-count": items.length } as React.CSSProperties} aria-label={customLabel ?? (variant === "company" ? "Navegação da empresa" : "Navegação do motorista")}>
      {items.map(({ id, label, icon: Icon }) => {
        const selected = active === id || (id === "activity" && active === "operations");
        return <button key={id} type="button" aria-current={selected ? "page" : undefined}
          onPointerDown={() => onIntent?.(id)} onMouseEnter={() => onIntent?.(id)} onFocus={() => onIntent?.(id)}
          onClick={() => onSelect(id)} className="nvu-driver-dock-item" aria-label={label} title={label}>
          <Icon size={23} strokeWidth={1.65} aria-hidden="true" className="nvu-driver-dock-icon" />
        </button>;
      })}
    </nav>
  );
}
