import { FLEET } from "./roads";

/**
 * Tráfego 3D da estrada: as faixas, a fila de carros, caminhões, carretas e ônibus de verdade (malha 3D) e a posição de cada um no
 * tempo. Mão direita e uma fila por faixa, todos na mesma velocidade: a distância entre eles nunca fecha e ninguém cruza a linha do
 * meio. Quem desenha é a paisagem (entry/serra/cars.ts).
 */
type Point = number[];
export type Lane = { total: number; at: (distance: number) => Point };
export type Mesh = keyof typeof FLEET;
export type Kind = "car" | "suv" | "truck" | "bus" | "tractor";
type Pose = { d: Point; l: Point; u: Point; o: Point; m: number[] };
export type Part = { mesh: Mesh; rear: Point; front: Point; axle: number; pose?: Pose };
export type Vehicle = { side: 1 | -1; kind: Kind; paint: number[]; body: number[]; lane: Lane; parts: Part[]; y: number; nose: number; tail: number; /** distância de quem olha */ far?: number };

/** Metade da pista e escala dos veículos, em metros da paisagem. */
export const HALF_ROAD = 2.15, SCALE = .56;
/** Uma faixa de qualquer estrada: `e` dá o meio dela por metro à frente. */
export function layLane(e: { x: (y: number) => number; z: (y: number) => number }, side: 1 | -1, start: number, end: number): Lane {
  const P: number[][] = [];
  let total = 0, last: Point | null = null;
  for (let y = start; y <= end; y += .2) {
    const d = e.x(y + .5) - e.x(y - .5), q = 1 / Math.hypot(1, d), o = side * HALF_ROAD * .62, p = [e.x(y) + q * o, y - d * q * o, e.z(y)];
    if (last) total += Math.hypot(p[0] - last[0], p[1] - last[1]);
    P.push([total, ...p, y]); last = p;
  }
  if (side < 0) { P.reverse(); for (const p of P) p[0] = total - p[0]; }
  const N = 2400, T = new Float32Array((N + 1) * 4);
  for (let n = 0, j = 0; n <= N; n++) {
    const v = total * n / N;
    while (j < P.length - 2 && P[j + 1][0] < v) j++;
    const A = P[j], B = P[j + 1], k = Math.min(1, Math.max(0, (v - A[0]) / (B[0] - A[0] || 1)));
    for (let c = 0; c < 4; c++) T[n * 4 + c] = A[c + 1] + (B[c + 1] - A[c + 1]) * k;
  }
  return { total, at(v) { const u = v / total * N, n = Math.min(N - 1, Math.max(0, Math.floor(u))), k = u - n, i = n * 4; return [0, 1, 2, 3].map(c => T[i + c] + (T[i + 4 + c] - T[i + c]) * k); } };
}
/** Eixo de trás e eixo da frente de cada modelo, em metros. */
const AXLES: Record<Kind, { rear: number; front: number }> = { car: { rear: .86, front: 3.62 }, suv: { rear: .86, front: 3.62 }, truck: { rear: 2.18, front: 7.95 }, bus: { rear: 2.95, front: 10.16 }, tractor: { rear: 1.93, front: 5.80 } };
const HITCH = { pin: 12, axle: 2.62 };
const PAINT = { white: [.70, .72, .73], silver: [.38, .40, .41], graphite: [.075, .083, .088], wine: [.24, .018, .022], blue: [.03, .085, .20], nvu: [.035, .33, .34] };
type Color = keyof typeof PAINT;
export type Queue = Record<"1" | "-1", [Kind, Color, Color?][]>;
/** Onde está cada veículo no instante t. */
export function vehiclesAt(lanes: Record<"1" | "-1", Lane>, t: number, line: Queue): Vehicle[] {
  const list: Vehicle[] = [];
  for (const side of [1, -1] as const) {
    const key = side > 0 ? "1" : "-1", L = lanes[key], queue = line[key], gap = L.total / queue.length, speed = side > 0 ? 7.6 : 8.4;
    queue.forEach(([kind, paint, body], n) => {
      const A = AXLES[kind];
      let s = (n * gap + t * speed + 1.4 * Math.sin(t * .31 + n * 2.1)) % L.total;
      if (s < 0) s += L.total;
      const front = L.at(s), rear = L.at(s - (A.front - A.rear) * SCALE), parts: Part[] = [{ mesh: kind, rear, front, axle: A.rear }];
      if (kind === "tractor") parts.push({ mesh: "trailer", rear: L.at(s - (A.front - A.rear + HITCH.pin - HITCH.axle) * SCALE), front: rear, axle: HITCH.axle });
      list.push({ side, kind, paint: PAINT[paint], body: PAINT[body || paint], lane: L, parts, y: front[3], nose: s + (FLEET[kind].length - A.front) * SCALE, tail: s - (kind === "tractor" ? A.front - A.rear + HITCH.pin : A.front) * SCALE });
    });
  }
  return list;
}
export function poseOf(p: Part): Pose {
  let d = [p.front[0] - p.rear[0], p.front[1] - p.rear[1], p.front[2] - p.rear[2]];
  const q = Math.hypot(d[0], d[1], d[2]) || 1; d = d.map(v => v / q);
  const h = Math.hypot(d[0], d[1]), l = [-d[1] / h, d[0] / h, 0], u = [d[1] * l[2] - d[2] * l[1], d[2] * l[0] - d[0] * l[2], d[0] * l[1] - d[1] * l[0]];
  const o = [0, 1, 2].map(i => p.rear[i] - d[i] * p.axle * SCALE), k = (v: Point) => v.map(n => n * SCALE);
  return { d, l, u, o, m: [...k(d), 0, ...k(l), 0, ...k(u), 0, ...o, 1] };
}

export const VS = `#version 300 es
in vec3 aP;in vec2 aM;in vec3 aN;uniform mat4 uVP,uMo;uniform vec4 uEsc;uniform float uVem;out vec3 vP,vN;out float vA,vX;flat out int vM;
void main(){vec3 p=aP*uEsc.w+uEsc.xyz;vec4 w=uMo*vec4(p,1.);vP=w.xyz;vN=mat3(uMo)*aN;vA=aM.y;vX=p.x;vM=int(aM.x*255.+.5);
  if(vM==1&&uVem>1.5)vA*=1.-.8*smoothstep(.1,.5,aN.x); /* a frente do baú fica na sombra da cabine: acesa, seria um fio branco aparecendo e sumindo */
  gl_Position=uVP*w;}`;
/* Na borda de uma peça a placa calcula um tico para fora dela: toda conta aqui precisa valer ali também. Potência de número negativo não
   tem resultado, e em placas de verdade virava um risco branco na ponta do facho. */
/* sombra, facho e brilho dos faróis: peças no plano da pista ou de frente para a câmera. */
export const VL = `#version 300 es
in vec3 aP;in vec2 aU;in vec4 aC;uniform mat4 uVP;out vec2 vU;out vec4 vC;void main(){vU=aU;vC=aC;gl_Position=uVP*vec4(aP,1.);}`;
export const VD = `#version 300 es
in vec3 aP;uniform mat4 uVP;void main(){gl_Position=uVP*vec4(aP,1.);}`;
export const FD = `#version 300 es
precision mediump float;out vec4 o;void main(){o=vec4(0);}`;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
/** Além desta distância, em metros da paisagem, o modelo leve basta: a diferença é menor que um ponto da tela. */
export const LIGHT_FROM = 140;
export const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]], TRIANGLES = [0, 1, 2, 0, 2, 3], SIDES = [-1, 1] as const;

/** A placa de vídeo é simulada pelo processador. */
export const byProcessor = (gl: WebGL2RenderingContext) => {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
};
