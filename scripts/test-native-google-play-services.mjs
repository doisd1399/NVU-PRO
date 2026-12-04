// P4 (Etapa 4): sem Google Play Services o login nativo legado nunca respondia e o botao girava para sempre.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  isGooglePlayServicesAvailable,
  playServicesUnavailableError,
  NATIVE_GOOGLE_PLAY_SERVICES_UNAVAILABLE,
} from "../src/services/nativeGooglePlayServices.ts";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const results = [];
const test = async (name, fn) => {
  try { await fn(); results.push(true); console.log(`PASS ${name}`); }
  catch (error) { results.push(false); console.log(`FAIL ${name}\n  ${error?.stack || error}`); }
};
const yes = () => true;

await test("aparelho confirma que NAO ha Play Services => indisponivel", async () => {
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: yes, check: async () => ({ available: false, installed: false }) }), false);
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: yes, check: async () => ({ available: false, installed: true, enabled: false }) }), false);
});
await test("Play Services presente => disponivel", async () => {
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: yes, check: async () => ({ available: true }) }), true);
});
await test("nunca bloqueia por falta de informacao: APK sem o plugin, erro ao consultar ou resposta vazia => disponivel", async () => {
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: () => false, check: async () => ({ available: false }) }), true, "APK antigo sem o plugin nativo");
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: yes, check: async () => { throw new Error("falhou"); } }), true);
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: yes, check: async () => ({}) }), true);
  assert.equal(await isGooglePlayServicesAvailable({ isPluginAvailable: yes, check: async () => undefined }), true);
});
await test("o erro tem codigo proprio e cai na mensagem de Play Services do Login (sem virar cancelamento nem 'plugin ausente')", async () => {
  const error = playServicesUnavailableError();
  assert.equal(error.code, NATIVE_GOOGLE_PLAY_SERVICES_UNAVAILABLE);
  const text = `${error.message} ${error.code}`.toLowerCase();
  assert.ok(text.includes("play services"));
  assert.ok(!/cancel|fechar|12501|not implemented|unimplemented|plugin unavailable|plugin is not/.test(text));
});
await test("integracao: a checagem vem antes da chamada LEGADA e nao afeta o Credential Manager", async () => {
  const svc = read("src/services/googleAuthService.ts");
  const manager = svc.indexOf("useCredentialManager: true");
  const legacy = svc.indexOf("useCredentialManager: false");
  const check = svc.indexOf("await isGooglePlayServicesAvailable()");
  assert.ok(manager > 0 && check > manager && legacy > check, "ordem: Credential Manager -> checagem -> login legado");
  assert.ok(svc.slice(check, legacy).includes("playServicesUnavailableError()"));
  assert.ok(!svc.slice(Math.max(0, manager - 250), manager).includes("isGooglePlayServicesAvailable"), "Credential Manager nao e bloqueado");
});
await test("Login.tsx mostra a mensagem orientada ao usuario para esse erro", async () => {
  const login = read("src/pages/Login.tsx");
  assert.ok(login.includes('normalizedErrStr.includes("play services")'));
  assert.ok(login.includes("Atualize os Serviços do Google Play"));
});
await test("Android: plugin nativo existe, consulta o pacote do Play Services e esta registrado", async () => {
  const java = read("android/app/src/main/java/com/nvu/operacional/GooglePlayServicesStatusPlugin.java");
  const main = read("android/app/src/main/java/com/nvu/operacional/MainActivity.java");
  assert.ok(java.includes('@CapacitorPlugin(name = "GooglePlayServicesStatus")'));
  assert.ok(java.includes('"com.google.android.gms"') && java.includes("NameNotFoundException") && java.includes("app.enabled"));
  assert.ok(main.includes("registerPlugin(GooglePlayServicesStatusPlugin.class)"));
  assert.ok(read("src/services/nativeGooglePlayServices.ts").includes('"GooglePlayServicesStatus"'), "mesmo nome no JS e no Java");
});

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} aprovados`);
process.exit(failed ? 1 : 0);
