import React from "react";
import { useCompanyStore } from "../../context/CompanyContext";
import { useOperationalStore } from "../../context/AppContext";
import { useDesktopLayout } from "../../hooks/useLandscapeWorkspace";

/** Só no computador: cartões de apoio que completam as páginas com pouca informação. No celular nada disto é montado. */

type Fact = readonly [label: string, value: React.ReactNode];

/** Ficha curta (rótulo à esquerda, valor à direita). Linhas sem valor não aparecem. */
export function DesktopFacts({ title, items, figures }: { title: string; items: Fact[]; figures?: Fact[] }) {
  if (!useDesktopLayout()) return null;
  return <section className="dk-facts" aria-label={title}>
    <h3>{title}</h3>
    {figures && <dl className="dk-figures">{figures.map(([label, value]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}</dl>}
    <dl>{items.filter(([, value]) => Boolean(value)).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

/** Três passos de como a função trabalha, embaixo do conteúdo. */
export function DesktopSteps({ title, steps }: { title: string; steps: (readonly [title: string, text: string])[] }) {
  if (!useDesktopLayout()) return null;
  return <section className="dk-steps" aria-label={title}>
    <h3>{title}</h3>
    <ol>{steps.map(([name, text], index) => <li key={name}><i aria-hidden="true">{index + 1}</i><span><b>{name}</b><small>{text}</small></span></li>)}</ol>
  </section>;
}

/** Ficha da própria empresa, abaixo da capa do perfil. */
export function DesktopCompanyFacts(props: { company: Record<string, any>; simulator: string }) {
  return useDesktopLayout() ? <CompanyFacts {...props} /> : null;
}

function CompanyFacts({ company, simulator }: { company: Record<string, any>; simulator: string }) {
  const { allCompanyMembers = [] } = useCompanyStore();
  const { vehicles = [], trailers = [] } = useOperationalStore();
  const drivers = allCompanyMembers.filter((member: any) => member.status === "active" && (member.roles?.includes("driver") || member.role === "driver")).length;
  return <DesktopFacts title="Dados da empresa"
    figures={[["Motoristas", drivers], ["Veículos", vehicles.length], ["Reboques", trailers.length]]}
    items={[["Proprietário", company.ownerName], ["WhatsApp", company.whatsapp], ["Simulador", simulator]]} />;
}
