import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAutomaticOperations } from "../../contexts/AutomaticOperationsProvider";
import { OperationalQueuesManager } from "../admin/OperationalQueuesManager";
import { queueError } from "../operations/OperationalQueueUI";
import type {
  DriverQueueView,
  QueueCatalog,
  OperationalQueue,
} from "../../../functions/src/operationalQueueModel";
import {
  labels,
  bodies,
  kinds,
  ordered,
  type Target,
  type FleetRule,
  type Transport,
  type Work,
} from "../../../functions/src/intelligenceModel";
import "./Intelligence.css";

type Draft = {
  name: string;
  manual: boolean;
  targets: Target[];
  types: Transport[];
  fleet: Record<Transport, FleetRule>;
  audience: "all" | "selected" | "new";
  driverIds: string[];
  newcomers: boolean;
  repeat: boolean;
  operations: Work[];
  order: "alternate" | "group" | "manual";
  step: number;
};
const toggle = <T,>(list: T[], v: T) =>
  list.includes(v) ? list.filter((t) => t !== v) : [...list, v];
const pad = (v: number) => String(v).padStart(2, "0");
const move = <T,>(items: T[], i: number, d: number) => {
  const list = [...items];
  list.splice(i + d, 0, ...list.splice(i, 1));
  return list;
};
const count = (n: number) => (n === 1 ? "1 operação" : n + " operações");
function NumberBox({
  label,
  value,
  onChange,
  stepper = false,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  stepper?: boolean;
}) {
  return (
    <div className="ni-number">
      {stepper && (
        <button
          aria-label={"Diminuir " + label}
          disabled={value <= 1}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
      )}
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        value={value || ""}
        onFocus={(e) => e.target.select()}
        onChange={(e) =>
          onChange(Number(e.target.value.replace(/\D/g, "").slice(0, 4)))
        }
        onBlur={() => {
          if (!value) onChange(1);
        }}
      />
      {stepper && (
        <button
          aria-label={"Aumentar " + label}
          disabled={value >= 9999}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      )}
    </div>
  );
}
function Pick({
  title,
  hint,
  yes,
  onClick,
}: {
  title: string;
  hint?: string;
  yes: boolean;
  onClick: () => void;
}) {
  return (
    <button className="ni-row" aria-pressed={yes} onClick={onClick}>
      <span>
        {title}
        {hint && <small>{hint}</small>}
      </span>
      <i>{yes && <Check size={15} />}</i>
    </button>
  );
}
function MissionFleet({
  queue,
  catalog,
  save,
}: {
  queue: OperationalQueue;
  catalog: QueueCatalog;
  save: (action: string, input: object) => void;
}) {
  const [fleet, change] = useState(queue.mission!.fleet);
  const selected = kinds.filter((k) => !!fleet[k]);
  return (
    <details>
      <summary>Veículos por tipo</summary>
      <p>As mudanças valem para as próximas operações.</p>
      {selected.map((k) => {
        const rule = fleet[k]!;
        const ids = rule.vehicles.filter((id) =>
          catalog.vehicles.some((v) => v.id === id),
        );
        const set = (patch: Partial<FleetRule>) =>
          change({ ...fleet, [k]: { ...rule, vehicles: ids, ...patch } });
        return (
          <div key={k}>
            <h3>{labels[k]}</h3>
            {catalog.vehicles.map((v) => (
              <Pick
                key={v.id}
                title={v.name}
                yes={ids.includes(v.id)}
                onClick={() => set({ vehicles: toggle(ids, v.id) })}
              />
            ))}
            {ids.length > 1 && (
              <Pick
                title="Permanência no veículo"
                yes={!!rule.minimum}
                onClick={() => set({ minimum: rule.minimum ? 0 : 3 })}
              />
            )}
            {ids.length > 1 && !!rule.minimum && (
              <div className="ni-row">
                Operações para trocar
                <NumberBox
                  stepper
                  label={labels[k] + " meta"}
                  value={rule.minimum}
                  onChange={(minimum) => set({ minimum })}
                />
              </div>
            )}
          </div>
        );
      })}
      <button
        className="ni-link"
        onClick={() => save("missionFleet", { queueId: queue.id, fleet })}
      >
        Salvar veículos
      </button>
    </details>
  );
}
function Shift({
  index,
  total,
  change,
}: {
  index: number;
  total: number;
  change: (d: number) => void;
}) {
  return (
    <div className="ni-move">
      <button
        aria-label={"Subir " + (index + 1)}
        disabled={!index}
        onClick={() => change(-1)}
      >
        <ArrowUp size={17} />
      </button>
      <button
        aria-label={"Descer " + (index + 1)}
        disabled={index === total - 1}
        onClick={() => change(1)}
      >
        <ArrowDown size={17} />
      </button>
    </div>
  );
}
function initial(cat: QueueCatalog, manual: boolean, bus: boolean): Draft {
  const queues = cat.settings.queues.filter(
    (q) => q.mission && q.state !== "archived",
  );
  const prev = queues.at(-1);
  let n = queues.length + 1;
  while (cat.folders.some((f) => f.name === "Missão " + pad(n))) n++;
  const fleet = {} as Draft["fleet"];
  for (const kind of kinds) {
    const rule = queues
      .slice()
      .reverse()
      .find((q) => q.mission?.fleet[kind])?.mission?.fleet[kind];
    fleet[kind] = {
      vehicles: rule
        ? rule.vehicles.filter((id) => cat.vehicles.some((v) => v.id === id))
        : cat.vehicles.length === 1
          ? [cat.vehicles[0].id]
          : [],
      minimum: rule?.minimum || 0,
    };
  }
  return {
    manual,
    step: 1,
    types: bus ? ["onibus"] : [],
    targets: bus ? [target("onibus", "Passageiros")] : [],
    fleet,
    name: "Missão " + pad(n),
    audience:
      prev?.audience === "selected" && !prev.driverIds.length
        ? "new"
        : prev?.audience || "all",
    driverIds:
      prev?.driverIds.filter((id) => cat.drivers.some((d) => d.id === id)) ||
      [],
    newcomers: prev?.mission?.newcomers ?? true,
    repeat: !!cat.settings.plan?.repeat,
    order: manual ? "manual" : "alternate",
    operations: [],
  };
}
function target(kind: Transport, item: string): Target {
  return {
    kind,
    item,
    count: 1,
    trips: kind === "carreta" ? 12 : kind === "truck" ? 6 : 8,
    days: kind === "carreta" ? 4 : kind === "truck" ? 2 : 3,
  };
}
const headings = [
  "",
  "Quais tipos de transporte?",
  "Quais veículos autorizar?",
  "Quais modelos e reboques?",
  "Quem recebe a missão?",
  "Quantas operações de cada?",
  "Viagens e prazo",
  "Organize sua missão",
  "Ao concluir o plano",
  "Revise sua missão",
];
const hints = [
  "",
  "Combine os tipos na mesma missão.",
  "Escolha uma vez por tipo. Vários motoristas podem usar o mesmo modelo.",
  "Inclua apenas os itens desta missão.",
  "Cada motorista avança no próprio ritmo.",
  "Defina quantas vezes cada item entra nesta missão.",
  "A meta e o prazo em dias valem para cada operação da linha.",
  "Todas as operações ficam em uma só sequência.",
  "Esta regra vale para o plano inteiro.",
  "Ao ativar, cada motorista recebe a próxima operação em Trabalhos.",
];
type Page = "home" | "edit" | "progress" | "missions";
export function Intelligence({
  companyName,
  bus,
  onVoice,
}: {
  companyName: string;
  bus: boolean;
  onVoice: () => void;
}) {
  const api = useAutomaticOperations(),
    navigate = useNavigate();
  const [catalog, setCatalog] = useState<QueueCatalog>(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [page, setPage] = useState<Page>("home"),
    [legacy, setLegacy] = useState(false);
  const [progress, setProgress] = useState<DriverQueueView>(),
    [asset, setAsset] = useState<Transport>(),
    [model, setModel] = useState("");
  const [enable, setEnable] = useState(false),
    [approved, setApproved] = useState(false);
  const [all, setAll] = useState(false);
  const key = "nvu.intelligence.v1." + api.scopeKey;
  const [draft, setDraft] = useState<Draft | null>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || "null");
    } catch {
      return null;
    }
  });
  const lock = useRef(false),
    root = useRef<HTMLElement>(null);
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(queueError(e));
      toast.error(queueError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  const load = useCallback(async () => {
    const c = await api.loadCatalog();
    setCatalog(c);
    return c;
  }, [api.loadCatalog]);
  useEffect(() => {
    void run(loadPage);
    async function loadPage() {
      await load();
    }
  }, [run, load]);
  useEffect(() => {
    try {
      if (draft) localStorage.setItem(key, JSON.stringify(draft));
      else localStorage.removeItem(key);
    } catch {
      /* Keep the current draft in memory. */
    }
  }, [draft, key]);
  useEffect(() => {
    root.current?.scrollIntoView({ block: "start" });
    setAll(false);
    setAsset(undefined);
    setError("");
  }, [page, draft?.step]);
  if (!catalog)
    return (
      <section className="nvu-ni">
        <h2>NVU Intelligence</h2>
        <p>{error || "Conferindo sua empresa…"}</p>
        {error && (
          <button
            onClick={() =>
              run(async () => {
                await load();
              })
            }
          >
            Atualizar
          </button>
        )}
      </section>
    );
  const cat = catalog,
    queues = cat.settings.queues.filter(
      (q) => q.mission && q.state !== "archived",
    );
  const active = queues.filter((q) => q.state === "active");
  const folder = (q: OperationalQueue) =>
    cat.folders.find((f) => f.id === q.folderId);
  const display = (t: Work) =>
    t.kind === "carreta"
      ? cat.trailers?.find((r) => r.id === t.item)?.name || "Confira o reboque"
      : t.item;
  const save = (action: string, input: object) =>
    api.save({ action, ...input, expectedRevision: cat.configRevision });
  const update = (action: string, input: object) =>
    run(async () => {
      await save(action, input);
      setProgress(undefined);
      await load();
      toast.success("Alterações salvas.");
    });
  const start = (manual: boolean) => {
    setDraft(initial(cat, manual, bus));
    setPage("edit");
  };
  const shortcut = (name: string, desc: string, onClick: () => void) => (
    <button className="ni-row" onClick={onClick}>
      <span>
        {name}
        <small>{desc}</small>
      </span>
      <ChevronRight size={18} />
    </button>
  );
  const goHome = () => {
    setPage("home");
    setProgress(undefined);
  };
  const pageHome = (
    <>
      <div className="ni-eyebrow">
        <Sparkles size={15} /> Assistente de gestão
      </div>
      <h2>{queues.length ? "Plano logístico" : "Vamos montar seu plano?"}</h2>
      <p>
        {companyName} · {cat.vehicles.length} veículos ·{" "}
        {cat.trailers?.length || 0} reboques · {cat.drivers.length} motoristas
      </p>
      {!cat.vehicles.length && (
        <p>Cadastre o primeiro veículo durante a criação da missão.</p>
      )}
      {queues.length > 0 && (
        <div className="ni-card">
          {shortcut(
            "Missões",
            active.length + " de " + queues.length + " ativas",
            () => setPage("missions"),
          )}
          {shortcut(
            "Acompanhamento",
            "Progresso e decisões por motorista",
            () => setPage("progress"),
          )}
          {shortcut("Trabalhos ativos", "Abrir a Central de gestão", () =>
            navigate("/admin/trabalhos-ativos"),
          )}
        </div>
      )}
      <h3>
        {draft ? "Rascunho" : queues.length ? "Nova missão" : "Criar missão"}
      </h3>
      <div className="ni-card">
        {draft ? (
          <>
            {shortcut("Continuar " + draft.name, "Etapa " + draft.step, () =>
              setPage("edit"),
            )}
            <button
              className="ni-link"
              onClick={() => {
                if (window.confirm("Descartar este rascunho?")) setDraft(null);
              }}
            >
              Descartar rascunho
            </button>
          </>
        ) : (
          <>
            {shortcut(
              "Criar com o Intelligence",
              "Responda uma pergunta por vez",
              () => start(false),
            )}
            {shortcut("Criar manualmente", "Monte a sequência no editor", () =>
              start(true),
            )}
          </>
        )}
      </div>
      <div className="ni-card">
        {shortcut(
          "Filas e histórico",
          "Conferir trabalhos anteriores e ajustes",
          () => setLegacy(true),
        )}
        {shortcut("Voz e avisos", "Preferências do assistente", onVoice)}
      </div>
    </>
  );
  const queuePage = (
    <>
      {queues.map((q, i) => (
        <div className="ni-card" key={q.id}>
          <div className="ni-row">
            <span>
              {folder(q)?.name}
              <small>
                {count(q.orderIds.length)} ·{" "}
                {q.state === "active" ? "Ativa" : "Pausada"}
              </small>
            </span>
            <Shift
              index={i}
              total={queues.length}
              change={(d) => {
                const ids = move(
                  queues.map((x) => x.id),
                  i,
                  d,
                );
                update("reorderQueues", {
                  queueIds: cat.settings.queues
                    .filter((x) => x.state !== "archived")
                    .map((x) => (x.mission ? ids.shift() : x.id)),
                });
              }}
            />
          </div>
          <div className="ni-move">
            <button
              onClick={() =>
                update("setState", {
                  queueId: q.id,
                  state: q.state === "active" ? "paused" : "active",
                })
              }
            >
              {q.state === "active" ? "Pausar" : "Retomar"}
            </button>
            <button
              onClick={() => {
                if (
                  window.confirm(
                    "Encerrar a missão para novas atribuições? Os trabalhos em andamento serão mantidos.",
                  )
                )
                  update("setState", { queueId: q.id, state: "archived" });
              }}
            >
              Encerrar
            </button>
          </div>
          <MissionFleet
            key={cat.configRevision}
            queue={q}
            catalog={cat}
            save={update}
          />
          <details>
            <summary>Ver sequência</summary>
            {q.orderIds.map((id, j) => (
              <div className="ni-row" key={id}>
                <span>
                  {pad(j + 1)} · {cat.contracts.find((c) => c.id === id)?.name}
                </span>
                <Shift
                  index={j}
                  total={q.orderIds.length}
                  change={(d) =>
                    update("saveQueue", {
                      queue: { ...q, orderIds: move(q.orderIds, j, d) },
                      folderToken: folder(q)?.token,
                    })
                  }
                />
              </div>
            ))}
          </details>
        </div>
      ))}
      <button className="ni-link" onClick={goHome}>
        Nova missão
      </button>
    </>
  );
  function tracking() {
    if (!progress)
      return (
        <div className="ni-card">
          {cat.drivers.length ? (
            cat.drivers.map((d) => (
              <button
                className="ni-row"
                key={d.id}
                onClick={() =>
                  run(async () => setProgress(await api.loadProgress(d.id)))
                }
              >
                {d.name}
                <ChevronRight size={16} />
              </button>
            ))
          ) : (
            <p>Aguardando o primeiro motorista.</p>
          )}
        </div>
      );
    const data = progress,
      info = data.intelligence;
    const decision = (action: string) =>
      update("driverDecision", {
        driverId: data.driverId,
        decision: action,
        viewToken: data.viewToken,
      });
    const rows = data.items.filter((r) =>
      queues.some((q) => q.id === r.queueId),
    );
    return (
      <>
        <h2>{cat.drivers.find((d) => d.id === data.driverId)?.name}</h2>
        <p>
          {info?.closed
            ? "Plano encerrado"
            : !info
              ? "Sem missão atribuída"
              : "Ciclo " +
                info.cycle +
                " · " +
                rows.filter((r) => r.state === "done").length +
                " de " +
                rows.length +
                " operações concluídas"}
        </p>
        {data.currentJob &&
          shortcut("Trabalho atual", "Conferir na Central de gestão", () =>
            navigate("/admin/trabalhos-ativos"),
          )}
        {data.reason === "review" && (
          <button className="ni-link" onClick={() => setLegacy(true)}>
            Conferir histórico
          </button>
        )}
        {info?.choice?.locked && (
          <button className="ni-link" onClick={() => decision("unlock")}>
            Liberar troca de veículo
          </button>
        )}
        {info?.closed ? (
          <button className="ni-link" onClick={() => decision("resume")}>
            Reabrir plano
          </button>
        ) : (
          !!rows.length &&
          rows.every((i) => i.state === "done") && (
            <div className="ni-card">
              {shortcut("Nova missão", "Adicionar ao plano", goHome)}
              {shortcut(
                "Reiniciar",
                "Manter o histórico e abrir outro ciclo",
                () => decision("restart"),
              )}
              {shortcut("Encerrar", "Finalizar para este motorista", () =>
                decision("close"),
              )}
            </div>
          )
        )}
        {data.queues.map((q) => (
          <div className="ni-row" key={q.id}>
            {q.name}
            <small>
              {q.done} / {q.count}
            </small>
          </div>
        ))}
      </>
    );
  }
  function editor(d: Draft) {
    const patch = (part: Partial<Draft>) => setDraft({ ...d, ...part });
    const steps = d.manual
      ? [1, 2, 3, 5, 7, 4, 8, 9]
      : [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const step = d.step,
      idx = steps.indexOf(step),
      manual = d.manual;
    const selected = d.targets.filter((t) => d.types.includes(t.kind));
    const total = selected.reduce((n, t) => n + t.count, 0);
    const targetsValid =
      selected.every(
        (t) =>
          t.count && t.trips && t.days && display(t) !== "Confira o reboque",
      ) &&
      total > 0 &&
      total <= 450;
    const allowed =
      d.types.length > 0 &&
      d.types.every(
        (k) =>
          d.fleet[k].vehicles.length > 0 &&
          d.fleet[k].vehicles.every((id) =>
            cat.vehicles.some((v) => v.id === id),
          ),
      );
    const audienceOK =
      d.audience === "all"
        ? !!cat.drivers.length || d.newcomers
        : d.audience === "new" || !!d.driverIds.length;
    const itemsOK = d.types.every((k) => selected.some((t) => t.kind === k));
    const valid = [
      false,
      !!d.types.length,
      allowed,
      itemsOK,
      audienceOK,
      targetsValid,
      targetsValid,
      !!d.name.trim() && !!d.operations.length,
      true,
      allowed &&
        itemsOK &&
        targetsValid &&
        audienceOK &&
        !!d.name.trim() &&
        !!d.operations.length &&
        (!enable || approved),
    ][step];
    const totals = step >= 7 ? d.operations : selected;
    const trips = totals.reduce(
      (sum, t) => sum + t.trips * ("count" in t ? Number(t.count) : 1),
      0,
    );
    const changeTarget = (t: Target, part: Partial<Target>) =>
      patch({
        targets: d.targets.map((a) => (a === t ? { ...a, ...part } : a)),
        operations:
          part.count !== undefined
            ? []
            : d.operations.map((a) =>
                a.item === t.item && a.kind === t.kind ? { ...a, ...part } : a,
              ),
      });
    const setRule = (k: Transport, partial: Partial<FleetRule>) =>
      patch({ fleet: { ...d.fleet, [k]: { ...d.fleet[k], ...partial } } });
    const select = (kind: Transport, item: string) => {
      const found = selected.find((t) => t.kind === kind && t.item === item);
      patch({
        targets: found
          ? d.targets.filter((t) => t !== found)
          : [...d.targets, target(kind, item)],
        operations: [],
      });
    };
    const changeOrder = (operations: Work[]) =>
      patch({ operations, order: "manual" });
    const add = (kind: Transport, isTrailer: boolean) =>
      asset === kind ? (
        <div className="ni-add">
          <input
            placeholder={isTrailer ? "Nome do reboque" : "Nome do veículo"}
            maxLength={80}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <button
            disabled={!model.trim()}
            onClick={() =>
              run(async () => {
                await save("newModel", {
                  asset: isTrailer ? "trailer" : "vehicle",
                  name: model.trim(),
                });
                const current = await load(),
                  added = (
                    isTrailer ? current.trailers : current.vehicles
                  )?.find((row) => row.name === model.trim());
                if (added) {
                  if (isTrailer) select(kind, added.id);
                  else
                    setRule(kind, {
                      vehicles: [...d.fleet[kind].vehicles, added.id],
                    });
                }
                setAsset(undefined);
              })
            }
          >
            Salvar
          </button>
        </div>
      ) : (
        <button
          className="ni-link"
          onClick={() => {
            setModel("");
            setAsset(kind);
          }}
        >
          <Plus size={15} />
          Cadastrar {isTrailer ? "reboque" : "veículo"}
        </button>
      );
    function submit() {
      void run(async () => {
        const prep = await api.loadPreparation();
        if (!prep.enabled) {
          if (!prep.ready) {
            setLegacy(true);
            throw new Error(
              "Confira as pendências da empresa antes de ativar.",
            );
          }
          if (!approved) {
            setEnable(true);
            return;
          }
          await api.enableOperationalCommands();
          if (!(await api.loadPreparation()).enabled)
            throw new Error("A habilitação não foi confirmada.");
        }
        await save("saveMission", {
          name: d.name.trim(),
          fleet: d.fleet,
          operations: d.operations,
          audience: d.audience === "all" && d.newcomers ? "all" : "selected",
          driverIds:
            d.audience === "new"
              ? []
              : d.audience === "all"
                ? cat.drivers.map((m) => m.id)
                : d.driverIds,
          newcomers: d.audience === "new" || d.newcomers,
          repeat: d.repeat,
        });
        setDraft(null);
        setEnable(false);
        setApproved(false);
        goHome();
        toast.success("Missão ativada.");
        await load();
      });
    }
    const next = () =>
      step === 9
        ? submit()
        : patch({
            step: steps[idx + 1],
            ...((step === 6 || (step === 5 && manual)) && !d.operations.length
              ? { operations: ordered(selected, d.order === "alternate") }
              : {}),
          });
    const sequence = (edit: boolean) => (
      <div className="ni-card">
        {d.operations.slice(0, all ? undefined : 3).map((t, i) => (
          <div className="ni-row" key={i}>
            <b>{pad(i + 1)}</b>
            <span>
              {labels[t.kind]} · {display(t)}
              <small>
                {t.trips} viagens · {t.days} dias
              </small>
            </span>
            {edit && (
              <Shift
                index={i}
                total={d.operations.length}
                change={(delta) => changeOrder(move(d.operations, i, delta))}
              />
            )}
            {edit && manual && (
              <button
                aria-label={"Duplicar " + (i + 1)}
                disabled={total >= 450}
                onClick={() => {
                  const ops = d.operations.slice();
                  ops.splice(i, 0, { ...t });
                  patch({
                    operations: ops,
                    targets: d.targets.map((x) =>
                      x.kind === t.kind && x.item === t.item
                        ? { ...x, count: x.count + 1 }
                        : x,
                    ),
                  });
                }}
              >
                <Copy size={15} />
              </button>
            )}
          </div>
        ))}
        {d.operations.length > 3 && (
          <button className="ni-link" onClick={() => setAll(!all)}>
            {all ? "Recolher" : "Ver todas as operações"}
          </button>
        )}
      </div>
    );
    return (
      <>
        <div className="ni-row">
          <button
            aria-label="Voltar"
            onClick={() => (idx ? patch({ step: steps[idx - 1] }) : goHome())}
          >
            <ArrowLeft />
          </button>
          <h3>{manual ? "Criar manualmente" : "Criar com o Intelligence"}</h3>
          <button aria-label="Salvar rascunho e sair" onClick={goHome}>
            <X size={19} />
          </button>
        </div>
        <progress max={steps.length} value={idx + 1} />
        <div className="ni-eyebrow">
          Etapa {pad(idx + 1)} / {pad(steps.length)}
        </div>
        <h2>
          {manual && step === 5 ? "Operações, viagens e prazo" : headings[step]}
        </h2>
        <p>{hints[step]}</p>
        {step === 1 && (
          <div className="ni-card">
            {kinds
              .filter((k) => !bus || k === "onibus")
              .map((k) => (
                <Pick
                  key={k}
                  title={labels[k]}
                  hint={
                    {
                      truck: "Baú e carga aberta",
                      carreta: "Reboques cadastrados",
                      onibus: "Passageiros",
                    }[k]
                  }
                  yes={d.types.includes(k)}
                  onClick={() =>
                    patch({
                      types: toggle(d.types, k),
                      operations: [],
                      targets:
                        k === "onibus" &&
                        !d.types.includes(k) &&
                        !d.targets.some((t) => t.kind === k)
                          ? [...d.targets, target(k, "Passageiros")]
                          : d.targets,
                    })
                  }
                />
              ))}
          </div>
        )}
        {step === 2 &&
          d.types.map((k) => {
            const rule = d.fleet[k];
            return (
              <div key={k}>
                <h3>{labels[k]}</h3>
                <div className="ni-card">
                  {cat.vehicles.map((v) => (
                    <Pick
                      key={v.id}
                      title={v.name}
                      yes={rule.vehicles.includes(v.id)}
                      onClick={() =>
                        setRule(k, { vehicles: toggle(rule.vehicles, v.id) })
                      }
                    />
                  ))}
                  {add(k, false)}
                </div>
                {rule.vehicles.length > 1 && (
                  <div className="ni-card">
                    <Pick
                      title="Permanência no veículo"
                      hint="Opcional · por motorista"
                      yes={!!rule.minimum}
                      onClick={() =>
                        setRule(k, { minimum: rule.minimum ? 0 : 3 })
                      }
                    />
                    {!!rule.minimum && (
                      <div className="ni-row">
                        Operações para trocar
                        <NumberBox
                          label={labels[k] + " meta"}
                          value={rule.minimum}
                          onChange={(minimum) => setRule(k, { minimum })}
                          stepper
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        {step === 3 &&
          d.types.map((k) => (
            <div key={k}>
              <h3>{k === "carreta" ? "Reboques" : labels[k]}</h3>
              <div className="ni-card">
                {(k === "carreta"
                  ? cat.trailers || []
                  : (k === "truck" ? bodies : ["Passageiros"]).map((name) => ({
                      name,
                      id: name,
                    }))
                ).map((t) => (
                  <Pick
                    key={t.id}
                    title={t.name}
                    yes={selected.some((x) => x.kind === k && x.item === t.id)}
                    onClick={() => select(k, t.id)}
                  />
                ))}
                {k === "carreta" && add(k, true)}
              </div>
            </div>
          ))}
        {step === 4 && (
          <>
            <div className="ni-card">
              {(["all", "selected", "new"] as const).map((v, i) => (
                <Pick
                  key={v}
                  title={
                    [
                      "Todos os motoristas",
                      "Selecionar motoristas",
                      "Somente novos motoristas",
                    ][i]
                  }
                  yes={d.audience === v}
                  onClick={() => patch({ audience: v })}
                />
              ))}
            </div>
            {d.audience === "selected" && (
              <div className="ni-card">
                {cat.drivers.map((m) => (
                  <Pick
                    key={m.id}
                    title={m.name}
                    yes={d.driverIds.includes(m.id)}
                    onClick={() =>
                      patch({ driverIds: toggle(d.driverIds, m.id) })
                    }
                  />
                ))}
              </div>
            )}
            {d.audience !== "new" && (
              <Pick
                title="Incluir novos aprovados"
                yes={d.newcomers}
                onClick={() => patch({ newcomers: !d.newcomers })}
              />
            )}
          </>
        )}
        {(step === 5 || step === 6) &&
          d.types.map((k) => (
            <div key={k}>
              <div className="ni-row">
                <h3>{k === "carreta" ? "Reboques" : labels[k]}</h3>
                <small>
                  {step === 5 && !manual ? "Operações" : "Viagens　 Dias"}
                </small>
              </div>
              <div className="ni-card">
                {selected
                  .filter((t) => t.kind === k)
                  .map((t) => (
                    <React.Fragment key={t.item}>
                      {step === 5 && (
                        <div className="ni-row">
                          <span>{display(t)}</span>
                          <NumberBox
                            stepper
                            value={t.count}
                            label={labels[k] + " " + display(t) + " operações"}
                            onChange={(count) => changeTarget(t, { count })}
                          />
                        </div>
                      )}
                      {(step === 6 || manual) && (
                        <div className="ni-row">
                          <span>
                            {manual ? "Viagens e dias" : display(t)}
                            {!manual && <small>{count(t.count)}</small>}
                          </span>
                          <NumberBox
                            label={labels[k] + " " + display(t) + " viagens"}
                            value={t.trips}
                            onChange={(trips) => changeTarget(t, { trips })}
                          />
                          <NumberBox
                            label={labels[k] + " " + display(t) + " dias"}
                            value={t.days}
                            onChange={(days) => changeTarget(t, { days })}
                          />
                        </div>
                      )}
                    </React.Fragment>
                  ))}
              </div>
            </div>
          ))}
        {step === 7 && (
          <>
            <label>
              Nome da missão
              <input
                maxLength={80}
                value={d.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <div className="ni-tabs">
              {(["alternate", "group", "manual"] as const).map((order, i) => (
                <button
                  key={order}
                  aria-pressed={d.order === order}
                  onClick={() =>
                    patch({
                      order,
                      operations:
                        order === "manual"
                          ? d.operations
                          : ordered(selected, order === "alternate"),
                    })
                  }
                >
                  {["Alternar", "Agrupar", "Ordenar"][i]}
                </button>
              ))}
            </div>
            <h3>Sequência</h3>
            {sequence(true)}
          </>
        )}
        {step === 8 && (
          <div className="ni-card">
            <Pick
              title="Avisar a gestão"
              hint="Aguardar uma decisão após a última missão."
              yes={!d.repeat}
              onClick={() => patch({ repeat: false })}
            />
            <Pick
              title="Repetir automaticamente"
              hint="Começar outro ciclo e preservar o histórico."
              yes={d.repeat}
              onClick={() => patch({ repeat: true })}
            />
          </div>
        )}
        {step === 9 && (
          <>
            <h3>{d.name}</h3>
            {sequence(false)}
            <details>
              <summary>Veículos e distribuição</summary>
              {d.types.map((k) => (
                <p key={k}>
                  {labels[k]} ·{" "}
                  {cat.vehicles
                    .filter((v) => d.fleet[k].vehicles.includes(v.id))
                    .map((v) => v.name)
                    .join(", ")}
                  {d.fleet[k].minimum && d.fleet[k].vehicles.length > 1
                    ? " · Troca após " + count(d.fleet[k].minimum)
                    : ""}
                </p>
              ))}
              <p>
                {d.audience === "new"
                  ? "Novos aprovados"
                  : (d.audience === "selected"
                      ? d.driverIds.length + " selecionados"
                      : "Todos os atuais") +
                    (d.newcomers ? " e novos aprovados" : "")}{" "}
                · {d.repeat ? "Repetir plano" : "Avisar gestão"}
              </p>
            </details>
            {enable && (
              <Pick
                title="Habilitar comandos operacionais"
                hint="A empresa passará a confirmar os trabalhos pelo servidor. Necessário para a primeira ativação."
                yes={approved}
                onClick={() => setApproved(!approved)}
              />
            )}
          </>
        )}
        {step >= 5 && (
          <div className="ni-row">
            <b>1 missão</b>
            <small>
              {count(total)}
              {step >= 6 || manual ? " · " + trips + " viagens" : ""}
            </small>
          </div>
        )}
        {total > 450 && (
          <p role="alert">
            Máximo de 450 operações por gravação. Reduza a quantidade.
          </p>
        )}
        <button className="ni-primary" onClick={next} disabled={!valid}>
          <ArrowRight size={18} />
          {step === 9 ? "Ativar missão" : "Continuar"}
        </button>
      </>
    );
  }
  return (
    <section ref={root} className="nvu-ni nvu-central-page" aria-busy={busy}>
      <fieldset disabled={busy}>
        {page !== "edit" && (
          <div className="ni-row">
            {page !== "home" && (
              <button
                aria-label="Voltar"
                onClick={() => (progress ? setProgress(undefined) : goHome())}
              >
                <ArrowLeft />
              </button>
            )}
            <h3>
              {page === "home"
                ? "NVU Intelligence"
                : page === "progress"
                  ? "Acompanhamento"
                  : "Missões"}
            </h3>
          </div>
        )}
        {page === "home"
          ? pageHome
          : page === "progress"
            ? tracking()
            : page === "missions"
              ? queuePage
              : draft && editor(draft)}
        {error && (
          <>
            <p role="alert">{error}</p>
            <button
              className="ni-link"
              onClick={() =>
                run(async () => {
                  await load();
                  setProgress(undefined);
                })
              }
            >
              Atualizar dados
            </button>
          </>
        )}
      </fieldset>
      {busy && <progress aria-label="Atualizando" />}
      {legacy && (
        <OperationalQueuesManager
          onClose={() => {
            setLegacy(false);
            void run(async () => {
              await load();
            });
          }}
        />
      )}
    </section>
  );
}
