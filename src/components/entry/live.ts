import { createLoneStar } from "../driver/guide/scene";
import { byProcessor } from "../traffic/traffic";
import { createPace } from "./pace";
import { createSea } from "./serra/scene";

/**
 * O que está vivo na entrada: a Serra do Mar, com o tráfego 3D, e a estrela de cristal, cada uma no próprio canvas. Roda numa
 * linha separada (live.worker.ts): abrir o app, montar uma página ou ler dados não segura nenhum quadro. Os canvas são levados de
 * um lugar a outro pela página, em transform; aqui só se desenha o que há dentro deles.
 */
export type LiveScene = {
  road: "v" | "h"; /** hora do aparelho, de 0 a 24 */ hour: number; /** pontos da placa do canvas da paisagem; a imagem dela em pontos da tela */ size: [number, number]; plate: [number, number];
  /** raio da estrela em pontos, lado e densidade do canvas dela */ r: number; side: number; k: number;
  /** a paisagem que o cristal reflete, a partir do canto do canvas dele */ land: number[];
  /** a paisagem é só o fundo de outra página, que tem a estrela dela: sem o cristal, um quadro a cada tantos */ behind?: number;
};
export type LiveOrder =
  | { to: "liga"; sea: OffscreenCanvas | HTMLCanvasElement; star: OffscreenCanvas | HTMLCanvasElement; anyGpu: boolean; /** o que este aparelho já mostrou dar conta */ level: LiveLevel }
  /** Os modelos e a paisagem que o cristal reflete. Vêm depois de "liga": a placa já vai preparando os programas dela. */
  | { to: "traz"; fleet: ArrayBuffer; view: ImageBitmap }
  /** Imagens da paisagem, à medida que são precisas. */
  | { to: "imagens"; files: Record<string, Blob> }
  /** O relógio andou: a luz acompanha. */
  | { to: "hora"; hour: number }
  /** O pedaço do canvas da paisagem que está à vista, de 0 a 1: só ele é desenhado. */
  | { to: "olha"; see: number[] }
  /** Monta a cena desta tela e avisa ("pronta") com o primeiro quadro na tela, parado no instante das imagens de abertura. */
  | { to: "arma"; scene: LiveScene }
  /** As imagens já saíram: o trânsito parte. */
  | { to: "anda"; on: boolean; /** só o que está à vista é desenhado */ sea: boolean; star: boolean }
  /** Como a estrela fica; `turn`: voltas em torno de si enquanto ela viaja. */
  | { to: "estrela"; rings: number; open: number; turn: number; /** clarão dela na mata: x, y, alcance e força, na paisagem do Acesso */ light: number[]; /** de ciano (0) a âmbar (1) */ amber?: number }
  /** Fora da tela: nenhum quadro e nenhuma memória de tela. */
  | { to: "dorme" };
/** "sem": este aparelho não tem placa de vídeo que dê conta; ficam as imagens. "falhou": agora não deu (placa ocupada ou reiniciada); vale tentar de novo. */
export type LiveNews = "pronta" | "sem" | "falhou" | /** passou do ponto com a tela aberta: da próxima vez já abre mais leve */ "pesada";

/**
 * O que a placa de vídeo dá conta, decidido antes de a tela abrir e nunca com ela à vista: 0 tudo; 1 a estrela, o céu e o mar com menos
 * pontos; 2 também metade dos quadros, sempre no mesmo compasso; 3 a 20 quadros, e só então a serra e os veículos perdem pontos. Nem isso:
 * ficam as imagens.
 */
export type LiveLevel = 0 | 1 | 2 | 3;
/** Tempo de placa (ms) que cabe num quadro de cada nível, com folga para o resto da tela. */
const FITS = [9, 10, 25, 42] as const;
/** Medidas de cada nível e o mais (ms) que a escolha pode levar depois de a placa estar aquecida. */
const TRIES = 5, WEIGH = 320;
const SEA_POINTS = [1, 1, 1, .8] as const, BACK_POINTS = [.85, .68, .68, .6] as const, STAR_POINTS = [1, .7, .7, .5] as const;
/** Segundo da cena em que tudo começa: é o das imagens de abertura. */
export const START = { v: 40, h: 40 } as const;

export function startLive(tell: (news: LiveNews) => void): (order: LiveOrder) => void {
  let seaGl: WebGL2RenderingContext | null = null, starGl: WebGL2RenderingContext | null = null;
  let sea: Awaited<ReturnType<typeof createSea>> = null, star: Awaited<ReturnType<typeof createLoneStar>> = null;
  let making: Promise<boolean> | null = null, scene: LiveScene | null = null, anyGpu = false, off = false;
  let waiting = 0, time = 0, moving = false, told = true, drawn = 0, t = 0, level: LiveLevel = 0, weighed: "" | "mar" | "tudo" = "", soft = false, show = { sea: true, star: true }, wish = 0, run = 0, seen = [0, 0, 1, 1];
  /** desenhos que a placa ainda não terminou */
  let flying: [WebGL2RenderingContext, WebGLSync][][] = [];
  const pace = createPace(), S = { rings: 1, open: 0, turn: 0, amber: 0, light: [0, 0, 1, 0] }, now = { ...S, light: [...S.light] };

  type Goods = Extract<LiveOrder, { to: "traz" }>;
  let deliver: (goods: Goods) => void = () => {};
  const goods = new Promise<Goods>(done => { deliver = done; });
  /** Imagens que chegaram e as que alguém espera. */
  const files = new Map<string, Blob>(), awaited = new Map<string, ((file: Blob) => void)[]>();
  const file = (name: string) => new Promise<Blob>(done => { const here = files.get(name); if (here) done(here); else awaited.set(name, [...awaited.get(name) || [], done]); });
  const context = (canvas: OffscreenCanvas | HTMLCanvasElement, antialias: boolean) => (canvas as HTMLCanvasElement).getContext("webgl2", { alpha: true, antialias, depth: antialias, powerPreference: "high-performance" });
  async function light(order: Extract<LiveOrder, { to: "liga" }>) {
    anyGpu = order.anyGpu; level = order.level;
    seaGl = context(order.sea, true); starGl = context(order.star, false);
    if (!seaGl || !starGl) return false;
    soft = byProcessor(seaGl);
    if (soft && !anyGpu) return false;
    [sea, star] = await Promise.all([createSea(seaGl, goods.then(g => g.fleet), file), createLoneStar(starGl, goods.then(g => g.view))]);
    return Boolean(sea && star);
  }
  const quit = () => { off = true; scene = null; tell(soft || !seaGl || !starGl ? "sem" : "falhou"); };

  /**
   * Mede a placa com a tela ainda fechada e escolhe o nível. O primeiro desenho prepara os programas dela e não entra na conta: no
   * Windows só isso pode levar mais de um segundo, na placa mais rápida. `false`: nem no mais leve.
   */
  function weigh() {
    const behind = Boolean(scene!.behind); if (anyGpu || weighed === "tudo" || weighed && behind) return true;
    const pixel = new Uint8Array(4);
    const spend = () => { const from = performance.now(); draw(0); for (const gl of [seaGl!, starGl!]) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); return performance.now() - from; };
    spend();
    const began = performance.now();
    for (;;) {
      let best = 1e3; for (let i = 0; i < TRIES && best > FITS[level] && (i < 2 || performance.now() - began < WEIGH); i++) best = Math.min(best, spend());
      // O nível 2 desenha o mesmo que o 1, com o dobro do tempo: não precisa de outra medida.
      if (level === 1 && best > FITS[1] && best <= FITS[2]) level = 2;
      if (best <= FITS[level]) { weighed = behind ? "mar" : "tudo"; pace.set(best, level < 2 ? 1 : level); return true; }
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
  /** `at`: a hora do quadro da tela, igual para tudo o que aparece nele. É ela que move a cena, não a hora em que o código rodou. */
  function frame(at: number) {
    if (!scene || !sea || !star || off) return;
    if (seaGl!.isContextLost() || starGl!.isContextLost()) return quit();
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
    now.rings += (S.rings - now.rings) * q; now.open += (S.open - now.open) * q; now.amber += (S.amber - now.amber) * q; now.light = now.light.map((v, i) => v + (S.light[i] - v) * q); now.turn += (S.turn - now.turn) * (dt ? 1 - Math.exp(-dt * 3.2) : 1);
    // Parada no instante das imagens de abertura até a cena aparecer, e daí sai devagar, como quem arranca.
    if (moving) { run = Math.min(1, run + dt / .9); time += dt * run; }
    const used: WebGL2RenderingContext[] = [];
    if (show.sea) {
      const { canvas } = seaGl!, [w, h] = s.size.map(n => Math.round(n * SEA_POINTS[level]));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      used.push(seaGl!); sea!.draw({ t: time, plate: s.plate, see: seen, star: now.light, amber: now.amber, back: BACK_POINTS[level] });
    }
    if (show.star) { used.push(starGl!); star!({ side: s.side, r: s.r, k: s.k * STAR_POINTS[level], land: s.land, t: t % 900, yaw: .5 * Math.sin(t * .75 + .86) + now.turn * Math.PI * 2, pit: .13 * Math.sin(t * .53 + 1.18), rol: now.open * 3, abre: now.open, aneis: now.rings }); }
    flying.push(used.flatMap(each => { const sync = each.fenceSync(each.SYNC_GPU_COMMANDS_COMPLETE, 0); each.flush(); return sync ? [[each, sync] as [WebGL2RenderingContext, WebGLSync]] : []; }));
  }

  return order => {
    if (off) return;
    if (order.to === "traz") return deliver(order);
    if (order.to === "imagens") { for (const [name, blob] of Object.entries(order.files)) { files.set(name, blob); awaited.get(name)?.forEach(done => done(blob)); awaited.delete(name); } return; }
    if (order.to === "liga") { making = light(order).catch(() => false); return; }
    if (order.to === "estrela") { S.rings = order.rings; S.open = order.open; S.turn += order.turn; S.light = order.light; S.amber = order.amber || 0; return; }
    if (order.to === "olha") { seen = order.see; return; }
    if (order.to === "hora") { const at = scene; if (at && told) void sea?.prepare(at.road, order.hour).catch(() => {}); return; }
    if (order.to === "anda") { const was = moving; moving = order.on; show = { sea: order.sea, star: order.star }; if (moving && !was) { pace.start(performance.now()); next(); } return; }
    if (order.to === "dorme") {
      scene = null; moving = false; waiting = 0; sequence++; wish++;
      for (const gl of [seaGl, starGl]) if (gl && sea) gl.canvas.width = gl.canvas.height = 1;
      sea?.rest(); return;
    }
    const wanted = order.scene, mine = ++wish; scene = null;
    void making?.then(async ok => {
      if (!ok) return quit();
      const lit = await sea!.prepare(wanted.road, wanted.hour).catch(() => false);
      if (mine !== wish || off) return; // outra ordem passou na frente
      if (!lit) return quit();
      scene = wanted; moving = false; t = run = 0; time = START[wanted.road]; show = { sea: true, star: !wanted.behind }; pace.atMost(wanted.behind || 1); seen = [0, 0, 1, 1]; now.turn = S.turn = 0; Object.assign(now, S); waiting = 0;
      if (!weigh()) return quit();
      told = false; drawn = 0; next();
    });
  };
}
