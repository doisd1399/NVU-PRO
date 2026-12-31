import type { PhotoFrame, PhotoFrames } from "../../../lib/vehiclePhotoFrame";
import { frameBox, shownPart, type Box } from "../guide/framing";
import { borrowScene, cropAspect, emptySky, preparePhoto, type GuideFormat } from "../guide/stage";
import type { GuideScene } from "../guide/scene";

/**
 * Chegada: a estrela completa a última entrega, cruza a linha e a luz dela revela o caminhão. Laranja fora do prazo.
 *
 * O HTML é da página (OperationArrival); aqui ficam só o tempo da animação e a cena, que segue a posição real dos elementos.
 * Mesma cena da Luz-guia: já preparada pelo Trabalho atual, não custa nada de novo ao aparelho.
 */
export type ArrivalScreen = "fim" | "viagens" | "cartao";
export type ArrivalState = { format: GuideFormat; w: number; h: number; z: number; top: number; screen: ArrivalScreen; sel: number; day: boolean; late: boolean };
export type ArrivalStage = ReturnType<typeof createArrivalStage>;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (t: number) => t * t * (3 - 2 * t);
const calm = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const coarse = () => Boolean(window.matchMedia?.("(pointer: coarse)").matches);
/** Quanto se espera pela cena e pela foto antes de começar sem elas: a tela nunca fica parada por causa da rede. */
const PATIENCE = 1600;
const NONE = [new Float32Array(20), new Float32Array(15)];

export function createArrivalStage(root: HTMLElement, inner: HTMLElement, star: HTMLElement, initial: ArrivalState, onFlat: () => void) {
  let S = { ...initial };
  const { holder, giveBack } = borrowScene();
  let scene: GuideScene | null = null, alive = true, started = false, hasPhoto = false, sky = false, flat = false;
  let frame = 0, last = 0, tick = 0, average = .016, seen = 0, quality = 1, K = 1, dirty = true, jump = true, follow = false;
  let act = 0, clock = 0, crossed = false, revealed = false, touch: number[] | null = null;
  let aspect = 2.12, frames: PhotoFrames = {}, wanted: string | null = null;
  let photo: Box = [0, 0, 1, 1], cut = [0, 1], clear = [-2, -1, 1, 1], text = 1, u = 1;
  const at: { from: number[]; to: number[]; seal: number[]; trip: number[] | null; card: number[] | null } = { from: [0, 0], to: [0, 0], seal: [0, 0], trip: null, card: null };
  const E = { x: 0, y: 0, r: 20, vx: 0, vy: 0, yaw: .4, pit: 0, rol: 0, abre: 0, tor: 0, al: 1, aneis: 0, bolha: 0, arco: 0, luz: .6, alc: 120, glow: .8, carga: 0 };
  const G = { foco: 0, onda: [0, 0, 0, 0], farol: [0, 0], rev: [0, 0, 0, 0], raio: 0, spin: 0, turned: 0, foto: null as number[] | null, t: 0 };
  const trail = Array.from({ length: 14 }, () => [0, 0, 0]);

  /* ---------- medidas ---------- */
  const box = (e: Element | null): Box | null => {
    if (!e) return null;
    const a = inner.getBoundingClientRect(), b = e.getBoundingClientRect(), z = a.width / S.w || 1;
    return b.width ? [(b.left - a.left) / z, (b.top - a.top) / z, b.width / z, b.height / z] : null;
  };
  const find = (name: string) => inner.querySelector(`[data-ch="${name}"]`);
  function measure() {
    dirty = false;
    const { w: W, h: H, format } = S, v = format === "v", mold = cropAspect(aspect), block = box(find("bloco")), name = box(find("nome")), bar = Array.from(inner.querySelectorAll(".ch-via i"), box).filter(Boolean) as Box[];
    u = format === "d" ? 1.6 : format === "h" ? .82 : 1;
    if (!block || !name || !bar.length) return;
    // Onde a foto fica em cada formato: em pé, acima do bloco; deitado e no computador, à direita dele.
    let view: Box;
    if (v) { const end = block[1] + 6, top = 58 + S.top, fh = end - top, fw = Math.max(Math.min(fh * mold, W * 2.1), W); view = [W / 2 - fw * (aspect > 1.8 ? .60 : .5), end - fw / mold, fw, fw / mold]; clear = [-2, -1, end + 150, -152 - S.top]; text = block[1]; }
    else if (format === "d") { const fw = Math.max(W * .92, H * .80 * mold), fh = fw / mold; view = [W - fw * .76, H * .47 - fh / 2, fw, fh]; clear = [W * .25, W * .50, H * .47 + fh / 2 + 150, 120]; text = H * 2; }
    else { const fh = H * 1.02, fw = fh * mold; view = [W - fw * .765, H * .46 - fh / 2, fw, fh]; clear = [W * .30, W * .60, H * 1.3, 40]; text = H * 2; }
    const own: PhotoFrame | undefined = frames[format];
    let shown = view;
    if (own) {
      // O enquadramento que a pessoa escolheu em Trabalho atual vale aqui também.
      const room: Box = v ? [0, 58 + S.top, W, block[1] + 6 - 58 - S.top] : view;
      photo = frameBox(room, aspect, own, v); shown = shownPart(room, photo);
    } else {
      const [x, y, w, h] = view;
      photo = aspect < w / h ? [x, y - (w / aspect - h) * .55, w, w / aspect] : [x - (h * aspect - w) / 2, y, h * aspect, h];
    }
    cut = [(shown[1] - photo[1]) / photo[3], (shown[1] + shown[3] - photo[1]) / photo[3]];
    const end = bar[bar.length - 1], before = bar[bar.length - 2] || [end[0], end[1], 0, end[3]], nome = find("nome")!, range = document.createRange();
    range.selectNodeContents(nome);
    const written = range.getBoundingClientRect().width / S.z;
    at.from = [before[0] + before[2], before[1] + before[3] / 2]; at.to = [end[0] + end[2], end[1] + end[3] / 2];
    // Em repouso ela é um selo ao lado do nome da operação, nunca sobre o caminhão.
    at.seal = [v ? W - 62 : name[0] + Math.min(name[2], written) + 62 * u, name[1] + name[3] / 2];
    const trip = box(inner.querySelector(`[data-no="${S.sel}"]`)), options = box(find("opcoes"));
    at.trip = trip && [trip[0] + trip[2] / 2, trip[1] + trip[3] / 2];
    at.card = options && (v ? [W - 36, 30 + S.top] : [options[0] + options[2] - 20, (format === "d" ? 56 : 26) + S.top]);
    if (flat) photo.forEach((n, i) => root.style.setProperty(["--fx", "--fy", "--fw", "--fh"][i], `${(n * S.z).toFixed(1)}px`));
  }
  function resolution() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3) * S.z;
    K = Math.min(dpr, Math.sqrt((coarse() ? 1.6e6 : 3e6) / (S.w * S.h))) * quality;
    scene?.size(Math.round(S.w * K), Math.round(S.h * K));
  }

  /* ---------- a chegada ---------- */
  const setAct = (n: number) => { act = n; root.dataset.ato = String(n); };
  function begin() {
    if (started || !alive) return;
    started = true; window.clearTimeout(patience);
    if (calm()) { finish(); return; }
    measure();
    clock = 0; crossed = false; revealed = false; E.x = at.from[0]; E.y = at.from[1]; E.vx = E.vy = 0; E.r = 18 * u; jump = true;
    root.dataset.pronta = "";
  }
  /** Vai direto ao fim: toque durante a animação ou menos movimento. */
  function finish() {
    window.clearTimeout(patience); started = true; root.dataset.pronta = "";
    if (act < 2) { root.dataset.ja = ""; setAct(2); requestAnimationFrame(() => requestAnimationFrame(() => { delete root.dataset.ja; })); }
    clock = 9; crossed = revealed = true; G.raio = 4000; G.farol = [0, 0]; dirty = true;
  }
  function story(dt: number) {
    if (!started || act === 2 && clock > 3) return;
    clock += dt;
    if (clock > .55 && act === 0) setAct(1);
    if (clock > 1.17 && !crossed) { crossed = revealed = true; G.rev[0] = at.to[0]; G.rev[1] = at.to[1]; G.onda = [at.to[0], at.to[1], 0, .5]; G.spin += Math.PI * 2; }
    if (clock > 1.5 && act === 1) setAct(2);
    if (clock > 1.35 && clock < 2.45) { const k = (clock - 1.35) / 1.1; G.farol = [lerp(-120, S.w + 160, smooth(k)), Math.sin(k * Math.PI) * .9]; } else G.farol[1] = 0;
  }
  function step(dt: number, t: number) {
    if (dirty) measure();
    story(dt);
    const a = { x: E.x, y: E.y, r: 18 * u, luz: 1, alc: 150 * u, glow: .8, aneis: 0, m: 5.2 }, quiet = calm(), home = S.screen === "fim";
    if (home) {
      if (act === 0) { [a.x, a.y] = at.from; a.luz = .8; }
      else if (!crossed) { [a.x, a.y] = at.to; a.m = 9; a.luz = 1.3; }
      else { [a.x, a.y] = at.seal; a.r = 30 * u; a.aneis = 1; a.alc = 260 * u; a.luz = 1.7; a.glow = 1; a.m = clock < 3 ? 4.2 : 5.2; }
      if (touch && act === 2) { [a.x, a.y] = touch; a.aneis = 0; a.r = 26 * u; a.luz = 2.3; a.alc = 230 * u; a.m = 12; }
    } else if (S.screen === "viagens" && at.trip) { [a.x, a.y] = at.trip; a.r = 19 * u; a.m = 7; a.alc = 130 * u; }
    else if (S.screen === "cartao" && at.card) { [a.x, a.y] = at.card; a.r = 14 * u; a.alc = 100 * u; }
    const q = 1 - Math.exp(-dt * 5), still = jump || quiet;
    if (still || follow) { E.x = a.x; E.y = a.y; E.vx = E.vy = 0; }
    else {
      E.vx += ((a.x - E.x) * a.m * a.m - E.vx * a.m * 1.8) * dt;
      E.vy += ((a.y - E.y) * a.m * a.m - E.vy * a.m * 1.8 - E.vx * .5 * Math.min(1, Math.abs(a.x - E.x) / 160)) * dt;
      E.x += E.vx * dt; E.y += E.vy * dt;
    }
    for (const k of ["r", "luz", "alc", "glow", "aneis"] as const) E[k] = still ? a[k] : lerp(E[k], a[k], q);
    E.carga = lerp(E.carga, 0, q);
    G.turned = still ? G.spin : lerp(G.turned, G.spin, 1 - Math.exp(-dt * 2.6));
    E.yaw = quiet ? .38 : .5 * Math.sin(t * .75) + clamp(E.vx / 1500, -.7, .7); E.pit = quiet ? .12 : .13 * Math.sin(t * .53 + 1); E.rol = G.turned + clamp(E.vx / 2600, -.35, .35);
    G.foco = still ? +!home : lerp(G.foco, +!home, 1 - Math.exp(-dt * 6)); if (Math.abs(G.foco - +!home) < .002) G.foco = +!home;
    // Só a foto deste veículo aparece: enquanto ela não chega, a luz não revela nada.
    G.rev[3] = hasPhoto ? .15 : 0;
    if (revealed && hasPhoto) G.raio = Math.min(4000, G.raio + dt * 1050 * u);
    if (!crossed) { G.rev[0] = E.x; G.rev[1] = E.y; G.raio = hasPhoto ? 150 * u : 0; }
    G.rev[2] = G.raio;
    if (G.onda[3] > .002) { G.onda[2] += dt * 900 * u; G.onda[3] *= Math.exp(-dt * 1.9); } else G.onda[3] = 0;
    const f = home ? photo : [photo[0] - photo[2] * .03, photo[1] - photo[3] * .03, photo[2] * 1.06, photo[3] * 1.06];
    G.foto = !G.foto || still ? [...f] : G.foto.map((v, n) => { const next = lerp(v, f[n], 1 - Math.exp(-dt * 5)); return Math.abs(next - f[n]) < .2 ? f[n] : next; });
    G.t += dt;
    if (still || follow) trail.forEach(p => { p[0] = E.x; p[1] = E.y; p[2] = 0; });
    else if (G.t > .028) { G.t = 0; const p = trail.pop()!; p[0] = E.x; p[1] = E.y; p[2] = clamp((Math.hypot(E.vx, E.vy) - 60) / 420) * .8; trail.unshift(p); }
    jump = follow = false;
  }
  function draw(t: number) {
    if (flat || !scene) { star.style.transform = `translate(${E.x}px,${E.y}px) scale(${E.r * 2.9 / 100})`; return; }
    if (!G.foto) return;
    const v = S.format === "v", melt = v ? [92, 70] : [90, 90], high = G.foto[3] * (cut[1] - cut[0]), away = S.screen !== "fim", day = +S.day;
    scene.draw({ w: S.w, h: S.h, k: K, t: t % 900, foto: G.foto, borda: melt.map(n => n / high), faixa: cut, corre: false, dia: [day, day], wipe: [0, 0, 0],
      clear: [clear[0], clear[1], clear[2], clear[3] * (1 + G.foco * (v ? S.day ? -.35 : 0 : .4))], foco: G.foco, win: [0, 0, 1, 1], winF: [.2, .5], txt: away && S.day ? lerp(text, v ? 70 : 0, G.foco) : text,
      lente: 0, pl: NONE[0], plA: NONE[1], e: E, onda: G.onda, farol: G.farol, vel: .55, exp: 0, tr: trail.flat(), espelho: 0, veu: 1, rev: G.rev, amb: +S.late, neb: G.foco * (S.day ? .86 : .78) });
  }
  function loop(ms: number) {
    if (!alive) return;
    frame = requestAnimationFrame(loop);
    const raw = Math.min((ms - last) / 1000, .25);
    if (document.hidden) { last = ms; return; }
    // Parada ao lado do nome, 30 quadros por segundo bastam.
    tick++;
    const rest = act === 2 && clock > 3 && !touch && Math.hypot(E.vx, E.vy) < 4 && !dirty && G.foco === +(S.screen !== "fim") && raw < .03;
    if (rest && tick % 2) return;
    if (scene?.behind()) return;
    last = ms;
    step(Math.min(raw, .05), ms / 1000); draw(ms / 1000);
    // Aparelho que não acompanha: a cena perde um pouco de resolução, nunca o movimento.
    if (!rest) { average += (raw - average) * .06; if (++seen > 50 && average > .024 && quality > .55) { quality -= .15; seen = 0; resolution(); } }
  }

  /* ---------- cena e foto ---------- */
  const lost = () => { scene = null; flatten(); };
  function flatten() { if (flat || !alive) return; flat = true; root.dataset.flat = ""; dirty = true; onFlat(); }
  async function upload(src: string | null) {
    if (!scene) return;
    // `null`: ainda procurando a foto. Nada de outro veículo aparece no lugar dela.
    if (src === null || src === "") {
      if (!await scene.photo(emptySky())) return;
      holder.photo = ""; holder.aspect = 2.124;
      if (src === "" && alive && wanted === "") { aspect = 2.124; show(true); }
      return;
    }
    if (holder.photo === src) { scene.keep(); aspect = holder.aspect; show(); return; }
    try {
      const ready = await preparePhoto(src);
      if (!alive || wanted !== src || !scene || !await scene.photo(ready.image)) return;
      holder.photo = src; holder.aspect = ready.aspect;
      if (!alive || wanted !== src) return;
      aspect = ready.aspect; show();
    } catch { if (alive && wanted === src) { wanted = ""; void upload(""); } }
  }
  function show(empty = false) {
    // A foto que chega depois do começo também é revelada pela luz, a partir da estrela. A troca da miniatura pela inteira, não.
    if ((!hasPhoto || sky && !empty) && crossed) { G.rev[0] = E.x; G.rev[1] = E.y; G.raio = calm() ? 4000 : 0; }
    hasPhoto = true; sky = empty; G.foto = null; dirty = true; begin();
  }
  root.dataset.ato = "0";
  holder.canvas.addEventListener("webglcontextlost", lost);
  inner.before(holder.canvas);
  measure();
  const patience = window.setTimeout(() => { if (!flat && !hasPhoto) void upload(null).then(begin); else begin(); }, PATIENCE);
  void holder.scene.then(ready => {
    if (!alive) return;
    if (!ready) { flatten(); begin(); return; }
    scene = ready; resolution();
    if (wanted !== null) void upload(wanted);
  });
  const observer = new ResizeObserver(() => { dirty = true; });
  observer.observe(inner); const block = find("bloco"); if (block) observer.observe(block);
  const lettered = () => { dirty = true; };
  void document.fonts?.ready.then(lettered);
  const onScroll = () => { dirty = follow = true; };
  root.addEventListener("scroll", onScroll, { capture: true, passive: true });
  frame = requestAnimationFrame(t => { last = t; loop(t); });

  return {
    /** Chamado a cada desenho do React: tela, viagem escolhida, tamanho ou tema podem ter mudado. */
    sync(next: ArrivalState) {
      const before = S; S = { ...next }; dirty = true;
      if (before.w !== S.w || before.h !== S.h || before.z !== S.z || before.format !== S.format) { resolution(); jump = true; G.foto = null; }
      if (before.screen !== S.screen) touch = null;
    },
    /** `null`: ainda procurando; vazio: o veículo não tem foto. */
    photo(src: string | null, own: PhotoFrames) {
      if (JSON.stringify(own) !== JSON.stringify(frames)) { frames = own; dirty = true; G.foto = null; }
      if (src === wanted) return;
      wanted = src;
      if (src !== null) void upload(src);
    },
    /** A foto comum, quando não há cena: a proporção vem dela. */
    shape(ratio: number) { if (flat) { aspect = ratio; dirty = true; } },
    /** `true`: a animação ainda corria e foi pulada. */
    skip() { if (act === 2) return false; finish(); return true; },
    /** Dedo ou mouse pressionado na foto: a estrela vai até lá e ilumina o caminhão. */
    hold(point: number[] | null) { touch = point && act === 2 && clock > 2 ? point : null; return Boolean(touch); },
    cheer() { E.carga = 1; G.spin += Math.PI; },
    destroy() {
      alive = false; cancelAnimationFrame(frame); window.clearTimeout(patience); observer.disconnect(); root.removeEventListener("scroll", onScroll, { capture: true });
      holder.canvas.removeEventListener("webglcontextlost", lost); giveBack();
      for (const flag of ["flat", "ja", "pronta"]) delete root.dataset[flag];
    },
  };
}
