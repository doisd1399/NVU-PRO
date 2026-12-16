# Auditoria de desempenho da navegação — NVU PRO 1.0.699

Branch: `claude/nvu-perf-audit-698`, criada a partir de `aa409b7` (NVU PRO 1.0.698, build #76, a última versão da branch de integração).
A branch oficial `integration/nvu-complete-20261212` não foi alterada.

Versão desta candidata: Android 1.0.699 (699), web 2.3.349, Windows 0.2.53.

## 1. Como foi medido

- Build de produção (`vite build`) servido com `vite preview`, com dados reais nos emuladores do Firebase
  (motorista e gestor com empresa, frota, equipes e 600 viagens).
- Chromium headless (Playwright) em 412×915, toque móvel, **CPU limitada a 4×** para aproximar um celular intermediário.
- Para cada toque: toque → primeira resposta (Event Timing), toque → página apresentada (quadro em que a página
  nova está visível), tela de carregamento visível (por quadro), tarefas longas (>50 ms), quadros lentos, número
  de commits do React, heap, nós do DOM e ouvintes.
- Cenários: dock do motorista (frio e quente), Central de gestão (1ª e 2ª visita), voltar do Android, gestos
  de deslizar entre abas, rolagem vertical (não pode trocar de aba) e 20 ciclos rápidos seguidos.
- Cada comparação usa a mesma máquina, os mesmos dados e duas repetições da base (`aa409b7`) e da correção.

**Limites honestos desta medição**

- É emulação no Chromium com CPU limitada, não um aparelho real. Os números servem para comparar antes e
  depois, não como o tempo exato que o usuário verá no celular.
- O Windows só é validado pelo CI (não há Windows neste ambiente).
- O vídeo citado no pedido não chegou nesta conversa (só uma imagem), então a análise partiu do código e das
  medições.
- Rede lenta e offline não alteram a abertura das páginas no Android: o Capacitor carrega os arquivos do app
  localmente. A rede afeta apenas os dados, que já usam cache local.

## 2. Problemas encontrados (por gravidade)

### Alta

| # | Problema | Causa | Arquivos | Correção |
|---|---|---|---|---|
| A1 | Tela "Carregando…" (300–400 ms) ao abrir Designar Trabalhos, Trabalhos ativos, Parcerias, Carteira | Cada rota tinha um `Suspense` próprio (`LazyRoute`). Um `Suspense` novo mostra o fallback mesmo dentro de uma transição, e `React.lazy` sempre suspende na primeira renderização, mesmo com o arquivo já baixado. | `src/App.tsx` | `LazyRoute` só cria `Suspense` para páginas de tela cheia; as demais esperam no limite já existente do espaço de trabalho, sem tela em branco. Páginas declaradas com `preloadableLazy`, que renderiza direto quando o módulo já foi pré-carregado. |
| A2 | "Abrindo conteúdo…" (~400–530 ms) ao abrir Empresa pela dock e painéis da Central | `Fleet.tsx` tinha um `Suspense` interno dentro da `Activity` mantida; ao reaparecer, ele mostrava o fallback. | `src/pages/admin/Fleet.tsx`, novo `src/lib/fleetPanels.ts` | Painéis com `preloadableLazy` e sem o `Suspense` interno. |
| A3 | Histórico com 600 viagens: ~400 ms de normalização a cada renderização | O cache `normalizationCache` (WeakMap) em `normalizeTrip` era consultado mas **nunca preenchido** (desde o commit `3fb2508`). | `src/lib/tripNormalizer.ts` | Guarda o resultado pela identidade da viagem. Conferido: nenhum chamador altera o objeto normalizado nem a viagem original. |

### Média

| # | Problema | Causa | Arquivos | Correção |
|---|---|---|---|---|
| M1 | Travadas de 60–190 ms ao trocar de aba | `WorkspaceScrollMemory` chamava `scrollTo` a cada render, forçando layout. | `src/components/common/WorkspaceScrollMemory.tsx` | Só chama `scrollTo` quando a chave mudou e o destino difere da última posição conhecida. |
| M2 | ~100 ms ao montar a dock | `readSideInsets` media as áreas seguras a cada montagem. | `src/components/WorkspaceDock.tsx` | Um único observador compartilhado, com contagem de usos. |
| M3 | 30–37 ms em datas e ~100 ms em valores do histórico | Um `Intl.DateTimeFormat`/`NumberFormat` novo a cada chamada. | novo `src/lib/intlCache.ts`, `src/lib/driverWorkspace.ts`, `src/lib/tripMoneyPresentation.ts` | Formatadores reaproveitados por idioma e opções. |
| M4 | Histórico e Resultados renderizados de novo (~95 ms) a cada troca de aba | Componentes sem `memo` e callbacks recriados no Perfil. | `src/pages/driver/TripHistory.tsx`, `src/components/driver/DriverResults.tsx`, `src/pages/driver/Profile.tsx` | `memo` e callbacks estáveis. |
| M5 | Tocar em "Gestão" na dock dentro das ferramentas da Central não fazia nada | A ferramenta não era tratada como subpágina da Central. | `src/lib/workspaceDock.ts`, `src/hooks/useWorkspaceNavigation.ts` | `isCentralToolView` marca essas telas como subpágina; o toque volta para a Central. |
| M6 | Horizontal: travada de 200–850 ms ao voltar de Trabalho para Atividade (quase todo ciclo) | `useLandscapeFillHeight` removia `--nvu-fill-h` do espaço de trabalho ao sair da aba e escrevia de novo na aba seguinte. A propriedade é herdada, então cada escrita recalculava o estilo de todo o espaço de trabalho (82 ms no perfil, na leitura seguinte de `getComputedStyle`); além disso, cada troca lia `document.fonts.ready`, que força o recálculo pendente (38–55 ms). | `src/hooks/useLandscapeFillHeight.ts`, `src/hooks/useLandscapeBodyHeight.ts` | A altura só é removida quando o espaço de trabalho sai do layout deitado; troca de aba só escreve se o valor mudou. `document.fonts.ready` é lido uma vez por app (`afterFontsReady`); depois disso os `ResizeObserver` já cobrem mudanças de tamanho. Conferido em 19 pontos (motorista e gestor, deitado) que a altura e a `max-height` de cada lista visível são idênticas às de antes. |

### Baixa

| # | Problema | Correção |
|---|---|---|
| B1 | Algumas páginas não eram pré-carregadas (competições, notificações, chat, assistente, empresas do motorista) | Adicionadas ao `routePreload.ts`. |
| B2 | Atalhos da Central só começavam a carregar no clique | Pré-carregamento no `pointerdown` (`ManagementDashboard` → `OperationsTab`). |

### Pedido do responsável

- Removidos os cartões **Fila operacional** e **Viagens da operação** abaixo do Trabalho atual
  (`src/pages/driver/Dashboard.tsx`). Os ícones no topo do cartão abrem os dois painéis; o ícone de viagens
  mostra o resumo ("N registradas") e um selo âmbar quando há viagens aguardando envio
  (`DriverOperationCard.css`). Conferido em capturas claro e escuro, 412×915.

## 3. Antes e depois (CPU 4×, 412×915, duas repetições)

### Tela de carregamento visível

| Página | Base | 1.0.699 |
|---|---|---|
| Designar Trabalhos | 299 / 299 ms | 0 |
| Trabalhos ativos | 266 / 349 ms | 0 |
| Parcerias B2P | 316 / 316 ms | 0 |
| Carteira | 333 / 316 ms | 0 |
| Empresa (dock) | 399 / 299 ms | 0 |

### 20 ciclos rápidos na dock do motorista

| Medida | Base | 1.0.699 |
|---|---|---|
| Tarefas longas | 134 / 122 | 109 / 102 |
| Maior tarefa longa | 488 / 256 ms | 218 / 162 ms |
| Tempo total em tarefas longas | 12.575 / 11.365 ms | 7.689 / 6.878 ms |
| Quadros acima de 100 ms | 51 / 46 | 27 / 23 |
| Pior quadro | 517 / 350 ms | 300 / 217 ms |
| Toques perdidos | 0 | 0 |
| Duração do ciclo | 44 / 43 s | 39 / 38 s |

### Toques individuais (página apresentada · maior tarefa longa)

| Toque | Base | 1.0.699 |
|---|---|---|
| Motorista › Atividade (frio), resposta | 616 / 616 ms | 488 / 416 ms |
| Motorista › Atividade (quente) | 172 / 108 ms · 179 / 210 ms | 69 / 92 ms · 106 / 128 ms |
| Motorista › Resultados (frio) | resposta 312 / 264 ms · 102 / 111 ms | resposta 152 / 144 ms · sem tarefa longa |
| Motorista › Ranking (quente), resposta | 256 / 248 ms | 152 / 184 ms |
| Motorista › Perfil (frio) | 251 / 205 ms | 140 / 171 ms |
| Deslizar ← Atividade | 149 / 132 ms | 82 / 65 ms |
| Gestor › Designar Trabalhos (1ª) | 341 ms (com carregamento) | 87 ms |
| Gestor › Carteira (1ª) | 413 ms (com carregamento) | 55 ms |
| Gestor › Operações (2ª) | 221 / 194 ms | 67 / 52 ms |
| Gestor › Viagens (1ª), maior tarefa longa | 346 / 282 ms | 233 / 212 ms |
| Gestor › Viagens (2ª), maior tarefa longa | 448 / 380 ms | 227 / 216 ms |
| Gestor › Ranking (quente), resposta | 408 / 272 ms | 160 / 208 ms |

Memória: o heap ao fim do roteiro do gestor ficou em ~31 MB nos dois casos (+1 MB pelo cache de viagens
normalizadas); nós do DOM e ouvintes iguais. Rolagem vertical não troca de aba; voltar do Android responde
abaixo de 16 ms nos dois casos.

### Horizontal e tema escuro

20 ciclos rápidos do motorista, duas repetições cada. A máquina ficou mais lenta na 2ª repetição (a base
também piorou), então compare na mesma coluna.

| Medida | Horizontal 914×411 · base | Horizontal · 1.0.699 | Escuro 412×915 · base | Escuro · 1.0.699 |
|---|---|---|---|---|
| Tarefas longas | 159 / 202 | 130 / 149 | 157 / 195 | 139 / 157 |
| Tempo total em tarefas longas | 15.463 / 21.701 ms | 11.935 / 14.989 ms | 15.262 / 18.947 ms | 13.018 / 13.813 ms |
| Quadros acima de 100 ms | 47 / 70 | 33 / 53 | 50 / 64 | 52 / 46 |
| Maior tarefa longa | 436 / 510 ms | 436 / 623 ms | 418 / 426 ms | 278 / 217 ms |
| Pior quadro | 450 / 533 ms | 467 / 683 ms | 450 / 483 ms | 433 / 367 ms |
| Duração do ciclo | 46 / 54 s | 42 / 46 s | 48 / 52 s | 47 / 47 s |
| Toques perdidos | 0 | 0 | 0 | 0 |

- Nas duas orientações e nos dois temas, nenhuma tela de carregamento apareceu na 1.0.699.
- Na horizontal o tempo total travado caiu 23–31%, mas o pico isolado não tinha caído (436–623 ms, contra
  436–510 ms na base). A tabela acima é da primeira versão das correções; o pico foi investigado em seguida.

**Pico na horizontal (M6).** Atribuindo cada tarefa longa ao toque anterior, quase todas as tarefas acima de
200 ms dos ciclos deitados vinham do toque em Atividade logo depois de Trabalho, na base e na branch. O perfil de
CPU mostrou o recálculo de estilo do espaço de trabalho inteiro provocado por `useLandscapeFillHeight` (ver M6).
Com a correção, 20 ciclos rápidos deitados (914×411), em quatro rodadas alternando a ordem dos builds:

| Rodada | Antes: tarefas > 200 ms (de Trabalho → Atividade) | Depois | Antes: maior tarefa | Depois | Antes: tempo total em tarefas longas | Depois |
|---|---|---|---|---|---|---|
| 1 (antes = branch sem M6) | 13 (10) | 3 (3) | 855 ms | 422 ms | 16.962 ms | 10.878 ms |
| 2 (antes = branch sem M6) | 9 (8) | 7 (4) | 454 ms | 382 ms | 11.882 ms | 14.195 ms |
| 3 (antes = base `aa409b7`) | 20 (19) | 0 (0) | 360 ms | 184 ms | 12.589 ms | 7.346 ms |
| 4 (antes = base, ordem invertida) | 21 (19) | 6 (5) | 267 ms | 305 ms | 13.904 ms | 11.018 ms |

  O número de travadas acima de 200 ms caiu em todas as rodadas (63 → 16 no total). O tempo total e a maior
  tarefa variam muito entre rodadas nesta máquina (a rodada 2 e o pico da rodada 4 ficaram piores), então a
  medida mais estável é a contagem. Ainda sobram algumas tarefas de 200–420 ms nesse toque, ligadas à
  renderização da lista de Atividade.
- A primeira abertura de Atividade deitado (frio) variou de 209 a 597 ms nos dois builds, sem diferença
  consistente; o perfil de CPU dá custo igual (353 contra 390 ms).
- O gesto "deslizar → Resultados" na horizontal mediu 247 / 312 ms contra 165 / 149 ms da base nas duas
  primeiras execuções. Uma terceira execução com perfil de CPU deu 166 ms contra 198 ms da base, e o perfil da
  1.0.699 já não mostra `scrollTo`, `driverDateLabel` nem `tripReportHistory`. A conclusão é que foi variação
  da medição, mas o ponto fica registrado.
- Na horizontal, o toque em "Trabalho" não tem medição de página apresentada (tempo esgotado nos dois builds):
  o seletor do script não corresponde ao layout deitado. É uma limitação do script, não do app.

## 4. Testes de regressão

Passaram na 1.0.699: lint, typecheck, build, `verify-source-686` (`SOURCE_699_PASS`), `test-arena-beta-access`,
adaptive-motion, driver-workspace-model, work-mode-matrix, workspace-reliability-488,
driver-operation-card-ui (13 layouts), horizontal-r2, operational-queue-ui, workspace-menu-503-ui,
ranking-no-layout-shift, competitions-ui, arena-cinematic-ui, driver-idle-492, rota-675-ui,
workspace-shell-fast, test-game-currency (8/8), currency-and-history-contract, offline-trip-dates,
profile-ranking (19 cenários), operation-embedded-history-single-source e canonical-trip-chain (7/7, com os
emuladores).

**Teste ajustado:** `test-workspace-shell-fast` procurava `lazy(() => import("./layouts/…"))` dentro de
`App.tsx`. Os layouts continuam sob demanda, só que declarados em `src/lib/lazyPages.ts`; o teste agora
confere essa declaração e que `App.tsx` não importa os layouts diretamente. A intenção do teste foi mantida.

**Primeira rodada do CI (run #77) e correção:** a etapa de QA falhou em dois pontos, os dois por causa desta branch.

1. `rewards` (verificação de código): o teste exige a chamada explícita `navigate("/admin/trabalhos-ativos")` na
   Central. Eu tinha trocado as chamadas por um mapa de rotas. As cinco chamadas explícitas foram restauradas
   (mesmo comportamento); o mapa ficou só para o pré-carregamento. O teste não foi alterado.
2. `emulators › app-shell`: depois do toque na notificação de nova operação, o app abre `/driver`, que
   redireciona para `/driver/profile` (rota índice). Antes, o layout do motorista suspendia na primeira
   renderização e o endereço ficava em `/driver` por mais de 150 ms; o teste contava com isso. Agora o layout já
   pré-carregado renderiza na hora e o redirecionamento é imediato. O teste passou a esperar a rota final
   `/driver/profile` e confere que o push de outra conta não muda essa rota. A intenção foi mantida: um push de
   outra conta que levasse à gestão (`/admin/fleet`) continua reprovando.

**Teste fora do CI:** `test-company-landscape-ui.mjs` (não faz parte do QA do CI) falha do mesmo jeito na base
e na branch: primeiro por falta de uma fonte em `public/assets` e, com a fonte copiada, por tempo esgotado
esperando `.nvu-cover-hero` visível. Como falha igual na base, não tem relação com esta branch; não foi alterado.
`check-horizontal-suite` (etapa horizontal-layout do CI) passou com a correção M6.

Com isso, a suíte `qa:web` local (107 etapas, tudo menos o aparelho Android) passou em 105. As 2 restantes dependem
do ambiente local e passaram no CI: `windows-core` (falta o instalador de teste gerado pelo `qa:setup`) e
`native-policies` (falta o JUnit do `qa:setup`).

**Falhas que já existiam na base** (falham do mesmo jeito em `aa409b7`, sem relação com esta branch):
driver-workspace-477 (posição da dock), central-gestao-ui (tempo esgotado), dock-497-ui (altura da
navegação), dialogs-506 (stub do Firebase sem `auth`), operation-info-ui (tempo esgotado) e workspace-475
(fixture sem `commitNavigation`).

**Não executáveis aqui:** os testes `foundation-*` precisam do manifesto do build de prévia da branch
`preview/nvu-foundation-20261214`; `test-historical-blockers-v1-v6` aponta para `/home/ubuntu/…` e também falha
na base.

O CI ("NVU unified 1.0.699") roda a suíte de QA, gera o APK assinado, faz o teste no emulador Android e gera o
Windows portátil. A segunda rodada (run #78, commit `b578ed2`) passou no QA completo (perfil release, com o
aparelho Android emulado) e gerou o APK assinado com o certificado oficial. A correção M6 veio depois e foi na
rodada seguinte.

Run #79 (commit `1a183d1`, com M6): na 1ª tentativa o QA completo passou e o APK foi assinado, mas o último passo
(instalar e abrir o APK no Android AVD) parou porque o launcher do sistema do emulador (QuickstepLauncher)
travou com "não está respondendo"; nas 4 capturas a MainActivity do NVU estava aberta e visível, e o emulador
registrou erros gráficos (`Failed to find ColorBuffer`) ao iniciar. O job foi reexecutado uma única vez e a 2ª
tentativa passou em tudo (QA, APK assinado com o certificado oficial, abertura no AVD em retrato e paisagem).

**Windows:** o job `windows-portable` não roda a partir desta branch: o ambiente `windows-release` só aceita
branches liberadas nas regras de proteção ("Branch claude/nvu-perf-audit-698 is not allowed to deploy to
windows-release"). A regra não foi alterada. O Windows desta versão sai quando a branch for integrada na
oficial ou se o responsável liberar esta branch no ambiente.

## 5. O que ainda fica acima da meta

- Histórico do gestor (Atividade) com 600 viagens: tarefas longas de 170–360 ms. O custo agora é renderizar
  a lista inteira; o próximo passo é virtualizar a lista ou paginar a renderização.
- Ranking na primeira abertura: ~390 ms até apresentar (carregamento dos dados e 23–26 commits).
- Empresa na primeira abertura pela dock: 325–512 ms até apresentar. A tela de carregamento sumiu, mas o
  custo de renderização continua.
- Troca de aba do motorista (Atividade, Resultados, Trabalho): resposta de 88–488 ms com CPU 4×, acima dos
  100 ms desejados.
- Horizontal: a causa principal do pico foi corrigida (M6), mas ainda aparecem algumas tarefas de 200–420 ms
  ao abrir Atividade deitado, pela renderização da lista; a primeira abertura deitado fica entre 209 e 597 ms.
- `WorkspaceSwipeNavigation` usa um ouvinte de `touchmove` não passivo (necessário para o gesto; não foi
  alterado).
- Validação em aparelho real (medição com o APK instalado) ainda depende de teste manual; o Windows desta versão
  ainda não foi gerado (ver seção 4).
