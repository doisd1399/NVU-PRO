# Passagem de bastão — NVU PRO (1.0.695)

Este arquivo reúne o que é preciso para continuar o trabalho a partir do GitHub.
Nenhuma senha, chave ou segredo faz parte dele, e nenhum deve ser colocado aqui.

## 1. Projeto

- NVU PRO: aplicativo Android (Capacitor) e aplicativo Windows (Electron). O servidor é o Firebase, projeto `vtc-frota-log`.
- Repositório: `doisd1399/NVU-PRO`.
- Estado na passagem: Android **1.0.695** (versionCode 695), Web **2.3.345**, Windows **0.2.49**, canal `production-695`.
- Último commit entregue: `0883721`. O run **#70** do workflow "NVU unified" passou em tudo: QA 112/112, APK assinado e Windows portátil.

## 2. Branches

| Branch | Uso |
|---|---|
| `claude/nvu-pro-dist-build-mqttrj` | Desenvolvimento. Pode receber commits livremente. |
| `integration/nvu-complete-20261212` | Integração. Um push aqui dispara QA, APK assinado e Windows. É o único branch que o ambiente `windows-release` aceita. |

Regra: **cada push no branch de integração precisa de autorização explícita do dono do projeto.**

## 3. Gerar uma versão nova

1. Alterar o código e rodar os testes locais: `npm run lint`, `npx tsc --noEmit -p .`, `npm run build` e os `scripts/test-*.mjs` ligados à alteração.
2. Subir a versão. O commit `0883721` mostra os 12 arquivos a editar:
   `.github/workflows/unified-qa.yml`, `NVU_RELEASE_METADATA.json`, `android/app/build.gradle`, `capacitor.config.ts`,
   `desktop/windows/package.json`, `desktop/windows/package-lock.json`, `package.json`, `package-lock.json`,
   `scripts/android-release.sh`, `scripts/test-arena-beta-access.mjs`, `scripts/verify-source-686.mjs`.
   Depois rodar `node scripts/verify-source-686.mjs` (deve imprimir `SOURCE_<versão>_PASS`) e `node scripts/test-arena-beta-access.mjs`.
3. Dar push no branch de desenvolvimento e, com autorização, no de integração.
4. Acompanhar em Actions → "NVU unified". Jobs: `qa-and-release`, `windows-preflight`, `windows-portable` e `delivery`.
5. O job `windows-portable` fica em espera até o **dono do projeto** aprovar em *Review deployments → Approve and deploy*. Ninguém pode aprovar por ele.
6. Resultado:
   - Artifact `nvu-pro-<versão>-B<run>-A1-signed-release`, com o APK, `SHA256.txt`, `APKSIGNER_REPORT.txt` e os resultados do QA (`qa/results/latest.json`).
   - Rascunho de release com o APK e o ZIP do Windows (`...-Windows-x64-Portable.zip`) e o `.sha256` dele.
7. O dono publica o rascunho manualmente. Depois de publicado, apagar os rascunhos antigos.

Conferência de um APK: o SHA-256 do arquivo precisa bater com o `SHA256.txt`, a assinatura v2/v3 precisa estar verificada e o certificado precisa ser
`806a03ea92b69e7f9a70526e9c4d6a4ae52ec4f9cf7cac05ddb1aa28084246ea` (o mesmo de todas as versões; mudar isso impede a atualização do app instalado).
O QA só vale se `latest.json` indicar `status: PASS`, `releaseApproved: true` e nenhum bloqueio.

Se o QA falhar no passo `android-device` com um aviso "isn't responding" do emulador, olhe a captura em `qa/results/android/`. Foi o que aconteceu no run #68
(lançador Quickstep); `scripts/qa/android-device.mjs` já trata os avisos de System UI, Pixel Launcher e Quickstep.

## 4. Regras do projeto

- Não alterar backend, banco de dados nem regras de produção sem autorização explícita.
- Não fazer deploy de Cloud Functions nem de regras. Alterar `functions/.deploy-target` em branch `claude/**` dispara deploy automático.
- Não remover funcionalidades existentes, não trocar componentes por versões simplificadas e não causar regressão na Arena, em Parcerias nem na Carteira.
- Preservar a identidade visual aprovada na revisão R2.
- Não contornar a proteção do ambiente `windows-release` e não expor credenciais.
- Não declarar uma versão pronta com qualquer etapa obrigatória pendente.
- Os testes locais usam emuladores do Firebase e Chromium. Eles **não substituem** um aparelho real, e os relatórios devem dizer isso.
- Não commitar `node_modules`, `functions/node_modules`, `qa/results`, `verification/*`, `.audit-runtime/*` nem `reports/`.
- Não abrir pull request sem pedido do dono.

## 5. Ambiente local de teste

Na raiz do repositório:

```
npx firebase emulators:start --config firebase.e2e.json --only auth,firestore,storage,functions --project demo-nvu-v36-4-staging
```

Os testes de interface (`test:rota-675-ui`, `test:horizontal-r2`, `scripts/test-competitions-ui.mjs`,
`scripts/test-ranking-no-layout-shift-ui.mjs`, `scripts/test-arena-cinematic-ui.mjs`) precisam dos emuladores ligados e das variáveis
`FIRESTORE_EMULATOR_HOST=127.0.0.1:8085`, `FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099`, `FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199`
e `GCLOUD_PROJECT=demo-nvu-v36-4-staging`. `scripts/test-adaptive-motion.mjs` e os `verify-source` não precisam de emulador.
Em redes com proxy, rode sem `HTTP_PROXY`/`HTTPS_PROXY` e com `NO_PROXY=127.0.0.1,localhost`.

## 6. Mudanças recentes que importam

- **1.0.693:** contagem animada dos números e barras na Central. `src/components/common/AnimatedMetric.tsx` e `src/styles/AdaptiveWorkspace.css`.
  Em tela vertical o texto usa gradiente (`background-clip: text`); por isso o valor final fica na mesma célula da contagem, com `font-size: 0` durante a animação.
  Não usar `visibility: hidden` nem `display: none` ali: o texto some do `innerText` e quebra o teste `competitions-ui`.
- **1.0.694:** a foto do cabeçalho troca de perfil (Central de gestão ↔ Painel do motorista), como o menu. Está em `src/layouts/AdminLayout.tsx` e `DriverLayout.tsx`.
  Motorista sem gestão abre o próprio perfil; administrador sem perfil de motorista abre o editor de perfil.
- **1.0.695:** a contagem espera a página ficar quieta e dura 1500 ms. Está em `src/components/common/metricMotion.ts`
  (`NVU_METRIC_MOTION_MS`, `NVU_METRIC_MAX_FRAME_STEP_MS`, `whenMotionVisible`). O teste `scripts/test-adaptive-motion.mjs` cobre quadro lento, tarefa longa e o limite de 1800 ms.
  Foi medido só em emulação; falta confirmar no aparelho do dono.
- **1.0.699 (branch `claude/nvu-swipe-fluid`, ainda não integrada):** a Central de gestão **não conta mais** ganhos,
  viagens e "% atingido": mostra o valor final direto (`MetricValue` em `ManagementDashboard.tsx`). Enquanto o histórico
  ou as parcerias não responderam, aparece um marcador neutro no lugar do número, nunca `R$ 0,00`/`0`
  (`metricsPending` em `OperationsTab.tsx`). A barra da meta anima em 200 ms. `AnimatedMetric`/`metricMotion.ts`
  continuam valendo para as outras telas. Detalhes e medições: `docs/CENTRAL-NUMEROS-SEM-CONTAGEM.md`.
- **1.0.699, swipe:** cada página retida usa a moldura da própria rota (`data-nvu-frame`; as classes da moldura são
  reescritas no build por `src/lib/workspaceFrameScope.ts`, ligado em `vite.config.ts`). Teste:
  `npm run test:workspace-frame-scope`. Detalhes: `docs/SWIPE-FLUIDO-E-NUMEROS.md` §9.

## 7. Pendências

- O dono publica o rascunho da 1.0.695 e apaga os rascunhos antigos (B69, B68, B66, B65 e B54).
- Confirmar no aparelho real se a contagem da Central roda sem paradas logo depois do login.
