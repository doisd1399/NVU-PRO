import assert from "node:assert/strict";
import fs from "node:fs";

// localStorage mínimo: o módulo só usa getItem/setItem/removeItem.
const store = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
};

const {
  BACKGROUND_RESUME_WINDOW_MS,
  markSessionResumeHidden,
  readSessionResumeRoute,
  resolveBackgroundResumeTarget,
  writeSessionResumeRoute,
} = await import("../src/lib/sessionResumeRoute.ts");

const NOW = Date.now();
const driverHome = "/driver/profile";

// 1. Sem saída para segundo plano registrada: abre como antes (perfil único → destino padrão).
writeSessionResumeRoute("u1", "/driver/history", "?tab=done");
assert.equal(resolveBackgroundResumeTarget({ uid: "u1", destination: driverHome, now: NOW }), null);

// 2. Saiu do app nesta tela e o Android o encerrou: volta para a mesma tela (com a busca).
markSessionResumeHidden("u1", NOW - 60_000);
assert.deepEqual(resolveBackgroundResumeTarget({ uid: "u1", destination: driverHome, now: NOW }), { path: "/driver/history?tab=done" });

// 3. Passou da janela de 30 min: início normal.
markSessionResumeHidden("u1", NOW - BACKGROUND_RESUME_WINDOW_MS - 1);
assert.equal(resolveBackgroundResumeTarget({ uid: "u1", destination: driverHome, now: NOW }), null);

// 4. Outra conta no mesmo aparelho nunca herda a tela.
markSessionResumeHidden("u1", NOW - 1_000);
assert.equal(resolveBackgroundResumeTarget({ uid: "u2", destination: driverHome, now: NOW }), null);

// 5. Espaço diferente do perfil (motorista ↔ gestão) não é retomado.
assert.equal(resolveBackgroundResumeTarget({ uid: "u1", destination: "/admin/dashboard", now: NOW }), null);

// 6. Painel Sênior nunca é retomado (exige o próprio desbloqueio).
writeSessionResumeRoute("u3", "/admin/senior", "");
markSessionResumeHidden("u3", NOW - 1_000);
assert.equal(resolveBackgroundResumeTarget({ uid: "u3", destination: "/admin/dashboard", now: NOW }), null);

// 7. Voltar com o app vivo desfaz a marca (a rota é regravada sem ela).
writeSessionResumeRoute("u1", "/driver/history", "?tab=done");
assert.equal(readSessionResumeRoute("u1")?.hiddenAt, undefined);
assert.equal(resolveBackgroundResumeTarget({ uid: "u1", destination: driverHome, now: NOW }), null);

// 8. Marcar sem rota gravada não cria rota; rota igual ao destino não gera redirecionamento extra.
markSessionResumeHidden("nobody", NOW);
assert.equal(readSessionResumeRoute("nobody"), null);
writeSessionResumeRoute("u4", driverHome, "");
markSessionResumeHidden("u4", NOW - 1_000);
assert.equal(resolveBackgroundResumeTarget({ uid: "u4", destination: driverHome, now: NOW }), null);

// 8b. Aba do painel (estado da navegação): volta para a aba mesmo no endereço padrão do perfil.
writeSessionResumeRoute("u6", driverHome, "", "results");
markSessionResumeHidden("u6", NOW - 1_000);
assert.deepEqual(resolveBackgroundResumeTarget({ uid: "u6", destination: driverHome, now: NOW }), { path: driverHome, profileTab: "results" });
writeSessionResumeRoute("u7", driverHome, "", "dashboard");
markSessionResumeHidden("u7", NOW - 1_000);
assert.equal(resolveBackgroundResumeTarget({ uid: "u7", destination: driverHome, now: NOW }), null);
writeSessionResumeRoute("u8", driverHome, "", "<script>");
markSessionResumeHidden("u8", NOW - 1_000);
assert.equal(readSessionResumeRoute("u8")?.profileTab, undefined);

// 9. Registro adulterado (rota externa) é descartado.
store.set("nvu.auth.resume-route.v1.u5", JSON.stringify({ pathname: "//evil.example", search: "", savedAt: NOW, hiddenAt: NOW }));
assert.equal(resolveBackgroundResumeTarget({ uid: "u5", destination: driverHome, now: NOW }), null);

// Contrato no App: só na raiz, só no app nativo, só para o perfil em uso (único ou o ativo válido).
const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(app, /resumeProfileDestination &&\s+location\.pathname === "\/" &&\s+Capacitor\.isNativePlatform\(\)/);
assert.match(app, /profile\.valid &&\s+profile\.role === activeRole &&\s+profile\.companyId === activeCompanyId/);
assert.match(app, /const targetPath = backgroundResumeTarget\s+\? backgroundResumeTarget\.path\s+: singleProfileDestination\s+\? singleProfileDestination\s+: "\/select-profile";/);
assert.match(app, /markSessionResumeHidden\(uid\)/);
assert.doesNotMatch(app, /readSessionResumeRoute\(/);

console.log("background-route-resume: PASS 10 cenários + contrato do App");
