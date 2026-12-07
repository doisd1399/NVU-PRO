/** Fixtures compartilhadas dos testes de Competições com banco simulado (extraídas de test-competitions.mts). */
import assert from "node:assert/strict";
import { FakeDb } from "./fakeFirestore.mts";
import { createChallenge } from "../../functions/src/competitionsCore.ts";
import type { Env, Ports } from "../../functions/src/competitionShared.ts";

export const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 10, 30, 15, 0, 0);   // segunda-feira 12h em Brasília
export const ports: Ports = {
  tripIsValid: t => t.status === "completed" && t.serverValidatedAt != null && t.cancelado !== true,
  tripEventMs: t => typeof t.completedAt === "number" ? t.completedAt : null,
  tripAwaiting: t => t.status === "server_received",
  simulatorOfCompany: async c => String(c.simulatorId || ""),
  simulatorOfTrip: async (t, c) => String(t.simulatorId || c?.simulatorId || ""),
};
export const envAt = (now: number): Env => ({ now, stamp: now, ports });
export const ctx = (uid: string, senior = false) => ({ auth: { uid, token: senior ? { senior: true } : {} } }) as never;
export const raises = async (promise: Promise<unknown>, pattern: RegExp) => assert.rejects(promise, (error: Error) => { assert.match(String(error.message), pattern, `veio: ${error.message}`); return true; });

export function world() {
  const db = new FakeDb();
  const company = (id: string, owner: string, sim = "sim1", extra: Record<string, unknown> = {}) => { db.seed(`frotas/${id}`, { ownerId: owner, userId: owner, companyName: `Empresa ${id}`, simulatorId: sim, status: "active", ...extra }); db.seed(`public_companies/${id}`, { companyName: `Empresa ${id}`, profileDescription: `Descrição ${id}`, logoUrl: `https://x/${id}.png`, status: "active" }); };
  company("A", "mA"); company("B", "mB"); company("C", "mC"); company("D", "mD", "sim2");
  const user = (uid: string, name: string, companyId: string) => {
    db.seed(`users/${uid}`, { name, status: "active", role: "driver", companyId }); db.seed(`companyMembers/${uid}_${companyId}`, { userId: uid, companyId, roles: ["driver"], role: "driver", status: "active" });
    db.seed(`public_users/${uid}`, { name, profilePhotoURL: `https://x/${uid}.jpg`, companyId, status: "active" });
  };
  user("u1", "Ana Souza", "A"); user("u3", "Caio Lima", "A"); user("u2", "Bia Reis", "B"); user("u4", "Davi Melo", "B"); user("u5", "Eva Dias", "C"); user("u6", "Fabio Nery", "D");
  for (const [uid, companyId] of [["mA", "A"], ["mB", "B"], ["mC", "C"], ["mD", "D"]]) db.seed(`users/${uid}`, { name: `Gestor ${companyId}`, status: "active", role: "admin", companyId });
  db.seed("users/org", { name: "Organização", status: "active", role: "senior" }); db.seed("users/orgB", { name: "Organização B", status: "active", role: "senior", companyId: "B" });
  db.seed("companyMembers/orgB_B", { userId: "orgB", companyId: "B", roles: ["admin"], role: "admin", status: "active" });
  const vehicle = (id: string, companyId: string, extra: Record<string, unknown> = {}) => db.seed(`veiculos/${id}`, { companyId, name: `Caminhão ${id}`, plate: `PL-${id}`, paintCode: "P1", status: "available", ...extra });
  vehicle("vA1", "A"); vehicle("vA2", "A"); vehicle("vA3", "A"); vehicle("vA4", "A"); vehicle("vA5", "A", { status: "maintenance" }); vehicle("vB1", "B"); vehicle("vC1", "C"); vehicle("vD1", "D");
  const pass = (id: string, owner: string, extra: Record<string, unknown> = {}) => db.seed(`competition_passes/${id}`, { ownerId: owner, state: "available", competitionId: null, source: "purchase", ...extra });
  pass("p1", "u1"); pass("p2", "u1"); pass("p3", "u2"); pass("pmA", "mA"); pass("pu5", "u5");
  // Quem ACEITA ou ENTRA numa sala sem valor também usa um passe (1.0.678): os adversários dos testes têm um passe de reserva.
  pass("p3b", "u2"); pass("pi3", "u3"); pass("pi4", "u4"); pass("p5b", "u5");
  return { db, pass };
}
export const terms = (extra: Record<string, unknown> = {}) => ({ tripGoal: 10, startsAtMs: NOW + 2 * HOUR, endsAtMs: NOW + 26 * HOUR, transport: { cargoType: "", notes: "", trailerRule: "any" }, vehicles: { mode: "any", models: [] }, ...extra });
export const duel = (w: ReturnType<typeof world>, over: Record<string, unknown> = {}, now = NOW) => createChallenge(w.db as never, ctx("u1"), { requestId: "r1", modality: "duel", opponentIds: ["u2"], terms: terms(), ...over }, envAt(now));
export const comp = (w: ReturnType<typeof world>, id: string) => w.db.read(`competitions/${id}`) as Record<string, any>;
export const passState = (w: ReturnType<typeof world>, id: string) => (w.db.read(`competition_passes/${id}`) as Record<string, any>).state;
/** Viagem registrada pelo Modo PRO (automação do Android) já validada pelo servidor — a ÚNICA que conta em desafios e eventos. */
export const trip = (id: string, over: Record<string, unknown> = {}) => ({ driverId: "u1", companyId: "A", status: "completed", serverValidatedAt: 1, completedAt: NOW + 3 * HOUR, simulatorId: "sim1", vehicleId: "vA1", source: "gto_auto", simpleAutomation: true, receiptEventKey: `ev_${id}`, origem: "Hamburgo", destino: "Berlim", distanciaPercorrida: 289.4, veiculoNome: "Volvo FH", veiculoPlaca: "NV-1234", ...over });
/** Grava a viagem e, quando ela tem receiptEventKey, o recibo `pro_receipt_events` que o servidor cria na MESMA transação do registro. */
export const putTrip = (w: ReturnType<typeof world>, id: string, over: Record<string, unknown> = {}) => {
  const data = trip(id, over); w.db.seed(`historico_viagens/${id}`, data);
  if (typeof data.receiptEventKey === "string" && data.receiptEventKey) w.db.seed(`pro_receipt_events/${data.receiptEventKey}`, { tripId: id, driverId: String(data.driverId), companyId: String(data.companyId || "") });
  return data;
};

export { NOW };
