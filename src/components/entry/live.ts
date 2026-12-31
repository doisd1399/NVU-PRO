import { createLoneStar } from "../driver/guide/scene";
import { carsSize, LANDS, TRAFFIC_STILL, trafficClock } from "../traffic/still";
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
  | { to: "liga"; cars: OffscreenCanvas | HTMLCanvasElement; star: OffscreenCanvas | HTMLCanvasElement; fleet: ArrayBuffer; view: ImageBitmap; anyGpu: boolean }
  /** Monta a cena desta tela e avisa ("pronta") com o primeiro quadro na tela, parado no instante das imagens de abertura. */
  | { to: "arma"; scene: LiveScene }
  /** As imagens já saíram: o trânsito parte. */
  | { to: "anda"; on: boolean }
  /** Como a estrela fica; `turn`: voltas em torno de si enquanto ela viaja. */
  | { to: "estrela"; rings: number; open: number; turn: number }
  /** Fora da tela: nenhum quadro e nenhuma memória de tela. */
  | { to: "dorme" };
/** "fraca": sem placa de vídeo, ou ela não dá conta; ficam as imagens. */
export type LiveNews = "pronta" | "fraca";

/** Quadro mais longo (ms) que ainda é fluido; e o que faz a placa desistir. */
const SMOOTH = 24, SLOW = 75;

export function startLive(tell: (news: LiveNews) => void): (order: LiveOrder) => void {
  let carsGl: WebGL2RenderingContext | null = null, starGl: WebGL2RenderingContext | null = null;
  let traffic: Awaited<ReturnType<typeof createTraffic>> = null, star: Awaited<ReturnType<typeof createLoneStar>> = null;
  let making: Promise<boolean> | null = null, scene: LiveScene | null = null, anyGpu = false, off = false;
  let waiting = 0, moving = false, told = true, drawn = 0, last = 0, t = 0, sent = 0, cost = 14, every = 1, skipped = 0, sharp = 1, heavy = 0;
  let fences: [WebGL2RenderingContext, WebGLSync][] = [];
  const clock = trafficClock(), S = { rings: 1, open: 0, turn: 0 }, now = { ...S };

  const context = (canvas: OffscreenCanvas | HTMLCanvasElement, antialias: boolean) => (canvas as HTMLCanvasElement).getContext("webgl2", { alpha: true, antialias, powerPreference: "high-performance" });
  async function light(order: Extract<LiveOrder, { to: "liga" }>) {
    anyGpu = order.anyGpu;
    carsGl = context(order.cars, true); starGl = context(order.star, false);
    if (!carsGl || !starGl || byProcessor(carsGl) && !anyGpu) return false;
    [traffic, star] = await Promise.all([createTraffic(carsGl, { over: true, fleet: order.fleet }), createLoneStar(starGl, order.view)]);
    return Boolean(traffic && star);
  }
  const quit = () => { off = true; scene = null; tell("fraca"); };

  /* O próximo quadro da tela. Escondida, a tela não dá quadros: o relógio garante que a preparação termine. */
  function next() {
    if (waiting || !scene || off) return;
    const mine = ++sequence; let ran = false;
    const go = () => { if (ran) return; ran = true; clearTimeout(timer); if (mine === waiting) { waiting = 0; frame(performance.now()); } };
    waiting = mine; const timer = setTimeout(go, 90); requestAnimationFrame(go);
  }
  let sequence = 0;
  /** A placa ainda está no quadro anterior: mandar outro só faria fila. */
  function busy(at: number) {
    if (!fences.length) return false;
    if (fences.some(([gl, sync]) => !gl.isContextLost() && gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED)) return true;
    fences.forEach(([gl, sync]) => gl.deleteSync(sync)); fences = [];
    const spent = Math.min(at - sent, 400); cost += (spent - cost) * .08;
    if (anyGpu || drawn < 12) return false;
    // Primeiro menos quadros, depois a estrela com menos pontos; se nem assim, ficam as imagens.
    if (every === 1 && cost > SMOOTH) { every = 2; cost = 20; } else if (sharp === 1 && cost > SMOOTH * 1.8) { sharp = .7; cost = 26; }
    heavy = spent > SLOW ? heavy + 1 : Math.max(0, heavy - 1);
    if (heavy > 14) quit();
    return off;
  }
  function frame(at: number) {
    if (!scene || !traffic || !star || off) return;
    if (carsGl!.isContextLost() || starGl!.isContextLost()) return quit();
    if (busy(at)) return next();
    // O quadro que "pronta" anuncia já saiu da placa.
    if (!told && drawn > 1) { told = true; tell("pronta"); }
    if (told && !moving) return; // parada: nada muda até a ordem de andar
    // Tela de 120 Hz: um quadro sim, outro não.
    if (told && at - last < 11 || ++skipped < every) return next();
    skipped = 0;
    const dt = Math.min((at - last) / 1000, .05); last = at;
    draw(moving ? dt : 0);
    next();
  }
  function draw(dt: number) {
    const s = scene!, q = dt ? 1 - Math.exp(-dt * 6) : 1; t += dt; drawn++; sent = performance.now();
    now.rings += (S.rings - now.rings) * q; now.open += (S.open - now.open) * q; now.turn += (S.turn - now.turn) * (dt ? 1 - Math.exp(-dt * 3.2) : 1);
    const [w, h] = carsSize(s.road), [W, H] = LANDS[s.road], box = TRAFFIC_STILL[s.road].box, gl = carsGl!, canvas = gl.canvas;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    traffic!.draw({ mode: s.road, w, h, k: 1, land: [-box[0] * W, -box[1] * H, W, H], lum: 1, t: clock.now(s.road, dt, moving), star: .6, show: 1 });
    star!({ side: s.side, r: s.r, k: s.k * sharp, land: s.land, t: t % 900, yaw: .5 * Math.sin(t * .75 + .86) + now.turn * Math.PI * 2, pit: .13 * Math.sin(t * .53 + 1.18), rol: now.open * 3, abre: now.open, aneis: now.rings });
    for (const each of [gl, starGl!]) { const sync = each.fenceSync(each.SYNC_GPU_COMMANDS_COMPLETE, 0); each.flush(); if (sync) fences.push([each, sync]); }
  }

  return order => {
    if (off) { if (order.to === "arma") tell("fraca"); return; }
    if (order.to === "liga") { making = light(order).catch(() => false); return; }
    if (order.to === "estrela") { S.rings = order.rings; S.open = order.open; S.turn += order.turn; return; }
    if (order.to === "anda") { moving = order.on; if (moving) { last = performance.now(); next(); } return; }
    if (order.to === "dorme") {
      scene = null; moving = false; waiting = 0; sequence++;
      for (const gl of [carsGl, starGl]) if (gl && traffic) gl.canvas.width = gl.canvas.height = 1;
      return;
    }
    const wanted = order.scene;
    void making?.then(ok => {
      if (!ok) return quit();
      scene = wanted; moving = false; told = false; drawn = 0; t = 0; cost = 14; clock.reset(); now.turn = S.turn = 0; Object.assign(now, S); waiting = 0; next();
    });
  };
}
