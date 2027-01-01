/**
 * Medidas das telas de entrada (Acesso, login e Selecionar perfil). Tudo é desenhado num quadro de tamanho confortável e o quadro inteiro
 * acompanha a janela: `v` em pé, `h` celular deitado, `d` computador e tablet deitado. As contas são puras, sem página.
 */
export type EntryFormat = "v" | "h" | "d";
export type EntrySide = "admin" | "driver";
export type EntryFrame = { format: EntryFormat; w: number; h: number; /** quanto o quadro é ampliado na janela */ z: number };
export type Rect = [number, number, number, number];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function entryFrame(width: number, height: number): EntryFrame {
  const W = Math.max(1, width), H = Math.max(1, height), format: EntryFormat = W < H ? "v" : H < 560 ? "h" : "d";
  const z = format === "v" ? W > 520 ? Math.max(1, Math.min(W / 520, H / 660)) : Math.min(1, H / 640, W / 372)
    : format === "h" ? Math.min(H / 412, W / 760) : Math.min(H / 810, W / 1180);
  return { format, w: W / z, h: H / z, z };
}

/** Onde a divisa entre os dois mundos fica com a tela em repouso. */
export const seam = (f: EntryFrame) => f.format === "v" ? f.h * .5 : f.w * .5;

/** Área de toque de cada perfil e o lugar do texto nela. `base`: o que fica livre embaixo (barra do sistema). */
export function sideBoxes(f: EntryFrame, sides: Record<EntrySide, boolean>, base = 0) {
  const v = f.format === "v", d = f.format === "d", q = seam(f), W = f.w, H = f.h - base, only = !(sides.admin && sides.driver);
  type Box = { zone: Record<string, number | string>; text: Record<string, number> };
  if (v) return {
    admin: { zone: { top: 160, height: only ? H - 220 : q - 160 }, text: { left: 24, bottom: only ? 14 : 42 } } as Box,
    driver: { zone: { top: only ? 160 : q + 34, height: H - 60 - (only ? 160 : q + 34) }, text: { left: 24, bottom: 8 } } as Box,
  };
  const top = d ? 200 : 66, foot = d ? 64 : 42, x = d ? W * .05 : 34, height = H - top - foot, bottom = d ? 22 : 8;
  return {
    admin: { zone: { top, height, width: only ? W : q - 10 }, text: { left: x, bottom } } as Box,
    driver: { zone: { top, height, left: only ? 0 : q, width: only ? W : W - q }, text: { left: only ? x : d ? -6 : 4, bottom } } as Box,
  };
}

/** A foto do veículo num dos enquadramentos: `cx`, `cy` é o ponto dela que fica no centro. */
function photoBox(f: EntryFrame, aspect: number, center: [number, number], height: number, x: number, y: number): Rect {
  const w = Math.max(height * aspect, f.format === "v" ? f.w * 1.15 : f.w * .7), h = w / aspect, left = x - w * center[0];
  // Foto alta (tirada em pé): ela passa do espaço, então o meio dela fica no meio dele.
  const top = h > height * 1.02 ? clamp(y + height / 2 - h * center[1], y + height - h, y) : y;
  return [f.format === "v" ? clamp(left, f.w - w, 0) : Math.max(left, f.w - w), top, w, h];
}

export type EntryPose = {
  /** as duas imagens na tela; `road` é a imagem da paisagem, sem o céu a mais */ road: Rect; truck: Rect; /** por onde passa a divisa */ axis: number;
  /** brilho de cada lado */ lum: [number, number];
  star: { x: number; y: number; r: number; luz: number; alc: number; aneis: number; abre: number };
  /** unidade da estrela no formato */ unit: number;
};
export type EntryView = { /** `abrindo`: o lado escolhido (`chosen`) toma a tela */ screen: "acesso" | "login" | "perfis" | "abrindo"; chosen?: EntrySide; options: boolean; sides: Record<EntrySide, boolean>; current: EntrySide | ""; focus: EntrySide | "" };

/** A imagem da Serra do Mar em cada formato, em pontos, e a altura do horizonte nela (de 0 a 1). */
export const PLATE = { v: { w: 1080, h: 2280, horizon: .2563 }, h: { w: 2414, h: 1660, horizon: .3345 } } as const;
/** Enquadramento da paisagem: largura em telas, altura do horizonte na tela e o ponto dela que fica no meio. O pé dela nunca aparece. */
function framing(f: EntryFrame, wide: number, horizon: number, middle: number): Rect {
  const plate = PLATE[f.format === "v" ? "v" : "h"], w = Math.max(f.w * wide, f.h * (1 - horizon) / (1 - plate.horizon) * plate.w / plate.h), h = w * plate.h / plate.w;
  return [f.w * .5 - w * middle, f.h * horizon - h * plate.horizon, w, h];
}
/** A paisagem inteira, como no Acesso. */
export const wideRoad = (f: EntryFrame): Rect => f.format === "v" ? framing(f, 1.05, .385, .5) : framing(f, 1.02, f.format === "d" ? .37 : .36, .5);

/** Para cada momento: enquadramento dos dois mundos, posição da divisa, brilho de cada lado e a estrela. */
export function entryPose(f: EntryFrame, view: EntryView, aspect: number, center: [number, number]): EntryPose {
  const { w: W, h: H } = f, v = f.format === "v", d = f.format === "d", unit = v ? 1 : d ? 1.5 : .8, q = seam(f);
  const only = !(view.sides.admin && view.sides.driver), away = v ? H * .32 : W * .28, road = wideRoad(f), sky = v ? [W * .5, H * .205] : [W * .60, H * .175], glow = (v ? 210 : 230 * unit);
  const box = (height: number, x: number, y: number) => photoBox(f, aspect, center, height, x, y);
  const open = v ? box(H * .62, W * .5, H * .165) : box(H * 1.06, W * .53, -H * .02), half = v ? box(H * .455, W * .5, H * .455) : box(H * .9, W * .755, H * .03);
  const far = q + (v ? H * .5 : W * .5) + away;
  const hidden: Rect = [half[0], half[1] + (v ? away : 0), half[2], half[3]];
  if (view.screen === "acesso") return { road, truck: hidden, axis: far, lum: [1, .7], unit, star: { x: sky[0], y: sky[1], r: (view.options ? 47 : 41) * unit, luz: 1, alc: glow, aneis: 1, abre: view.options ? .13 : 0 } };
  // Login: a mesma paisagem, um passo mais perto.
  if (view.screen === "login") return { road: v ? framing(f, 1.16, .36, .54) : framing(f, 1.10, d ? .39 : .38, .52), truck: hidden, axis: far, lum: [1, .7], unit, star: { x: sky[0] + (v ? 0 : W * .04), y: sky[1] * (v ? .84 : .9), r: 44 * unit, luz: 1, alc: glow, aneis: 1, abre: 0 } };
  const near = v ? framing(f, 1.30, .205, .56) : framing(f, .96, d ? .315 : .36, .885);
  // Perfil escolhido: a divisa sai da tela pelo lado do outro mundo e a estrela, acesa, fica com o escolhido.
  if (view.screen === "abrindo" && !only) {
    const boss = view.chosen === "admin", slant = v ? W * .08 : H * .1;
    const p = v ? boss ? [W * .8, q - 14] : [W * .8, H * .27] : boss ? [W * .56, H * .34] : [W * .45, H * .28];
    return { road, truck: open, axis: boss ? (v ? H : W) + slant + 24 : -slant - 24, unit, lum: [boss ? 1 : .88, .95], star: { x: p[0], y: p[1], r: 33 * unit, luz: 1.5, alc: v ? 230 : 220 * unit, aneis: 1, abre: 0 } };
  }
  // Só um perfil nesta empresa: o mundo dele ocupa a tela.
  if (only) {
    const boss = view.sides.admin;
    return { road, truck: open, axis: boss ? far : -away, lum: [1, .95], unit,
      star: { x: boss ? sky[0] : v ? W * .82 : W * .63, y: boss ? sky[1] + (v ? H * .03 : 0) : v ? H * .23 : H * .21, r: (boss ? 30 : 23) * unit, luz: 1, alc: v ? 150 : 150 * unit, aneis: view.focus ? 1 : .55, abre: 0 } };
  }
  const side = view.focus || view.current, at = v ? [[W * .85, q - 26], [W * .85, q - 12]] : [[q - H * .06, H * .36], [q + H * .1, H * .3]];
  let p = view.focus && v ? view.focus === "admin" ? [W * .8, H * .315] : [W * .84, q + 8] : side ? at[+(side === "driver")] : [mix(at[0][0], at[1][0], .5), mix(at[0][1], at[1][1], .5)];
  if (view.focus && !v) p = [p[0] + (view.focus === "admin" ? 1 : -1) * W * .035, p[1]];
  return { road: near, truck: half, axis: q, unit,
    lum: [side === "admin" ? 1 : .93, side === "driver" ? .95 : .7],
    star: { x: p[0], y: p[1], r: (view.focus ? 27 : 23) * unit, luz: view.focus ? 1.2 : .95, alc: 150 * (v ? 1 : unit), aneis: view.focus ? 1 : .55, abre: 0 } };
}

/** A reta que separa os dois mundos: normal e distância. */
export function divider(f: EntryFrame, axis: number): [number, number, number] {
  const n = f.format === "v" ? [.16, 1] : [1, .2], size = Math.hypot(n[0], n[1]), c = f.format === "v" ? [f.w / 2, axis] : [axis, f.h / 2];
  return [n[0] / size, n[1] / size, (n[0] * c[0] + n[1] * c[1]) / size];
}

/** Selecionar perfil como ele vai abrir, para a câmera já partir no toque: os perfis da empresa em uso. */
export function profilesView(profiles: { companyId: string; role: string }[], companyIds: (string | null | undefined)[], activeRole: string | null | undefined): EntryView {
  const [active] = companyIds, company = companyIds.find(id => id && profiles.some(p => p.companyId === id)) || profiles[0]?.companyId, has = (role: string) => profiles.some(p => p.companyId === company && p.role === role);
  return { screen: "perfis", options: false, sides: company ? { admin: has("admin"), driver: has("driver") } : { admin: true, driver: true }, current: company && company === active && (activeRole === "admin" || activeRole === "driver") ? activeRole : "", focus: "" };
}
/** Acesso, em repouso. */
export const HOME_VIEW: EntryView = { screen: "acesso", options: false, sides: { admin: true, driver: true }, current: "", focus: "" };
/** Entrar com a conta Google. */
export const LOGIN_VIEW: EntryView = { ...HOME_VIEW, screen: "login" };
