import { createCars, type CarsRoad } from "./cars";
import { BOAT_STEP, boatMesh, boats, feathers, life, LIFE_STEP, lifeMesh, seed, type Mesh } from "./life";
import { ALWAYS, lightAt, mapsOf, picturesOf, sunAt, type Light } from "./light";
import { PLACES, type Place } from "./places";
import { EXTRA_SKY } from "./size";
import { compile, F_BARCO, F_CEU, F_ENCOSTA, F_MUNDO, F_VENTO, F_VIDA, V_BARCO, V_VIDA, VQ, type Program } from "./shaders";

/**
 * Serra do Mar: a paisagem viva da entrada do NVU. Encosta com vegetação, mar, céu, barcos, bichos e o tráfego 3D, com a luz da hora do
 * aparelho.
 *
 * Para correr leve, a luz da hora é feita uma vez: as fotos da encosta e do céu viram uma imagem só de cada, já iluminada, e as fotos saem
 * da memória. Cada quadro só lê essas imagens e faz o que se move. `prepare` refaz isso quando a hora muda a luz.
 */
export type SeaFrame = {
  t: number; /** a imagem da paisagem em pontos da tela, como no Acesso */ plate: [number, number];
  /** o que está à vista do desenho, de 0 a 1: esquerda, alto, direita, baixo */ see: number[]; /** clarão da estrela: x, y, alcance, força */ star: number[]; /** de 0 (ciano) a 1 (âmbar): a cor dele */ amber?: number;
  /** tamanho do céu e do mar em relação à tela; a serra, a estrada e os veículos têm sempre todos os pontos */ back?: number;
};
export type Sea = { /** `false`: a placa recusou ou outra ordem passou na frente */ prepare: (road: "v" | "h", hour: number) => Promise<boolean>; draw: (frame: SeaFrame) => void; /** fora da tela: solta as imagens grandes */ rest: () => void };

type Ground = { road: "v" | "h"; place: Place; near: WebGLTexture; far: WebGLTexture; shore: WebGLTexture; wind: WebGLTexture; cars: CarsRoad; ray: number[]; focus: number; camera: number[] };
type Hour = { key: string; light: Light & { day: number }; land: WebGLTexture; sky: WebGLTexture };
const vec3 = (v: number[]) => v as [number, number, number], vec4 = (v: number[]) => v as [number, number, number, number];
/** Direção de cada ponto da imagem: o inverso da câmera, sem a parte do lugar dela. */
function rays(v: number[]) {
  const [a, b, c, d, e, f, g, h, i] = [v[0], v[4], v[8], v[1], v[5], v[9], v[3], v[7], v[11]], A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C);
  return [A * k, B * k, C * k, (c * h - b * i) * k, (a * i - c * g) * k, (b * g - a * h) * k, (b * f - c * e) * k, (c * d - a * f) * k, (a * e - b * d) * k];
}

/** `file`: cada imagem de /assets/entry/mar, quando quem chama a tiver. Devolve null quando o aparelho não dá conta dos sombreadores. */
export async function createSea(gl: WebGL2RenderingContext, models: Promise<ArrayBuffer>, file: (name: string) => Promise<Blob>): Promise<Sea | null> {
  const [programs, cars] = await Promise.all([compile(gl, [[VQ, F_MUNDO, ["aP"]], [V_BARCO, F_BARCO, ["aP", "aU", "aC"]], [V_VIDA, F_VIDA, ["aP", "aU", "aC", "aT"]], [VQ, F_ENCOSTA, ["aP"]], [VQ, F_VENTO, ["aP"]], [VQ, F_CEU, ["aP"]]]), createCars(gl, models)]);
  if (!programs || !cars) return null;
  const [world, boat, alive, bakeLand, bakeWind, bakeSky] = programs, fine = gl.getExtension("EXT_texture_filter_anisotropic");

  /* ---------- imagens ---------- */
  const shape = (mips: boolean, repeat = false) => {
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    if (repeat && fine) gl.texParameterf(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  };
  const keep = (image: TexImageSource, mips = true, repeat = false) => { const texture = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, texture); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); shape(mips, repeat); return texture; };
  const open = async (name: string) => createImageBitmap(await file(name), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const load = async (name: string, mips = true, repeat = false) => { const image = await open(name), texture = keep(image, mips, repeat); image.close(); return texture; };
  const blank = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, blank); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); shape(false);
  const quad = gl.createVertexArray(); gl.bindVertexArray(quad); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const use = ({ pr, u }: Program, textures: Record<string, WebGLTexture>) => { gl.useProgram(pr); Object.entries(textures).forEach(([name, texture], i) => { if (!u[name]) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texture); gl.uniform1i(u[name], i); }); return u; };
  /** Pinta numa imagem nova o que um sombreador calcula, uma vez. */
  const frame = gl.createFramebuffer();
  function bake(program: Program, [w, h]: number[], textures: Record<string, WebGLTexture>, mips: boolean, set: (u: Program["u"]) => void) {
    const texture = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, mips ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    for (const off of [gl.BLEND, gl.DEPTH_TEST, gl.SCISSOR_TEST, gl.CULL_FACE]) gl.disable(off);
    const u = use(program, textures); gl.viewport(0, 0, w, h); gl.uniform2f(u.uTela, w, h); set(u); gl.bindVertexArray(quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); shape(mips); gl.bindVertexArray(null); return texture;
  }

  /** Onde o céu e o mar são desenhados quando a placa não dá conta deles em todos os pontos: são macios, e a troca não se vê. */
  let behind: { texture: WebGLTexture; w: number; h: number } | null = null;
  const behindOf = (w: number, h: number) => {
    if (behind?.w === w && behind.h === h) return behind;
    if (behind) gl.deleteTexture(behind.texture);
    const texture = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); shape(false);
    return behind = { texture, w, h };
  };

  /* ---------- o que nasce com a hora e com o enquadramento ---------- */
  const common = Promise.all(ALWAYS.map(name => load(name, true, true))); common.catch(() => {});
  /** A lua e os barcos de cada luz: cada um entra quando a hora pede, e fica. */
  const sometimes = new Map<string, Promise<WebGLTexture>>(), once = (name: string) => { if (!name) return blank; let made = sometimes.get(name); if (!made) { made = load(name); sometimes.set(name, made); made.catch(() => sometimes.delete(name)); } return made; };
  const plumes = keep(feathers() as TexImageSource);
  let ground: Ground | null = null, hour: Hour | null = null, turn = 0, things: WebGLTexture[] = [];
  const drop = (...list: (WebGLTexture | null | undefined)[]) => list.forEach(texture => { if (texture && texture !== blank) gl.deleteTexture(texture); });
  async function groundOf(road: "v" | "h"): Promise<Ground> {
    const [[near, size], far, shore] = await Promise.all([open(mapsOf(road)[0]).then(i => { const made: [WebGLTexture, number[]] = [keep(i, false), [i.width, i.height]]; i.close(); return made; }), load(mapsOf(road)[1], false), load(mapsOf(road)[2])]), place = PLACES[road], v = place.vp, e = EXTRA_SKY[road];
    return { road, place, near, far, shore, wind: bake(bakeWind, size.map(n => n >> 1), { uM1: near, uM2: far }, false, () => {}), cars: cars!.roadAt(place, far), ray: rays(v), focus: Math.hypot(v[0], v[4], v[8]), camera: v.map((n, i) => i % 4 === 1 ? (n - e * v[i + 2]) / (1 + e) : n) };
  }
  function hourOf({ road, near }: Ground, light: Light & { day: number }, key: string, images: (ImageBitmap | null)[]): Hour {
    const land = images;
    const own = (image: ImageBitmap | null) => { if (!image) return blank; const texture = keep(image, false); return texture; }, size = (images: (ImageBitmap | null)[], or: number[]) => { const one = images.find(Boolean); return one ? [one.width, one.height] : or; };
    const landSize = size(land, [8, 8]), L = land.map(own); for (const image of land) image?.close();
    const lit = bake(bakeLand, landSize, { uP0: L[0], uP1: L[1], uP2: L[2], uP3: L[3], uM1: near }, true, u => { gl.uniform4f(u.uLuz, ...vec4(light.land)); gl.uniform3f(u.uBruma, ...vec3(light.haze)); });
    const above = bake(bakeSky, [256, 256], {}, true, u => { gl.uniform4f(u.uCeu, ...vec4(light.sky)); gl.uniform1f(u.uSolY, sunAt(road, light)[1]); });
    drop(...L); return { key, light, land: lit, sky: above };
  }

  const leave = (g: Ground) => { drop(g.near, g.far, g.shore, g.wind); gl.deleteVertexArray(g.cars.rail); };
  const buffers = (mesh: Mesh, fields: number[]) => { const array = gl.createVertexArray()!, buffer = gl.createBuffer()!; gl.bindVertexArray(array); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, mesh.data.byteLength, gl.DYNAMIC_DRAW); let at = 0; fields.forEach((size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, mesh.step * 4, at); at += size * 4; }); gl.bindVertexArray(null); return { mesh, array, buffer }; };
  const afloat = buffers(boatMesh(), [3, 2, 4]), living = buffers(lifeMesh(), [3, 2, 4, 1]);
  console.assert(afloat.mesh.step === BOAT_STEP && living.mesh.step === LIFE_STEP);
  const release = ({ mesh, array, buffer }: typeof afloat) => { if (!mesh.count) return; gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.data, 0, mesh.count * mesh.step); gl.bindVertexArray(array); gl.drawArrays(gl.TRIANGLES, 0, mesh.count); };

  return {
    async prepare(road, at) {
      const mine = ++turn, light = lightAt(at), key = [road, ...light.sky, ...light.land, ...light.haze].map(n => typeof n === "number" ? n.toFixed(2) : n).join();
      const { moon, boats: prints, lands } = picturesOf(road, light), same = ground?.road === road, lit = same && hour?.key === key;
      // Tudo é aberto ao mesmo tempo, sem uma imagem esperar pela outra.
      const [base, some, floor, images] = await Promise.all([common, Promise.all([moon, ...prints].map(once)), same ? null : groundOf(road), lit ? [] : Promise.all(lands.map(name => name ? open(name) : null))]);
      if (mine !== turn || gl.isContextLost()) { images.forEach(image => image?.close()); if (floor) leave(floor); return false; }
      things = [...base, ...some];
      if (floor) { if (ground) leave(ground); ground = floor; }
      if (lit) { hour!.light = light; return true; }
      const old = hour; hour = hourOf(ground!, light, key, images); drop(old?.land, old?.sky); return !gl.isContextLost();
    },
    rest() { turn++; if (behind) gl.deleteTexture(behind.texture); behind = null; if (ground) leave(ground); drop(hour?.land, hour?.sky); ground = hour = null; },
    draw(s) {
      if (!ground || !hour || gl.isContextLost()) return;
      const { light } = hour, { place, road, focus } = ground, { az, sea, vp } = place, W = gl.canvas.width, H = gl.canvas.height, [pw, ph] = s.plate, k = W / pw, extra = EXTRA_SKY[road], [x0, y0, x1, y1] = s.see;
      const [waves, noise, clouds, moon, ...prints] = things;
      gl.viewport(0, 0, W, H); gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.floor(x0 * W), Math.floor((1 - y1) * H), Math.ceil((x1 - x0) * W) + 1, Math.ceil((y1 - y0) * H) + 1);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
      const [sunSide, sunHigh] = sunAt(road, light), shared = (u: Program["u"]) => { gl.uniform2f(u.uTela, W, H); gl.uniform1f(u.uSobra, extra); gl.uniform2f(u.uPlaca, pw, ph); gl.uniform1f(u.uT, s.t); gl.uniform4f(u.uLuz, ...vec4(light.land)); gl.uniform3f(u.uBruma, ...vec3(light.haze)); gl.uniform1f(u.uMar, sea); gl.uniform1f(u.uTom, .12 + .22 * light.day); return u; };
      const u = shared(use(world, { uCeuT: hour.sky, uNuvem: clouds, uEncosta: hour.land, uVento: ground.wind, uM2: ground.far, uCosta: ground.shore, uOnda: waves, uRuido: noise, uLuaT: moon }));
      const [ma, me] = road === "v" ? [az - .09, .165] : [az + .005, .125], toMoon = [Math.sin(ma) * Math.cos(me), Math.cos(ma) * Math.cos(me), Math.sin(me)], on = (j: number) => vp[j] * toMoon[0] + vp[4 + j] * toMoon[1] + vp[8 + j] * toMoon[2];
      gl.uniform1f(u.uK, k); gl.uniformMatrix3fv(u.uRaio, false, ground.ray); gl.uniform3f(u.uCam, ...vec3(place.cam)); gl.uniform3f(u.uSol, az + sunSide, sunHigh, 0); gl.uniform3f(u.uSolC, ...vec3(light.sunColor)); gl.uniform3f(u.uLua, ma, me, .0235); gl.uniform3f(u.uLuaP, (on(0) / on(3) * .5 + .5) * pw, (.5 - on(1) / on(3) * .5) * ph, .0235 * focus * pw / 2);
      gl.uniform3f(u.uHoriz, ...vec3(light.low)); gl.uniform3f(u.uAlto, ...vec3(light.high)); gl.uniform3f(u.uAgua, ...vec3(light.deep)); gl.uniform3f(u.uRaso, ...vec3(light.shoal)); gl.uniform4f(u.uCeu, ...vec4(light.sky)); gl.uniform1f(u.uAz, az); gl.uniform3f(u.uNuL, ...vec3(light.cloud)); gl.uniform3f(u.uNuS, ...vec3(light.shade)); gl.uniform4f(u.uEst, ...vec4(s.star));
      // o tempo vira devagar: mais e menos nuvem, mais e menos brisa
      gl.uniform1f(u.uTempo, Math.sin((s.t - 40) * .017)); { const k = s.amber || 0; gl.uniform3f(u.uEstC, .10 + .90 * k, .95 - .42 * k, .90 - .78 * k); }
      gl.uniform1f(u.uForca, light.force); gl.uniform1f(u.uLuaI, light.moon); gl.uniform1f(u.uVapor, light.mist); gl.uniform1f(u.uDia, light.day); gl.uniform1f(u.uFoc, focus * W / 2);
      { const every = 17, at = s.t % every, n = Math.floor(s.t / every); gl.uniform4f(u.uMet, az + (seed(n) - .5) * .5 - at * .42, .50 - seed(n + 5) * .16 - at * .20, Math.PI + .44, light.sky[3] * Math.max(0, 1 - Math.abs(at - .35) / .35) * 1.3); }
      gl.bindVertexArray(quad); gl.uniform1i(u.uParte, 0);
      if (s.back && s.back < 1) {
        const w = Math.round(W * s.back), h = Math.round(H * s.back), into = behindOf(w, h);
        gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, null); gl.uniform1i(u.uFundo, 15);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, into.texture, 0);
        gl.viewport(0, 0, w, h); gl.scissor(Math.floor(x0 * w), Math.floor((1 - y1) * h), Math.ceil((x1 - x0) * w) + 2, Math.ceil((y1 - y0) * h) + 2);
        gl.uniform2f(u.uTela, w, h); gl.uniform1i(u.uParte, 1); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.scissor(Math.floor(x0 * W), Math.floor((1 - y1) * H), Math.ceil((x1 - x0) * W) + 1, Math.ceil((y1 - y0) * H) + 1);
        gl.bindTexture(gl.TEXTURE_2D, into.texture); gl.uniform2f(u.uTela, W, H); gl.uniform1i(u.uParte, 2);
      } else gl.uniform1i(u.uFundo, 15);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const list = boats(afloat.mesh, road, place, s.t); life(living.mesh, road, place, s.t, light, list);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniformMatrix4fv(shared(use(boat, { uB0: prints[0], uB1: prints[1], uB2: prints[2], uB3: prints[3], uM1: ground.near, uRuido: noise })).uVP, false, ground.camera); release(afloat);
      cars!.draw(ground.cars, { w: W, h: H, extra, vp: ground.camera, t: s.t, light, star: s.star[3] });
      gl.enable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const a = shared(use(alive, { uPena: plumes, uM1: ground.near, uRuido: noise })); gl.uniformMatrix4fv(a.uVP, false, ground.camera); gl.uniform3f(a.uCorLuz, ...vec3(light.lit)); release(living);
      gl.bindVertexArray(null); gl.disable(gl.SCISSOR_TEST);
    },
  };
}
