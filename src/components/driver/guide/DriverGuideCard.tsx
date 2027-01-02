import "../../StartWork.css";
import React from "react";
import { ArrowLeft, Camera, ChartNoAxesColumnIncreasing, Clock, Download, ImagePlus, Info, MapPin, Move, Navigation } from "lucide-react";
import "./DriverGuide.css";
import guideStar from "../../../assets/guide-star.webp";
import { CachedImage } from "../../common/CachedImage";
import { PageBack } from "../../common/BackStep";
import { useTheme } from "../../../hooks/useTheme";
import type { DriverOperationCardProps } from "../DriverOperationCard";
import { registerProIntro } from "../../../lib/proIntro";
import type { PhotoFrames } from "../../../lib/vehiclePhotoFrame";
import { GuideAdjust } from "./GuideAdjust";
import type { VehiclePhotoBytes } from "../../../services/vehiclePhotoService";
import { createGuideStage, type GuideEdit, type GuideFormat, type GuideScreen, type GuideStage, type GuideState } from "./stage";

export type DriverGuideCardProps = Omit<DriverOperationCardProps, "layout" | "side"> & {
  format: GuideFormat;
  /** Entrada da Carteira (DriverRewardsEntry com `look="guide"`). */
  wallet?: React.ReactNode;
  /** Avisos da página (suspensão etc.), acima do nome da operação. */
  controls?: React.ReactNode;
  /** Rotas do contrato detalhado: abre a folha de rotas. */
  onRoutes?: () => void;
  /** Uma folha ou janela cobre a tela: a cena espera parada. */
  paused?: boolean;
};

/** O ícone de "Explorar" do desenho aprovado: a luz que acende a cena. */
const Glow = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /><circle cx="12" cy="12" r="3" /></svg>;

/** Foto em ajuste. `bytes`: recém-escolhida, ainda não salva. `done`: aplicada, esperando a imagem da página assumir o lugar. */
type Draft = { src: string; ratio: number; identity: string; bytes: VehiclePhotoBytes | null; done: boolean };

/** Até 24 entregas, um trecho para cada; acima disso, 24 trechos proporcionais. */
const MAX_SEGMENTS = 24;

/**
 * Luz-guia (1.0.716): Trabalho atual do motorista com a foto do veículo como ambiente e a estrela NVU como guia.
 * Mesmos dados, ações e avisos do DriverOperationCard (que continua nas Operações e no Painel deitado estreito).
 * "Cenário" em pé e no computador; "Painel" no Android deitado.
 */
export function DriverGuideCard({ photo, info, results, finish, notice, partnership, vehicle, progress, sync, timing, status, proInvite, format, wallet, controls, onRoutes, paused = false }: DriverGuideCardProps) {
  const root = React.useRef<HTMLElement>(null), inner = React.useRef<HTMLDivElement>(null), stage = React.useRef<GuideStage | null>(null);
  const { theme } = useTheme();
  const [exploring, setExploring] = React.useState(false), [departing, setDeparting] = React.useState(false);
  const choosing = Boolean(proInvite?.open && proInvite.content && !proInvite.maintenanceMessage);
  const [bubble, setBubble] = React.useState(false);
  const screen: GuideScreen = choosing ? (bubble ? "bolha" : "modo") : departing ? "partida" : exploring ? "explorar" : "casa";

  // Trocar a foto só aparece ao tocar na imagem; some com outro toque, ao sair da tela ou depois de alguns segundos.
  const [editing, setEditing] = React.useState(false);
  React.useEffect(() => {
    if (!editing) return;
    const timer = window.setTimeout(() => setEditing(false), 6000);
    return () => window.clearTimeout(timer);
  }, [editing]);
  React.useEffect(() => { setEditing(false); }, [screen, photo.src, paused]);

  // Ajuste da foto: a pessoa vê, move e aproxima a foto no lugar em que ela vai ficar. Nada é salvo antes de "Aplicar".
  const [draft, setDraft] = React.useState<Draft | null>(null), [opening, setOpening] = React.useState(false);
  const [edit, setEdit] = React.useState<GuideEdit | null>(null), base = React.useRef<HTMLImageElement>(null), wantedIdentity = React.useRef(photo.identity || ""), frames = React.useRef<PhotoFrames>({});
  wantedIdentity.current = photo.identity || "";
  const alive = React.useRef(true);
  React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const adjusting = Boolean(draft && !draft.done), working = photo.busy || opening;
  const beginAdjust = async (src: string, bytes: VehiclePhotoBytes | null) => {
    const identity = wantedIdentity.current, image = new Image();
    const loaded = new Promise<void>((done, refuse) => { image.onload = () => done(); image.onerror = () => refuse(new Error("PHOTO_UNREADABLE")); });
    image.src = src;
    await loaded;
    // Aberta por inteiro ela aparece sem piscar, mas isso é só um capricho: quando o navegador recusa ou demora, a foto vale do mesmo jeito.
    await Promise.race([image.decode().catch(() => {}), new Promise(done => window.setTimeout(done, 1200))]);
    if (!alive.current || identity !== wantedIdentity.current) return;
    const ratio = image.naturalWidth / image.naturalHeight;
    if (bytes) stage.current?.know(src, ratio);
    frames.current = bytes ? {} : { ...photo.frames };
    setExploring(false); setEditing(false); setDraft({ src, ratio, identity, bytes, done: false });
  };
  const onChosen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!photo.onPrepare || !photo.onApply) { photo.onFileSelected(event); return; }
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setOpening(true);
    try { const bytes = await photo.onPrepare(file); if (bytes && alive.current) await beginAdjust(bytes.imageDataUrl, bytes); }
    catch { /* o motivo já aparece no aviso da foto */ }
    finally { if (alive.current) setOpening(false); }
  };
  const onScene = (event: React.MouseEvent) => {
    const target = event.target as Element;
    if (screen !== "casa" || !photo.src || target.closest("button, a, input, label, [role], .lg-avisos, .lg-rod")) return;
    // O bloco do texto vai de lado a lado: só conta como texto o toque em cima das letras.
    const text = target.closest("h2, .lg-ve, .lg-num, .lg-sub, .lg-fim");
    if (text) {
      const range = document.createRange(); range.selectNodeContents(text);
      const box = range.getBoundingClientRect();
      if (event.clientX >= box.left && event.clientX <= box.right) return;
    }
    // No Painel deitado a imagem ocupa só o lado esquerdo.
    if (format === "h" && target.closest(".lg-dir")) return;
    setEditing(open => !open);
  };

  // Entrega nova com a tela aberta: a estrela percorre o trecho e só então ele acende.
  const [shown, setShown] = React.useState({ key: progress.replayKey, done: progress.done });
  const done = shown.key === progress.replayKey ? Math.min(shown.done, progress.done) : progress.done;
  const state: GuideState = { format, screen, day: theme === "light", total: progress.total, done, busy: timing.busy, paused: paused || adjusting };
  const latest = React.useRef(state);
  latest.current = state;

  React.useLayoutEffect(() => {
    const host = root.current!, page = host.closest<HTMLElement>(".nvu-driver-workspace");
    // Só esta página muda de moldura: a capa sai e a cena ocupa a tela, por trás do cabeçalho e da dock.
    page?.setAttribute("data-nvu-guide", "");
    document.documentElement.dataset.nvuLg = latest.current.format;
    window.dispatchEvent(new Event("nvu:profile-chrome"));
    const current = createGuideStage(host, inner.current!, latest.current, photo.src || "", photo.frames?.[latest.current.format] || null);
    stage.current = current;
    return () => { stage.current = null; current.destroy(); page?.removeAttribute("data-nvu-guide"); delete document.documentElement.dataset.nvuLg; window.dispatchEvent(new Event("nvu:profile-chrome")); setExploring(false); setDeparting(false); };
  }, []);
  React.useLayoutEffect(() => { document.documentElement.dataset.nvuLg = format; }, [format]);
  React.useLayoutEffect(() => { stage.current?.sync(state); });
  React.useLayoutEffect(() => { stage.current?.frame(photo.frames?.[format] || null); }, [photo.frames, format]);

  // O fundo é sempre a foto do veículo desta operação: ao trocar de veículo ou simulador, a anterior sai na hora.
  const src = photo.src || "", identity = photo.identity || "", lastIdentity = React.useRef(identity), swapping = React.useRef(false);
  if (photo.busy) swapping.current = true;
  React.useLayoutEffect(() => {
    if (lastIdentity.current !== identity) { lastIdentity.current = identity; swapping.current = false; stage.current?.clearPhoto(); }
    if (src) { stage.current?.photo(src, swapping.current); if (!photo.busy) swapping.current = false; return; }
    // Sem foto cadastrada: céu neutro com o pedido da foto. Enquanto ainda procura, espera um pouco antes de mostrar o céu.
    if (photo.missing) { stage.current?.photo(""); return; }
    const timer = window.setTimeout(() => stage.current?.photo(""), 1500);
    return () => window.clearTimeout(timer);
  }, [src, identity, photo.missing]);

  // Depois dos efeitos da foto: quando a tela de ajuste termina, a cena já conhece a foto e a posição novas.
  React.useLayoutEffect(() => {
    if (!draft || draft.done) return;
    const own = frames.current, next = stage.current!.edit(draft.ratio, own[format] || null);
    setEdit(next);
    // Girou a tela no meio do ajuste: o que foi escolhido em cada formato continua valendo.
    return () => { own[format] = next.value(); };
  }, [draft, format]);
  React.useLayoutEffect(() => {
    if (!draft) { edit?.end(); setEdit(null); return; }
    if (draft.identity !== (photo.identity || "")) { setDraft(null); return; }
    if (!draft.done) return;
    // Aplicada: a foto em ajuste só sai quando a da página, já no mesmo lugar, estiver pronta para aparecer.
    if (photo.src !== draft.src) { if (!photo.busy) setDraft(null); return; }
    let current = true;
    edit?.end();
    // A pessoa pode ter escolhido outra foto enquanto a anterior era
    // decodificada. As duas atualizações podem entrar no mesmo render.
    const closeApplied = () => {
      if (current) setDraft(active => active === draft ? null : active);
    };
    const timer = window.setTimeout(closeApplied, 2500);
    void Promise.resolve(base.current?.decode()).catch(() => {}).then(() => requestAnimationFrame(() => requestAnimationFrame(closeApplied)));
    return () => { current = false; window.clearTimeout(timer); };
  }, [draft, photo.identity, photo.src, photo.busy]);
  const applyAdjust = () => {
    if (!draft || !edit) return;
    const chosen = { ...frames.current, [format]: edit.value() };
    stage.current?.frame(chosen[format]!);
    const saving = draft.bytes ? photo.onApply!(draft.bytes, chosen) : photo.onReframe!(chosen);
    setDraft({ ...draft, done: true });
    // Não deu para guardar: a pessoa volta ao ajuste do jeito que deixou, com o motivo na tela.
    void saving.then(saved => { if (!saved && alive.current && draft.identity === wantedIdentity.current) { frames.current = chosen; setDraft({ ...draft, done: false }); } });
  };

  React.useEffect(() => {
    if (shown.key !== progress.replayKey || progress.done <= shown.done) { if (shown.key !== progress.replayKey || shown.done !== progress.done) setShown({ key: progress.replayKey, done: progress.done }); return; }
    const next = { key: progress.replayKey, done: progress.done }, finishIt = () => setShown(next);
    if (stage.current) stage.current.deliver(finishIt); else finishIt();
    // Garantia: o número nunca fica preso à animação.
    const timer = window.setTimeout(finishIt, 2600);
    return () => window.clearTimeout(timer);
  }, [progress.done, progress.replayKey, shown]);

  // Partida: a introdução do Modo PRO acontece aqui, na cena. O jogo só abre quando ela termina (playProIntro).
  React.useEffect(() => registerProIntro(() => {
    const host = root.current;
    if (!host || !host.getClientRects().length || host.closest("[inert]")) return null;
    let timer = 0, end = () => {};
    const ended = new Promise<void>(resolve => { end = () => { window.clearTimeout(timer); setDeparting(false); resolve(); }; });
    if (!stage.current?.departure(() => end())) return null;
    // Garantia: uma cena lenta ou perdida no meio nunca impede a abertura.
    timer = window.setTimeout(() => end(), 5200);
    setExploring(false); setDeparting(true);
    return ended;
  }), []);

  React.useEffect(() => {
    if (!adjusting) return;
    document.documentElement.dataset.nvuLgAdjust = "";
    return () => { delete document.documentElement.dataset.nvuLgAdjust; };
  }, [adjusting]);
  React.useEffect(() => {
    if (!exploring) return;
    document.documentElement.dataset.nvuLgExplore = "";
    return () => { delete document.documentElement.dataset.nvuLgExplore; };
  }, [exploring]);

  const total = Math.max(0, Math.round(progress.total)), segments = Math.min(MAX_SEGMENTS, Math.max(1, total)), lit = total ? done / total * segments : 0;
  // Só o trecho entregue com a página aberta acende com animação: ao abrir, a barra já vem pronta.
  const [opened, setOpened] = React.useState({ key: progress.replayKey, segments, lit: Math.floor(lit) });
  if (opened.key !== progress.replayKey || opened.segments !== segments) setOpened({ key: progress.replayKey, segments, lit: Math.floor(lit) });
  const remaining = Math.max(0, total - done), percent = Math.floor(total ? Math.min(100, done / total * 100) : progress.percent), complete = total > 0 && done >= total;
  const home = screen === "casa", late = timing.remaining === "Atrasado";
  const photoAction = photo.src ? "Substituir foto do veículo" : "Adicionar foto do veículo";

  const actions = <div className="lg-ac">
    <button type="button" aria-label="Informações da operação em andamento" aria-haspopup="dialog" aria-expanded={info.open} aria-controls={info.id} onClick={info.onOpen}><Info aria-hidden="true" />Informações</button>
    {results && <button type="button" aria-label="Ver resultados da operação em andamento" aria-pressed={results.open} onClick={results.onOpen} data-testid="driver-operation-results"><ChartNoAxesColumnIncreasing aria-hidden="true" />Resultados</button>}
    <button type="button" aria-label="Ver pinturas do veículo e reboque" onClick={vehicle.onPaints}><Download aria-hidden="true" />Pinturas</button>
    {onRoutes && <button type="button" aria-label="Ver rotas do contrato" onClick={onRoutes}><MapPin aria-hidden="true" />Rotas</button>}
  </div>;
  const operation = <div className="lg-op" data-lg="op">
    <h2 className="lg-nome" data-lg="title" title={vehicle.operationName}>{vehicle.operationName}</h2>
    <div className="lg-ve"><b>{vehicle.name}</b>{vehicle.trailer ? <span>, {vehicle.trailer}</span> : null}{partnership ? <em className="lg-parceria">Parceria</em> : null}</div>
    {actions}
    {format === "d" && startArea()}
  </div>;
  const figures = <div className="lg-pg" data-lg="pg">
    <div className="lg-num"><strong>{done}/{total}</strong><span>entregas</span><strong className="lg-pc">{percent}%</strong></div>
    <div className="lg-via" data-lg="via" role="progressbar" aria-label="Progresso da operação" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <div key={progress.replayKey} style={{ "--n": segments } as React.CSSProperties}>{Array.from({ length: segments }, (_, k) => {
        const part = Math.min(1, Math.max(0, lit - k));
        return <i key={k} className={part >= 1 ? (k >= opened.lit ? "is-on is-novo" : "is-on") : part > 0 ? "is-part" : k === Math.floor(lit) ? "is-next" : undefined} style={{ "--k": k, "--part": part } as React.CSSProperties} />;
      })}</div>
    </div>
    <div className="lg-sub"><span>{complete ? "Todas entregues" : remaining === 1 ? "Falta 1" : `Faltam ${remaining}`}</span>
      <p data-testid="driver-remaining-time"><Clock aria-hidden="true" /><span>Tempo restante</span> <strong data-late={late}>{timing.remaining}</strong></p></div>
  </div>;
  function startArea() {
    if (proInvite?.maintenanceMessage) return <section className="lg-aviso lg-manutencao" role="status" aria-label="Modo de envio em manutenção">
      <b>Envio em manutenção</b><p>{proInvite.maintenanceMessage}</p><button type="button" onClick={proInvite.onCloseMaintenance}>Entendi</button>
    </section>;
    if (finish) return <div className="lg-bt" data-testid="driver-operation-finish">
      <div className="lg-fim"><b>{finish.heading}</b><span>{finish.description || "Finalize a operação para continuar. O servidor confirmará as entregas."}</span></div>
      <button type="button" className="lg-go is-fim" onClick={finish.onFinish} disabled={finish.disabled}>{finish.label}</button>
    </div>;
    return <div className="lg-bt" data-testid="driver-operation-timing">
      <button type="button" className="lg-go nvu-glass-start" onClick={timing.onStart} disabled={timing.disabled} aria-busy={timing.busy}>
        <Navigation strokeWidth={2.2} aria-hidden="true" /><span>{timing.busy ? "Preparando…" : "Iniciar trabalho"}</span>
      </button>
    </div>;
  }
  const footer = <div className="lg-rod" data-lg="rod">
    {wallet}
    <label className="lg-sta" data-on={status.online && !status.suspended} data-suspended={status.suspended || undefined}>
      <span className="lg-tx"><small>Status</small><b>{status.suspended ? "Suspenso" : status.online ? "Disponível" : "Indisponível"}</b></span>
      <input type="checkbox" role="switch" aria-label="Disponível para fretes" checked={status.online} disabled={status.suspended} onChange={event => status.onChange(event.target.checked)} />
      <span className="lg-chave" aria-hidden="true"><i /></span>
    </label>
  </div>;

  return <section ref={root} onClick={onScene} className="nvu-lg" data-format={format} data-screen={screen} data-ajuste={adjusting ? "" : undefined} aria-label="Operação atual" data-testid="driver-operation-card" data-nvu-swipe-ignore={exploring || adjusting ? "" : undefined}>
    {/* A foto do veículo é esta, em HTML, do primeiro ao último quadro da tela inicial: a cena só acende a estrela por cima. */}
    <div className={`lg-foto${draft?.bytes && adjusting ? " is-tapada" : ""}`} aria-hidden="true">
      {/* Atrás da foto, a cor das bordas dela continua para cima (céu) e para baixo (chão); no Painel deitado, desfocada atrás do vidro. */}
      {photo.src && format !== "h" ? <i className="lg-ceu"><CachedImage key={identity} src={photo.src} alt="" decoding="sync" /></i> : null}
      {photo.src && format !== "h" ? <i className="lg-chao"><CachedImage key={identity} src={photo.src} alt="" decoding="sync" /></i> : null}
      {photo.src && format === "h" ? <i className="lg-fundo"><CachedImage key={identity} src={photo.src} alt="" decoding="sync" /></i> : null}
      {format === "h" ? <i className="lg-vidro" /> : null}
      {photo.src ? <i className="lg-jan"><CachedImage ref={base} key={identity} src={photo.src} alt="" decoding="sync" onLoad={event => { stage.current?.shape(src, event.currentTarget.naturalWidth, event.currentTarget.naturalHeight); photo.onLoad?.(); }} onError={photo.onError} /></i> : null}</div>
    {/* A foto nova, enquanto a pessoa ajusta: as mesmas camadas e medidas, por cima da atual, que volta intacta se ela cancelar. */}
    {draft?.bytes ? <div className="lg-foto is-nova" aria-hidden="true">
      {format === "h" ? <><i className="lg-fundo"><img src={draft.src} alt="" decoding="sync" /></i><i className="lg-vidro" /></> : <><i className="lg-ceu"><img src={draft.src} alt="" decoding="sync" /></i><i className="lg-chao"><img src={draft.src} alt="" decoding="sync" /></i></>}
      <i className="lg-jan"><img src={draft.src} alt="" decoding="sync" /></i></div> : null}
    <img className="lg-estrela" src={guideStar} alt="" aria-hidden="true" decoding="sync" />
    <div ref={inner} className="lg-in">
      <input ref={photo.inputRef} type="file" accept="image/*" className="hidden" onChange={event => void onChosen(event)} />

      <div className="lg-casa" aria-hidden={!home || adjusting} inert={!home || adjusting}>
        <div className="lg-placa" data-lg="p0" aria-hidden="true" />
        <div className="lg-topo">
          {/* Escondido até tocar na imagem (ou chegar nele pelo teclado). Enquanto salva, mostra o andamento. */}
          {photo.src && photo.onReframe && !working && <button type="button" className={`lg-exb lg-troca${editing ? "" : " is-oculta"}`} aria-label="Ajustar a posição da foto" title="Ajustar a posição da foto" disabled={!photo.canEdit} onClick={() => { setEditing(false); void beginAdjust(photo.src!, null).catch(() => {}); }} data-testid="vehicle-photo-adjust"><Move aria-hidden="true" /><span>Ajustar</span></button>}
          {(working || photo.src || !photo.missing) && <button type="button" className={`lg-exb lg-troca${photo.src && !working && !editing ? " is-oculta" : ""}`} aria-label={photoAction} title={photoAction} disabled={working || !photo.canEdit} onClick={() => { setEditing(false); photo.onPick(); }} data-testid="vehicle-photo-change"><Camera aria-hidden="true" /><span>{opening ? "Abrindo…" : photo.busy ? "Salvando…" : photo.src ? "Trocar foto" : "Adicionar foto"}</span></button>}
          {photo.src && <button type="button" className="lg-exb" onClick={() => setExploring(true)}><Glow />Explorar</button>}
        </div>
        {!photo.src && (photo.missing
          ? <button type="button" className="lg-semfoto" disabled={working || !photo.canEdit} onClick={photo.onPick} data-testid="vehicle-photo-alert"><ImagePlus aria-hidden="true" /><b>Adicione a foto do veículo antes de começar</b><small>Ela aparece no Ranking e no seu perfil.</small></button>
          : null)}
        <div className="lg-avisos">
          {controls}
          {photo.error && <p role="alert" className="lg-aviso" data-tone="error">{photo.error}</p>}
          {photo.pending && !photo.busy && <p role="status" className="lg-aviso">Foto salva no aparelho. Sincronização pendente; será tentada quando a conexão voltar.</p>}
          {notice}{sync}
        </div>
        {format === "d" ? <>{operation}{figures}</> : <div className="lg-dir">{operation}{figures}{startArea()}</div>}
        {footer}
      </div>

      {draft && adjusting && edit && <GuideAdjust edit={edit} format={format} src={draft.src} ratio={draft.ratio} fresh={Boolean(draft.bytes)} opening={opening} error={photo.error} onApply={applyAdjust} onCancel={() => setDraft(null)} onOther={photo.onPick} />}

      {choosing && <GuideStep onStep={setBubble}>{proInvite!.content}</GuideStep>}

      {exploring && screen === "explorar" && <div className="lg-exp">
        <PageBack onBack={() => setExploring(false)} />
        <div className="lg-ex-t"><button type="button" className="lg-fi" onClick={() => setExploring(false)} aria-label="Voltar ao trabalho atual"><ArrowLeft aria-hidden="true" />Voltar</button>
          <button type="button" className="lg-fi" aria-label={photoAction} disabled={working || !photo.canEdit} onClick={photo.onPick}><Camera aria-hidden="true" />{opening ? "Abrindo…" : photo.busy ? "Salvando…" : "Trocar foto"}</button></div>
        <p className="lg-dica">Arraste para iluminar</p>
        <div className="lg-ex-b"><button type="button" className="lg-fi" onClick={info.onOpen}><span className="lg-corta">{vehicle.name}</span>{vehicle.trailer ? <span className="lg-corta is-m">{vehicle.trailer}</span> : null}</button>
          <button type="button" className="lg-fi" onClick={vehicle.onPaints}><Download aria-hidden="true" />Pinturas</button></div>
      </div>}
    </div>
  </section>;
}

/** Descobre em que passo a escolha do modo está (modo ou bolha) para a estrela acompanhar. */
function GuideStep({ children, onStep }: { children: React.ReactNode; onStep: (bubble: boolean) => void }) {
  const host = React.useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const node = host.current!, read = () => onStep(node.querySelector("[data-step]")?.getAttribute("data-step") === "pro");
    read();
    const watch = new MutationObserver(read);
    watch.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-step"] });
    return () => { watch.disconnect(); onStep(false); };
  }, [onStep]);
  return <div ref={host} className="lg-escolha">{children}</div>;
}
