import { ModalSelect } from "../../components/ui/ModalSelect";
import React, { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useOperationalStore } from "../../context/AppContext";
import { useCompanyStore } from "../../context/CompanyContext";
import { isTrailerlessSimulator } from "../../lib/resolveSimulator";
import { X, Trash2, Plus, Lock, Pencil, Package, Folder, ListChecks, Route, Minus, Target, Check } from "lucide-react";
import { GestaoThemeMarker, useGestaoPortrait, gxRoot } from "../../components/common/GestaoThemeMarker";
import "../../styles/GestaoPortrait.css";
import "./ManageContract.css";

export default function ManageContract() {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();
  
  const { companies, activeCompanyId } = useCompanyStore();
  const {
    contracts,
    sequences,
    createContract,
    updateContract,
    trailers,
    simulators,
  } = useOperationalStore();
  
  const activeCompany = companies.find((c) => c.id === activeCompanyId);
  // 1.0.707: em pé, o formulário usa o visual da gestão e mostra no topo qual operação está sendo editada.
  const gestaoPortrait = useGestaoPortrait();
  const editingContract = id ? contracts.find((contract) => contract.id === id) : undefined;

  // Form state
  const [name, setName] = useState("");
  const [simulator, setSimulator] = useState(activeCompany?.simulatorName || "Euro Truck Simulator 2");
  const [trailerId, setTrailerId] = useState("");
  const [deadlineDays, setDeadlineDays] = useState(7);
  const [mode, setMode] = useState<"simple" | "detailed">("simple");
  const [totalDeliveries, setTotalDeliveries] = useState(1);
  const [selectedSequenceId, setSelectedSequenceId] = useState<string>("");
  const trailerlessSimulator = isTrailerlessSimulator(simulator, simulators as unknown[]);

  // Detailed mode state
  const [deliveries, setDeliveries] = useState<
    { origin: string; destination: string }[]
  >([{ origin: "", destination: "" }]);

  useEffect(() => {
    if (activeCompany?.simulatorName && !id) {
      setSimulator(activeCompany.simulatorName);
    }
  }, [activeCompany, id]);

  useEffect(() => {
    if (trailerlessSimulator && trailerId) {
      setTrailerId("");
    }
  }, [trailerlessSimulator, trailerId]);

  useEffect(() => {
    if (id) {
      const contract = contracts.find((c) => c.id === id);
      if (contract) {
        setName(contract.name);
        setSimulator(contract.simulator);
        setTrailerId(contract.trailerId || "");
        setDeadlineDays(contract.deadlineDays || 1);
        setMode(contract.mode);
        setTotalDeliveries(contract.totalDeliveries || 1);
        setSelectedSequenceId(contract.sequenceId || "");
        if (contract.deliveries && contract.deliveries.length > 0) {
          setDeliveries(
            contract.deliveries.map((d) => ({
              origin: d.origin,
              destination: d.destination,
            })),
          );
        }
      }
    }
  }, [id, contracts]);

  const handleAddDelivery = () => {
    setDeliveries((prev) => [...prev, { origin: "", destination: "" }]);
  };

  const handleUpdateDelivery = (
    index: number,
    field: "origin" | "destination",
    value: string,
  ) => {
    const updated = [...deliveries];
    updated[index][field] = value;
    setDeliveries(updated);
  };

  const handleRemoveDelivery = (index: number) => {
    setDeliveries((prev) => prev.filter((_, i) => i !== index));
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isSubmitting) return;

    const actualTotal =
      mode === "detailed"
        ? deliveries.filter((d) => d.origin && d.destination).length
        : totalDeliveries;
    if (actualTotal === 0) return;

    setIsSubmitting(true);
    
    try {
      if (id) {
        const existingContract = contracts.find((c) => c.id === id);
        await updateContract(id, {
          name,
          simulator,
          trailerId: trailerlessSimulator ? null : trailerId || null,
          deadlineDays,
          mode,
          totalDeliveries: actualTotal,
          deliveries: mode === "detailed" ? deliveries.filter((d) => d.origin && d.destination).map((d) => ({ ...d, id: ("id" in d) ? (d as any).id : crypto.randomUUID() })) : [],
          sequenceId: selectedSequenceId || null,
          sequenceOrder: selectedSequenceId ? (selectedSequenceId === existingContract?.sequenceId ? existingContract.sequenceOrder : 999) : null,
        });
      } else {
        await createContract({
          companyId: activeCompanyId || "",
          name,
          simulator,
          trailerId: trailerlessSimulator ? null : trailerId || null,
          deadlineDays,
          mode,
          totalDeliveries: actualTotal,
          deliveries: mode === "detailed" ? deliveries.filter((d) => d.origin && d.destination).map((d) => ({ ...d, id: ("id" in d) ? (d as any).id : crypto.randomUUID() })) : [],
          sequenceId: selectedSequenceId || null,
          sequenceOrder: selectedSequenceId ? 999 : null,
        });
      }
      
      // Navigate back after success
      navigate("/admin/fleet", { state: { activeTab: "contracts" } });
    } catch (error) {
      console.error(error);
    } finally {
      setIsSubmitting(false);
    }
  };

  const closeForm = () => navigate("/admin/fleet", { state: { activeTab: "contracts" } });
  const validRoutes = deliveries.filter((d) => d.origin && d.destination).length;
  const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const goalText = mode === "simple"
    ? `${plural(totalDeliveries || 0, "entrega", "entregas")} em até ${plural(deadlineDays || 0, "dia", "dias")}, sem rota fixa.`
    : `${plural(validRoutes, "rota definida", "rotas definidas")} em até ${plural(deadlineDays || 0, "dia", "dias")}.`;

  const stepper = (
    label: string,
    value: number,
    setValue: (next: number) => void,
    testId: string,
  ) => (
    <div className="nvu-opf-field">
      <span className="nvu-opf-label" id={`${testId}-label`}>{label}</span>
      <div className="nvu-opf-stepper" role="group" aria-labelledby={`${testId}-label`}>
        <button type="button" aria-label={`Diminuir ${label.toLowerCase()}`} disabled={value <= 1}
          onClick={() => setValue(Math.max(1, (value || 1) - 1))}><Minus size={20} strokeWidth={1.8} /></button>
        <input type="number" inputMode="numeric" required min={1} value={value || ""} data-testid={testId}
          aria-labelledby={`${testId}-label`} onChange={(e) => setValue(Number(e.target.value))} />
        <button type="button" aria-label={`Aumentar ${label.toLowerCase()}`}
          onClick={() => setValue((value || 0) + 1)}><Plus size={20} strokeWidth={1.8} /></button>
      </div>
    </div>
  );

  // 1.0.707: layout aprovado — cabeçalho com o simulador, campos em cartões chanfrados,
  // modo em botões segmentados, contadores de prazo/entregas e resumo da meta.
  return (
    <div className="nvu-form-page nvu-contract-form nvu-gx-scope nvu-opf min-h-[calc(100vh-64px)] font-sans pb-8 w-full box-border" data-gx-root={gxRoot(gestaoPortrait)}>
      {gestaoPortrait && <GestaoThemeMarker />}
      <form onSubmit={handleSubmit} className="nvu-opf-wrap" aria-label={id ? `Editar operação ${editingContract?.name || name}` : "Nova operação"}>
        <header className="nvu-opf-hero nvu-opf-card">
          <svg className="nvu-opf-map" viewBox="0 0 220 120" aria-hidden="true" preserveAspectRatio="xMaxYMid slice">
            <g className="nvu-opf-map-streets" fill="none" strokeWidth="1">
              <path d="M20 120 L120 0 M70 120 L170 0 M120 120 L220 0 M0 30 L220 70 M0 80 L220 120 M40 0 L220 40" />
              <path d="M95 20 h28 v18 h-28z M150 62 h24 v16 h-24z M60 70 h22 v20 h-22z M168 18 h20 v14 h-20z" />
            </g>
            <path className="nvu-opf-map-route" d="M84 96 C104 96 110 78 128 72 C146 66 152 68 162 60 C172 52 176 42 188 34" fill="none" strokeWidth="2.2" strokeDasharray="5 6" strokeLinecap="round" />
            <circle className="nvu-opf-map-dot" cx="84" cy="96" r="6" fill="none" strokeWidth="2.2" />
            <circle className="nvu-opf-map-dot-in" cx="84" cy="96" r="2" />
            <path className="nvu-opf-map-pin" d="M190 6 c-8 0 -14 6 -14 14 c0 10 14 22 14 22 s14 -12 14 -22 c0 -8 -6 -14 -14 -14z" fill="none" strokeWidth="2.2" />
            <circle className="nvu-opf-map-pin" cx="190" cy="20" r="4.5" fill="none" strokeWidth="2.2" />
          </svg>
          <div className="nvu-opf-hero-text">
            <h1 className="nvu-opf-title">{id ? "Editar operação" : "Nova operação"}</h1>
            <p className="nvu-opf-sim">
              <Lock size={17} strokeWidth={1.8} aria-hidden="true" />
              <strong>{simulator}</strong>
              <span aria-hidden="true">·</span>
              <span>Simulador automático</span>
            </p>
          </div>
          <button type="button" className="nvu-opf-close" aria-label="Fechar" onClick={closeForm}>
            <X size={24} strokeWidth={1.8} />
          </button>
        </header>

        <section className="nvu-opf-card nvu-opf-section">
          <label className="nvu-opf-field">
            <span className="nvu-opf-label">Nome da operação</span>
            <span className="nvu-opf-input">
              <input type="text" required value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Entrega de Grãos Safra 2024" />
              <Pencil size={20} strokeWidth={1.6} aria-hidden="true" />
            </span>
          </label>
          <div className={`nvu-opf-grid${trailerlessSimulator ? " is-single" : ""}`}>
            {!trailerlessSimulator && (
              <div className="nvu-opf-field">
                <span className="nvu-opf-label">Reboque padrão</span>
                <ModalSelect title="Reboque padrão" className="nvu-opf-select"
                  icon={<Package size={20} strokeWidth={1.6} aria-hidden="true" />}
                  value={trailerId} onChange={(e) => setTrailerId(e.target.value)}>
                  <option value="">Nenhum</option>
                  {trailers.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </ModalSelect>
              </div>
            )}
            <div className="nvu-opf-field">
              <span className="nvu-opf-label">Pasta</span>
              <ModalSelect title="Pasta da operação" className="nvu-opf-select"
                icon={<Folder size={20} strokeWidth={1.6} aria-hidden="true" />}
                value={selectedSequenceId} onChange={(e) => setSelectedSequenceId(e.target.value)}>
                <option value="">Sem pasta</option>
                {sequences.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </ModalSelect>
            </div>
          </div>
        </section>

        <section className="nvu-opf-card nvu-opf-section">
          <div className="nvu-opf-field">
            <span className="nvu-opf-label" id="nvu-opf-mode-label">Modo da operação</span>
            <div className="nvu-opf-seg" role="radiogroup" aria-labelledby="nvu-opf-mode-label">
              <button type="button" role="radio" aria-checked={mode === "simple"} onClick={() => setMode("simple")}>
                <ListChecks size={21} strokeWidth={1.7} aria-hidden="true" /> Simples
              </button>
              <button type="button" role="radio" aria-checked={mode === "detailed"} onClick={() => setMode("detailed")}>
                <Route size={21} strokeWidth={1.7} aria-hidden="true" /> Detalhado
              </button>
            </div>
          </div>
          <div className={`nvu-opf-grid${mode === "detailed" ? " is-single" : ""}`}>
            {stepper("Prazo (dias)", deadlineDays, setDeadlineDays, "nvu-opf-deadline")}
            {mode === "simple" && stepper("Entregas exigidas", totalDeliveries, setTotalDeliveries, "nvu-opf-deliveries")}
          </div>

          {mode === "detailed" && (
            <div className="nvu-opf-routes">
              <div className="nvu-opf-routes-head">
                <div>
                  <h2>Rotas da operação ({deliveries.length})</h2>
                  <p>O motorista deverá completar estas viagens específicas.</p>
                </div>
                <button type="button" className="nvu-opf-ghost" onClick={handleAddDelivery}>
                  <Plus size={16} aria-hidden="true" /> Adicionar rota
                </button>
              </div>
              {deliveries.map((delivery, index) => (
                <div key={index} className="nvu-opf-route">
                  <div className="nvu-opf-route-head">
                    <span>{index + 1}. Viagem</span>
                    {deliveries.length > 1 && (
                      <button type="button" aria-label={`Remover viagem ${index + 1}`} onClick={() => handleRemoveDelivery(index)}>
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                  <span className="nvu-opf-input">
                    <input type="text" value={delivery.origin} placeholder="Origem (Ex: São Paulo)"
                      onChange={(e) => handleUpdateDelivery(index, "origin", e.target.value)} />
                  </span>
                  <span className="nvu-opf-input">
                    <input type="text" value={delivery.destination} placeholder="Destino (Ex: Rio de Janeiro)"
                      onChange={(e) => handleUpdateDelivery(index, "destination", e.target.value)} />
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="nvu-opf-card nvu-opf-goal" aria-live="polite">
          <Target size={34} strokeWidth={1.7} aria-hidden="true" />
          <div>
            <h2>Meta da operação</h2>
            <p>{goalText}</p>
          </div>
        </section>

        <div className="nvu-opf-actions">
          <button type="button" className="nvu-opf-cancel" onClick={closeForm} disabled={isSubmitting}>Cancelar</button>
          <button type="submit" className="nvu-opf-save nvu-contract-form-save" disabled={!name.trim() || isSubmitting}>
            <Check size={20} strokeWidth={2} aria-hidden="true" />
            {isSubmitting ? "Salvando..." : (id ? "Salvar" : "Criar")}
          </button>
        </div>
      </form>
    </div>
  );
}
