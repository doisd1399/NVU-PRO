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
  {h:4.4,  sky:[0,0,0,1],   land:[0,0,1,1],       sun:-.16, sunColor:[1,.45,.25],  force:0,   moon:1,  haze:[.026,.068,.135], low:[.030,.090,.185], high:[.004,.014,.052], deep:[.004,.014,.028], shoal:[.010,.050,.062], lit:[.10,.15,.24], cloud:[0.17,0.225,0.31], shade:[0.012,0.024,0.05], mist:.35, lamps:1},
  {h:5.5,  sky:[0,0,1,.25], land:[.05,.42,.30,.9], sun:-.03, sunColor:[1,.52,.34],  force:.5,  moon:.2, haze:[.50,.34,.40],   low:[.85,.50,.42],   high:[.22,.22,.36],  deep:[.020,.060,.090], shoal:[.05,.17,.19],   lit:[.55,.45,.50], cloud:[0.96,0.56,0.46], shade:[0.27,0.2,0.33], mist:1, lamps:.9},
  {h:6.6,  sky:[.25,.75,.2,0], land:[.42,.55,0,0], sun:.10, sunColor:[1,.72,.46],  force:.9,  moon:0,  haze:[.74,.62,.54],   low:[.92,.72,.54],   high:[.30,.46,.66],  deep:[.018,.095,.135], shoal:[.07,.30,.31],   lit:[.95,.82,.70], cloud:[1.08,0.84,0.64], shade:[0.44,0.38,0.46], mist:.85, lamps:.3},
  {h:8.2,  sky:[1,0,0,0],   land:[1,0,0,0],       sun:.6,   sunColor:[1,.95,.85],  force:.45, moon:0,  haze:[.49,.70,.93],   low:[.62,.77,.90],   high:[.15,.36,.70],  deep:[.008,.105,.175], shoal:[.055,.40,.42],  lit:[1.10,1.08,1.02], cloud:[1.04,1.05,1.07], shade:[0.46,0.57,0.74], mist:.25, lamps:0},
  {h:15.4, sky:[1,0,0,0],   land:[1,0,0,0],       sun:.7,   sunColor:[1,.95,.85],  force:.45, moon:0,  haze:[.49,.70,.93],   low:[.62,.77,.90],   high:[.15,.36,.70],  deep:[.008,.105,.175], shoal:[.055,.40,.42],  lit:[1.10,1.08,1.02], cloud:[1.04,1.05,1.07], shade:[0.46,0.57,0.74], mist:.18, lamps:0},
  {h:17.1, sky:[0,1,0,0],   land:[.10,.92,0,0],   sun:.095, sunColor:[1,.60,.26],  force:1.5, moon:0,  haze:[.88,.56,.34],   low:[1.0,.62,.32],   high:[.24,.34,.50],  deep:[.020,.070,.105], shoal:[.09,.22,.20],   lit:[1.15,.82,.55], cloud:[1.12,0.7,0.44], shade:[0.33,0.24,0.33], mist:.55, lamps:.35},
  {h:18.1, sky:[0,.15,.9,0], land:[0,.62,.25,.75], sun:.012, sunColor:[1,.42,.20],  force:1.2, moon:.1, haze:[.56,.32,.34],   low:[.86,.42,.30],   high:[.17,.16,.31],  deep:[.020,.045,.080], shoal:[.05,.12,.14],   lit:[.62,.42,.44], cloud:[0.92,0.4,0.33], shade:[0.19,0.14,0.27], mist:.8, lamps:.95},
  {h:19.3, sky:[0,0,.05,1], land:[0,.05,1,1],     sun:-.14, sunColor:[1,.40,.25],  force:0,   moon:1,  haze:[.045,.075,.140], low:[.070,.095,.180], high:[.007,.016,.052], deep:[.004,.014,.028], shoal:[.010,.050,.062], lit:[.10,.15,.24], cloud:[0.2,0.18,0.27], shade:[0.03,0.04,0.08], mist:.4, lamps:1},
  {h:20.4, sky:[0,0,0,1],   land:[0,0,1,1],       sun:-.16, sunColor:[1,.45,.25],  force:0,   moon:1,  haze:[.026,.068,.135], low:[.030,.090,.185], high:[.004,.014,.052], deep:[.004,.014,.028], shoal:[.010,.050,.062], lit:[.10,.15,.24], cloud:[0.17,0.225,0.31], shade:[0.012,0.024,0.05], mist:.35, lamps:1},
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

/** Arquivos da paisagem em /assets/entry/mar. Os céus, as luzes da encosta, os barcos de cada luz e a lua só entram na hora deles. */
const SKIES = ["ceu-dia", "ceu-tarde", "ceu-ocaso", ""], LANDS = ["dia", "tarde", "noite", "postes"];
export const ALWAYS = ["ondas", "ruido", "nuvens"];
export const mapsOf = (road: "v" | "h") => ["mapa1", "mapa2", "costa"].map(name => `${road}-${name}`);
export const IN_USE = .004;
export function picturesOf(road: "v" | "h", light: Light) {
  const boats = ["dia", "tarde", "noite", "luz"].map((name, i) => !i /* é dela o recorte */ || light.land[i] > IN_USE ? `barcos-${name}` : "");
  return { moon: light.sky[3] > IN_USE ? "lua" : "", boats, skies: SKIES.map((name, i) => light.sky[i] > IN_USE ? name : ""), lands: LANDS.map((name, i) => light.land[i] > IN_USE ? `${road}-${name}` : "") };
}
/** Tudo o que a cena pede para aparecer nesta hora. */
export const needsOf = (road: "v" | "h", hour: number) => { const { moon, boats, skies, lands } = picturesOf(road, lightAt(hour)); return [...ALWAYS, ...mapsOf(road), moon, ...boats, ...skies, ...lands].filter(Boolean); };
