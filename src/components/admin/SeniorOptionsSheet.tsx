import React from "react";
import { BookOpen, ChevronRight, Gamepad2, Gauge, Megaphone, Navigation, Trophy, UserX, Wrench } from "lucide-react";
import { ManagementDialog } from "./management/ManagementDialog";
import "./management/ManagementDashboard.css";
import "./management/OperationInfoSheet.css";
import "./management/SeniorSheets.css";
import "./SeniorRota.css";

export type SeniorOptionId = "news" | "guides" | "arena" | "simulators" | "cities" | "work-mode" | "suspended" | "pro-review" | "perf";

type Option = { id: SeniorOptionId; label: string; hint: string; icon: React.ElementType; tone?: "danger" };
const GROUPS: { title: string; options: Option[] }[] = [
  { title: "Conteúdo do app", options: [
    { id: "news", label: "Comunicados", hint: "Publique e edite avisos para os usuários.", icon: Megaphone },
    { id: "guides", label: "Guias", hint: "Guias do Motorista e do Empresário, sem trocar o APK.", icon: BookOpen },
  ] },
  { title: "Arena NVU", options: [
    { id: "arena", label: "Arena NVU", hint: "Pagamentos, eventos, resumo, patrocínio e ajustes.", icon: Trophy },
  ] },
  { title: "Plataforma", options: [
    { id: "simulators", label: "Simuladores", hint: "Disponíveis para as empresas.", icon: Gamepad2 },
    { id: "cities", label: "Cidades", hint: "Usadas nas operações.", icon: Navigation },
    { id: "work-mode", label: "Envio de viagens", hint: "Modos por simulador e exibição do Print.", icon: Wrench },
    { id: "perf", label: "Medições de desempenho", hint: "Abertura, toques e travadas deste aparelho.", icon: Gauge },
  ] },
  { title: "Moderação", options: [
    { id: "pro-review", label: "Revisão de viagens Pro", hint: "Análise individual de possíveis duplicidades.", icon: Wrench },
    { id: "suspended", label: "Suspensos e bloqueados", hint: "Perfis, viagens removidas e contas.", icon: UserX, tone: "danger" },
  ] },
];

/** Painel Sênior › Opções: painel inferior no mesmo padrão de "Informações da operação". Fecha primeiro e depois abre a escolha. */
export function SeniorOptionsSheet({ onClose, onSelect }: { onClose: () => void; onSelect: (id: SeniorOptionId) => void }) {
  return (
    <ManagementDialog title="Opções" variant="sheet" skin="rota" onClose={onClose}>
      <div className="nvu-senior-sheet" data-testid="senior-options-sheet">
        {GROUPS.map(group => (
          <section className="nvu-senior-group" aria-label={group.title} key={group.title}>
            <h3>{group.title}</h3>
            {group.options.map(({ id, label, hint, icon: Icon, tone }) => (
              <button type="button" key={id} className="nvu-senior-action" data-action={id} data-tone={tone} onClick={() => { onClose(); onSelect(id); }}>
                <Icon size={18} strokeWidth={1.7} aria-hidden="true" />
                <span><strong>{label}</strong><small>{hint}</small></span>
                <span className="nvu-op-sheet-arrow"><ChevronRight size={18} strokeWidth={2} /></span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </ManagementDialog>
  );
}
