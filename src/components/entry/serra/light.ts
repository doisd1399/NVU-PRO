/**
 * A luz de cada hora na Serra do Mar. A tela segue o relógio do aparelho: amanhecer, dia, fim de tarde com pôr do sol e noite de lua.
 * Contas puras, sem página: servem à página, à linha separada que desenha e aos testes.
 */
export type Light = {
  /** quanto entra de cada céu: dia, tarde, crepúsculo, noite */ sky: number[]; /** e de cada luz da encosta: dia, tarde, noite, postes */ land: number[];
  /** altura do sol, cor e força */ sun: number; sunColor: number[]; force: number; moon: number;
  /** ar ao longe; céu embaixo e no alto; mar fundo e raso; luz geral */ haze: number[]; low: number[]; high: number[]; deep: number[]; shoal: number[]; lit: number[]; /** nuvens: o lado claro e a sombra */ cloud: number[]; shade: number[];
  /** neblina dos vales e luzes acesas */ mist: number; lamps: number;
};
const HOURS: ({ h: number } & Light)[] = [
  { h: 4.4, sky: [0, 0, 0, 1], land: [0, 0, 1, 1], sun: -.16, sunColor: [1, .45, .25], force: 0, moon: 1, haze: [.022, .052, .100], low: [.030, .090, .185], high: [.004, .014, .052], deep: [.004, .014, .028], shoal: [.010, .050, .062], lit: [.10, .15, .24], cloud: [.17, .225, .31], shade: [.012, .024, .05], mist: .18, lamps: 1 },
  { h: 5.5, sky: [0, 0, 1, .25], land: [.05, .42, .30, .9], sun: -.03, sunColor: [1, .50, .30], force: .5, moon: .2, haze: [.42, .30, .38], low: [.80, .40, .32], high: [.17, .18, .33], deep: [.016, .050, .082], shoal: [.05, .17, .19], lit: [.55, .45, .50], cloud: [.94, .52, .42], shade: [.22, .17, .30], mist: .45, lamps: .9 },
  { h: 6.6, sky: [.25, .75, .2, 0], land: [.42, .55, 0, 0], sun: .10, sunColor: [1, .70, .42], force: 1.0, moon: 0, haze: [.60, .52, .50], low: [.92, .66, .44], high: [.24, .38, .60], deep: [.014, .085, .130], shoal: [.06, .29, .30], lit: [.95, .82, .70], cloud: [1.08, .84, .64], shade: [.36, .33, .44], mist: .38, lamps: .3 },
  { h: 8.2, sky: [1, 0, 0, 0], land: [1, 0, 0, 0], sun: .6, sunColor: [1, .955, .86], force: 1.0, moon: 0, haze: [.36, .58, .84], low: [.46, .70, .92], high: [.08, .24, .58], deep: [.006, .088, .165], shoal: [.040, .370, .400], lit: [1.06, 1.05, 1.0], cloud: [.84, .85, .875], shade: [.20, .29, .44], mist: .03, lamps: 0 },
  { h: 15.4, sky: [1, 0, 0, 0], land: [1, 0, 0, 0], sun: .7, sunColor: [1, .955, .86], force: 1.0, moon: 0, haze: [.36, .58, .84], low: [.46, .70, .92], high: [.08, .24, .58], deep: [.006, .088, .165], shoal: [.040, .370, .400], lit: [1.06, 1.05, 1.0], cloud: [.84, .85, .875], shade: [.20, .29, .44], mist: 0, lamps: 0 },
  { h: 17.1, sky: [0, 1, 0, 0], land: [.10, .96, 0, 0], sun: .095, sunColor: [1, .62, .28], force: 1.35, moon: 0, haze: [.58, .40, .32], low: [.98, .56, .28], high: [.20, .29, .47], deep: [.014, .056, .098], shoal: [.08, .20, .19], lit: [1.10, .78, .52], cloud: [1.10, .60, .33], shade: [.24, .17, .27], mist: .16, lamps: .35 },
  { h: 18.1, sky: [0, .15, .9, 0], land: [0, .62, .25, .75], sun: .012, sunColor: [1, .42, .18], force: 1.25, moon: .1, haze: [.34, .20, .25], low: [.86, .34, .17], high: [.11, .12, .27], deep: [.014, .034, .072], shoal: [.05, .12, .14], lit: [.62, .42, .44], cloud: [.95, .38, .26], shade: [.15, .11, .24], mist: .26, lamps: .95 },
  { h: 19.3, sky: [0, 0, .05, 1], land: [0, .05, 1, 1], sun: -.14, sunColor: [1, .40, .25], force: 0, moon: 1, haze: [.034, .058, .108], low: [.070, .095, .180], high: [.007, .016, .052], deep: [.004, .014, .028], shoal: [.010, .050, .062], lit: [.10, .15, .24], cloud: [.20, .18, .27], shade: [.03, .04, .08], mist: .20, lamps: 1 },
  { h: 20.4, sky: [0, 0, 0, 1], land: [0, 0, 1, 1], sun: -.16, sunColor: [1, .45, .25], force: 0, moon: 1, haze: [.022, .052, .100], low: [.030, .090, .185], high: [.004, .014, .052], deep: [.004, .014, .028], shoal: [.010, .050, .062], lit: [.10, .15, .24], cloud: [.17, .225, .31], shade: [.012, .024, .05], mist: .18, lamps: 1 },
];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export function lightAt(hour: number): Light & { /** 1 dia, 0 noite */ day: number } {
  const h = ((hour % 24) + 24) % 24; let a = HOURS[HOURS.length - 1], b = HOURS[0], from = a.h - 24, to = b.h;
  HOURS.forEach((row, n) => { if (h >= row.h) { a = row; from = a.h; b = HOURS[(n + 1) % HOURS.length]; to = n + 1 < HOURS.length ? b.h : b.h + 24; } });
  const k0 = Math.min(1, Math.max(0, (h - from) / (to - from))), k = k0 * k0 * (3 - 2 * k0), out: Record<string, number | number[]> = {};
  for (const key of Object.keys(a) as (keyof typeof a)[]) { const x = a[key], y = b[key]; if (key !== "h") out[key] = Array.isArray(x) ? x.map((v, i) => mix(v, (y as number[])[i], k)) : mix(x, y as number, k); }
  const light = out as unknown as Light; return { ...light, day: Math.min(1, light.land[0] + light.land[1] * .8) };
}
/** Hora do relógio do aparelho, de 0 a 24. */
export const clockHour = (now = new Date()) => now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;

/** As quatro imagens de abertura e a hora que cada uma mostra (scripts/build-entry-scene.mjs). index.html escolhe com as mesmas horas. */
export type Period = "amanhecer" | "dia" | "tarde" | "noite";
export const PERIODS: Record<Period, number> = { amanhecer: 5.9, dia: 11, tarde: 17.5, noite: 21.5 };
export const periodAt = (h: number): Period => h < 4.9 || h >= 18.7 ? "noite" : h < 7.2 ? "amanhecer" : h < 16.2 ? "dia" : "tarde";

/**
 * Onde o sol aparece na tela: para que lado do meio da paisagem e a que altura, em radianos. De dia ele fica sobre o mar, entre o logo e a
 * estrela; no fim da tarde desce até o horizonte, no meio da baía.
 */
const NOON = { v: [-.125, .205], h: [-.09, .140] } as const;
export function sunAt(road: "v" | "h", light: Light): [side: number, height: number] {
  const k0 = Math.min(1, Math.max(0, (light.sun - .095) / .4)), k = k0 * k0 * (3 - 2 * k0), [side, height] = NOON[road];
  return [side * k, mix(Math.min(light.sun, .095), height, k)];
}

/** Arquivos da paisagem em /assets/entry/mar. As luzes da encosta, os barcos de cada luz e a lua só entram na hora deles; o céu limpo é feito de conta. */
const LANDS = ["dia", "tarde", "noite", "postes"];
export const ALWAYS = ["ondas", "ruido", "nuvens"];
export const mapsOf = (road: "v" | "h") => ["mapa1", "mapa2", "costa"].map(name => `${road}-${name}`);
export const IN_USE = .004;
export function picturesOf(road: "v" | "h", light: Light) {
  const boats = ["dia", "tarde", "noite", "luz"].map((name, i) => !i /* é dela o recorte */ || light.land[i] > IN_USE ? `barcos-${name}` : "");
  return { moon: light.sky[3] > IN_USE ? "lua" : "", boats, lands: LANDS.map((name, i) => light.land[i] > IN_USE ? `${road}-${name}` : "") };
}
/** Tudo o que a cena pede para aparecer nesta hora. */
export const needsOf = (road: "v" | "h", hour: number) => { const { moon, boats, lands } = picturesOf(road, lightAt(hour)); return [...ALWAYS, ...mapsOf(road), moon, ...boats, ...lands].filter(Boolean); };
