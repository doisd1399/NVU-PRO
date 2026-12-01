# Arena NVU — competições (Android 1.0.645 · Web 2.3.302 · Windows 0.2.34 sem novo pacote)

Módulo de desafios e eventos oficiais. Segue a arquitetura existente: **toda escrita passa por callables** (como Parcerias e Recompensas), o app só lê o Firestore (regras só de leitura), avisos usam `notifications`, o dinheiro usa a carteira/Pix já existentes (`rewardPayees`).

## Visual "Linha de largada" (Arena NVU)
A área passou a se chamar **Arena NVU** (a rota continua `/competicoes`; links e avisos antigos seguem valendo). O visual segue a apresentação "Arena NVU — Linha de largada": branco quente e grafite, ação em preto (claro) ou branco (escuro), **fotografia como contexto** e tipografia Urbanist (arquivo local em `src/assets/fonts`, licença OFL). Acompanha o tema claro/escuro do app (**no escuro vale a paleta padrão da NVU**, a mesma de `:root.dark` em `index.css`, sem cores copiadas); enquanto a Arena está aberta, o fundo e o texto da página usam a paleta dela (`useArenaTheme`, restaurada ao sair).
- **Navegação**: Início · Eventos · Desafios · Perfil. O histórico abre pelo Perfil ("Abrir histórico").
- **Início ("Arena NVU")**: próxima largada (ao vivo primeiro, depois a mais próxima; sem nada marcado, a próxima prova aberta), as **8 seções**, números (em andamento / concluídas homologadas), convites esperando resposta e passes.
- **Seções** (grade no Início): **Eventos** (calendário oficial) · **Desafios** · **Garagem** (só os **até 3 veículos favoritos**, cada um num cartão no formato do trabalho atual do motorista; tocar na foto **adiciona ou troca** a foto) · **Destaques** (eventos na pista agora, próximas largadas e pódios homologados recentes; só dados reais, sem ranking inventado) · **Transporte** (carga e reboque exigidos em cada prova sua ou evento aberto) · **Veículo** (veículo permitido e o que você registrou, com foto) · **Passe** (disponíveis, reservados, usados e compra) · **Pagamento** (carteira de prêmios, saque semanal e compra de passes, sempre identificado como teste enquanto não houver provedor). A leitura "Destaques" para a palavra manuscrita do pedido é a mais provável; se for outra, é só trocar o conteúdo dessa tela.
- **Eventos** (antigo Calendário): eventos oficiais por mês (Próximas · Em andamento · Concluídas), com o **cartaz** do evento como capa. A Arena **não cria** eventos (veja "Eventos pelo Painel Sênior"). **Desafios**: Convites · Ativos · Agendados, "Criar desafio" e busca de adversário. **Perfil**: foto, números homologados, garagem (galeria, lista e ficha do veículo).
- **Novo desafio**: "Escolha o adversário" + "Sua proposta" (meta, início e duração em atalhos, regulamento) e, depois, "Confirme o convite" (revisão, passe reservado, leitura das condições).
- **Sala da competição**: capa (ou o cartaz inteiro, no evento), situação, contador, percurso, classificação, participantes com veículo e viagens, contestação e ações. O convidado vê as **condições e a regra do Modo PRO antes de aceitar ou recusar**. Evento: "Inscrever-se" abre "Confirme sua vaga".
- **Fotos**: capas de prova (`src/assets/arena/*.jpg`) vêm da apresentação; cada prova usa sempre a mesma (`sceneFor`, escolhida pelo identificador). A tela já lê `event.cover` (`serra`, `patio`, `terminal`, `hero`) se o servidor passar a gravar esse campo; o editor de evento ainda não oferece essa escolha. Retratos de pessoas e veículos reais vêm do perfil/garagem de cada um.
- Nada do que a apresentação traz como regra nova (checkpoints, tempo, pontos, posição) foi inventado: a Arena continua contando **viagens válidas** e só mostra números homologados.

## Modo PRO obrigatório (desafios e eventos)
- **Só viagem registrada pelo Modo PRO conta** no progresso e na classificação. Modo Print e lançamento manual **nunca** contam, nem como "aguardando conferência" (`judgeTrip` devolve `not_pro_mode`).
- Como o servidor reconhece (`registrationModeOf`, `functions/src/competitionPolicy.ts`): **Print** = `gtoEntryMode: "print"`, `source` com PRINT, `imageHash`, `storageReceiptKey` ou `comprovanteUrl`; **PRO Android** = `simpleAutomation: true`; **PRO Windows** = `telemetryEvidenceVersion: 1`, `automationSource` `SCS_TELEMETRY*` ou `scsTelemetry`. Viagem já **validada** exige também o `receiptEventKey` que só o servidor grava; sem ele vale como "outro modo". Qualquer sinal de Print vence todos os outros.
- Viagem já contada que deixa de ser reconhecida como PRO **recua** enquanto a competição está ao vivo (motivo `not_pro_mode`, junto de `not_validated`, `no_event_time` e `outside_period`).
- A regra aparece ao criar o desafio, ao convidar, na sala (antes de aceitar), no regulamento, na "A prova", no acompanhamento e no formulário do evento.

## Convites: 5 motoristas a cada 30 minutos
- Servidor: coleção `competition_invite_quota/{uid}` (**fechada ao app**), janela deslizante de 30 min, até **5 motoristas** por pessoa. Vale ao **criar o desafio** (dupla × dupla convida 3) e ao **trocar participante** numa proposta; repetir o mesmo pedido (`requestId`) não gasta cota; recusa, expiração ou cancelamento **não devolvem** a cota, só o tempo devolve. A recusa devolve `resource-exhausted` com "Tente de novo em N min" (`INVITE_LIMIT`), sem criar desafio nem reservar passe.
- O convite chega como aviso (`COMPETITION_INVITE`) que abre a sala: o convidado vê as condições e escolhe **Aceitar** ou **Recusar**.
- Ao escolher adversário, parceiro ou empresa rival, o app mostra **"Veículos de {nome}"**: até 3 veículos em destaque no perfil competitivo, com a foto que a pessoa publicou (a frota inteira de outra empresa não é aberta).

## Acompanhamento ao vivo (desafios e eventos)
- Depois do início a sala mostra: **contador de tempo** (tempo restante em hh:mm:ss e barra do decorrido; antes da largada, contagem até o início), **classificação de cada participante** (ou equipe/empresa) com percurso, e a **lista de participantes**: nome, progresso (viagens válidas, % da meta, registros em conferência), **veículo registrado com foto** e **viagens contadas** (origem → destino, km, veículo, horário de conclusão e tempo).
- `competition_progress/{id}.members.{uid}.trips` guarda as viagens contadas (até 60, sem valores em dinheiro). **Tempo de execução**: o NVU grava o horário de **conclusão** da viagem, não o de saída; por isso o tempo mostrado é o **intervalo desde a viagem anterior** (ou desde o início da prova, na primeira). É uma estimativa e a tela diz isso. Para o tempo real de cada viagem seria preciso gravar também o horário de saída no registro da viagem (mudança no Android/Windows e no servidor; não feita aqui).
- **Evento é público**: qualquer pessoa autenticada acompanha classificação e viagens do evento (`competition_progress` com `kind: "event"` é legível). **Desafio**: só participantes e a organização.

## Início cinematográfico (ArenaCinematicHero)
- `src/components/competitions/ArenaCinematicHero.tsx` + `arenaCinematicEngine.ts` + `arenaCinematicCatalog.ts`. Fotos locais da identidade NVU em `src/assets/arena/cinematic/*.webp` (9 fotos, ~690 KB; 1.0.645 tirou "traseira ao pôr do sol" e "cavalo branco no galpão"; as panorâmicas com rosto em primeiro plano — equipe com Volvo FH e motorista com Scania S450 — aparecem só em telas largas, campo `formats` do catálogo; empacotadas no app: funcionam offline; nenhuma API, vídeo, GIF ou biblioteca de animação).
- **Ciclo de 5 s por cena** (Web Animations API, só `transform`/`transform-origin`/`opacity`): 0–0,5 s entrada em escala 1.0; 0,5–4,0 s aproximação até ~1.075; 4,0–5,0 s saída em fade enquanto a próxima entra por baixo (duas camadas, crossfade real, sem tela preta); a cada 5 s a próxima assume. Movimentos alternados: central, esquerda, direita, deslocamento horizontal e leve subida. Cada foto tem posição focal para tela em pé e larga (`object-fit: cover`, nunca estica).
- Só a **próxima** foto é pré-carregada (aos 1 s da cena). Pausa com o app em segundo plano e quando a área sai da tela; libera temporizadores e animações ao sair; `prefers-reduced-motion` = foto parada. Foto que falha é pulada; sem fotos fica um fundo de reserva.
- **Edge-to-edge no celular:** enquanto o início da Arena está aberto, o `<html>` recebe `data-nvu-arena-hero` (`photo`/`solid`/`inline`): o cabeçalho do app (menu, NVU, avisos, avatar) fica transparente sobre a foto (aplicado em linha no elemento, porque no Android nativo há regras de tema com !important que repintavam o cabeçalho; desfeito ao rolar e ao sair), com um degradê leve no topo, inclusive atrás da barra de status (ícones claros via `NvuStatusBarController`), e volta a ser sólido ao rolar para baixo da foto. Em telas ≥ 768 px o cabeçalho segue sólido e a foto ocupa toda a largura (a coluna central de 1080 px do computador é liberada só nessa tela). Ao sair a marca é removida.
- Texto e botão ficam parados (só o fundo anima). Sem competição: "Arena NVU / Nenhuma largada marcada / Veja o calendário ou chame um rival. / Ver calendário →"; com competição, os dados reais da próxima largada. Botão translúcido de 44 px. Seções em grade compacta de duas colunas (~76 px, ícones de traço fino sem caixa).
- Teste: `node scripts/test-arena-cinematic-ui.mjs` (tempo real, Chromium; passo `arena-cinematic-ui` da QA).

## Ajustes de interface (1.0.645)
- **Cabeçalho sobre a foto:** menu e sino com ícone branco e botões sem fundo (aplicado em linha, por causa das regras de tema do Android nativo).
- **Início:** "Nenhuma largada marcada" em 16 px (antes 20); os botões **Transporte** e **Veículo** saíram (as telas continuam existindo, só por endereço `?v=transporte` / `?v=veiculo`; nenhuma funcionalidade removida). Ficam seis seções.
- **Garagem:** sem placa e pintura abaixo do nome do veículo (cartões da Garagem, lista do perfil e "Veículos de …" ao desafiar); os dados continuam cadastrados e aparecem na **ficha** do veículo.
- **Perfil competitivo:** capa em 4:3 de ponta a ponta (antes 2:1 com margens), `object-fit: cover`, fundindo-se ao fundo; avatar sobre a base da capa.

## Como se vence: Mais viagens, Corrida e Faturamento (+ teto de valor)
Tudo no Modo PRO (sem distância: o PRO de alguns simuladores nem lê km). O formato é escolhido ao criar o desafio (e pelo Painel Sênior nos eventos) e só muda por proposta aceita por todos.
- **Mais viagens** (padrão): vence quem tiver mais viagens válidas no período. **Sem campo de meta** (desafios antigos que guardaram uma meta continuam mostrando "x/meta").
- **Corrida**: vence quem **chegar primeiro** a N viagens (1 a 50). A chegada é a hora da N-ésima viagem (na dupla, soma os dois). A sala mostra "x/N" e **🏁 Chegou** com a hora; quem ainda não chegou fica ordenado por viagens e por quem completou a última antes.
- **Faturamento**: vence quem **faturar mais** (soma do valor lido de cada viagem válida). Sem meta de viagens. A sala mostra **o total de cada participante dentro da disputa** — o valor de cada viagem **não** é exibido. Viagem sem valor lido não conta.
- **Bloquear viagens acima de X** (opcional, qualquer formato): aparece como botão "Limitar valor por viagem"; ao tocar vira o campo, que coloca pontos e vírgula sozinho (25000 → 25.000,00). Viagem com valor maior que o teto não conta para ninguém (evita leitura errada de OCR decidir a disputa). O valor é na moeda do simulador (R$, € ou US$).
- **Simulador** aparece como botão à direita do título "Sua proposta" (mesmo desenho da Central de Gestão); descrição do Modo PRO reduzida a duas linhas.
- **Lista para convidar**: ao criar o desafio aparece a lista de motoristas (foto, nome e a empresa abaixo) — ou de empresas, no confronto de empresas — do mesmo simulador, em ordem alfabética, com busca por nome (a busca também acha quem não está na lista, que é limitada a 200 motoristas / 60 empresas).
- **Hora da viagem**: vale o horário de **captura no aparelho** (viagem enviada depois, sem internet, conta pelo momento em que foi feita), só até 2 h antes do registro e nunca depois dele; fora disso vale o horário do servidor.
- Competições antigas (sem modo) continuam como "Mais viagens", sem teto.

## Eventos pelo Painel Sênior (cartaz, data, horário, duração)
- Criar, editar, publicar e cancelar eventos acontece **só** no **Painel Sênior › Opções › Eventos da Arena** (a Arena não tem mais criação). Formulário: **cartaz** (imagem no estilo de cartaz), **título**, **descrição**, **data de início**, **horário** (Brasília) e **duração** (de 1 hora a 30 dias; o fim é calculado no servidor) + "Regras da prova" (vagas 5/10, formato, simulador, meta, reboque, carga e prêmio do evento patrocinado).
- O cartaz sobe para o Storage em `arena-posters/{uid}/…` (reduzido para ≤ 1280×1600 JPEG, < 2 MB; regra: leitura pública, só Sênior com conta ativa cria, sem sobrescrever nem apagar) e o servidor só aceita URL dessa pasta. Evento publicado é visível para todos.

## Modo PRO: correção do bloqueio ao aceitar a viagem (Android)
- **Sintoma**: ao aceitar um frete, a viagem começava e terminava no mesmo instante e travava o fluxo.
- **Causa encontrada (análise estática do código; não reproduzida em aparelho)**: em `GtoObserverService`, o resultado "adiado" durante a revisão do frete (`pendingResultDuringFreightReview`/`pendingBonusDuringFreightReview`) era um booleano solto. A limpeza da viagem removia só `pendingAdsActionDuringFreightReview`, e a sessão seguinte aberta depois do resultado selado não limpava nada. Ao confirmar o frete da viagem nova, `promotePendingResultAfterFreightReview()` "promovia" a marca antiga para `RESULT_DETECTED` e (com `resultReceiveLatched`) finalizava a viagem na hora.
- **Correção**: a marca passa a carregar a **sessão e o horário** (`pendingResultSessionId`/`pendingResultAt`), a política pura `GtoDeferredResultPolicy` (com testes JUnit) só promove marca **da mesma sessão** e gravada depois de ≥ 20 s do início dela; o resto é descartado (com `DEFERRED_RESULT_DISCARDED` no diagnóstico). A limpeza da viagem e a abertura da sessão seguinte também removem as marcas. Se o travamento persistir, o diagnóstico do observador (`DEFERRED_RESULT_DISCARDED`, `lastEvent`) mostra qual caminho foi usado.

## Pagamento do passe (ambiente de testes)
- Sem preço definido pela organização, o **ambiente de testes** usa um preço simulado (R$ 10,00, `SANDBOX_PASS_PRICE_CENTS`); pagamento real nunca assume valor.
- Em testes, **quem fez o pedido conclui a compra simulada** em um toque (a organização também pode); pedido de pagamento real só o provedor confirma.
- A organização é reconhecida pela marca `senior` do login (a mesma do servidor e das regras), não só pelo perfil: o botão **Configurar** (preço do passe, contato de patrocínio, modo financeiro) aparece para ela no Início.

## Escopo (e o que ficou de fora)
Desafios: motorista × motorista (2), dupla × dupla (4), 2 a 4 empresas (um motorista representante por empresa). Eventos oficiais de 5 ou 10 participantes, com taxa pelo serviço de organização **ou** gratuitos patrocinados. Critério: maior número de viagens válidas no período; empate fica como empate. **Sem** XP, moedas, medalhas, temporadas, outras modalidades, apostas, depósitos entre adversários ou prêmio formado por perdas.

## Dados (coleções novas; só o servidor escreve)
| Coleção | Conteúdo | Quem lê |
|---|---|---|
| `competitions/{id}` | versão vigente, condições, participantes (identidade pública), aceites, presença/veículo, passes, proposta, resultado | participantes, convidados por proposta, qualquer autenticado se evento publicado, organização |
| `competition_progress/{id}` | viagens válidas por participante (e as viagens contadas, até 60), em conferência, atualização (fonte ÚNICA de progresso/classificação/resultado) | participantes e organização; qualquer autenticado se for evento |
| `competition_invite_quota/{uid}` | convites recentes (cota de 5 motoristas a cada 30 min) | ninguém no app |
| `competition_trip_ledger/{id}__{viagem}` | uma viagem por competição (evita contar duas vezes) | ninguém no app |
| `competition_passes`, `competition_pass_orders`, `competition_refund_requests` | passe: `available` → `reserved` → `used`; pedidos e reembolsos | dono, organização |
| `competition_wallet_entries`, `competition_payouts` | prêmios: `pending` → `available` → `in_payment` → `paid`; solicitação semanal | dono, organização |
| `competition_profiles/{driver\|company}_{id}` | favoritos (**só referências** a `veiculos`) e estatísticas homologadas | autenticados (um documento por vez) |
| `competition_settings/global` | preço do passe, contato oficial de patrocínio, modo financeiro | autenticados (leitura) |

## Regras de negócio (todas no servidor, `functions/src/competition*.ts`)
- **Passe**: reservado ao enviar os convites (mesma transação que cria o desafio), consumido só quando começa, liberado em recusa/expiração/cancelamento; remarcação mantém o vínculo. Reservar/consumir repetido não muda nada (`reservePass`/`consumePass`/`releasePass` e id do desafio fixo por `requestId`). Evento com taxa: um passe por participante, reservado na inscrição; evento patrocinado: sem passe.
- **Versões**: alteração de horário/condições/participante vira *proposta*; nada muda até **todos** aceitarem; `acceptedVersions` registra cada versão aceita e quem aceitou.
- **Empresas**: o gestor autoriza (`authorizeCompetitionRepresentation`) e o motorista aceita pessoalmente.
- **Presença**: o veículo da frota da empresa fica registrado e é conferido contra o regulamento (qualquer veículo ou só modelos listados, comparados pelo nome). Só viagens com o veículo registrado contam; viagem sem veículo gravado não dá para conferir e conta.
- **Viagem que conta**: a regra do ranking (`isValidCompletedTrip`: confirmada pelo servidor, concluída, não cancelada) + do participante + dentro do período + simulador + reboque + veículo registrado + não contada antes. O horário é o do **evento** (`completedAt`, `dataFechamento`, `date`, `dataLancamento`); sem ele, a viagem não conta (o horário de envio não é o do percurso). Registros recebidos e ainda não validados aparecem como “aguardando conferência”; o resultado espera até 6 h por eles.
- **Resultado**: preliminar com 24 h para contestação → homologação por quem tem a marca de Sênior e **não** é participante, ligado a empresa participante (nem criador do desafio). Só resultados homologados entram nas estatísticas do perfil.
- **Eventos**: só a organização global (marca de Sênior no token) cria/edita/publica; administrar empresa não basta. Patrocinado só publica com prêmio **já financiado** e referência. Preço do passe e contato de patrocínio vêm de `competition_settings` (nada inventado: sem contato, o botão “Quero patrocinar” fica desabilitado).
- **Carteira**: prêmio em dinheiro existe só em evento patrocinado. Solicitação de pagamento: uma por beneficiário por semana (segunda a domingo, Brasília), saldo disponível ≥ R$ 20,01, chave Pix já cadastrada (`rewardPayees`).
- **Dinheiro real**: depende de provedor aprovado/configurado. Sem isso **tudo é ambiente de testes**, gravado em cada documento (`environment: "test"`) e mostrado na tela. Crédito de passes só após confirmação (`creditPassOrder` confere o valor); a confirmação simulada é só da organização. O pagamento atual da NVU (Pix entre empresas com comprovante) não confirma pagamento de forma automática, por isso não foi reutilizado para vender passes.

## Operação
- `competitionOnTripWrite` (gatilho em `historico_viagens`, `us-central1`): uma consulta por viagem gravada às competições ao vivo do motorista; só escreve quando há competição ao vivo. **Custo**: +1 leitura de índice por escrita de viagem.
- `competitionTick` (a cada 5 min): expira convites, cancela por falta de presença, começa, encerra, passa à homologação.
- Índices novos em `firestore.indexes.json`; regras novas em `firestore.rules`.

## Limites conhecidos
- Nada desta versão foi publicado em produção nem enviou aviso real até a autorização. Regras do Firestore e fluxo no emulador (`npm run verify:competitions-rules`, `npm run verify:competitions`) rodaram; as regras do Storage dos cartazes (`npm run verify:arena-posters-rules`) rodam, mas neste ambiente o Storage não consegue consultar o Firestore, então a checagem de "conta ativa" fica neutralizada no teste (dito na saída) e só vale de ponta a ponta no deploy real.
- A correção do Modo PRO foi feita por análise do código e testada na política pura (JUnit); não foi reproduzida nem validada em aparelho com o GTO.
- Os testes de lógica usam banco simulado em memória (`scripts/lib/fakeFirestore.mts`).
- Descrição do motorista: o app não tem esse campo; o perfil mostra “Não informado”. A da empresa vem de `profileDescription`.
- Resultado filtrado por vitória/derrota/empate é aplicado na tela sobre a página carregada; modalidade, simulador e período filtram no servidor.
- Eventos exigem a mesma empresa/simulador do participante; evento com taxa não tem prêmio.
