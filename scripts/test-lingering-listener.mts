// 1.0.716: escuta compartilhada que continua aberta um tempo depois do último leitor (páginas retidas da dock).
import assert from "node:assert/strict";
import { shareLingeringListener, lingeringListenerCountForTests } from "../src/lib/lingeringListener.ts";

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
let opened = 0, closed = 0;
let emit: (value: number) => void = () => {};
let fail: (error: unknown) => void = () => {};
const open = (next: (value: number) => void, error: (error: unknown) => void) => { opened++; emit = next; fail = error; return () => { closed++; }; };

// 1) Dois leitores, uma escuta; ambos recebem.
const a: number[] = [], b: number[] = [];
const stopA = shareLingeringListener("k", open, { next: v => a.push(v) }, 40);
const stopB = shareLingeringListener("k", open, { next: v => b.push(v) }, 40);
assert.equal(opened, 1);
emit(1);
assert.deepEqual(a, [1]); assert.deepEqual(b, [1]);

// 2) Sair e voltar dentro do prazo: não reabre e recebe a última resposta (de forma assíncrona).
stopA(); stopB();
assert.equal(closed, 0);
const c: number[] = [];
const stopC = shareLingeringListener("k", open, { next: v => c.push(v) }, 40);
assert.equal(opened, 1, "voltar à página não reabre a escuta");
assert.deepEqual(c, [], "a resposta guardada não chega dentro da própria chamada");
await flush();
assert.deepEqual(c, [1]);
stopC(); stopC(); // idempotente

// 3) Depois do prazo sem leitores: fecha.
await new Promise(resolve => setTimeout(resolve, 80));
assert.equal(closed, 1);
assert.equal(lingeringListenerCountForTests(), 0);

// 4) Novo leitor depois de fechada: abre de novo, sem resposta antiga.
const d: number[] = [];
const stopD = shareLingeringListener("k", open, { next: v => d.push(v) }, 40);
assert.equal(opened, 2);
await flush();
assert.deepEqual(d, []);

// 5) Erro: avisa o leitor e o próximo abre outra escuta (o Firestore encerra a escuta com erro).
const errors: unknown[] = [];
const stopE = shareLingeringListener("k", open, { next: () => {}, error: e => errors.push(e) }, 40);
fail(new Error("permission-denied"));
assert.equal(errors.length, 1);
const stopF = shareLingeringListener("k", open, { next: () => {} }, 40);
assert.equal(opened, 3, "depois de um erro a próxima assinatura abre outra escuta");
stopD(); stopE(); stopF();
await new Promise(resolve => setTimeout(resolve, 80));
assert.equal(lingeringListenerCountForTests(), 0);
console.log("PASS escuta compartilhada: uma por chave, volta sem reabrir, fecha após o prazo, reabre após erro");
