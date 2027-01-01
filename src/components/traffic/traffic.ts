import { FAR, FLEET, RELIEF, ROADS, type Road } from "./roads";

/**
 * Tráfego 3D da estrada da serra: carros, caminhões, carretas e ônibus de verdade (malha 3D), desenhados com a mesma câmera da
 * paisagem de fundo. Mão direita e uma fila por faixa, todos na mesma velocidade: a distância entre eles nunca fecha e ninguém
 * cruza a linha do meio.
 *
 * Nenhum veículo aparece, some ou clareia no meio do caminho: eles entram por fora da imagem, passam por trás do morro, dos postes e
 * da mureta como passariam de verdade (RELIEF: o relevo que tapa a pista) e vão embora na curva atrás da serra.
 *
 * Dois usos: dentro de uma cena WebGL já pintada (entrada do app) ou sozinho, num canvas transparente sobre a paisagem em HTML
 * (NVU Intelligence, `over`). Compila em paralelo, sem travar a página.
 */
export type RoadMode = "v" | "h";
type Point = number[];
export type Lane = { total: number; at: (distance: number) => Point };
export type Mesh = keyof typeof FLEET;
export type Kind = "car" | "suv" | "truck" | "bus" | "tractor";
type Pose = { d: Point; l: Point; u: Point; o: Point; m: number[] };
export type Part = { mesh: Mesh; rear: Point; front: Point; axle: number; pose?: Pose };
export type Vehicle = { side: 1 | -1; kind: Kind; paint: number[]; body: number[]; lane: Lane; parts: Part[]; y: number; nose: number; tail: number; /** distância de quem olha */ far?: number };
export type TrafficFrame = {
  mode: RoadMode; /** tamanho da tela em pontos e densidade */ w: number; h: number; k: number;
  /** retângulo da paisagem na tela: x, y, largura, altura */ land: number[];
  /** reta que divide os dois mundos: normal, distância; o tráfego fica do lado negativo */ div?: number[];
  /** maciez da divisa */ soft?: number; /** brilho da paisagem, de 0 a 1 */ lum: number;
  /** luz que revela a paisagem: x, y, raio, quanto se vê antes dela */ rev?: number[];
  t: number; /** luz da estrela sobre a lataria */ star: number; /** 0 a 1: os veículos surgem juntos, sem estalo */ show: number;
};
export type Traffic = { draw: (frame: TrafficFrame) => void };

/** Metade da pista e escala dos veículos, em metros da paisagem. */
export const HALF_ROAD = 2.15, SCALE = .56;
/** A pista começa fora da imagem, por trás de quem olha, e termina depois da crista (CREST), já escondida. */
const START = -20, END = 334, CREST = 296;
/** A estrada, com a mesma fórmula usada para gerar a paisagem. */
const road = (mode: RoadMode) => {
  const phase = mode === "v" ? 1.05 : .75, shift = mode === "v" ? 1 : 16;
  return {
    x: (y: number) => { const e = Math.exp(-(((y - 52) / 60) ** 2)); return 15.5 * Math.sin(y * .083 + phase) * e + 7 * Math.sin(y * .023 + .4) * (1 - e) + shift; },
    z: (y: number) => 1.2 * Math.sin(y * .03) + y * .012 - Math.max(0, y - CREST) ** 2 * .012,
  };
};
/** Meio da faixa por distância percorrida: x, y, z e o y da estrada. Lado +1 vai embora; -1 vem na direção de quem olha. */
export const lane = (mode: RoadMode, side: 1 | -1) => layLane(road(mode), side, START, END);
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
const QUEUE: Queue = {
  "1": [["car", "silver"], ["truck", "nvu", "white"], ["suv", "wine"], ["bus", "white"], ["car", "blue"], ["tractor", "white", "nvu"], ["suv", "graphite"], ["truck", "wine", "silver"], ["car", "white"], ["bus", "nvu"],
    ["suv", "silver"], ["tractor", "wine", "white"], ["car", "graphite"], ["truck", "blue", "white"], ["suv", "nvu"], ["bus", "silver"], ["tractor", "nvu", "silver"]],
  "-1": [["bus", "nvu"], ["car", "white"], ["tractor", "nvu", "white"], ["suv", "silver"], ["car", "wine"], ["truck", "white", "nvu"], ["car", "graphite"], ["bus", "silver"], ["suv", "blue"], ["tractor", "white", "silver"],
    ["car", "silver"], ["suv", "graphite"], ["truck", "nvu", "silver"], ["car", "blue"], ["bus", "white"], ["suv", "wine"], ["tractor", "graphite", "white"]],
};
/** Onde está cada veículo no instante t. */
export function vehiclesAt(lanes: Record<"1" | "-1", Lane>, t: number, line: Queue = QUEUE): Vehicle[] {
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

const COMMON = `precision highp float;uniform vec4 uDiv,uRev;uniform vec2 uTela;uniform float uK,uLum,uSuave,uSobre;uniform highp sampler2D uRel;uniform vec4 uCaixa;out vec4 o;
#define SS smoothstep
float fator(){vec2 p=vec2(gl_FragCoord.x,uTela.y*uK-gl_FragCoord.y)/uK;float sd=dot(uDiv.xy,p)-uDiv.z;if(sd>0.)discard;
  return uLum*sqrt(mix(.05,1.,SS(0.,uSuave,-sd))*mix(uRev.w,1.,SS(uRev.z+30.,uRev.z-190.,length(p-uRev.xy))));}
/* 1: à vista; 0: atrás do relevo da paisagem */
float livre(){vec2 q=(vec2(gl_FragCoord.x,uTela.y*uK-gl_FragCoord.y)-uCaixa.xy)/uCaixa.zw;if(q.x<0.||q.y<0.||q.x>1.||q.y>1.)return 1.;
  return SS(-1.6,-.6,texture(uRel,q).r*255.-log(1./gl_FragCoord.w/${RELIEF.near.toFixed(1)})*${(254 / Math.log(RELIEF.far / RELIEF.near)).toFixed(4)});}`;
export const VS = `#version 300 es
in vec3 aP;in vec2 aM;in vec3 aN;uniform mat4 uVP,uMo;uniform vec4 uEsc;uniform float uVem;out vec3 vP,vN;out float vA,vX;flat out int vM;
void main(){vec3 p=aP*uEsc.w+uEsc.xyz;vec4 w=uMo*vec4(p,1.);vP=w.xyz;vN=mat3(uMo)*aN;vA=aM.y;vX=p.x;vM=int(aM.x*255.+.5);
  if(vM==1&&uVem>1.5)vA*=1.-.8*smoothstep(.1,.5,aN.x); /* a frente do baú fica na sombra da cabine: acesa, seria um fio branco aparecendo e sumindo */
  gl_Position=uVP*w;}`;
const FS = `#version 300 es
${COMMON}
in vec3 vP,vN;in float vA,vX;flat in int vM;uniform vec3 uCam,uC1,uC2,uSol;uniform vec4 uLz[3];uniform float uSolI,uAl,uVem;
vec3 ceu(vec3 r){float h=clamp(r.z,-1.,1.);vec3 c=mix(vec3(.085,.105,.112),vec3(.022,.032,.037),SS(0.,.55,h));return h<0.?mix(c*.55,vec3(.010,.012,.013),SS(0.,-.25,h)):c;}
void main(){float vis=livre();if(vis<.004)discard;float ft=fator();vec3 n=normalize(vN),v=normalize(uCam-vP);vec3 a=uC1;float ru=.30,me=.25,br=1.;vec3 em=vec3(0);float nvv=pow(max(dot(n,v),0.),3.)*.5;
  if(vM==1){a=uC2;ru=.42;me=.1;}else if(vM==2){a=vec3(.016);ru=.6;me=0.;}else if(vM==3){a=vec3(.013);ru=.85;me=0.;br=.3;}else if(vM==4){a=vec3(.62);ru=.18;me=1.;}
  else if(vM==5){a=vec3(.44);ru=.32;me=.9;}else if(vM==6){a=vec3(.008,.011,.013);ru=.07;me=0.;br=2.2;}else if(vM==7){a=vec3(.8);em=vec3(1.,.95,.84)*7.;}
  else if(vM==8){a=vec3(.05,.5,.48);em=vec3(.03,.42,.40);}else if(vM==9){a=vec3(.5,.02,.01);em=vec3(2.6,.09,.04);}else if(vM==10){a=vec3(.8,.3,.05);em=vec3(1.4,.5,.06);}else if(vM==11){a=uC2*.62+.012;ru=.5;me=0.;}
  /* longe, o reflexo se espalha: um ponto de luz menor que o ponto da tela ficaria piscando */
  float d=length(uCam-vP);ru=max(ru,.62*SS(55.,170.,d));em*=mix(1.,.45,SS(90.,200.,d));
  /* nervuras do baú: uma ondulação suave que some antes de ficar menor que um ponto da tela */
  if(vM==1&&uVem>1.5&&abs(n.z)<.5){float q=vX/.62,w=fwidth(q);a*=1.-.20*(.5+.5*cos(q*6.2831853))*SS(.42,.12,w);}
  if(vM==6&&uVem>.5&&uVem<1.5&&abs(n.z)<.5)em=vec3(.020,.017,.012)*(1.-nvv);
  float ao=vA*vA,nv=clamp(dot(n,v),0.,1.),fr=.04+.96*pow(1.-nv,5.);vec3 dif=a*(1.-me),spc=mix(vec3(.04),a,me);
  vec3 c=dif*mix(vec3(.10,.115,.12),vec3(.22,.26,.27),n.z*.5+.5)*ao;
  {vec3 l=vec3(-.52,-.62,.587),h=normalize(l+v);c+=vec3(.30,.36,.38)*(dif*max(dot(n,l),0.)+spc*br*pow(max(dot(n,h),0.),mix(90.,8.,ru))*mix(1.2,.2,ru))*ao;}
  /* postes: luz branca que vem de cima, os mesmos da estrada */
  for(int i=0;i<3;i++){vec3 l=uLz[i].xyz-vP;float d2=dot(l,l);l*=inversesqrt(d2);float I=uLz[i].w*30./(d2+7.)*SS(.40,.80,l.z);vec3 cl=vec3(.84,.95,1.)*I;vec3 h=normalize(l+v);
    c+=cl*(dif*max(dot(n,l),0.)*ao+spc*br*pow(max(dot(n,h),0.),mix(160.,8.,ru))*mix(3.2,.25,ru)*ao);}
  if(uSolI>.01){vec3 l=normalize(uSol-vP),h=normalize(l+v);c+=vec3(.55,1.,.97)*uSolI*(dif*max(dot(n,l),0.)*.55+spc*pow(max(dot(n,h),0.),40.)*1.6)*ao;}
  vec3 r=reflect(-v,n);c+=ceu(r)*mix(spc,vec3(1.),fr*(1.-ru))*br*1.3*ao;
  c+=em;c=mix(c,vec3(.034,.044,.048),1.-exp(-max(d-38.,0.)*.0062))*mix(1.,.42,SS(135.,235.,d)); /* lá no fundo a estrada não tem postes */
  c=c*(1.+c*.18)/(1.+c*.55);o=vec4(min(sqrt(max(c,0.))*ft,1.),1.)*uAl*vis;}`;
/* Na borda de uma peça a placa calcula um tico para fora dela: toda conta aqui precisa valer ali também. Potência de número negativo não
   tem resultado, e em placas de verdade virava um risco branco na ponta do facho. */
/* sombra, facho e brilho dos faróis: peças no plano da pista ou de frente para a câmera. Sobre a página (uSobre) a luz leva a própria
   cobertura, porque ali não há o que somar */
export const VL = `#version 300 es
in vec3 aP;in vec2 aU;in vec4 aC;uniform mat4 uVP;out vec2 vU;out vec4 vC;void main(){vU=aU;vC=aC;gl_Position=uVP*vec4(aP,1.);}`;
const FL = `#version 300 es
${COMMON}
in vec2 vU;in vec4 vC;uniform int uTipo;void luz(vec3 c){c=min(c,1.);o=vec4(c,uSobre*max(max(c.r,c.g),c.b));}
void main(){float f=fator();
  if(uTipo==1)f*=livre();
  if(uTipo==0){vec2 q=max(abs(vU)-vec2(.72,.55),0.)/vec2(.28,.45);float s=SS(1.,0.,length(q));o=vec4(0,0,0,s*vC.a*livre());}
  else if(uTipo==1){float t=clamp(vU.y,0.,1.),x=vU.x,y=abs(x)-.42,a=exp(-x*x*2.6)*SS(0.,.07,t)*pow(1.-t,1.7);float b=exp(-y*y*14.)*pow(1.-t,3.)*SS(0.,.04,t);luz(vC.rgb*min((a+b*.6)*vC.a,1.)*f);}
  else{float d=length(vU);if(d>1.)discard;float g=exp(-d*d*60.)*1.4+exp(-d*7.)*.55+exp(-d*3.2)*.10;g*=SS(1.,.6,d);luz(vC.rgb*g*vC.a*f);}}`;
export const VD = `#version 300 es
in vec3 aP;uniform mat4 uVP;void main(){gl_Position=uVP*vec4(aP,1.);}`;
export const FD = `#version 300 es
precision mediump float;out vec4 o;void main(){o=vec4(0);}`;

let bytes: Promise<ArrayBuffer> | null = null;
/** Modelos da frota, lidos uma vez só. */
export function loadFleet() {
  return bytes ||= fetch("/assets/traffic/frota.bin").then(answer => { if (!answer.ok) throw new Error("FLEET"); return answer.arrayBuffer(); }).catch(error => { bytes = null; throw error; });
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const multiply = (a: number[], b: number[]) => {
  const r: number[] = [];
  for (let c = 0; c < 4; c++) for (let l = 0; l < 4; l++) r[c * 4 + l] = a[l] * b[c * 4] + a[4 + l] * b[c * 4 + 1] + a[8 + l] * b[c * 4 + 2] + a[12 + l] * b[c * 4 + 3];
  return r;
};
export const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a)); return k * k * (3 - 2 * k); };
/** Distância na mesma régua do relevo guardado (0 a 254). */
const ruler = (distance: number) => Math.log(distance / RELIEF.near) * 254 / Math.log(RELIEF.far / RELIEF.near);
/** Além desta distância, em metros da paisagem, o modelo leve basta: a diferença é menor que um ponto da tela. */
export const LIGHT_FROM = 140;
export const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]], TRIANGLES = [0, 1, 2, 0, 2, 3], SIDES = [-1, 1] as const;
const ALL_VISIBLE = [0, 0, 1e4, 1];

/** Prepara os modelos e os sombreadores. Devolve null quando o aparelho recusa algum deles ou os modelos não chegam. */
export async function createTraffic(gl: WebGL2RenderingContext, options: { over?: boolean; /** modelos lidos por quem chama (linha separada): chegam enquanto os sombreadores compilam */ fleet?: ArrayBuffer | Promise<ArrayBuffer> } = {}): Promise<Traffic | null> {
  const parallel = gl.getExtension("KHR_parallel_shader_compile"), over = Boolean(options.over);
  const start = (vs: string, fs: string, inputs: string[]) => {
    const pr = gl.createProgram()!;
    const shaders = ([[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const).map(([type, source]) => { const shader = gl.createShader(type)!; gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(pr, shader); return shader; });
    inputs.forEach((name, i) => gl.bindAttribLocation(pr, i, name)); gl.linkProgram(pr);
    return { pr, shaders };
  };
  const started = [start(VS, FS, ["aP", "aM", "aN"]), start(VL, FL, ["aP", "aU", "aC"]), start(VD, FD, ["aP"])];
  const fleet = await (options.fleet || loadFleet().catch(() => null));
  if (!fleet) return null;
  if (parallel) for (let tries = 0; tries < 600 && !gl.isContextLost() && !started.every(({ pr }) => gl.getProgramParameter(pr, parallel.COMPLETION_STATUS_KHR)); tries++) await new Promise(resolve => setTimeout(resolve, 16));
  if (gl.isContextLost()) return null;
  const programs: { pr: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }[] = [];
  for (const { pr, shaders } of started) {
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.warn("[Tráfego] indisponível:", gl.getProgramInfoLog(pr) || shaders.map(s => gl.getShaderInfoLog(s)).join(" ")); return null; }
    shaders.forEach(shader => gl.deleteShader(shader));
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (let i = (gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS) as number) - 1; i >= 0; i--) { const { name } = gl.getActiveUniform(pr, i)!; u[name.replace("[0]", "")] = gl.getUniformLocation(pr, name); }
    programs.push({ pr, u });
  }
  const [body, lights, depth] = programs;

  const vertices = gl.createBuffer(), indices = gl.createBuffer(), meshes = {} as Record<Mesh, WebGLVertexArrayObject>, light = {} as Record<Mesh, WebGLVertexArrayObject>;
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices); gl.bufferData(gl.ARRAY_BUFFER, fleet, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, fleet, gl.STATIC_DRAW);
  for (const [models, into] of [[FLEET, meshes], [FAR, light]] as const) for (const name of Object.keys(models) as Mesh[]) {
    const array = gl.createVertexArray()!; gl.bindVertexArray(array); gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    ([[3, gl.SHORT, 0], [2, gl.UNSIGNED_BYTE, 6], [3, gl.BYTE, 8]] as const).forEach(([size, type, offset], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, type, true, 12, models[name].vertices + offset); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    into[name] = array;
  }
  const lightArray = gl.createVertexArray(), lightBuffer = gl.createBuffer(), data = new Float32Array(9 * 6 * 1100);
  gl.bindVertexArray(lightArray); gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  [[3, 0], [2, 12], [4, 20]].forEach(([size, offset], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 36, offset); });
  /* mureta e postes: só profundidade, para tapar o que passa por trás deles */
  type Relief = { texture: WebGLTexture; map: Uint8Array; w: number; h: number; box: readonly number[] };
  const worlds = {} as Record<RoadMode, Road & { rail: WebGLVertexArrayObject; count: number; lanes: Record<"1" | "-1", Lane>; relief: Relief }>;
  const reliefOf = (mode: RoadMode): Relief => {
    const { at, bytes, w, h, box } = RELIEF[mode], file = new Uint8Array(fleet, at, bytes), map = new Uint8Array(w * h), texture = gl.createTexture()!;
    for (let i = 0, n = 0; i < bytes; i += 3) { const run = file[i] | file[i + 1] << 8; map.fill(file[i + 2], n, n += run); }
    gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, map); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return { texture, map, w, h, box };
  };
  const worldOf = (mode: RoadMode) => {
    if (worlds[mode]) return worlds[mode];
    const e = road(mode), P: number[] = [];
    for (const side of [-1, 1]) {
      let a: Point | null = null;
      for (let y = -14; y < 220; y += .8) {
        const d = e.x(y + .5) - e.x(y - .5), q = 1 / Math.hypot(1, d), o = side * (HALF_ROAD + .75), b = [e.x(y) + q * o, y - d * q * o, e.z(y)];
        if (a) for (const [p, h] of [[a, .32], [b, .32], [b, .58], [a, .32], [b, .58], [a, .58]] as [Point, number][]) P.push(p[0], p[1], p[2] + h);
        a = b;
      }
    }
    const [cx, cy] = ROADS[mode].cam;
    ROADS[mode].lamps.forEach((lamp, i) => {
      const y = -6 + 8.2 * i, d = e.x(y + .5) - e.x(y - .5), q = 1 / Math.hypot(1, d), o = HALF_ROAD + 1.15, x = e.x(y) + q * o, at = y - d * q * o, z = e.z(y), far = Math.hypot(x - cx, at - cy), X = (at - cy) / far, Y = -(x - cx) / far;
      const plate = (px: number, py: number, half: number, low: number, high: number) => { const k = (side: number, h: number) => [px + X * half * side, py + Y * half * side, h]; for (const c of [k(-1, low), k(1, low), k(1, high), k(-1, low), k(1, high), k(-1, high)]) P.push(...c); };
      plate(x, at, .05, z - .2, z + 4.8);
      const lit = (a: number) => [lamp[0] + X * .17 * Math.cos(a), lamp[1] + Y * .17 * Math.cos(a), lamp[2] + .2 + .17 * Math.sin(a)];
      for (let a = 0; a < 8; a++) P.push(lamp[0], lamp[1], lamp[2] + .2, ...lit(a * Math.PI / 4), ...lit((a + 1) * Math.PI / 4));
    });
    const rail = gl.createVertexArray()!; gl.bindVertexArray(rail); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
    return worlds[mode] = { ...ROADS[mode], rail, count: P.length / 3, lanes: { "1": lane(mode, 1), "-1": lane(mode, -1) }, relief: reliefOf(mode) };
  };
  gl.bindVertexArray(null);

  return { draw(s) {
    if (s.show <= .01 || gl.isContextLost()) return;
    const M = worldOf(s.mode), [fx, fy, fw, fh] = s.land, cam = M.cam, div = s.div || [0, 0, 1];
    // A câmera da imagem, encaixada no retângulo onde a paisagem está na tela.
    const ax = fw / s.w, ay = fh / s.h, VP = multiply([ax, 0, 0, 0, 0, ay, 0, 0, 0, 0, 1, 0, 2 * fx / s.w + ax - 1, 1 - 2 * fy / s.h - ay, 0, 1], M.vp);
    const { relief } = M, box = relief.box;
    let n = 0, first = 0; const groups: number[][] = [], live: Vehicle[] = [];
    const corner = (x: number, y: number, z: number, u: number, v: number, c: number[], a: number) => { const i = n++ * 9; data[i] = x; data[i + 1] = y; data[i + 2] = z; data[i + 3] = u; data[i + 4] = v; data[i + 5] = c[0]; data[i + 6] = c[1]; data[i + 7] = c[2]; data[i + 8] = a; };
    const quad = (p: Point[], uv: number[][], c: number[], a: number) => { for (const i of TRIANGLES) corner(p[i][0], p[i][1], p[i][2], uv[i][0], uv[i][1], c, a); };
    const close = () => { groups.push([first, n - first]); first = n; };
    /* de -1 a 1 na imagem da paisagem, e a distância */
    const project = (x: number, y: number, z: number) => { const V = M.vp, w = V[3] * x + V[7] * y + V[11] * z + V[15]; return [(V[0] * x + V[4] * y + V[8] * z + V[12]) / w, (V[1] * x + V[5] * y + V[9] * z + V[13]) / w, w]; };
    /** Quanto de uma luz o relevo deixa ver, de 0 a 1: ela se apaga aos poucos ao passar atrás do morro, como uma luz de verdade. */
    const open = (p: Point) => {
      const [x, y, w] = project(p[0], p[1], p[2]), u = ((x / 2 + .5) - box[0]) / box[2] * relief.w, v = ((.5 - y / 2) - box[1]) / box[3] * relief.h, limit = ruler(w) - 1.1; let free = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = Math.floor(u + i * .8), b = Math.floor(v + j * .8); free += +(a < 0 || b < 0 || a >= relief.w || b >= relief.h || relief.map[b * relief.w + a] > limit); }
      return free / 25;
    };
    for (const c of vehiclesAt(M.lanes, s.t)) {
      const middle = c.parts[c.parts.length - 1].front, [x, y, w] = project(middle[0], middle[1], middle[2]), px = (fx + (x / 2 + .5) * fw) / s.w, py = (fy + (.5 - y / 2) * fh) / s.h, room = 16 / Math.max(w, 1);
      if (w < 2 || px < -room || px > 1 + room || py < -room || py > 1 + room) continue; // fora da tela
      c.far = w; for (const p of c.parts) p.pose = poseOf(p); live.push(c);
    }
    for (const c of live) for (const p of c.parts) { // sombra no chão
      const L = FLEET[p.mesh].length, { o, d, l } = p.pose!, at = (x: number, y: number) => [0, 1, 2].map(i => o[i] + d[i] * x * SCALE + l[i] * y * SCALE + (i === 2 ? .03 : 0));
      quad([at(-.9, -1.75), at(L + .9, -1.75), at(L + .9, 1.75), at(-.9, 1.75)], CORNERS, [0, 0, 0], .74 * s.show);
    }
    close();
    for (const c of live) { // facho no asfalto, seguindo a faixa
      const haze = Math.exp(-Math.max(0, c.far! - 120) * .009), N = c.far! > LIGHT_FROM ? 4 : 8, reach = c.kind === "car" || c.kind === "suv" ? 11 : 13;
      const pair = (i: number) => { const v = c.nose + .15 + reach * i / N, a = c.lane.at(v), b = c.lane.at(v + .5), h = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = .62 + 1.25 * i / N, x = -(b[1] - a[1]) / h * w, y = (b[0] - a[0]) / h * w; return [[a[0] + x, a[1] + y, a[2] + .04], [a[0] - x, a[1] - y, a[2] + .04]]; };
      let a = pair(0);
      for (let i = 1; i <= N; i++) { const b = pair(i); quad([a[0], a[1], b[1], b[0]], [[-1, (i - 1) / N], [1, (i - 1) / N], [1, i / N], [-1, i / N]], [1, .95, .84], .34 * s.show * haze); a = b; }
    }
    close();
    for (const c of live) { // brilho de cada farol e lanterna, sempre de frente para a câmera
      const small = c.kind === "car" || c.kind === "suv", L = FLEET[c.kind].length, front = c.parts[0].pose!, back = c.parts[c.parts.length - 1].pose!;
      const flare = (t: Pose, x: number, y: number, z: number, color: number[], r: number, force: number, sense: number) => {
        const p = [0, 1, 2].map(i => t.o[i] + (t.d[i] * x + t.l[i] * y + t.u[i] * z) * SCALE), v = cam.map((a, i) => a - p[i]), D = Math.hypot(v[0], v[1], v[2]), w = v.map(a => a / D);
        let a = Math.max(0, (w[0] * t.d[0] + w[1] * t.d[1]) * sense) ** 1.5 * force * s.show * Math.exp(-Math.max(0, D - 130) * .0055) - .012;
        if (a <= 0 || (a *= open(p)) <= 0) return;
        // Um passo à frente do próprio veículo e da mureta: nada corta o clarão ao meio.
        const h = Math.hypot(w[0], w[1]), X = [-w[1] / h, w[0] / h, 0], Y = [-w[2] * X[1], w[2] * X[0], w[0] * X[1] - w[1] * X[0]], R = r * (1 + Math.min(D, 150) * .006), ahead = 1.9, k1 = R * (1 - ahead / D);
        quad(CORNERS.map(([i, j]) => [0, 1, 2].map(k => p[k] + X[k] * k1 * i + Y[k] * k1 * j + w[k] * ahead)), CORNERS, color, a);
      };
      for (const y of SIDES) { flare(front, L, y * (small ? .60 : .97), small ? .72 : .94, [1, .95, .85], small ? 1.5 : 1.8, 1, 1); flare(back, 0, y * (small ? .63 : 1), small ? .8 : 1, [1, .10, .05], small ? .62 : .75, .75, -1); }
    }
    close();
    for (const c of live) if (c.kind === "truck" || c.kind === "tractor") for (const p of c.parts) {
      // Debaixo do chassi é escuro: sem isto a faixa pintada do outro lado aparece picada pelos vãos e pisca enquanto o caminhão passa.
      const from = p.axle + 1.4, L = FLEET[p.mesh].length, { o, d, u } = p.pose!, at = (x: number, z: number) => [0, 1, 2].map(i => o[i] + (d[i] * x + u[i] * z) * SCALE);
      quad([at(from, .1), at(L - .9, .1), at(L - .9, 1.05), at(from, 1.05)], [[0, 0], [0, 0], [0, 0], [0, 0]], [0, 0, 0], .94 * s.show);
    }
    close();

    const use = ({ pr, u }: (typeof programs)[number]) => {
      gl.useProgram(pr); gl.uniformMatrix4fv(u.uVP, false, VP);
      if (!u.uDiv) return;
      gl.uniform4f(u.uDiv, div[0], div[1], div[2], 0); gl.uniform4fv(u.uRev, s.rev || ALL_VISIBLE); gl.uniform2f(u.uTela, s.w, s.h); gl.uniform1f(u.uK, s.k); gl.uniform1f(u.uLum, s.lum); gl.uniform1f(u.uSuave, s.div ? s.soft || 1 : .5);
      gl.uniform1i(u.uRel, 0); gl.uniform4f(u.uCaixa, (fx + box[0] * fw) * s.k, (fy + box[1] * fh) * s.k, box[2] * fw * s.k, box[3] * fh * s.k);
      if (u.uSobre) gl.uniform1f(u.uSobre, +over);
    };
    /* Dentro de uma cena a cobertura do fundo não muda; num canvas transparente ela acompanha o que foi pintado. */
    const cover = () => over ? gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) : gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    const release = (i: number, look = i) => { const [at, count] = groups[i]; if (!count) return; gl.uniform1i(lights.u.uTipo, look); gl.drawArrays(gl.TRIANGLES, at, count); };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, relief.texture);
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 9);
    use(lights); gl.bindVertexArray(lightArray);
    cover(); release(0);
    if (!over) gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE); // soma suave: ilumina sem estourar o asfalto
    release(1);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.LEQUAL);
    use(depth); gl.colorMask(false, false, false, false); gl.bindVertexArray(M.rail); gl.drawArrays(gl.TRIANGLES, 0, M.count); gl.colorMask(true, true, true, true);
    cover(); use(lights); gl.bindVertexArray(lightArray); release(3, 0);
    use(body);
    const u = body.u; gl.uniform3fv(u.uCam, cam); gl.uniform3fv(u.uSol, M.sp); gl.uniform1f(u.uSolI, s.star);
    for (const c of live) {
      gl.uniform3fv(u.uC1, c.paint); gl.uniform3fv(u.uC2, c.body); gl.uniform1f(u.uAl, s.show); gl.uniform1f(u.uVem, c.kind === "bus" ? 1 : c.kind === "truck" || c.kind === "tractor" ? 2 : 0);
      for (const p of c.parts) {
        // Os três postes mais próximos; um poste sai da lista só depois de ter apagado, senão a lataria daria um salto de luz.
        const distant = c.far! > LIGHT_FROM, mesh = (distant ? FAR : FLEET)[p.mesh], P = p.front, near = M.lamps.map(a => [(a[0] - P[0]) ** 2 + (a[1] - P[1]) ** 2, a] as const).sort((a, b) => a[0] - b[0]);
        gl.uniform4fv(u.uLz, near.slice(0, 3).flatMap(([gap, a]) => [...a, 1 - smooth(.62, 1, gap / near[3][0])])); gl.uniform4f(u.uEsc, mesh.length / 2, 0, 2, mesh.scale); gl.uniformMatrix4fv(u.uMo, false, p.pose!.m);
        gl.bindVertexArray((distant ? light : meshes)[p.mesh]); gl.drawElements(gl.TRIANGLES, mesh.indices[1], gl.UNSIGNED_SHORT, mesh.indices[0]);
      }
    }
    use(lights); gl.depthMask(false); gl.bindVertexArray(lightArray);
    if (over) cover(); else gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    release(2);
    gl.depthMask(true); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
  } };
}

/* ---------- tráfego sobre a paisagem em HTML ---------- */
type Overlay = { canvas: HTMLCanvasElement; gl: WebGL2RenderingContext; traffic: Traffic | null; failed: boolean; fence: WebGLSync | null; sent: number; rest: number; slow: number };
/** Um quadro que demora mais do que isto (ms) na placa de vídeo é lento. */
const SLOW = 70;
let overlay: Overlay | null = null, users = 0, timer = 0, refused = false;
/**
 * Um só canvas de tráfego por app, levado para a página que estiver aberta. É preparado sem pressa (a página abre antes) e
 * liberado um tempo depois de sair. Sem WebGL2, ou numa placa que não dá conta, `state` fica "off" e a página usa o próprio
 * trânsito de luzes.
 */
/** Sem placa de vídeo o processador desenharia o tráfego e atrasaria a página: ficam as luzes leves. Os testes visuais liberam. */
export const trafficRules = { anyGpu: false };
/** A placa de vídeo é simulada pelo processador. */
export const byProcessor = (gl: WebGL2RenderingContext) => {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return /swiftshader|llvmpipe|softpipe|basic render|software/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
};
/** O tráfego ao vivo entra por cima da imagem de abertura neste tempo (ms). */
export const APPEAR = 280;
/** Já se sabe que este aparelho não tem placa de vídeo. */
export const refuseTraffic = () => { refused = true; };
export function borrowTraffic() {
  window.clearTimeout(timer); users++;
  let mine = true, began = 0;
  const get = () => {
    if (overlay || refused) return overlay;
    const canvas = document.createElement("canvas"); canvas.className = "nvu-trafego"; canvas.setAttribute("aria-hidden", "true");
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, powerPreference: "high-performance", failIfMajorPerformanceCaveat: !trafficRules.anyGpu });
    if (!gl || !trafficRules.anyGpu && byProcessor(gl)) { gl?.getExtension("WEBGL_lose_context")?.loseContext(); refused = true; return null; }
    const made: Overlay = overlay = { canvas, gl, traffic: null, failed: false, fence: null, sent: 0, rest: 0, slow: 0 };
    canvas.addEventListener("webglcontextlost", () => { made.traffic = null; made.failed = true; canvas.remove(); if (overlay === made) overlay = null; });
    void createTraffic(gl, { over: true }).catch(() => null).then(ready => { made.traffic = ready; made.failed = !ready; });
    return made;
  };
  /* Mandar outro quadro antes de a placa terminar o anterior enche a fila e segura a tela inteira. */
  const behind = (o: Overlay) => {
    const now = performance.now();
    if (o.fence) {
      if (o.gl.getSyncParameter(o.fence, o.gl.SYNC_STATUS) !== o.gl.SIGNALED) return true;
      o.gl.deleteSync(o.fence); o.fence = null;
      o.slow = now - o.sent > SLOW ? o.slow + 1 : Math.max(0, o.slow - 1);
      o.rest = o.slow > 1 ? now + Math.min(now - o.sent, 500) : 0;
      if (o.slow > 14) { o.failed = true; o.traffic = null; o.canvas.remove(); }
    }
    return o.failed || now < o.rest;
  };
  return {
    get state(): "off" | "wait" | "on" { return !overlay ? refused ? "off" : "wait" : overlay.failed ? "off" : overlay.traffic ? "on" : "wait"; },
    /** Desenha na página: o canvas entra depois de `after`. Devolve falso quando o quadro anterior continua na tela. */
    draw(after: Element, s: Omit<TrafficFrame, "show">, still = false) {
      const o = mine ? get() : null; if (!o?.traffic || behind(o)) return false;
      if (o.canvas.previousElementSibling !== after) { after.after(o.canvas); began = 0; }
      const w = Math.round(s.w * s.k), h = Math.round(s.h * s.k), gl = o.gl;
      if (o.canvas.width !== w || o.canvas.height !== h) { o.canvas.width = w; o.canvas.height = h; }
      began ||= performance.now();
      gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      o.traffic.draw({ ...s, show: still ? 1 : clamp((performance.now() - began) / APPEAR) });
      o.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); o.sent = performance.now();
      o.canvas.style.transform = "";
      return true;
    },
    /** O que já está pintado acompanha a paisagem até o próximo quadro. */
    slide(y: number) { if (overlay?.traffic) overlay.canvas.style.transform = y ? `translate3d(0,${y.toFixed(2)}px,0)` : ""; },
    giveBack() {
      if (!mine) return; mine = false; users--;
      if (users) return;
      overlay?.canvas.remove();
      timer = window.setTimeout(() => { const old = overlay; overlay = null; old?.gl.getExtension("WEBGL_lose_context")?.loseContext(); }, 90_000);
    },
  };
}
export type BorrowedTraffic = ReturnType<typeof borrowTraffic>;
