// 1.0.712 §5: Central de gestão — resposta ao toque na hora e consultas que não seguram a navegação.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSharedListener } from "../src/lib/sharedListener";

let passed = 0;
const test = async (name: string, run: () => void | Promise<void>) => { await run(); passed++; console.log("PASS", name); };
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const read = (path: string) => readFileSync(path, "utf8");

await test("escuta compartilhada: uma consulta por empresa, mantida um tempo depois do último uso e encerrada depois", async () => {
  const started: string[] = []; let stopped = 0;
  const listener = createSharedListener<string[]>([], (key, emit) => { started.push(key); emit({ value: [key], ready: true }); return () => { stopped++; }; }, 40);
  listener.warm("dc"); listener.warm("dc"); listener.warm(null);
  assert.deepEqual(started, ["dc"], "o toque repetido e a página reaproveitam a mesma escuta");
  await wait(15); listener.warm("dc");
  await wait(30); assert.equal(stopped, 0, "um novo uso dentro do prazo mantém a escuta");
  await wait(40); assert.equal(stopped, 1, "sem uso, a escuta é encerrada");
  listener.warm("dc"); assert.deepEqual(started, ["dc", "dc"], "depois de encerrada, uma nova escuta começa");
  listener.warm("zz"); assert.deepEqual(started, ["dc", "dc", "zz"], "cada empresa tem a sua escuta");
  await wait(60); assert.equal(stopped, 3);
});

await test("Carteira e Parcerias usam a escuta compartilhada; o toque em Carteira já começa a buscar os dados", () => {
  const rewards = read("src/hooks/useRewards.ts"), partnerships = read("src/hooks/usePartnerships.ts"), ops = read("src/pages/admin/fleet/OperationsTab.tsx");
  assert.match(rewards, /const companyRewards = createSharedListener/); assert.match(rewards, /const companyPayments = createSharedListener/);
  assert.equal((rewards.match(/rewardService\.subscribeCompany\(/g) || []).length, 1, "uma única escuta de campanhas por empresa");
  assert.match(partnerships, /const companyPartnerships = createSharedListener/); assert.match(partnerships, /hiddenFor\.includes/);
  assert.equal((partnerships.match(/partnershipService\.subscribeCompany\(/g) || []).length, 1);
  assert.match(ops, /if \(action === "rewards"\) warmCompanyRewards\(activeCompanyId\)/); assert.match(ops, /onIntent=\{onIntent\}/);
  assert.match(ops, /prepareManagementAction\(action\)/, "o código do destino continua sendo pré-carregado no toque");
  assert.match(read("src/lib/navigationTransition.ts"), /startTransition\(update\)/, "a navegação não espera consulta nem código");
});

await test("toque: pressionado no pointerdown e \"abrindo\" até a página nova, em pé e deitado, sem sobrar na volta", () => {
  const hook = read("src/hooks/usePressFeedback.ts"), dash = read("src/components/admin/management/ManagementDashboard.tsx"), portrait = read("src/components/admin/management/CentralPortrait.tsx");
  assert.match(hook, /node\.dataset\.pressed = "true"/); assert.match(hook, /node\.dataset\.pending = "true"/);
  assert.match(hook, /addEventListener\("pointerdown", down, \{ passive: true \}\)/, "não atrasa a rolagem");
  assert.match(hook, /addEventListener\("pointercancel", release/, "rolar a página cancela o pressionado");
  assert.match(hook, /window\.setTimeout\(\(\) => \{ delete node\.dataset\.pending; \}, 2500\)/, "nunca fica preso");
  assert.match(hook, /return \(\) => \{[\s\S]*querySelectorAll<HTMLElement>\("\[data-pending\]"\)/, "sair de cena limpa o \"abrindo\"");
  assert.match(dash, /usePressFeedback\(rootRef, active\)/);
  assert.equal((dash.match(/ref=\{rootRef\}/g) || []).length, 2, "em pé e deitado");
  assert.equal((dash.match(/data-action=\{(id|actionId)\}/g) || []).length, 3, "botões de navegação deitados também marcam o destino");
  assert.equal((portrait.match(/data-action=\{actionId\}/g) || []).length, 2, "cards largos e quadrados");
  const css = read("src/components/admin/management/CentralPortrait.css"), cssH = read("src/components/admin/management/ManagementDashboard.css");
  assert.match(css, /\.nvu-cg-card\[data-pressed="true"\] \{ transform: scale\(\.97\)/, "mesmo desenho do :active aprovado");
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(cssH, /data-horizontal="true"\] button:is\(\[data-pressed="true"\], \[data-pending="true"\]\)/);
});

console.log(`central-touch-712: ${passed} PASS`);
