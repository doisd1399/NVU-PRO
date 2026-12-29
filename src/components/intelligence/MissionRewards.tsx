import React, { useState } from "react";
import {
  Wallet,
  ChevronRight,
  Gamepad2,
  Banknote,
  Check,
  Pencil,
  Plus,
  ChevronDown,
} from "lucide-react";
import { BottomSheet } from "../ui/BottomSheet";
import { SwitchRow, Segments, Section, Stepper } from "./parts";
import { Vehicle3D } from "../fleet/VehicleType";
import {
  emptyReward,
  ordered,
  rewardRate,
  type TripReward,
  type Target,
  type Work,
} from "../../../functions/src/intelligenceModel";
import { chosenTargets, pad, type Draft } from "./missionDraft";
import "./MissionRewards.css";
export const fmt = (c: number) =>
  "R$ " +
  (c / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const game = (n: number) => n.toLocaleString("pt-BR");
const period: TripReward["freq"][] = ["Semanal", "Mensal"];
const payOf = (x: Work) => x.pay || emptyReward;
const rate = (x: Work) => rewardRate(x.pay);
const sum = <T,>(list: T[], f: (x: T) => number) =>
  list.reduce((s, x) => s + f(x), 0);
export const total = (list: { trips?: number; pay?: TripReward }[]) =>
  sum(list, (x) => (x.trips || 0) * rewardRate(x.pay));
const expand = (d: Draft) =>
  limit(d)
    ? []
    : d.step === 5
      ? d.operations
      : ordered(chosenTargets(d), false);
const decimal = (c) =>
  Math.floor(c / 100) + "," + String(c % 100).padStart(2, "0");
function TripAmount({ cents, change, warning, warn }) {
  const [manual, setManual] = useState<string | null>(null);

  const value = manual ?? (cents ? decimal(cents) : "");
  const set = (n, display = null) => {
    if (n > 1000000) {
      warn("O limite por viagem é R$ 10.000,00.");
      return;
    }
    warn("");
    setManual(display);
    change({ cents: n });
  };
  function update(e) {
    const typed = e.currentTarget.value;
    const native = e.nativeEvent;
    const inserted = native.data;
    if (!typed) {
      set(0);
      return;
    }
    if (native.inputType?.startsWith("delete") && manual === null) {
      const n = Number(typed.replace(/\D/g, ""));
      set(n);
      return;
    }
    // A comma or point typed deliberately switches to a reais and cents entry.
    if ((inserted === "," || inserted === ".") && typed === value + inserted) {
      if (manual === null && cents <= 99999)
        set(cents * 100, String(cents) + ",");
      return;
    }
    const replacement =
      typed === inserted || !value || native.inputType === "insertFromPaste";
    if (
      manual === null &&
      !replacement &&
      /^[0-9,]+$/.test(typed) &&
      typed.includes(",")
    ) {
      set(Number(typed.replace(/\D/g, "")));
      return;
    }
    const v = typed
      .trim()
      .replace(/^R\$\s*/i, "")
      .replace(/^(\d{1,2})\.(\d{3}),/, "$1$2,");
    if (/^\d+$/.test(v)) {
      set(Number(v));
      return;
    }
    const parts = /^(\d{0,5})[.,](\d{0,2})$/.exec(v);
    if (parts) {
      const n = Number(parts[1]) * 100 + Number(parts[2].padEnd(2, "0"));
      set(n, (parts[1] || "0") + "," + parts[2]);
      return;
    }
    warn("Use apenas números e até duas casas decimais.");
  }
  return (
    <div>
      <label className="fieldname" htmlFor="pay">
        Valor por viagem
      </label>
      <div className="inp">
        <b>R$</b>
        <input
          id="pay"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          placeholder="0,00"
          aria-describedby={cents ? undefined : "price-note"}
          onFocus={(e) => e.currentTarget.select()}
          onChange={update}
          onBlur={() => setManual(null)}
        />
      </div>
      {warning && (
        <small role="alert" className="gold">
          {warning}
        </small>
      )}
    </div>
  );
}
const refValue = (s) =>
  /^(?:\d{1,9}|\d{1,3}(?:\.\d{3}){1,2})$/.test(s.trim())
    ? Number(s.replaceAll(".", ""))
    : 0;
const audience = (d: Draft, drivers: number) =>
  d.audience === "new"
    ? 0
    : d.audience === "all"
      ? drivers
      : d.driverIds.length;
const trips = (n) => n + (n === 1 ? " viagem" : " viagens");
const people = (n) => n + (n === 1 ? " motorista" : " motoristas");
const limit = (d: Draft) =>
  sum(
    d.targets.filter((t) => d.types.includes(t.kind)),
    (t) => t.count,
  ) > 450;
const rulesFor = (t: Target) =>
  Array.from(
    { length: Math.max(1, Math.min(450, t.count || 1)) },
    (_, i) => t.rules?.[i] || payOf(t),
  );
const mixed = (rows: TripReward[]) =>
  rows.some(
    (x) =>
      x.floor !== rows[0].floor ||
      x.on !== rows[0].on ||
      (x.on && (x.cents !== rows[0].cents || x.freq !== rows[0].freq)),
  );
const amount = rewardRate;
export function DraftCost({ d, drivers }: { d: Draft; drivers: number }) {
  const n = audience(d, drivers),
    v = total(expand(d));
  if (!v) return null;
  return (
    <span className="teal">
      {limit(d)
        ? "Acima do limite"
        : d.step === 3
          ? "Pix " + fmt(v)
          : n
            ? "Total " + fmt(v * n)
            : fmt(v) + " por pessoa"}
    </span>
  );
}
type Configured = {
  pay: TripReward;
  rules: TripReward[];
  goals?: { trips: number; days: number };
};
/** Operações da missão ativa que a folha configura. `own`: posição da operação aberta pelo lápis (sem ela, a folha é do grupo). */
type LiveConfig = { rows: LiveRow[]; own?: number; busy: string };
function Config({
  t,
  name,
  close,
  save,
  live,
}: {
  t: Target;
  name: string;
  close: () => void;
  save: (v: Configured) => void;
  live?: LiveConfig;
}) {
  const [original] = useState(() =>
    live ? live.rows.map((r) => r.pay || emptyReward) : rulesFor(t),
  );
  const [rows, put] = useState(original),
    n = rows.length,
    own = live?.own,
    plain = !!live?.rows[0].plain;
  const [index, idx] = useState(() => own ?? (mixed(rows) ? 0 : -1));
  const [goals, setGoals] = useState({ trips: t.trips, days: t.days });
  const rule = rows[index === -1 ? (own ?? 0) : index];
  const [min, setMin] = useState(
    rule.floor ? rule.floor.toLocaleString("pt-BR") : "",
  );
  const change = (v) =>
    put((old) =>
      old.map((r, i) => (i === index || index === -1 ? { ...r, ...v } : r)),
    );
  /** Aberta por uma operação: a mesma regra vale para as outras iguais; ao desligar, cada uma volta à regra dela. */
  const same = (on: boolean) => {
    idx(on ? -1 : own!);
    put(original.map((r, i) => (on || i === own ? rule : r)));
  };
  const switchTo = (i) => {
    const r = rows[Math.max(0, i)];
    idx(i);
    setMin(r.floor ? r.floor.toLocaleString("pt-BR") : "");
    if (i === -1 && mixed(rows)) put(rows.map(() => r));
  };
  const badFloor = !!min.trim() && !refValue(min);
  const [warning, warn] = useState("");
  const invalid =
    rows.some((r) => r.on && !r.cents) ||
    badFloor ||
    !!warning ||
    !goals.trips ||
    !goals.days;
  const tripsAt = (i: number) =>
    i === own ? goals.trips : live ? live.rows[i].trips : t.trips;
  const count =
    index === -1 ? sum(rows.map((_, i) => tripsAt(i)), (v) => v) : tripsAt(index);
  const nameAt = (i: number) =>
    "Operação " + (live ? pad(live.rows[i].index) : i + 1);
  return (
    <BottomSheet
      kicker={
        !live
          ? "Configurar operação"
          : own === undefined
            ? "Pagamentos"
            : "Editar " + nameAt(own).toLowerCase()
      }
      ariaLabel={
        !live
          ? "Configurar operação"
          : own === undefined
            ? "Pagamentos de " + name
            : "Editar " + nameAt(own).toLowerCase()
      }
      onClose={close}
    >
      <div className="nk nvu-ni formbox simple mission-pay">
        <div className="line subject">
          {(!live || live.rows[0].kind) && <Vehicle3D type={t.kind} />}
          <h2 className="nk-h">{name}</h2>
          <span>
            {live ? (
              own === undefined && n + (n === 1 ? " operação" : " operações")
            ) : (
              <>
                {trips(t.trips)} · {t.days} {t.days === 1 ? "dia" : "dias"}
              </>
            )}
          </span>
        </div>
        {own !== undefined && (
          <div className="goals">
            <div>
              <span className="fieldname">Viagens</span>
              <Stepper
                label="viagens da operação"
                value={goals.trips}
                onChange={(v) => setGoals({ ...goals, trips: v })}
              />
            </div>
            <div>
              <span className="fieldname">Prazo</span>
              <p className="fixedgoal">
                <b>
                  {goals.days} {goals.days === 1 ? "dia" : "dias"}
                </b>
                <small>Definido pelo cliente</small>
              </p>
            </div>
          </div>
        )}
        {own !== undefined && n > 1 && !plain && (
          <SwitchRow
            title={"Mesma regra para as " + n + " operações"}
            hint={
              index === -1
                ? "O pagamento vale para todas de " + name
                : "O pagamento vale só para a " + nameAt(own).toLowerCase()
            }
            on={index === -1}
            onChange={same}
          />
        )}
        {own === undefined && n > 1 && (
          <details className="scope" key={index}>
            <summary>
              {index === -1
                ? "Mesma regra para as " + n + " operações"
                : live
                  ? nameAt(index)
                  : "Operação " + (index + 1) + " de " + n}
              <ChevronDown size={16} />
            </summary>
            <div className="scopelist">
              <button
                disabled={!!invalid}
                aria-pressed={index === -1}
                onClick={() => switchTo(-1)}
              >
                {mixed(rows)
                  ? "Usar a regra da primeira em todas"
                  : "Aplicar a todas"}
              </button>
              {rows.map((r, i) => (
                <button
                  key={i}
                  aria-pressed={index === i}
                  disabled={!!invalid}
                  onClick={() => switchTo(i)}
                >
                  {nameAt(i)}
                  <span>{r.on ? fmt(r.cents) + " / viagem" : ""}</span>
                </button>
              ))}
            </div>
          </details>
        )}
        {!plain && <><div className="cashblock">
          <SwitchRow
            title="Pagar por viagem"
            hint="Pix em dinheiro real"
            on={rule.on}
            onChange={(on) => {
              warn("");
              change({ on });
            }}
          />
          {rule.on && (
            <>
              <div className="twocol">
                <TripAmount
                  warning={warning}
                  warn={warn}
                  key={index}
                  cents={rule.cents}
                  change={change}
                />
                <div>
                  <span className="fieldname">Frequência</span>
                  <Segments
                    label="Frequência"
                    options={period.map((id) => ({ id, label: id }))}
                    value={rule.freq}
                    onChange={(freq) => change({ freq })}
                  />
                </div>
              </div>
              {!rule.cents && (
                <p id="price-note" className="muted moneyhelp">
                  Digite 50 para R$ 0,50 por viagem.
                </p>
              )}
              {!!rule.cents && (
                <div className="line calculation">
                  <span>
                    {trips(count)} × {fmt(rule.cents)}
                    <small>Por motorista</small>
                  </span>
                  <b className="nk-num">
                    {rule.cents ? fmt(rule.cents * count) : "—"}
                  </b>
                </div>
              )}
            </>
          )}
        </div>
        <div className="refblock">
          <label className="fieldname" htmlFor="min">
            <Gamepad2 size={18} />
            Frete sugerido no jogo<span>Opcional</span>
          </label>
          <div className="inp">
            <input
              id="min"
              inputMode="numeric"
              maxLength={11}
              value={min}
              onFocus={(e) => e.target.select()}
              onChange={(e) => {
                const s = e.target.value;
                setMin(s);
                change({ floor: refValue(s) });
              }}
              onBlur={() => {
                if (refValue(min))
                  setMin(refValue(min).toLocaleString("pt-BR"));
              }}
              placeholder="Ex. 15.000"
            />
            <span>ou mais</span>
          </div>
          <p className={badFloor ? "muted gold" : "muted"}>
            {badFloor
              ? "Digite um valor inteiro ou deixe em branco."
              : "Orienta a escolha do frete no jogo. Não altera o Pix."}
          </p>
        </div></>}
        {rule.on && (
          <p className="muted">
            {rule.freq === "Mensal"
              ? "Entra na primeira folha após o fechamento do mês."
              : "Entra na próxima folha da empresa."}{" "}
            A empresa faz o Pix.
          </p>
        )}
        {live && (
          <p className="muted livehint">
            {plain ? "Quem já recebeu a operação segue com a meta de antes." : "A mudança vale para as próximas viagens confirmadas."}
          </p>
        )}
        <div className="footpair">
          <button
            className="nk-cut nk-btn2"
            disabled={!!live?.busy}
            onClick={close}
          >
            Cancelar
          </button>
          <button
            className="nk-btn"
            disabled={invalid || !!live?.busy}
            onClick={() => {
              save({ pay: rows[0], rules: rows, goals });
              if (!live) close();
            }}
          >
            {live?.busy ? (
              live.busy
            ) : (
              <>
                <Check size={18} />
                Salvar
              </>
            )}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
export function PayCard({
  title: name,
  t,
  change,
}: {
  title: string;
  t: Target;
  change: (v: Configured) => void;
}) {
  const [open, set] = useState(false),
    rows = rulesFor(t),
    r = rows[0];
  const paid = rows.some((x) => x.on && x.cents);
  const variable = rows.some(
    (x) => x.on !== r.on || x.cents !== r.cents || x.freq !== r.freq,
  );
  const sameFloor = rows.every((x) => x.floor === r.floor),
    freight = rows.some((x) => x.floor);
  const label = "Configurar pagamento de " + name;
  return (
    <>
      <header className="cardtitle">
        <h2>
          <Vehicle3D type={t.kind} />
          {name}
        </h2>
        <button
          className={"paypill " + (paid ? "active" : "add-rule")}
          onClick={() => set(true)}
          aria-label={label}
          title={label}
        >
          <Wallet size={19} />
          {paid ? (
            <>
              {variable ? "Por operação" : fmt(r.cents) + "/viagem"}
              <ChevronRight size={15} />
            </>
          ) : (
            <Plus size={12} />
          )}
        </button>
      </header>
      {(freight || paid) && (
        <button className="salary" onClick={() => set(true)}>
          {freight && (
            <span>
              <Gamepad2 size={16} />
              Frete no jogo{" "}
              <b>{!sameFloor ? "Variável" : game(r.floor) + " ou mais"}</b>
            </span>
          )}
          {paid && (
            <span className="period">
              <Banknote size={16} />
              {variable ? "Pix por operação" : "Pix " + r.freq.toLowerCase()}
            </span>
          )}
        </button>
      )}
      {open && (
        <Config t={t} name={name} close={() => set(false)} save={change} />
      )}
    </>
  );
}
export function Forecast({
  d,
  edit,
  drivers,
  title,
}: {
  d: Draft;
  edit?: () => void;
  drivers: number;
  title: (t: Target) => string;
}) {
  const rows = expand(d),
    n = audience(d, drivers),
    cost = total(rows),
    review = d.step === 5;
  const count = sum(rows, (r) => r.trips),
    paid = sum(rows, (r) => (rate(r) ? r.trips : 0));
  if (limit(d) || !cost) return null;
  if (review)
    return (
      <aside className="forecast checkcost">
        <div className="nk-card is-hero">
          <div className="ni-over">
            <div className="line">
              <span className="labelicon teal">
                <Wallet size={18} />
                Recompensas
              </span>
              <button className="nk-link" onClick={edit}>
                <Pencil size={15} />
                Editar
              </button>
            </div>
            <div className="line">
              <b className="bigmoney nk-num">{fmt(cost * (n || 1))}</b>
              <span className="muted">
                {n ? "Total por ciclo" : "Por novo motorista"}
              </span>
            </div>
            <p className="muted">
              {n
                ? people(n) + " × " + fmt(cost) + " por pessoa"
                : "Total definido conforme os motoristas entrarem"}
            </p>
            {n > 0 && (
              <p className="muted">
                {trips(count * n)} no total · {paid * n} com Pix
              </p>
            )}
          </div>
        </div>
      </aside>
    );
  const by = new Map<
    string,
    { name: string; rr: TripReward[]; v: number; t: Target }
  >();
  d.targets
    .filter((t) => d.types.includes(t.kind))
    .sort(
      (a, b) =>
        ["truck", "carreta", "onibus"].indexOf(a.kind) -
        ["truck", "carreta", "onibus"].indexOf(b.kind),
    )
    .forEach((t) => {
      if (!t.count) return;
      const rr = rulesFor(t),
        v = sum(rr, (r) => amount(r) * t.trips);
      if (v) by.set(t.kind + t.item, { name: title(t), rr, v, t });
    });
  return (
    <aside className="forecast">
      <div className="nk-card is-hero budget">
        <div className="ni-over">
          <div className="labelicon teal">
            <Banknote size={20} />
            Pix por motorista
          </div>
          <div className="bigmoney nk-num" key={cost}>
            {fmt(cost)}
          </div>
          <div className="muted">
            {paid} de {trips(count)} com recompensa
          </div>
          <div className="rulelist">
            {[...by.values()].map(({ name, rr, v, t }, i) => (
              <div className="billrow" key={i}>
                <span>
                  <b>{name}</b>
                  <small>
                    {rr.some((x) => amount(x) !== amount(rr[0]))
                      ? trips(t.trips * rr.filter((x) => amount(x)).length) +
                        " com Pix"
                      : trips(t.trips * t.count) + " × " + fmt(amount(rr[0]))}
                  </small>
                </span>
                <b>{fmt(v)}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="muted stagehint">
        Na próxima etapa, escolha os motoristas para calcular o total da missão.
      </p>
    </aside>
  );
}

/** Operação de uma missão ativa, já com a posição dela na ordem de envio. */
export type LiveRow = {
  id: string;
  index: number;
  kind?: Work["kind"];
  name: string;
  trips: number;
  days: number;
  pay?: TripReward;
  /** o servidor ainda não paga por viagem nesta fila */ plain?: boolean;
};
export type LiveChange = {
  id: string;
  trips?: number;
  days?: number;
  pay?: TripReward;
};
type SaveLive = (changes: LiveChange[], done: () => void) => void;
const samePay = (a: TripReward, b: TripReward) => !mixed([a, b]);
/** Só o que mudou é gravado. */
const changesOf = (rows: LiveRow[], v: Configured, own?: number) =>
  rows.flatMap((r, i): LiveChange[] => {
    const c: LiveChange = { id: r.id };
    if (!samePay(r.pay || emptyReward, v.rules[i])) c.pay = v.rules[i];
    if (i === own && v.goals && v.goals.trips !== r.trips)
      c.trips = v.goals.trips;
    if (i === own && v.goals && v.goals.days !== r.days) c.days = v.goals.days;
    return Object.keys(c).length > 1 ? [c] : [];
  });
function LiveSheet({
  rows,
  own,
  busy,
  save,
  close,
}: {
  rows: LiveRow[];
  own?: number;
  busy: string;
  save: SaveLive;
  close: () => void;
}) {
  const r = rows[own ?? 0];
  return (
    <Config
      t={{
        kind: r.kind || "truck",
        item: r.name,
        trips: r.trips,
        days: r.days,
        count: rows.length,
      }}
      name={r.name}
      live={{ rows, own, busy }}
      close={() => {
        if (!busy) close();
      }}
      save={(v) => {
        const changes = changesOf(rows, v, own);
        if (changes.length) save(changes, close);
        else close();
      }}
    />
  );
}
const groupKey = (r: LiveRow) => r.kind + "|" + r.name;
/** Lápis de uma operação: viagens e pagamento (o prazo é um acordo com o cliente e só se lê), com a opção de repetir a regra nas operações iguais. */
export function EditOperation({
  rows,
  id,
  busy,
  save,
  label,
}: {
  rows: LiveRow[];
  id: string;
  busy: string;
  save: SaveLive;
  /** botão com texto no lugar do lápis */ label?: string;
}) {
  const [open, set] = useState(false),
    row = rows.find((r) => r.id === id);
  if (!row) return null;
  const group = rows.filter((r) => groupKey(r) === groupKey(row));
  return (
    <>
      <button
        type="button"
        className={label ? "nk-cut nk-btn2 ni-gap" : "nk-icon editop"}
        aria-label={"Editar operação " + pad(row.index) + ", " + row.name}
        onClick={() => set(true)}
      >
        <Pencil size={label ? 17 : 18} />
        {label}
      </button>
      {open && (
        <LiveSheet
          rows={group}
          own={group.indexOf(row)}
          busy={busy}
          save={save}
          close={() => set(false)}
        />
      )}
    </>
  );
}
/** Trabalho avulso, sem missão nem fila: o valor é só dele. */
export function JobPayment({
  row,
  busy,
  save,
}: {
  row: LiveRow;
  busy: string;
  save: SaveLive;
}) {
  const [open, set] = useState(false);
  return (
    <>
      <button
        type="button"
        className="nk-cut nk-btn2 ni-gap"
        onClick={() => set(true)}
      >
        <Wallet size={17} />
        {row.pay?.on ? "Editar pagamento por viagem" : "Pagar por viagem"}
      </button>
      {open && (
        <LiveSheet
          rows={[row]}
          busy={busy}
          save={save}
          close={() => set(false)}
        />
      )}
    </>
  );
}
/** Pagamentos da missão num lugar só: uma linha por reboque ou carroceria. */
export function MissionPayments({
  rows,
  busy,
  save,
}: {
  rows: LiveRow[];
  busy: string;
  save: SaveLive;
}) {
  const [open, set] = useState("");
  const groups = new Map<string, LiveRow[]>();
  rows.forEach((r) =>
    groups.set(groupKey(r), [...(groups.get(groupKey(r)) || []), r]),
  );
  if (!groups.size) return null;
  const chosen = groups.get(open);
  return (
    <section className="payments" aria-label="Pagamentos">
      <Section title="Pagamentos" note="Pix por viagem" />
      <div className="nk-card">
        {[...groups].map(([key, list]) => {
          const pays = list.map((r) => r.pay || emptyReward),
            paid = pays.some((p) => rewardRate(p)),
            varied = pays.some(
              (p) =>
                rewardRate(p) !== rewardRate(pays[0]) ||
                (p.on && p.freq !== pays[0].freq),
            );
          return (
            <button
              key={key}
              type="button"
              className="nk-row"
              aria-label={"Configurar pagamento de " + list[0].name}
              onClick={() => set(key)}
            >
              {list[0].kind && <Vehicle3D type={list[0].kind} scale={.85} />}
              <span>
                <b>{list[0].name}</b>
                <small>
                  {list.length +
                    (list.length === 1 ? " operação" : " operações")}
                </small>
              </span>
              <span className={paid ? "payvalue" : "payvalue is-off"}>
                {!paid
                  ? "Sem pagamento"
                  : varied
                    ? "Por operação"
                    : fmt(rewardRate(pays[0]))}
                {paid && !varied && <small>{pays[0].freq}</small>}
              </span>
              <ChevronRight size={18} />
            </button>
          );
        })}
      </div>
      {chosen && (
        <LiveSheet
          rows={chosen}
          busy={busy}
          save={save}
          close={() => set("")}
        />
      )}
    </section>
  );
}
export function SummaryLine({ cost }: { cost: number }) {
  if (!cost) return null;
  return (
    <div className="line summaryline">
      <span>Recompensa por motorista</span>
      <b>{fmt(cost)}</b>
    </div>
  );
}
export function Overview({ cost, n }: { cost: number; n: number }) {
  if (!cost) return null;
  return (
    <div className="nk-card costline">
      <div className="line">
        <span className="labelicon">
          <Wallet size={18} />
          Pix previsto por ciclo
        </span>
        <b className="nk-num">{fmt(cost * (n || 1))}</b>
      </div>
      <p className="muted">
        {n
          ? people(n) + " × " + fmt(cost) + " por pessoa"
          : "Por novo motorista"}{" "}
        · Regras atuais
      </p>
    </div>
  );
}
