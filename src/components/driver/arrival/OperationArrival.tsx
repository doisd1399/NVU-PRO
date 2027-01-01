import React from "react";
import { ArrowLeft, Check, Clock, Copy, Navigation, Route, Save, Upload, X } from "lucide-react";
import "./OperationArrival.css";
import guideStar from "../../../assets/guide-star.webp";
import { useTheme } from "../../../hooks/useTheme";
import { useVehiclePhoto } from "../../../hooks/useVehiclePhoto";
import { arrivalMoney, bestTrip, placeInTime, tripText, type ArrivalTrip } from "../../../lib/operationArrival";
import type { VehiclePhotoIdentity } from "../../../lib/vehiclePhotoIdentity";
import { readPhotoFrames, type PhotoFrames } from "../../../lib/vehiclePhotoFrame";
import type { OperationResultData } from "../../OperationResultModal";
import { CachedImage } from "../../common/CachedImage";
import { ModalPortal } from "../../ui/ModalPortal";
import type { GuideFormat } from "../guide/stage";
import { cardDesktop, loadCardPhoto, loadStar, paintCard, shareCard, type ArrivalCard } from "./arrivalCard";
import type { Incoming } from "../../../lib/incomingOperation";
import { IncomingTicket } from "./IncomingTicket";
import { createArrivalStage, type ArrivalScreen, type ArrivalStage } from "./arrivalStage";

/** Foto já resolvida por quem abre (prévia e testes). `null`: ainda procurando; vazio: sem foto. */
export type ArrivalPhoto = { src: string | null; frames?: PhotoFrames };
export type OperationArrivalProps = {
  data: OperationResultData; vehicle?: VehiclePhotoIdentity | null; companyId?: string; photo?: ArrivalPhoto; driverName?: string;
  /** Devolve `false` quando o pedido não foi enviado. */
  onRequestNewJob?: () => void | boolean | Promise<void | boolean>; onClose: () => void;
  /** A próxima operação da fila, quando existe: ocupa o lugar do pedido manual. */
  incoming?: Incoming;
};
/** Até 24 entregas, um trecho para cada, como na barra do Trabalho atual. */
const MAX_SEGMENTS = 24;
const NO_FRAMES = readPhotoFrames(undefined);
const dateTime = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const when = (at: number) => at ? dateTime.format(new Date(at)) : "Sem horário";
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** O desenho é feito em uma medida de referência e escalado, como na Luz-guia: em pé, Android deitado e computador. */
function readSize() {
  const w = window.innerWidth || 1, h = window.innerHeight || 1, format: GuideFormat = h > w ? "v" : h < 520 ? "h" : "d";
  const z = format === "v" ? (w > 560 ? Math.min(w / 500, h / 880) : Math.min(w / 412, h / 800)) : format === "h" ? Math.min(w / 800, h / 412) : clamp(Math.min(w / 1440, h / 810), .72, 1.6);
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding:var(--nvu-safe-top,env(safe-area-inset-top,0px)) var(--nvu-safe-right,env(safe-area-inset-right,0px)) var(--nvu-safe-bottom,env(safe-area-inset-bottom,0px)) var(--nvu-safe-left,env(safe-area-inset-left,0px))";
  document.body.append(probe);
  const s = getComputedStyle(probe), safe = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(value => (parseFloat(value) || 0) / z);
  probe.remove();
  return { format, z, w: w / z, h: h / z, safe };
}
function useSize() {
  const [size, setSize] = React.useState(readSize);
  React.useEffect(() => {
    const read = () => setSize(readSize());
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return size;
}

/**
 * Chegada: a tela de uma operação finalizada. A estrela completa a última entrega e a luz dela revela o caminhão; fora do prazo é
 * a mesma chegada, em laranja. Só apresenta: quem abre já calculou o resultado.
 */
export function OperationArrival(props: OperationArrivalProps) {
  return props.photo ? <Arrival {...props} photo={props.photo} /> : <OwnPhoto {...props} />;
}
function OwnPhoto(props: OperationArrivalProps) {
  const own = useVehiclePhoto(props.vehicle || null, props.companyId || "");
  const none = !props.vehicle || own.remoteStatus === "missing" || own.remoteStatus === "error";
  return <Arrival {...props} photo={{ src: own.src || (none ? "" : null), frames: own.frames }} />;
}

function Arrival({ data, photo, driverName = "", onRequestNewJob, incoming, onClose }: OperationArrivalProps & { photo: ArrivalPhoto }) {
  const root = React.useRef<HTMLDivElement>(null), inner = React.useRef<HTMLDivElement>(null), star = React.useRef<HTMLImageElement>(null), stage = React.useRef<ArrivalStage | null>(null);
  const size = useSize(), { format, w, h, z, safe } = size, { theme } = useTheme();
  const late = data.isAtrasado, dated = data.hasDeadline !== false, trips = React.useMemo(() => data.trips || [], [data.trips]), best = React.useMemo(() => bestTrip(trips), [trips]);
  const [screen, setScreen] = React.useState<ArrivalScreen>("fim"), [flat, setFlat] = React.useState(false);
  const [sel, setSel] = React.useState(best >= 0 ? best : trips.length - 1), [sent, setSent] = React.useState<"" | "busy" | "done">("");
  const [square, setSquare] = React.useState(false), [showMoney, setShowMoney] = React.useState(true), [showName, setShowName] = React.useState(true);
  const [note, setNote] = React.useState(""), alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  React.useEffect(() => { if (!note) return; const timer = window.setTimeout(() => setNote(""), 3600); return () => window.clearTimeout(timer); }, [note]);

  const state = { format, w, h, z, top: safe[0], screen, sel, day: theme === "light", late }, latest = React.useRef(state);
  latest.current = state;
  React.useLayoutEffect(() => {
    const html = document.documentElement, current = createArrivalStage(root.current!, inner.current!, star.current!, latest.current, () => setFlat(true));
    stage.current = current;
    return () => { stage.current = null; delete html.dataset.nvuChegada; current.destroy(); };
  }, []);
  React.useLayoutEffect(() => { document.documentElement.dataset.nvuChegada = format; }, [format]);
  React.useLayoutEffect(() => { stage.current?.sync(state); });
  React.useLayoutEffect(() => { stage.current?.photo(photo.src, photo.frames || NO_FRAMES); }, [photo.src, photo.frames]);

  const count = Math.max(1, Math.round(data.totalViagens || trips.length)), segments = Math.min(MAX_SEGMENTS, count);
  // Com mais entregas do que trechos, o trecho segue a última entrega dele.
  const tardy = React.useMemo(() => Array.from({ length: segments }, (_, k) => { const trip = trips[Math.ceil((k + 1) * count / segments) - 1]; return Boolean(data.dueAt && trip && trip.at > data.dueAt); }), [segments, count, trips, data.dueAt]);
  const money = React.useMemo(() => arrivalMoney(data.moneyGroups), [data.moneyGroups]);
  const seal = !dated ? "Operação finalizada" : late ? "Finalizada fora do prazo" : "Finalizada no prazo";
  const vehicle = data.vehicleName || "Veículo não informado", trailer = data.showTrailer !== false ? data.trailerName || "" : "";
  const hasTime = (value: string) => /\d/.test(value || "");

  const back = () => { if (screen !== "fim") setScreen("fim"); else onClose(); };
  const request = async () => {
    if (sent || !onRequestNewJob) return;
    setSent("busy");
    const ok = await Promise.resolve().then(onRequestNewJob).catch(() => false);
    if (!alive.current) return;
    if (ok === false) { setSent(""); setNote("O pedido não foi enviado. Tente de novo."); return; }
    setSent("done"); stage.current?.cheer();
  };
  const point = (event: React.PointerEvent) => { const r = inner.current!.getBoundingClientRect(); return [(event.clientX - r.left) / z, (event.clientY - r.top) / z - (event.pointerType === "touch" ? 40 : 0)]; };
  const held = React.useRef(false);
  const release = () => { if (held.current) { held.current = false; stage.current?.hold(null); } };
  const card = { square, showMoney, showName };
  const arrived = incoming?.state === "ready" ? incoming.key : "";
  // A estrela reage no instante em que a operação chega.
  React.useEffect(() => { if (arrived) stage.current?.cheer(); }, [arrived]);
  const ticket = incoming && <IncomingTicket star={guideStar} data={incoming} onNote={setNote} />;

  return <ModalPortal label="Operação finalizada!" onClose={back}>
    <div ref={root} className="nvu-ch" data-format={format} data-tela={screen} data-late={late || undefined} data-nova={arrived ? "" : undefined} data-testid="operation-result" data-nvu-swipe-ignore=""
      style={{ "--st": `${safe[0]}px`, "--sr": `${safe[1]}px`, "--sb": `${safe[2]}px`, "--sl": `${safe[3]}px` } as React.CSSProperties}
      onClickCapture={event => { if (stage.current?.skip()) { event.stopPropagation(); event.preventDefault(); } }}
      onPointerDown={event => { if (screen !== "fim" || (event.target as Element).closest(".ch-bl, .ch-lado, button")) return; held.current = Boolean(stage.current?.hold(point(event))); if (held.current) event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={event => { if (held.current) stage.current?.hold(point(event)); }} onPointerUp={release} onPointerCancel={release}>
      {flat && photo.src ? <div className="ch-plano" aria-hidden="true"><CachedImage src={photo.src} alt="" onLoad={event => stage.current?.shape(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)} /></div> : null}
      <div ref={inner} className="ch-in" style={{ width: w, height: h, transform: `scale(${z})` }}>
        <img ref={star} className="ch-est" src={guideStar} alt="" aria-hidden="true" />
        <div className="ch-tela ch-fim" inert={screen !== "fim"}>
          <span className="ch-marca" aria-hidden="true">NVU</span>
          <button type="button" className="ch-ib ch-fecha ch-ap" aria-label="Fechar" onClick={onClose}><X aria-hidden="true" /></button>
          <div className="ch-bl" data-ch="bloco">
            <span className="ch-selo ch-ap">{late ? <Clock aria-hidden="true" /> : <Check aria-hidden="true" />}{seal}</span>
            <Title text={data.contractName} room={format === "v" ? w - 136 : 0} />
            <div className="ch-ve"><b>{vehicle}</b>{trailer ? <span>, {trailer}</span> : null}</div>
            <div className="ch-via" role="img" aria-label={`${data.totalViagens} ${data.totalViagens === 1 ? "viagem feita" : "viagens feitas"}`} style={{ "--n": segments } as React.CSSProperties}>{tardy.map((is, k) => <i key={k} data-late={is || undefined} />)}</div>
            <div className="ch-gan ch-ap" style={{ "--d": ".12s" } as React.CSSProperties}><span>Ganhos no jogo</span>
              <b className={money.totals.length > 1 ? "is-varios" : undefined} aria-label={money.totals.length ? undefined : "Ganhos sem moeda determinada"}>{money.totals.length ? money.totals.map(value => <React.Fragment key={value}><em>{value}</em>{" "}</React.Fragment>) : "—"}</b>
              {money.outside > 0 && <small>{money.outside === 1 ? "1 viagem ficou fora dos ganhos" : `${money.outside} viagens ficaram fora dos ganhos`}</small>}</div>
            <dl className="ch-fa ch-ap" style={{ "--d": ".24s" } as React.CSSProperties}>
              <div><dt>Viagens</dt><dd>{data.totalViagens}</dd></div>
              {hasTime(data.tempoExecucao) && <div><dt>Execução</dt><dd>{data.tempoExecucao}</dd>{dated && hasTime(data.prazoTotal) && <small>prazo de {data.prazoTotal}</small>}</div>}
              {dated && hasTime(data.tempoRestante) && <div className="ch-dif"><dt>{late ? "Atraso" : "Sobrou"}</dt><dd>{data.tempoRestante}</dd></div>}
            </dl>
            <div className="ch-ac ch-ap" style={{ "--d": ".38s" } as React.CSSProperties}>
              {ticket ? format === "v" && ticket : onRequestNewJob && <button type="button" className="ch-go" disabled={Boolean(sent)} aria-busy={sent === "busy"} onClick={() => void request()}>{sent === "done" ? <Check aria-hidden="true" /> : <Navigation aria-hidden="true" />}{sent === "done" ? "Pedido enviado à empresa" : sent === "busy" ? "Enviando…" : "Solicitar Novo Trabalho"}</button>}
              {trips.length > 0 && <button type="button" className="ch-li" onClick={() => setScreen("viagens")}><Route aria-hidden="true" />Ver viagens</button>}
              <button type="button" className="ch-li" onClick={() => setScreen("cartao")}><Upload aria-hidden="true" />Compartilhar</button>
            </div>
          </div>
          {format !== "v" && ticket && <div className="ch-lado ch-ap" style={{ "--d": ".3s" } as React.CSSProperties}>{ticket}</div>}
        </div>
        {screen === "viagens" && <section className="ch-tela ch-viagens" aria-label="Viagens da operação">
          <Top title="Viagens" onBack={back} />
          <Trips trips={trips} due={data.dueAt || 0} best={best} sel={sel} onSelect={setSel} size={size} />
        </section>}
        {screen === "cartao" && <section className="ch-tela ch-cartao" aria-label="Compartilhar">
          <Top title="Compartilhar" onBack={back} />
          <Card size={size} options={card} onSquare={setSquare} onMoney={setShowMoney} onName={driverName ? setShowName : undefined} onNote={setNote} photo={photo} content={{
            late, title: !dated ? "Operação finalizada" : late ? "Operação finalizada" : "Operação finalizada no prazo", name: data.contractName, vehicle: trailer ? `${vehicle}, ${trailer}` : vehicle,
            person: driverName, money: money.totals.length === 1 ? money.totals[0] : money.totals.slice(0, 2).join(" + "), trips: data.totalViagens, duration: hasTime(data.tempoExecucao) ? data.tempoExecucao : "", segments: tardy }} />
        </section>}
        <p className="ch-aviso" role="status" data-on={note ? "" : undefined}>{note}</p>
      </div>
    </div>
  </ModalPortal>;
}

const Top = ({ title, onBack }: { title: string; onBack: () => void }) => <div className="ch-tp"><button type="button" className="ch-ib" aria-label="Voltar" onClick={onBack}><ArrowLeft aria-hidden="true" /></button><h2>{title}</h2></div>;

/** O nome da operação ocupa a largura disponível: comprido, diminui; muito comprido, quebra em duas linhas. */
function Title({ text, room }: { text: string; room: number }) {
  const ref = React.useRef<HTMLHeadingElement>(null);
  React.useLayoutEffect(() => {
    let current = true;
    const fit = () => {
      const node = ref.current;
      if (!current || !node) return;
      node.style.fontSize = ""; node.classList.remove("is-2l");
      const free = room || node.parentElement!.clientWidth, ratio = free / node.scrollWidth, full = parseFloat(getComputedStyle(node).fontSize);
      if (ratio >= 1) return;
      if (ratio < .5) node.classList.add("is-2l");
      node.style.fontSize = `${Math.floor(full * (ratio < .5 ? Math.max(.34, Math.min(.56, ratio * 1.7)) : ratio))}px`;
    };
    fit(); void document.fonts?.ready.then(fit);
    return () => { current = false; };
  });
  return <h2 ref={ref} className="ch-nome" data-ch="nome" title={text} style={room ? { maxWidth: room } : undefined}>{text}</h2>;
}

/** As viagens no tempo: em pé, uma estrada que desce; deitado e no computador, da esquerda para a direita, com a altura no valor. */
function Trips({ trips, due, best, sel, onSelect, size: { format, w, h, safe } }: { trips: ArrivalTrip[]; due: number; best: number; sel: number; onSelect: (n: number) => void; size: ReturnType<typeof readSize> }) {
  const v = format === "v", d = format === "d", box = React.useRef<HTMLDivElement>(null);
  // O prazo é um ponto como os outros. Uma viagem sem data não tem lugar no tempo: aí a ordem basta e o prazo não entra.
  const mark = Boolean(due) && trips.every(trip => trip.at > 0), rows = [...trips.map((trip, n) => ({ at: trip.at, n })), ...(mark ? [{ at: due, n: -1 }] : [])].sort((a, b) => a.at - b.at || a.n - b.n);
  const gap = v ? 80 : d ? 165 : 128, gaps = rows.slice(1).map((row, k) => row.n < 0 || rows[k].n < 0 ? gap * (v ? .72 : .66) : gap), need = gaps.reduce((sum, value) => sum + value, 0);
  const from = v ? 156 + safe[0] : (d ? 170 : 100) + safe[3], room = v ? h - 60 - safe[2] : w - (d ? 190 : 110) - safe[1];
  // Poucas viagens não se espalham pela tela inteira; muitas rolam.
  const to = Math.max(from + need, Math.min(room, from + need * 1.9)), shift = v ? 0 : Math.max(0, (room - to) / 2), at = placeInTime(rows.map(row => row.at), from, to, gaps).map(p => p + shift);
  const place = (n: number) => at[rows.findIndex(row => row.n === n)], first = place(0), last = place(trips.length - 1), line = mark ? place(-1) : 0;
  const values = trips.flatMap(trip => trip.cents === null ? [] : [trip.cents]), low = Math.min(...values), high = Math.max(...values), base = h - (d ? 190 : 92) - safe[2];
  const tall = (trip: ArrivalTrip) => trip.cents === null || trip.currency !== trips[best]?.currency ? (d ? 70 : 36) : (d ? 110 : 52) + (high > low ? (trip.cents - low) / (high - low) : 1) * (d ? 160 : 66);
  React.useLayoutEffect(() => { box.current?.querySelector(`[data-no="${sel}"]`)?.scrollIntoView({ block: "center", inline: "center" }); }, []);
  const end = to + (v ? 60 + safe[2] : (d ? 190 : 110) + safe[1]);
  return <div ref={box} className="ch-rola"><div className="ch-tempo" style={v ? { height: Math.max(end, h) } : { width: Math.max(end, w), height: h }}>
    {(() => {
      const run = (a: number, b: number, tone?: string) => b > a ? <i key={tone || "feito"} className="ch-eixo" data-tone={tone} style={v ? { top: a, height: b - a } : { left: a, width: b - a, top: base - 1.5 }} /> : null;
      return <>{run(first, mark ? Math.min(line, last) : last)}{mark && line < last ? run(Math.max(line, first), last, "late") : null}{mark && line > last ? run(last, line, "left") : null}</>;
    })()}
    {mark && <><i className="ch-marco" style={v ? { top: line - 1.5 } : { left: line - 1.5, top: base - 13 }} /><span className="ch-pz" style={v ? { top: line - 11 } : { left: line, top: base + (d ? 62 : 46) }}>Prazo: {when(due)}</span></>}
    <ol>{trips.map((trip, n) => {
      const p = place(n), tardy = Boolean(due && trip.at > due) || undefined, me = n === best || undefined, y = base - (v ? 0 : tall(trip));
      return v
        ? <li key={n}><i className="ch-no" data-no={n} data-late={tardy} data-sel={n === sel || undefined} style={{ top: p }} /><button type="button" className="ch-linha" data-me={me} aria-pressed={n === sel} style={{ top: p }} onClick={() => onSelect(n)}><span><b>{tripText(trip)}</b><small>{when(trip.at)}</small></span>{me && <em>Melhor viagem</em>}</button></li>
        : <li key={n}><i className="ch-has" data-late={tardy} style={{ left: p, top: y, height: base - y }} /><i className="ch-no" data-no={n} data-late={tardy} data-sel={n === sel || undefined} style={{ left: p, top: y }} />
          <button type="button" className="ch-rot" data-me={me} aria-pressed={n === sel} style={{ left: p, top: y - (d ? 88 : 66), height: d ? 110 : 88 }} onClick={() => onSelect(n)}>{me && <em>Melhor viagem</em>}<b>{tripText(trip)}</b></button><small className="ch-dia" style={{ left: p, top: base + 12 }}>{when(trip.at)}</small></li>;
    })}</ol>
  </div></div>;
}

/** O cartão que vai para o WhatsApp e os outros apps, montado na hora com o que a pessoa escolhe mostrar. */
function Card({ size: { format, w, h, safe }, options: { square, showMoney, showName }, onSquare, onMoney, onName, onNote, photo, content }: {
  size: ReturnType<typeof readSize>; options: { square: boolean; showMoney: boolean; showName: boolean }; onSquare: (on: boolean) => void; onMoney: (on: boolean) => void; onName?: (on: boolean) => void; onNote: (text: string) => void;
  photo: ArrivalPhoto; content: Omit<ArrivalCard, "square" | "photo" | "frame" | "star">;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null), [art, setArt] = React.useState<{ photo: HTMLImageElement | null; star: HTMLCanvasElement | null } | null>(null), [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    let current = true;
    void Promise.all([photo.src ? loadCardPhoto(photo.src) : null, loadStar(guideStar, content.late)]).then(([image, star]) => { if (current) setArt({ photo: image, star }); });
    return () => { current = false; };
  }, [photo.src, content.late]);
  const frame = photo.frames?.v || photo.frames?.d || photo.frames?.h || null;
  React.useEffect(() => {
    if (art && canvas.current) void paintCard(canvas.current, { ...content, square, photo: art.photo, star: art.star, frame, money: showMoney ? content.money : "", person: showName ? content.person : "" });
  }, [art, square, showMoney, showName, frame]);
  const v = format === "v", d = format === "d", ratio = square ? 1 : 9 / 16, top = (v ? 66 : d ? 110 : 62) + safe[0], room = v ? h - 380 - safe[0] - safe[2] : h - (d ? 220 : 76) - safe[0] - safe[2];
  const tall = Math.min(room, (v ? w - 40 : w * .42) / ratio), wide = tall * ratio, cx = v ? w / 2 : w * (d ? .34 : .29), desk = cardDesktop();
  const send = async (how: "share" | "copy" | "save") => {
    if (busy || !canvas.current || !art) return;
    setBusy(true);
    try { const text = await shareCard(canvas.current, content.name, how); if (text) onNote(text); }
    catch { onNote("Não foi possível usar a imagem agora. Tente de novo."); }
    finally { setBusy(false); }
  };
  const toggle = (label: string, on: boolean, change: (on: boolean) => void) => <button type="button" className="ch-sw" role="switch" aria-checked={on} onClick={() => change(!on)}>{label}<i aria-hidden="true" /></button>;
  return <>
    <canvas ref={canvas} className="ch-arte" width={1080} height={square ? 1080 : 1920} role="img" aria-label={`Cartão da operação ${content.name}`} data-pronto={art ? "" : undefined} style={{ width: wide, height: tall, left: cx - wide / 2, top: top + (room - tall) / 2 }} />
    <div className="ch-op" data-ch="opcoes" style={v ? undefined : { left: w * (d ? .54 : .52), width: d ? 380 : 320 }}>
      <div className="ch-tam" role="group" aria-label="Formato do cartão"><button type="button" aria-pressed={!square} onClick={() => onSquare(false)}>Status</button><button type="button" aria-pressed={square} onClick={() => onSquare(true)}>Quadrado</button></div>
      {content.money ? toggle("Mostrar ganhos", showMoney, onMoney) : null}
      {onName ? toggle("Mostrar meu nome", showName, onName) : null}
      <button type="button" className="ch-go" disabled={!art || busy} aria-busy={busy} onClick={() => void send(desk ? "copy" : "share")}>{desk ? <Copy aria-hidden="true" /> : <Upload aria-hidden="true" />}{desk ? "Copiar imagem" : "Compartilhar"}</button>
      {desk && <button type="button" className="ch-li" disabled={!art || busy} onClick={() => void send("save")}><Save aria-hidden="true" />Salvar imagem</button>}
    </div>
  </>;
}
