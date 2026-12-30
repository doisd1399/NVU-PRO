import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { photoRevisionBase, readPhotoFrames, withPhotoFrames } from "../src/lib/vehiclePhotoFrame";
import { vehiclePhotoKey } from "../src/lib/vehiclePhotoIdentity";
import { autoBox, boxFrame, frameBox, holdBox, minZoom, shownPart, zoomBox, type Box } from "../src/components/driver/guide/framing";
import { getVehiclePhotoRecord, putVehiclePhotoRecord, readVehiclePhotoPoster, type VehiclePhotoRecord } from "../src/services/vehiclePhotoStore";
import { createVehiclePhotoSync, reframeRecord, remotePhotoIsNewer } from "../src/services/vehiclePhotoSync";

const values = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, String(v)); }, removeItem: (k: string) => { values.delete(k); } } });
const close = (a: number[], b: number[], tag: string) => a.forEach((v, i) => assert(Math.abs(v - b[i]) < 1e-6, `${tag}: ${a} x ${b}`));

// A posição vai junto com a revisão e volta igual; revisões antigas ou estragadas valem como "sem ajuste".
const frames = { v: { x: .4213, y: .5, z: 1.35 }, d: { x: -.2, y: 1.1, z: .6 } }, revision = withPhotoFrames("abc-1", frames);
assert.equal(revision, "abc-1~v0.4213,0.5,1.35~d-0.2,1.1,0.6"); assert.deepEqual(readPhotoFrames(revision), frames); assert.equal(photoRevisionBase(revision), "abc-1");
assert.equal(withPhotoFrames(revision, { h: { x: .5, y: .5, z: 1 } }), "abc-1~h0.5,0.5,1", "o ajuste novo substitui o anterior"); assert.equal(withPhotoFrames(revision, {}), "abc-1");
for (const bad of [undefined, null, "", "abc-1", "a~", "a~v", "a~v1,2", "a~v1,2,3,4", "a~vx,1,1", "a~v1,1,0", "a~v1,1,-2", "a~v1,,1", "a~v99,1,1", "a~z1,1,1"]) assert.deepEqual(readPhotoFrames(bad), {}, String(bad));
assert.equal(withPhotoFrames("a", { v: { x: NaN, y: 0, z: 1 } }), "a");

// Contas: a foto cobre a janela, o ponto do gesto fica parado e a posição guardada devolve a mesma foto em qualquer tamanho de tela.
const views: Box[] = [[0, 56, 412, 420], [10, 60, 540, 250], [300, 90, 1200, 620]];
for (const view of views) for (const aspect of [.56, 1, 1.5, 1.78, 3.2]) for (const loose of [true, false]) {
  const tag = `${view} ${aspect} ${loose}`, auto = autoBox(view, aspect);
  assert(auto[0] <= view[0] + 1e-6 && auto[1] <= view[1] + 1e-6 && auto[0] + auto[2] >= view[0] + view[2] - 1e-6 && auto[1] + auto[3] >= view[1] + view[3] - 1e-6, `automático cobre ${tag}`);
  close(shownPart(view, auto), view, tag);
  const at: [number, number] = [view[0] + view[2] * .5, view[1] + view[3] * .5], near = zoomBox(view, aspect, auto, 2, at, loose);
  close([(at[0] - near[0]) / near[2], (at[1] - near[1]) / near[3]], [(at[0] - auto[0]) / auto[2], (at[1] - auto[1]) / auto[3]], `ponto parado ${tag}`);
  const moved = holdBox(view, [near[0] + view[2] * .1, near[1] - view[3] * .1, near[2], near[3]]), kept = boxFrame(view, aspect, moved);
  close(frameBox(view, aspect, kept, loose), moved, `ida e volta ${tag}`);
  const bigger = view.map(v => v * 1.7) as Box, elsewhere = boxFrame(bigger, aspect, frameBox(bigger, aspect, kept, loose)); close([elsewhere.x, elsewhere.y, elsewhere.z], [kept.x, kept.y, kept.z], `outra tela ${tag}`);
  const low = minZoom(view, aspect, loose), far = zoomBox(view, aspect, near, .01, at, loose); assert(low <= 1 && (loose || low === 1), tag);
  assert(far[0] <= view[0] + 1e-6 && far[0] + far[2] >= view[0] + view[2] - 1e-6, `afastada cobre a largura ${tag}`);
  const part = shownPart(view, far); assert(part[1] >= view[1] - 1e-6 && part[1] + part[3] <= view[1] + view[3] + 1e-6, `dentro da janela ${tag}`); assert(loose || Math.abs(part[3] - view[3]) < 1e-6, tag);
}

// Só a posição mudou: a imagem não é enviada de novo, e sem internet o ajuste espera guardado.
const identity = { userId: "driver-frame", simulatorId: "gto", vehicleId: "scania", vehicleName: "Scania" };
const synced: VehiclePhotoRecord = { ...identity, key: vehiclePhotoKey(identity), companyId: "c", revision: "r1", imageDataUrl: "data:image/webp;base64,cGhvdG8=", posterDataUrl: "data:image/jpeg;base64,cG9zdGVy", contentType: "image/webp", status: "synced", remoteUrl: "https://test.invalid/r1.webp", remoteVersion: "9", remoteUpdatedAt: 5, updatedAt: 5 };
await putVehiclePhotoRecord(synced);
const next = reframeRecord(synced, frames, 100); assert.equal(await putVehiclePhotoRecord(next, "r1"), true);
assert.deepEqual([next.status, next.remoteUrl, next.imageDataUrl, next.remoteVersion, next.updatedAt], ["pending", synced.remoteUrl, synced.imageDataUrl, undefined, 100]);
assert.deepEqual(readVehiclePhotoPoster(identity)?.frames, frames, "a página abre com a posição já no primeiro quadro");
let uploads = 0, online = false; const written: string[] = [];
const engine = createVehiclePhotoSync({ currentUserId: () => identity.userId, upload: async () => { uploads++; return "x"; }, writeMetadata: async (record, url) => { if (!online) throw new Error("unavailable"); written.push(`${url} ${record.revision}`); } });
await assert.rejects(engine.sync(identity)); assert.equal((await getVehiclePhotoRecord(identity))?.revision, next.revision, "sem internet o ajuste continua guardado");
online = true; await engine.sync(identity); assert.equal(uploads, 0); assert.deepEqual(written, [`${synced.remoteUrl} ${next.revision}`]); assert.equal((await getVehiclePhotoRecord(identity))?.status, "synced");

// Ajuste feito sem internet não traz de volta uma foto que já foi trocada em outro aparelho.
const other = { url: "https://test.invalid/outra.webp", updatedAt: 60 };
assert.equal(remotePhotoIsNewer(next, other), true); assert.equal(remotePhotoIsNewer(next, { ...other, url: synced.remoteUrl! }), false);
const waiting = reframeRecord({ ...synced, status: "pending", remoteUrl: undefined }, frames, 100); assert.equal(waiting.reframed, false); assert.equal(remotePhotoIsNewer(waiting, other), false, "foto nova ainda não enviada continua valendo");
console.log("VEHICLE_PHOTO_FRAME_PASS (posição gravada com a foto, contas do enquadramento, ajuste sem reenvio e entre aparelhos)");
