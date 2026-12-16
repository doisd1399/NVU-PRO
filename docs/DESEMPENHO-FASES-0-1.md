# Desempenho — Fases 0 e 1 (abertura do app sem travadas)

Branch: `claude/nvu-perf-fase1` (a partir de `claude/nvu-perf-audit-698`). Sem mudanças em servidor, regras, índices ou dados.

## O problema medido

Ao reabrir o app (WebView recriada ou processo encerrado pelo Android em segundo plano), a tela aparece rápido
(cópias locais), mas logo depois vinha **uma tarefa longa de 0,8 s a 1,2 s** que trava toques e animações.

Perfil de CPU dessa tarefa (build sem minificação, CPU 4× mais lenta):

- quase tudo é o SDK do Firestore aplicando respostas (`syncEngineApplyRemoteEvent`, `compareUtf8Strings`, árvore ordenada);
- o app em si: `handle`/`emitCoverage`/`ingestSnapshot` do histórico (~370 ms no período).

A causa é volume duplicado chegando ao mesmo tempo:

| Origem na abertura | Consultas | Observação |
|---|---|---|
| Histórico do motorista | 4 (driverId, motoristaId, userId, criadoPor) | sem limite; em boa parte devolvem as mesmas viagens |
| Conferência da operação (`useInitialOperationIntegrity`) | 1 + 11 apelidos (só em operações legadas, não v4) | `getDocsFromServer` em paralelo, mesmas viagens de novo |
| Carteira, conversas, conquistas | 5–6 | não aparecem na primeira tela |

## O que mudou

1. **Agendador da abertura** (`src/lib/bootScheduler.ts`): o trabalho que não é da primeira tela espera o Painel/Central
   montar e um momento ocioso (teto de 3,5 s), e é liberado em fila espaçada. Depois da abertura tudo roda na hora,
   igual a antes (inclusive erros síncronos). Nada é descartado.
   - Carteira (`rewardService`), caixa de conversas (`chatService`) e conquistas (`achievementsService`): a última lista
     salva aparece na hora; só a escuta do servidor espera.
   - Histórico do motorista e da empresa: só esperam **quando já existe cópia local na tela**. Na primeira vez no
     aparelho, a escuta abre na hora.
   - Conferência inicial da operação: espera a primeira tela.
2. **Fontes escalonadas na abertura** (`CanonicalTripRealtimeFirebaseAdapter`): nos primeiros segundos, cada consulta de
   apelido abre 220 ms depois da anterior, então as respostas chegam e são processadas separadas. A cobertura continua
   exigindo todas as fontes (nada é dado como completo antes).
3. **Conferência de fundo em lotes** (`CanonicalTripOperationService`): a conferência da abertura faz as consultas de
   apelidos em lotes de 2. Se uma tela pedir a mesma conferência com urgência (entrada no Modo PRO, antes de registrar
   viagem), o restante sai de uma vez. Captura e envio continuam com as próprias conferências, sem mudança.
4. **Fase 0 — medição no aparelho** (`src/lib/perfTelemetry.ts`): por sessão, guarda localmente o tipo de abertura
   (a frio, recarga ou **reaberta depois de o Android encerrar o app em segundo plano**), tempo até a primeira tela,
   tarefas longas na abertura e em cada volta ao app. **Painel Sênior › Ajustes › Copiar medições** copia o registro.
   Nada é enviado a servidor e não há nomes, e-mails ou IDs no registro.

## Resultado (emulação: Chromium sem interface, CPU 4×, 412×915, Firebase local, 6 aberturas por versão)

| Reabertura (rede local, fluxo real do Firestore) | Antes | Depois |
|---|---|---|
| Maior travada (média) | 879 ms | **332 ms** |
| Maior travada (pior caso) | 1231 ms | **630 ms** |
| Aberturas com travada ≥ 400 ms | 6 de 6 | **1 de 6** |
| Soma das tarefas longas | 1594 ms | 1510 ms |
| Painel visível com dados | 912 ms | 933 ms (igual, dentro da variação) |
| Escutas abertas no 1º 1,5 s (motorista) | 37 | 31 (total igual: 51) |

Leitura honesta:

- O ganho é na **fluidez**: o trabalho foi fatiado e tirado da primeira tela. A quantidade total de trabalho é quase a
  mesma, porque nenhuma consulta foi removida.
- Os cenários com atraso de rede simulado (4G/3G) **não servem para comparar**: a interceptação do Playwright segura o
  fluxo contínuo do Firestore, e na versão antiga os dados nem chegavam dentro da janela medida.
- O aparelho real é a referência. O botão "Copiar medições" existe para isso.

## Testes

- `npm run lint` (tsc) — OK.
- Novo `test:boot-scheduler`, que cobre:
  - nada roda antes da primeira tela;
  - a fila é liberada em ordem e o cancelamento funciona;
  - depois da abertura a execução é síncrona;
  - a limpeza das escutas funciona;
  - o teto é respeitado mesmo sem a marca de primeira tela;
  - as medições locais funcionam.
- `test:profile-rendering-audit` atualizado para o novo contrato: durante a abertura a conferência espera a primeira
  tela e depois roda uma única vez. As demais verificações seguem iguais.
- `npm run qa` (perfil web): 105 etapas aprovadas. `native-policies` (JUnit não instalado neste ambiente) e
  `windows-core` (DLL do plugin do Windows ausente) falham só por ambiente, igual às rodadas anteriores.
- Os testes relacionados (chat, recompensas, ciclo da operação, parcerias, área pessoal, conquistas, cache do histórico)
  passaram.
- Quatro scripts já falhavam igual na base, antes desta mudança: `multi-operation-ui-integration`,
  `audit-completion-modal`, `trip-history-persistent-cache` e `persistent-warm-boot`.

## Próximo passo recomendado

**Fase 2 — "volta ao app que recarrega":**

- Prioridade do renderizador da WebView, para o Android encerrar menos o app em segundo plano.
- Reabrir na última tela.
- Cache persistente do Firestore atrás de um controle.

**Fase 1c — consolidar as consultas de apelidos.** Precisa de um diagnóstico **somente leitura** da produção, com sua
autorização, para saber quantas viagens ainda dependem de `motoristaId`, `userId` ou `criadoPor`. É o que reduz o
trabalho total, e não só o fatia.
