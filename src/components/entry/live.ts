import { createLoneStar } from "../driver/guide/scene";
import { carsSize, LANDS, TRAFFIC_STILL, trafficClock } from "../traffic/still";
import { createPace } from "./pace";
import { byProcessor, createTraffic, type RoadMode } from "../traffic/traffic";

/**
 * O que está vivo na entrada: os veículos 3D na estrada e a estrela de cristal, cada um no próprio canvas transparente. Roda numa
 * linha separada (live.worker.ts): abrir o app, montar uma página ou ler dados não segura nenhum quadro. Os canvas são levados de
 * um lugar a outro pela página, em transform; aqui só se desenha o que há dentro deles.
 */
export type LiveScene = {
  road: RoadMode; /** raio da estrela em pontos, lado e densidade do canvas dela */ r: number; side: number; k: number;
  /** a paisagem que o cristal reflete, a partir do canto do canvas dele */ land: number[];
};
export type LiveOrder =
  | { to: "liga"; cars: OffscreenCanvas | HTMLCanvasElement; star: OffscreenCanvas | HTMLCanvasElement; anyGpu: boolean; /** o que este aparelho já mostrou dar conta */ level: LiveLevel }
  /** Os modelos e a paisagem que o cristal reflete. Vêm depois de "liga": a placa já vai preparando os programas dela. */
  | { to: "traz"; fleet: ArrayBuffer; view: ImageBitmap }
  /** Monta a cena desta tela e avisa ("pronta") com o primeiro quadro na tela, parado no instante das imagens de abertura. */
  | { to: "arma"; scene: LiveScene }
  /** As imagens já saíram: o trânsito parte. */
  | { to: "anda"; on: boolean; /** só o que está à vista é desenhado */ cars: boolean; star: boolean }
  /** Como a estrela fica; `turn`: voltas em torno de si enquanto ela viaja. */
  | { to: "estrela"; rings: number; open: number; turn: number }
  /** Fora da tela: nenhum quadro e nenhuma memória de tela. */
  | { to: "dorme" };
/** "sem": este aparelho não tem placa de vídeo que dê conta; ficam as imagens. "falhou": agora não deu (placa ocupada ou reiniciada); vale tentar de novo. */
export type LiveNews = "pronta" | "sem" | "falhou" | /** passou do ponto com a tela aberta: da próxima vez já abre mais leve */ "pesada";

/**
 * O que a placa de vídeo dá conta, decidido antes de a tela abrir e nunca com ela à vista: 0 tudo; 1 a estrela com menos pontos;
 * 2 também metade dos quadros, sempre no mesmo compasso; 3 também os veículos com menos pontos, a 20 quadros. Nem isso: ficam as imagens.
 */
export type LiveLevel = 0 | 1 | 2 | 3;
/** Tempo de placa (ms) que cabe num quadro de cada nível, com folga para o resto da tela. */
const FITS = [9, 10, 25, 42] as const;
/** Medidas de cada nível e o mais (ms) que a escolha pode levar depois de a placa estar aquecida. */
const TRIES = 5, WEIGH = 320;

export function startLive(tell: (news: LiveNews) => void): (order: LiveOrder) => void {
  let carsGl: WebGL2RenderingContext | null = null, starGl: WebGL2RenderingContext | null = null;
  let traffic: Awaited<ReturnType<typeof createTraffic>> = null, star: Awaited<ReturnType<typeof createLoneStar>> = null;
  let making: Promise<boolean> | null = null, scene: LiveScene | null = null, anyGpu = false, off = false;
  let waiting = 0, moving = false, told = true, drawn = 0, t = 0, level: LiveLevel = 0, weighed = false, soft = false, show = { cars: true, star: true };
  /** desenhos que a placa ainda não terminou */
  let flying: [WebGL2RenderingContext, WebGLSync][][] = [];
  const pace = createPace(), clock = trafficClock(), S = { rings: 1, open: 0, turn: 0 }, now = { ...S };

  type Goods = Extract<LiveOrder, { to: "traz" }>;
  let deliver: (goods: Goods) => void = () => {};
  const goods = new Promise<Goods>(done => { deliver = done; });
  const context = (canvas: OffscreenCanvas | HTMLCanvasElement, antialias: boolean) => (canvas as HTMLCanvasElement).getContext("webgl2", { alpha: true, antialias, powerPreference: "high-performance" });
  async function light(order: Extract<LiveOrder, { to: "liga" }>) {
    anyGpu = order.anyGpu; level = order.level;
    carsGl = context(order.cars, true); starGl = context(order.star, false);
    if (!carsGl || !starGl) return false;
    soft = byProcessor(carsGl);
    if (soft && !anyGpu) return false;
    [traffic, star] = await Promise.all([createTraffic(carsGl, { over: true, fleet: goods.then(g => g.fleet) }), createLoneStar(starGl, goods.then(g => g.view))]);
    return Boolean(traffic && star);
  }
  const quit = () => { off = true; scene = null; tell(soft || !carsGl || !starGl ? "sem" : "falhou"); };

  /**
   * Mede a placa com a tela ainda fechada e escolhe o nível. O primeiro desenho prepara os programas dela e não entra na conta: no
   * Windows só isso pode levar mais de um segundo, na placa mais rápida. `false`: nem no mais leve.
   */
  function weigh() {
    if (weighed || anyGpu) return true;
    const pixel = new Uint8Array(4);
    const spend = () => { const from = performance.now(); draw(0); for (const gl of [carsGl!, starGl!]) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return performance.now() - from; };
    spend();
    const began = performance.now();
    for (;;) {
      let best = 1e3; for (let i = 0; i < TRIES && best > FITS[level] && (i < 2 || performance.now() - began < WEIGH); i++) best = Math.min(best, spend());
      // O nível 2 desenha o mesmo que o 1, com o dobro do tempo: não precisa de outra medida.
      if (level === 1 && best > FITS[1] && best <= FITS[2]) level = 2;
      if (best <= FITS[level]) { weighed = true; pace.set(best, level < 2 ? 1 : level); return true; }
      if (level === 3) return false;
      level = level === 0 ? 1 : 3;
    }
  }

  /* O próximo quadro da tela. Escondida, a tela não dá quadros: o relógio garante que a preparação termine. */
  function next() {
    if (waiting || !scene || off) return;
    const mine = ++sequence; let ran = false;
    const go = (at: number) => { if (ran) return; ran = true; clearTimeout(timer); if (mine === waiting) { waiting = 0; frame(at); } };
    waiting = mine; const timer = setTimeout(() => go(performance.now()), 90); requestAnimationFrame(go);
  }
  let sequence = 0;
  /** Desenhos ainda na placa. */
  function pending() {
    while (flying.length && flying[0].every(([gl, sync]) => gl.isContextLost() || gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED)) flying.shift()!.forEach(([gl, sync]) => gl.deleteSync(sync));
    return flying.length;
  }
  /** `at`: a hora do quadro da tela, igual para tudo o que aparece nele. É ela que move os veículos, não a hora em que o código rodou. */
  function frame(at: number) {
    if (!scene || !traffic || !star || off) return;
    if (carsGl!.isContextLost() || starGl!.isContextLost()) return quit();
    const queue = pending();
    if (!told) {
      // O quadro que "pronta" anuncia já saiu da placa.
      if (queue) return next();
      if (drawn > 1) { told = true; tell("pronta"); return; }
      draw(0); return next();
    }
    if (!moving) return; // parada: nada muda até a ordem de andar
    const dt = pace.tick(at, queue); if (dt) draw(dt);
    // Não deu conta com a tela aberta: menos quadros, no mesmo compasso. Nada troca de imagem nem de nitidez à vista.
    if (!anyGpu && pace.eased()) tell("pesada");
    next();
  }
  function draw(dt: number) {
    const s = scene!, q = dt ? 1 - Math.exp(-dt * 6) : 1; t += dt; drawn++;
    now.rings += (S.rings - now.rings) * q; now.open += (S.open - now.open) * q; now.turn += (S.turn - now.turn) * (dt ? 1 - Math.exp(-dt * 3.2) : 1);
    const z = level > 2 ? .66 : 1, [w, h] = carsSize(s.road), [W, H] = LANDS[s.road], box = TRAFFIC_STILL[s.road].box, gl = carsGl!, canvas = gl.canvas;
    const time = clock.now(s.road, dt, moving), used: WebGL2RenderingContext[] = [];
    if (show.cars) {
      const across = Math.round(w * z), down = Math.round(h * z);
      if (canvas.width !== across || canvas.height !== down) { canvas.width = across; canvas.height = down; }
      gl.viewport(0, 0, across, down); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); used.push(gl);
      traffic!.draw({ mode: s.road, w, h, k: z, land: [-box[0] * W, -box[1] * H, W, H], lum: 1, t: time, star: .6, show: 1 });
    }
    if (show.star) { used.push(starGl!); star!({ side: s.side, r: s.r, k: s.k * [1, .7, .7, .5][level], land: s.land, t: t % 900, yaw: .5 * Math.sin(t * .75 + .86) + now.turn * Math.PI * 2, pit: .13 * Math.sin(t * .53 + 1.18), rol: now.open * 3, abre: now.open, aneis: now.rings }); }
    flying.push(used.flatMap(each => { const sync = each.fenceSync(each.SYNC_GPU_COMMANDS_COMPLETE, 0); each.flush(); return sync ? [[each, sync] as [WebGL2RenderingContext, WebGLSync]] : []; }));
  }

  return order => {
    if (off) return;
    if (order.to === "traz") return deliver(order);
    if (order.to === "liga") { making = light(order).catch(() => false); return; }
    if (order.to === "estrela") { S.rings = order.rings; S.open = order.open; S.turn += order.turn; return; }
    if (order.to === "anda") { const was = moving; moving = order.on; show = { cars: order.cars, star: order.star }; if (moving && !was) { pace.start(performance.now()); next(); } return; }
    if (order.to === "dorme") {
      scene = null; moving = false; waiting = 0; sequence++;
      for (const gl of [carsGl, starGl]) if (gl && traffic) gl.canvas.width = gl.canvas.height = 1;
      return;
    }
    const wanted = order.scene;
    void making?.then(ok => {
      if (!ok) return quit();
      scene = wanted; moving = false; t = 0; show = { cars: true, star: true }; clock.reset(); now.turn = S.turn = 0; Object.assign(now, S); waiting = 0;
      if (!weigh()) return quit();
      told = false; drawn = 0; next();
    });
  };
}
