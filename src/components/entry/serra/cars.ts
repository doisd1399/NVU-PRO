import { FAR, FLEET } from "../../traffic/roads";
import { CORNERS, FD, HALF_ROAD, layLane, LIGHT_FROM, poseOf, SCALE, SIDES, smooth, TRIANGLES, VD, vehiclesAt, VL, VS, type Lane, type Mesh, type Queue, type Vehicle } from "../../traffic/traffic";
import type { Light } from "./light";
import type { Place } from "./places";
import { compile, LUGAR } from "./shaders";

/**
 * Os veículos 3D na estrada da Serra do Mar: os mesmos modelos, faixas e ritmo do tráfego da NVU Intelligence (traffic.ts), aqui com a luz
 * da hora. O relevo que os esconde é um canal do mapa da paisagem. A fila é mais curta: sobra estrada livre entre eles.
 */
/** Altura de cada modelo, em metros: é dela que sai o comprimento da sombra. */
const TALL: Record<Mesh, number> = { car: 1.42, suv: 1.72, truck: 3.55, bus: 3.25, tractor: 3.35, trailer: 3.95 }, WIDE: Record<Mesh, number> = { car: .86, suv: .92, truck: 1.24, bus: 1.24, tractor: 1.22, trailer: 1.26 };
const START = -22, END = 405, /** régua das distâncias no mapa da paisagem */ NEAR = 14, LIMIT = 420;
export const QUEUE: Queue = {
  "1": [["car", "silver"], ["truck", "nvu", "white"], ["suv", "wine"], ["bus", "white"], ["car", "blue"], ["tractor", "white", "nvu"], ["suv", "graphite"], ["car", "white"], ["truck", "wine", "silver"], ["suv", "silver"], ["tractor", "nvu", "silver"], ["car", "graphite"], ["bus", "nvu"], ["suv", "nvu"]],
  "-1": [["bus", "nvu"], ["car", "white"], ["tractor", "nvu", "white"], ["suv", "silver"], ["car", "wine"], ["truck", "white", "nvu"], ["car", "graphite"], ["suv", "blue"], ["tractor", "white", "silver"], ["car", "silver"], ["truck", "nvu", "silver"], ["suv", "graphite"], ["bus", "silver"], ["car", "blue"]]
};
/** A estrada, de metro em metro, lida com curva suave. */
export function roadOf(place: Place) {
  const read = (list: number[]) => (y: number) => {
    const u = Math.min(list.length - 3.001, Math.max(1, y - place.y0)), i = Math.floor(u), k = u - i, a = list[i - 1], b = list[i], c = list[i + 1], d = list[i + 2];
    return .5 * (2 * b + (c - a) * k + (2 * a - 5 * b + 4 * c - d) * k * k + (3 * b - a - 3 * c + d) * k * k * k);
  };
  return { x: read(place.x), z: read(place.z) };
}
export const lanesOf = (place: Place): Record<"1" | "-1", Lane> => { const e = roadOf(place); return { "1": layLane(e, 1, START, END), "-1": layLane(e, -1, START, END) }; };

const COMMON = `precision highp float;uniform vec2 uTela;uniform highp sampler2D uRel;out vec4 o;${LUGAR}
#define SS smoothstep
/* 1: à vista; 0: atrás do relevo da paisagem */
float livre(){return SS(-1.6,-.6,texture(uRel,lugar()).r*255.-log(1./gl_FragCoord.w/${NEAR.toFixed(1)})*${(254 / Math.log(LIMIT / NEAR)).toFixed(4)});}`;
const FS = `#version 300 es
${COMMON}
in vec3 vP,vN;in float vA,vX;flat in int vM;uniform vec3 uCam,uC1,uC2,uSol,uAlto,uHoriz,uChao,uDir,uDirC,uAr;uniform float uPostes,uAceso;uniform vec4 uLz[3];uniform float uSolI,uVem,uDia;
vec3 ceu(vec3 r){float h=clamp(r.z,-1.,1.);vec3 c=mix(uHoriz,uAlto,SS(0.,.55,h));return h<0.?mix(c*.5,uChao,SS(0.,-.25,h)):c;}
void main(){float vis=livre();if(vis<.004)discard;vec3 n=normalize(vN),v=normalize(uCam-vP);vec3 a=uC1;float ru=.30,me=.25,br=1.;vec3 em=vec3(0);float nvv=pow(max(dot(n,v),0.),3.)*.5;
  if(vM==1){a=uC2;ru=.42;me=.1;}else if(vM==2){a=vec3(.016);ru=.6;me=0.;}else if(vM==3){a=vec3(.013);ru=.85;me=0.;br=.3;}else if(vM==4){a=vec3(.62);ru=.18;me=1.;}
  else if(vM==5){a=vec3(.44);ru=.32;me=.9;}else if(vM==6){a=vec3(.008,.011,.013);ru=.07;me=0.;br=2.2;}else if(vM==7){a=vec3(.8);em=vec3(1.,.95,.84)*7.;}
  else if(vM==8){a=vec3(.05,.5,.48);em=vec3(.03,.42,.40);}else if(vM==9){a=vec3(.5,.02,.01);em=vec3(2.6,.09,.04);}else if(vM==10){a=vec3(.8,.3,.05);em=vec3(1.4,.5,.06);}else if(vM==11){a=uC2*.62+.012;ru=.5;me=0.;}
  /* de dia a tinta é funda: sem isso o céu claro lava a cor */
  if(vM<2||vM==11){float cz=dot(a,vec3(.3,.59,.11));a=mix(a,max(mix(vec3(cz),a,1.22),0.)*.84,uDia);}
  /* longe, o reflexo se espalha: um ponto de luz menor que o ponto da tela ficaria piscando */
  float d=length(uCam-vP);ru=max(ru,.62*SS(55.,170.,d));em*=mix(1.,.45,SS(90.,200.,d))*uAceso;
  /* nervuras do baú: uma ondulação suave que some antes de ficar menor que um ponto da tela */
  if(vM==1&&uVem>1.5&&abs(n.z)<.5){float q=vX/.62,w=fwidth(q);a*=1.-.20*(.5+.5*cos(q*6.2831853))*SS(.42,.12,w);}
  if(vM==6&&uVem>.5&&uVem<1.5&&abs(n.z)<.5)em=vec3(.020,.017,.012)*(1.-nvv);
  float ao=vA*vA,nv=clamp(dot(n,v),0.,1.),fr=.04+.96*pow(1.-nv,5.);vec3 dif=a*(1.-me),spc=mix(vec3(.04),a,me);
  vec3 c=dif*mix(uChao*1.6+uHoriz*.18,uAlto*.75+uHoriz*.55,n.z*.5+.5)*mix(1.,.72,uDia)*ao;
  {vec3 l=uDir,h=normalize(l+v);c+=uDirC*(dif*max(dot(n,l),0.)+spc*br*pow(max(dot(n,h),0.),mix(160.,8.,ru))*mix(2.2,.2,ru))*ao;}
  /* postes: luz branca que vem de cima, os mesmos da estrada */
  for(int i=0;i<3;i++){vec3 l=uLz[i].xyz-vP;float d2=dot(l,l);l*=inversesqrt(d2);float I=uLz[i].w*30./(d2+7.)*SS(.40,.80,l.z);vec3 cl=vec3(1.,.82,.58)*I*uPostes;vec3 h=normalize(l+v);
    c+=cl*(dif*max(dot(n,l),0.)*ao+spc*br*pow(max(dot(n,h),0.),mix(160.,8.,ru))*mix(3.2,.25,ru)*ao);}
  if(uSolI>.01){vec3 l=normalize(uSol-vP),h=normalize(l+v);c+=vec3(.55,1.,.97)*uSolI*(dif*max(dot(n,l),0.)*.55+spc*pow(max(dot(n,h),0.),40.)*1.6)*ao;}
  vec3 r=reflect(-v,n);c+=ceu(r)*mix(spc,vec3(1.),fr*(1.-ru))*br*mix(1.3,.62,uDia)*ao;
  c+=em;c=mix(c,uAr,1.-exp(-max(d-60.,0.)*mix(.0013,.0003,uDia)));
  c=c*(1.+c*.18)/(1.+c*.55);c=min(sqrt(max(c,0.)),1.);c=mix(c,c*c*(3.-2.*c),.45*uDia);o=vec4(c,1.)*vis;}`;
const FL = `#version 300 es
${COMMON}
in vec2 vU;in vec4 vC;uniform int uTipo;uniform vec2 uSombra;/* o azul que o céu ainda põe na sombra */uniform vec3 uCeuS;
/* Sombra no chão, em metros do veículo: vU é o ponto; vC.x metade do comprimento; vC.y metade da largura e, nas dezenas, a silhueta
   (0 caixa, 1 carro, 2 cavalo mecânico); vC.zw até onde cai a sombra do teto.
   Cada volume é uma caixa que a luz arrasta pelo chão: a distância até ela é convexa no caminho, e poucos passos acham o ponto mais
   perto, sem degraus. A borda nasce firme junto ao chão e se abre com a altura, como a penumbra do sol. */
float caixa(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float volume(vec2 p,vec2 b,float r,float de,float ate){for(int i=0;i<4;i++){float k=(ate-de)/3.,m=de+k,n=ate-k;if(caixa(p-vC.zw*m,b,r)<caixa(p-vC.zw*n,b,r))ate=n;else de=m;}
  float t=(de+ate)*.5,w=.030+.135*t+fwidth(p.x)*.6;return SS(w,-w,caixa(p-vC.zw*t,b,r));}
/* x: luz direta tapada; y: claridade do céu tapada, só embaixo e rente ao veículo (o contato) */
vec2 sombra(){float tipo=floor(vC.y*.1+.001),L=vC.x;vec2 b=vec2(L,vC.y-tipo*10.);float s=0.;
  if(uSombra.x>.01){if(tipo<.5)s=volume(vU,b,.10,.02,1.);
    else if(tipo<1.5)s=max(volume(vU,b*vec2(1.,.97),.26,.02,.58),volume(vU+vec2(L*.10,0.),b*vec2(.50,.78),.16,.5,1.));
    else s=max(volume(vU-vec2(L*.64,0.),b*vec2(.36,1.),.10,.02,1.),volume(vU,b*vec2(1.,.72),.05,.05,.28));}
  float c=caixa(vU,b,.22),d=max(c,0.),a=c<0.?mix(.42,1.,SS(0.,-.16,c)):.42*(1.-d/sqrt(d*d+.030));return vec2(s,a*SS(.75,.30,c));}
void luz(vec3 c){c=min(c,1.);o=vec4(c,max(max(c.r,c.g),c.b));}
void main(){  if(uTipo==0){vec2 s=sombra();float a=1.-(1.-s.x*uSombra.x)*(1.-s.y*uSombra.y);if(a<.004)discard;a*=livre();o=vec4(uCeuS*a*(1.-s.y*.8),a);}
  else if(uTipo==3)o=vec4(0,0,0,.5*livre());
  else if(uTipo==1){float t=clamp(vU.y,0.,1.),x=vU.x,y=abs(x)-.42,a=exp(-x*x*2.6)*SS(0.,.07,t)*pow(1.-t,1.7);float b=exp(-y*y*14.)*pow(1.-t,3.)*SS(0.,.04,t);luz(vC.rgb*min((a+b*.6)*vC.a,1.)*livre());}
  else{float d=length(vU);if(d>1.)discard;float f=livre(),g=exp(-d*d*60.)*1.4+exp(-d*7.)*.55+exp(-d*3.2)*.10;g*=SS(1.,.6,d);luz(vC.rgb*g*vC.a*f);}}`;

export type CarsFrame = { /** tamanho do desenho, em pontos da placa */ w: number; h: number; /** céu a mais acima da imagem */ extra: number; /** a câmera, já com ele */ vp: number[]; t: number; light: Light & { day: number }; /** luz da estrela sobre a lataria */ star: number };
export type CarsRoad = { place: Place; rail: WebGLVertexArrayObject; count: number; lanes: Record<"1" | "-1", Lane>; relief: WebGLTexture };

/** Devolve null quando o aparelho recusa algum sombreador. */
export async function createCars(gl: WebGL2RenderingContext, models: Promise<ArrayBuffer>) {
  const making = compile(gl, [[VS, FS, ["aP", "aM", "aN"]], [VL, FL, ["aP", "aU", "aC"]], [VD, FD, ["aP"]]]), fleet = await models, programs = await making;
  if (!programs) return null;
  const [body, lights, depth] = programs;
  const vertices = gl.createBuffer(), indices = gl.createBuffer(), meshes = {} as Record<Mesh, WebGLVertexArrayObject>, light = {} as Record<Mesh, WebGLVertexArrayObject>;
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, fleet, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, fleet, gl.STATIC_DRAW);
  for (const [models, into] of [[FLEET, meshes], [FAR, light]] as const) for (const name of Object.keys(models) as Mesh[]) {
    const array = gl.createVertexArray()!;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    ([[3, gl.SHORT, 0], [2, gl.UNSIGNED_BYTE, 6], [3, gl.BYTE, 8]] as const).forEach(([size, type, offset], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, true, 12, models[name].vertices + offset);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    into[name] = array;
  }
  const lightArray = gl.createVertexArray(), lightBuffer = gl.createBuffer(), data = new Float32Array(9 * 6 * 1700);
  gl.bindVertexArray(lightArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  [[3, 0], [2, 12], [4, 20]].forEach(([size, offset], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, 36, offset);
  });
  /** Monta a estrada de uma paisagem: faixas, muretas, postes e o relevo que esconde os veículos. */
  const roadAt = (view: Place, relief: WebGLTexture): CarsRoad => {
    const e = roadOf(view), P: number[] = [];
    for (const side of [-1, 1]) {
      let a: number[] | null = null;
      for (let y = -14; y < 232; y += .8) {
        const d = e.x(y + .5) - e.x(y - .5), q = 1 / Math.hypot(1, d), o = side * (HALF_ROAD + .75), b = [e.x(y) + q * o, y - d * q * o, e.z(y)];
        if (a) for (const [p, h] of [[a, .30], [b, .30], [b, .56], [a, .30], [b, .56], [a, .56]]) P.push(p[0], p[1], p[2] + h);
        a = b;
      }
    }
    const [cx, cy] = view.cam;
    view.lamps.forEach((lamp, i) => {
      const y = -6 + 8.2 * i, d = e.x(y + .5) - e.x(y - .5), q = 1 / Math.hypot(1, d), o = HALF_ROAD + 1.15, x = e.x(y) + q * o, at = y - d * q * o, z = e.z(y), far = Math.hypot(x - cx, at - cy), X = (at - cy) / far, Y = -(x - cx) / far;
      const plate = (px: number, py: number, half: number, low: number, high: number) => {
        const k = (side: number, h: number) => [px + X * half * side, py + Y * half * side, h];
        for (const c of [k(-1, low), k(1, low), k(1, high), k(-1, low), k(1, high), k(-1, high)]) P.push(...c);
      };
      plate(x, at, .05, z - .2, z + 4.8);
      const lit = (a: number) => [lamp[0] + X * .17 * Math.cos(a), lamp[1] + Y * .17 * Math.cos(a), lamp[2] + .2 + .17 * Math.sin(a)];
      for (let a = 0; a < 8; a++) P.push(lamp[0], lamp[1], lamp[2] + .2, ...lit(a * Math.PI / 4), ...lit((a + 1) * Math.PI / 4));
    });
    const rail = gl.createVertexArray()!;
    gl.bindVertexArray(rail);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(P), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    return { place: view, rail, count: P.length / 3, lanes: lanesOf(view), relief };
  };
  gl.bindVertexArray(null);
  return { roadAt, draw(M: CarsRoad, s: CarsFrame) {
    const { cam, vp } = M.place, az = M.place.az, L0 = s.light, lit = L0.lamps;
    // de onde vem a luz: sol alto de dia, sol baixo à frente no fim da tarde, lua à noite
    const norm = (v: number[]) => { const q = Math.hypot(...v); return v.map((n) => n / q); }, /* a mesma direção da luz com que a paisagem foi feita */ sunDay = norm([Math.sin(az - .62) * .79, Math.cos(az - .62) * .79, .613]), sunLow = norm([Math.sin(az), Math.cos(az), .17]), moon = norm([Math.sin(az) - .25, Math.cos(az), .5]), [wd, wt, wn] = L0.land, sum = wd + wt + wn || 1;
    const sun = norm([0, 1, 2].map((i) => (sunDay[i] * wd + sunLow[i] * wt + moon[i] * wn * .6) / sum)), sunColor = [0, 1, 2].map((i) => [2.15, 2.03, 1.80][i] * wd + [2.5, 1.35, .6][i] * wt + [.16, .20, .27][i] * wn);
    let n = 0, first = 0;
    const groups: number[][] = [], live: Vehicle[] = [];
    const corner = (x: number, y: number, z: number, u2: number, v: number, c: number[], a: number) => {
      const i = n++ * 9;
      data[i] = x;
      data[i + 1] = y;
      data[i + 2] = z;
      data[i + 3] = u2;
      data[i + 4] = v;
      data[i + 5] = c[0];
      data[i + 6] = c[1];
      data[i + 7] = c[2];
      data[i + 8] = a;
    };
    const quad = (p: number[][], uv: number[][], c: number[], a: number) => {
      for (const i of TRIANGLES) corner(p[i][0], p[i][1], p[i][2], uv[i][0], uv[i][1], c, a);
    };
    const close = () => {
      groups.push([first, n - first]);
      first = n;
    };
    const project = (x: number, y: number, z: number) => {
      const V = vp, w = V[3] * x + V[7] * y + V[11] * z + V[15];
      return [(V[0] * x + V[4] * y + V[8] * z + V[12]) / w, (V[1] * x + V[5] * y + V[9] * z + V[13]) / w, w];
    };
    for (const c of vehiclesAt(M.lanes, s.t, QUEUE)) {
      const middle = c.parts[c.parts.length - 1].front, [x, y, w] = project(middle[0], middle[1], middle[2]), px = x / 2 + .5, py = .5 - y / 2, room = 16 / Math.max(w, 1);
      if (w < 2 || px < -room || px > 1 + room || py < -room || py > 1 + room) continue;
      c.far = w;
      for (const p of c.parts) p.pose = poseOf(p);
      live.push(c);
    }
    // Sombra: a caixa do veículo arrastada pelo chão para o lado oposto ao da luz, sempre a mesma direção das sombras da mata.
    const rise = Math.max(sun[2], .2), cast = [-sun[0] / rise, -sun[1] / rise];
    for (const c of live) for (const p of c.parts) {
      const half = FLEET[p.mesh].length / 2 * SCALE, wide = WIDE[p.mesh] * SCALE, { o, d, l } = p.pose!, tall = TALL[p.mesh] * SCALE * .92, flat = Math.hypot(d[0], d[1]) || 1;
      const sx = (cast[0] * d[0] + cast[1] * d[1]) / flat * tall, sy = (cast[0] * l[0] + cast[1] * l[1]) * tall, rim = .78, x0 = -half - rim + Math.min(sx, 0), x1 = half + rim + Math.max(sx, 0), y0 = -wide - rim + Math.min(sy, 0), y1 = wide + rim + Math.max(sy, 0), shape = p.mesh === "car" || p.mesh === "suv" ? 10 : p.mesh === "tractor" ? 20 : 0;
      const spots = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      for (const i of TRIANGLES) { const [x, y] = spots[i]; corner(...vec([0, 1, 2].map(k => o[k] + d[k] * (x + half) + l[k] * y + (k === 2 ? .03 : 0))), x, y, [half, wide + shape, sx], sy); }
    }
    close();
    for (const c of live) {
      const haze = Math.exp(-Math.max(0, c.far - 120) * 9e-3), N = c.far > LIGHT_FROM ? 4 : 8, reach = c.kind === "car" || c.kind === "suv" ? 11 : 13;
      const pair = (i: number) => {
        const v = c.nose + .15 + reach * i / N, a2 = c.lane.at(v), b = c.lane.at(v + .5), h = Math.hypot(b[0] - a2[0], b[1] - a2[1]) || 1, w = .62 + 1.25 * i / N, x = -(b[1] - a2[1]) / h * w, y = (b[0] - a2[0]) / h * w;
        return [[a2[0] + x, a2[1] + y, a2[2] + .04], [a2[0] - x, a2[1] - y, a2[2] + .04]];
      };
      let a = pair(0);
      for (let i = 1; i <= N; i++) {
        const b = pair(i);
        quad([a[0], a[1], b[1], b[0]], [[-1, (i - 1) / N], [1, (i - 1) / N], [1, i / N], [-1, i / N]], [1, .95, .84], .34 * lit * lit * haze);
        a = b;
      }
    }
    close();
    for (const c of live) {
      const small = c.kind === "car" || c.kind === "suv", L = FLEET[c.kind].length, front = c.parts[0].pose!, back = c.parts[c.parts.length - 1].pose!;
      const flare = (t: NonNullable<Vehicle["parts"][0]["pose"]>, x: number, y: number, z: number, color: number[], r: number, force: number, sense: number) => {
        const p = [0, 1, 2].map((i) => t.o[i] + (t.d[i] * x + t.l[i] * y + t.u[i] * z) * SCALE), v = cam.map((a2, i) => a2 - p[i]), D = Math.hypot(v[0], v[1], v[2]), w = v.map((a2) => a2 / D);
        let a = Math.max(0, (w[0] * t.d[0] + w[1] * t.d[1]) * sense) ** 1.5 * force * (.16 + .84 * lit) * Math.exp(-Math.max(0, D - 130) * 55e-4) - .012;
        if (a <= 0) return;
        const h = Math.hypot(w[0], w[1]), X = [-w[1] / h, w[0] / h, 0], Y = [-w[2] * X[1], w[2] * X[0], w[0] * X[1] - w[1] * X[0]], R = r * (1 + Math.min(D, 150) * 6e-3), ahead = 1.9, k1 = R * (1 - ahead / D);
        quad(CORNERS.map(([i, j]) => [0, 1, 2].map((k) => p[k] + X[k] * k1 * i + Y[k] * k1 * j + w[k] * ahead)), CORNERS, color, a);
      };
      for (const y of SIDES) {
        flare(front, L, y * (small ? .6 : .97), small ? .72 : .94, [1, .95, .85], small ? 1.5 : 1.8, 1, 1);
        flare(back, 0, y * (small ? .63 : 1), small ? .8 : 1, [1, .1, .05], small ? .62 : .75, .75, -1);
      }
    }
    close();
    for (const c of live) if (c.kind === "truck" || c.kind === "tractor") for (const p of c.parts) {
      const from = p.axle + 1.4, L = FLEET[p.mesh].length, { o, d, u: u2 } = p.pose!, at = (x: number, z: number) => [0, 1, 2].map((i) => o[i] + (d[i] * x + u2[i] * z) * SCALE);
      quad([at(from, .1), at(L - .9, .1), at(L - .9, 1.05), at(from, 1.05)], [[0, 0], [0, 0], [0, 0], [0, 0]], [0, 0, 0], .94);
    }
    close();
    const use = ({ pr, u: u2 }: (typeof programs)[number]) => {
      gl.useProgram(pr);
      gl.uniformMatrix4fv(u2.uVP, false, s.vp);
      if (!u2.uRel) return;
      gl.uniform2f(u2.uTela, s.w, s.h);
      gl.uniform1f(u2.uSobra, s.extra);
      gl.uniform1i(u2.uRel, 0);
    };
    const release = (i: number, look = i) => {
      const [at, count] = groups[i];
      if (!count) return;
      gl.uniform1i(lights.u.uTipo, look);
      gl.drawArrays(gl.TRIANGLES, at, count);
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, M.relief);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, lightBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * 9);
    use(lights);
    gl.uniform2f(lights.u.uSombra, Math.min(.80, wd * .78 + wt * .54 + wn * .28), .90);
    gl.uniform3f(lights.u.uCeuS, ...vec([[.018, .040, .010], [.052, .030, .016], [.125, .050, .036]].map(c => c[0] * wd + c[1] * wt + c[2] * wn)));
    gl.bindVertexArray(lightArray);
    release(0);
    release(1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.depthFunc(gl.LEQUAL);
    use(depth);
    gl.colorMask(false, false, false, false);
    gl.bindVertexArray(M.rail);
    gl.drawArrays(gl.TRIANGLES, 0, M.count);
    gl.colorMask(true, true, true, true);
    use(lights);
    gl.bindVertexArray(lightArray);
    release(3);
    use(body);
    const u = body.u;
    gl.uniform3fv(u.uCam, cam);
    gl.uniform3f(u.uSol, cam[0], cam[1] + 60, cam[2] + 30);
    gl.uniform1f(u.uSolI, s.star * (1 - L0.day) * .6); gl.uniform1f(u.uDia, L0.day);
    gl.uniform3f(u.uDir, ...vec(sun)); gl.uniform3f(u.uDirC, ...vec(sunColor)); gl.uniform3f(u.uAlto, ...vec(L0.high)); gl.uniform3f(u.uHoriz, ...vec(L0.low)); gl.uniform3f(u.uAr, ...vec(L0.haze));
    gl.uniform3f(u.uChao, ...vec([.10, .115, .10].map((v) => v * (.10 + .9 * L0.day)))); gl.uniform1f(u.uPostes, L0.land[3]); gl.uniform1f(u.uAceso, .22 + .78 * lit);
    for (const c of live) {
      gl.uniform3fv(u.uC1, c.paint);
      gl.uniform3fv(u.uC2, c.body);
      gl.uniform1f(u.uVem, c.kind === "bus" ? 1 : c.kind === "truck" || c.kind === "tractor" ? 2 : 0);
      for (const p of c.parts) {
        const distant = c.far > LIGHT_FROM, mesh = (distant ? FAR : FLEET)[p.mesh], P = p.front, near = M.place.lamps.map((a) => [(a[0] - P[0]) ** 2 + (a[1] - P[1]) ** 2, a] as [number, number[]]).sort((a, b) => a[0] - b[0]);
        gl.uniform4fv(u.uLz, near.slice(0, 3).flatMap(([gap, a]) => [...a, 1 - smooth(.62, 1, gap / near[3][0])]));
        gl.uniform4f(u.uEsc, mesh.length / 2, 0, 2, mesh.scale);
        gl.uniformMatrix4fv(u.uMo, false, p.pose!.m);
        gl.bindVertexArray((distant ? light : meshes)[p.mesh]);
        gl.drawElements(gl.TRIANGLES, mesh.indices[1], gl.UNSIGNED_SHORT, mesh.indices[0]);
      }
    }
    use(lights);
    gl.depthMask(false);
    gl.bindVertexArray(lightArray);
    release(2);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
  } };
}
export type Cars = NonNullable<Awaited<ReturnType<typeof createCars>>>;
const vec = (v: number[]) => v as [number, number, number];
