# Arena NVU — competições (Android 1.0.657 · Web 2.3.309 · Windows 0.2.38)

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
- `src/components/competitions/ArenaCinematicHero.tsx` + `arenaCinematicEngine.ts` + `arenaCinematicCatalog.ts`. Fotos locais da identidade NVU em `src/assets/arena/cinematic/*.webp` (9 fotos, ~690 KB; 1.0.647 tirou "traseira ao pôr do sol" e "cavalo branco no galpão"; as panorâmicas com rosto em primeiro plano — equipe com Volvo FH e motorista com Scania S450 — aparecem só em telas largas, campo `formats` do catálogo; empacotadas no app: funcionam offline; nenhuma API, vídeo, GIF ou biblioteca de animação).
- **Ciclo de 5 s por cena** (Web Animations API, só `transform`/`transform-origin`/`opacity`): 0–0,5 s entrada em escala 1.0; 0,5–4,0 s aproximação até ~1.075; 4,0–5,0 s saída em fade enquanto a próxima entra por baixo (duas camadas, crossfade real, sem tela preta); a cada 5 s a próxima assume. Movimentos alternados: central, esquerda, direita, deslocamento horizontal e leve subida. Cada foto tem posição focal para tela em pé e larga (`object-fit: cover`, nunca estica).
- Só a **próxima** foto é pré-carregada (aos 1 s da cena). Pausa com o app em segundo plano e quando a área sai da tela; libera temporizadores e animações ao sair; `prefers-reduced-motion` = foto parada. Foto que falha é pulada; sem fotos fica um fundo de reserva.
- **Edge-to-edge no celular:** enquanto o início da Arena está aberto, o `<html>` recebe `data-nvu-arena-hero` (`photo`/`solid`/`inline`): o cabeçalho do app (menu, NVU, avisos, avatar) fica transparente sobre a foto (aplicado em linha no elemento, porque no Android nativo há regras de tema com !important que repintavam o cabeçalho; desfeito ao rolar e ao sair), com um degradê leve no topo, inclusive atrás da barra de status (ícones claros via `NvuStatusBarController`), e volta a ser sólido ao rolar para baixo da foto. Em telas ≥ 768 px o cabeçalho segue sólido e a foto ocupa toda a largura (a coluna central de 1080 px do computador é liberada só nessa tela). Ao sair a marca é removida.
- Texto e botão ficam parados (só o fundo anima). Sem competição: "Arena NVU / Nenhuma largada marcada / Veja o calendário ou chame um rival. / Ver calendário →"; com competição, os dados reais da próxima largada. Botão translúcido de 44 px. Seções em grade compacta de duas colunas (~76 px, ícones de traço fino sem caixa).
- Teste: `node scripts/test-arena-cinematic-ui.mjs` (tempo real, Chromium; passo `arena-cinematic-ui` da QA).

## Escolher o adversário em página dedicada (1.0.649)

- Em **Novo desafio**, a lista de motoristas/empresas saiu da tela: no lugar há um card (**Escolher adversário**, **Escolher parceiro** ou **Escolher empresa rival**) com a quantidade disponível do simulador.
- Tocar no card abre a página de seleção: botão **Voltar** (também Esc e o voltar do Android), barra de busca (nome do motorista ou da empresa) e a lista com foto, nome e, abaixo, a empresa com **só as duas primeiras palavras** ("Cooper log Transporte e Logística" → "Cooper log"). Escolher alguém fecha a página.
- O aviso do Modo PRO e do limite de convites saiu desta página. As regras continuam valendo no servidor (só viagens do Modo PRO contam; até 5 convites a cada 30 min) a revisão do convite mostra "Registro das viagens: Somente Modo PRO" e, se o limite de convites for atingido, o servidor recusa com a mensagem explicando.

## Obter passe com Pix para a conta da NVU (1.0.648)
- **Tela "Obter passe" (`PassCheckoutScreen`, tela cheia):** bilhete pequeno em 3D com a quantidade, preço por passe em destaque, três frases curtas (1 passe organiza 1 desafio · só é usado quando o desafio começa · volta se o desafio não acontecer), quantidade com − / + (1 a 10), total e **Pagar com Pix** fixos no rodapé. Substitui o painel "Passes de organização" (Arena, seção Passe, Pagamento e novo desafio).
- **Pix real:** com a **conta Pix da NVU** cadastrada em **Painel Sênior › Opções › Pagamentos da Arena** e a cobrança em "Real (Pix)", o servidor (`createCompetitionPassOrder`) gera o **Pix copia e cola** do valor exato na chave da NVU, com o código do pedido (`NVU` + 8 caracteres) como identificador; o app mostra QR Code, "Copiar código Pix", recebedor, chave mascarada e o código. "Já paguei" (`declareCompetitionPassOrderPaid`) **só avisa** a NVU — não credita nada. O Sênior confere no extrato (valor + código) e toca "Confirmar recebimento" → "Recebi R$ X" (`confirmCompetitionPassOrderPix`): os passes são creditados (ids fixos, confirmar duas vezes não duplica) e o comprador recebe aviso; a tela do comprador acompanha o pedido em tempo real e abre "Você ganhou um novo passe!". "Não recebi" cancela e avisa; o comprador pode cancelar antes de avisar que pagou. Pix em aberto aparece na seção Passe ("Pix aguardando pagamento" / "Pix em conferência") e reabre a tela.
- **Conta Pix:** `competition_settings/pix_receiver` (tipo, chave validada pelo formato, titular, cidade), gravada só pelo servidor (`saveCompetitionPixReceiver`, só Sênior) e **lida só pela organização** (regra do Firestore). Quem compra recebe só o código pronto no próprio pedido. Salvar preço/contato não liga nem desliga o Pix (o servidor preserva `pixReady`/`providerConfigured`). Sem conta Pix, mesmo em "Real" tudo continua em testes.
- **Ambiente de testes:** selo "Teste", nenhum código Pix real ("PIX DE TESTE · Nenhum valor real") e "Simular pagamento".
- Publicação: exige publicar as **Functions** (4 novas chamadas) e as **regras do Firestore** juntas; nada foi publicado.

## Pagamento e passe obtido (1.0.647)
- **Pagamento (`CompetitionPrizesSection`, `PagamentoView`):** saldo "Disponível para saque" em destaque (36 px) com três linhas de apoio (pendente aguardando homologação, em pagamento, pago) no lugar de quatro cartões; o ambiente de testes é indicado **uma vez** (selo "Ambiente de testes" + uma linha "Valores simulados…"), sem o banner longo; regras num bloco só (um pedido por semana, segunda a domingo, a partir de R$ 20,01, chave Pix, prêmios só em eventos patrocinados); botão principal único em largura total, com o motivo escrito quando está desligado; "Extrato" abaixo; linha de passes compacta ("N disponíveis" + "Obter passes"); sem o aviso do Modo PRO repetido. Nenhuma regra, valor, saldo ou permissão foi alterado: só a apresentação.
- **Passe obtido (`PassObtainedScreen`):** abre após a compra confirmada pelo servidor (`BuyPassesSheet.onObtained`), na Arena e no novo desafio. Título "Você ganhou um novo passe!" (ou "N novos passes!"), **bilhete 3D em CSS puro** (perspectiva, três lajes de espessura em profundidade, face grafite/petróleo com folha turquesa, entalhes na perfuração que atravessam todas as camadas, vidro no alto, brilho que cruza uma vez, sombra de contato, inclinação ao toque), animação de entrada e flutuação suave só com `transform`/`opacity`, tipografia compacta, botões discretos ("Criar desafio" / "Ver meus passes"). Claro e escuro, tela baixa (360×640) e "reduzir movimento" (sem animações). Honestidade: em ambiente de testes a tela diz "passe simulado, nenhuma cobrança real" e o bilhete traz "TESTE"; a contagem nunca mostra menos do que acabou de ser creditado. Fecha com Esc e com o voltar do Android (pilha dos painéis).

## Investigação técnica (1.0.646): transições, navegação e envio de imagens
- **Transições da Arena — causas e correção:** (1) a animação mexia em `transform-origin`, que o Chrome/WebView não anima no compositor: a aproximação dependia da thread principal e travava quando o app estava ocupado; agora só `transform` (translate3d proporcional à escala) e `opacity`. (2) A próxima foto só recebia o endereço na hora da entrada (4 s) e era decodificada no meio do crossfade (piscada/atraso); agora vai para a camada escondida aos 1 s e é decodificada com `img.decode()` antes. (3) O botão tinha `backdrop-filter` sobre a foto em movimento (desfoque refeito a cada quadro); removido. A área isola a pintura (`contain: strict`).
- **Voltar da Arena — causa e correção:** as abas (Eventos, Desafios, Perfil) trocavam o endereço com `replace`, apagando o Início da Arena do histórico; o voltar (botão da tela ou do Android, `history.back()`) caía no painel do motorista. Agora o Início é a base: o que se abre a partir dele empilha; trocar de aba substitui (o histórico não cresce); "Início" e o voltar retornam ao Início; só do Início se sai da Arena.
- **Envio de imagens:** o código do app e as regras do repositório foram provados de ponta a ponta nos emuladores (foto de perfil: adicionar, substituir, compactar foto grande; capa pela fila; logo; foto de veículo; comprovante; cartaz; e as negações). Os testes de Storage "não alcançavam o Firestore" por causa das variáveis de proxy do ambiente (não do emulador): `scripts/emulators-exec-clean.mjs` remove-as e os testes passam a valer. A fila da capa não registra mais falha silenciosa: o motivo (ex.: `storage/unauthorized`) aparece no perfil. O CI **nunca** publicou regras do Storage (o alvo `storage` não era aceito) — o fluxo agora aceita `storage`, compara com a produção e confere a permissão entre serviços (`roles/firebaserules.firestoreServiceAgent`) antes de publicar. **Confirmar o estado da produção depende de autorização.**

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

## P0 — etapa 0: linha de base de segurança e compatibilidade (só testes; nada publicado)
Nenhum código do app, do servidor, regra, índice ou configuração de deploy foi alterado nesta etapa. Três scripts fixam o comportamento atual: **BASE** = precisa continuar igual depois das correções (falhar = regressão); **REPRODUZ** = problema da P0 confirmado hoje (cada correção da P0 inverte o seu item no mesmo commit). Item de QA `arena-p0-baseline` (perfis `web` e `release`), com rede restrita ao emulador local (`guard-loopback-network`).

| Script | Ambiente | Cobertura |
|---|---|---|
| `scripts/test-arena-p0-rules.mjs` (Grupo A) | `firestore.rules` reais no emulador | consulta por `invitedIds`; leitura por gestores/criadores; campos de validação editáveis; edições e exclusões legítimas |
| `scripts/test-arena-p0-gaps.mts` (Grupo B) | banco simulado + código real das competições + `productionPorts` | prova PRO forjada, `completedAt` alterado, proposta pendente, alteração material entre empresas, `motoristaId`, >1000 viagens, refazer apuração, valor corrigido pelo Sênior, documentos antigos, idempotência do livro, hashes v1 |
| `scripts/test-arena-p0-pro-paths.mjs` (Grupo C) | emulador + `functions/lib` (callables reais) | Windows ETS2/ATS, Android automação, PRO nativo v3, APK antigo sem horário de captura, envio 3 h depois |

**Problemas reproduzidos (a corrigir nas próximas etapas, cada uma com autorização):**
1. O motorista (e o gestor) alteram 23 campos de prova/horário/veículo da viagem (`simpleAutomation`, `receiptEventKey`, `telemetryEvidenceVersion`, `completedAt`, `completedAtLocal`, `veiculoId`…): uma viagem manual vira "Modo PRO" e muda de período, e passa a contar (A3, B1, B2).
2. Gestores e o criador que não é representante não leem o desafio nem o progresso (A2).
3. Proposta sem resposta trava o desafio: não começa, não expira e o passe fica reservado (B3).
4. Alteração material (horário/critério) entre empresas passa a valer sem nova autorização dos gestores (B4).
5. A varredura busca só `driverId`, `limit(1000)` sem ordem/data: perde viagens antigas com só `motoristaId` e a do período de quem tem >1000 viagens (B5, B6).
6. "Refazer apuração" não reconta (B7); correção de valor pelo Sênior não chega ao placar/livro (B8).
7. Documentos antigos: desafio sem `terms.transport` faz o servidor dar erro; proposta sem `replace` ou resultado sem `contests` derrubam a sala no app (B9).

**Compatibilidade confirmada (BASE):** todos os caminhos PRO gravam `pro_receipt_events` na MESMA transação da viagem, com o mesmo `tripId` e `driverId`; `completedAt = serverValidatedAt` (horário do servidor); `veiculoId` vem da operação; reenvio é idempotente; o livro `competition_trip_ledger` não duplica (gatilho repetido + varreduras, exclusão/restauração); o horário de captura vale até 2 h antes do servidor; hashes v1 dos termos congelados. APK antigo sem horário de captura: a viagem continua registrada, mas não conta em desafios (regra atual "Modo PRO obrigatório").

## P0 — etapa 1: correções (local + emulador; nada publicado)
Cada correção inverte o seu item da etapa 0 para **CORRIGIDO** (mesmo id; passa a exigir o comportamento corrigido). Itens ainda não corrigidos continuam como **REPRODUZ**.

**P0.1 — integridade das viagens (A3.1–A3.3, B1.2, B1.3, B2.1 → CORRIGIDO).**
- Regras: `historico_viagens` ganhou `preservesTripProofAndTime()` no trecho genérico de atualização. Os 23 campos de prova do Modo PRO, horário e veículo/reboque (`completedAt`, `completedAtLocal`, `dataFechamento`, `date`, `dataLancamento`, `simpleAutomation`, `simpleAutomationVersion`, `receiptEventKey`, `telemetryEvidenceVersion`, `telemetryEvidenceTrust`, `automationSource`, `scsTelemetry`, `gtoEntryMode`, `storageReceiptKey`, `source`, `veiculoId`, `vehicleId`, `reboqueId`, `trailerId`, `recordStatus`, `uploadedAt`, `softDeleted`, `cancelado`) só mudam pelo Sênior verificado. Nenhum app (web ou Android nativo) grava esses campos depois do registro. Edição canônica, edição de rota, exclusão e moderação continuam iguais (A4, A3.5).
- Servidor (`tripFactsOf`): uma viagem validada só é "Modo PRO" se `pro_receipt_events/{receiptEventKey}` existir com o MESMO `tripId` e `driverId`. Esse recibo é gravado na mesma transação de `registerCanonicalSimpleTrip` / `registerGtoProReceipt`. Marcas no documento ou recibo emprestado de outra viagem não bastam.
- Horário: `productionPorts.tripEventMs` usa `serverValidatedAt` (imutável pelas regras) como âncora; `completedAt` só entra em viagem antiga sem ele. O horário de captura continua valendo até 2 h antes (B2.2).
- Os caminhos reais continuam contando: Windows ETS2/ATS, Android automação e PRO nativo v3 (Grupo C 7/7). APK antigo sem recibo continua sem contar, como antes.

**P0.2 — leitura pela gestão (A2.1–A2.3 → CORRIGIDO; A2.5–A2.6 BASE novos).**
- No confronto entre **empresas**, a gestão de cada empresa de `companyIds` (até 4) lê o desafio e o progresso por documento (`get`). Isso vale para o dono em `frotas`, para o vínculo ativo de admin/owner em `company_access` e para a conta utilizável, além do gestor criador enquanto continuar gestor. É o que a notificação `COMPETITION_AUTH` abre (`/admin/competicoes/{id}`).
- Continuam sem acesso: empresa de fora, motorista não representante, vínculo revogado, conta suspensa e ex-gestor. Duelos e duplas seguem pessoais. Listar por `companyIds` segue recusado.
- A checagem usa um `get()` por documento (no máximo 9 de 10 por pedido com 4 empresas). A versão completa de `isCompanyManager` repetida 4 vezes passava do limite de 1000 expressões das regras.
- Não há campo novo nem migração; os desafios antigos já são cobertos.

**P0.3 — propostas pendentes (B3.1 → CORRIGIDO; B3.3–B3.5 BASE novos).**
- Prazo da proposta: `proposalDeadline` (`competitionPolicy`) é o menor entre 24 h depois da proposta e 10 min antes do início, considerando o início vigente e o proposto. O prazo fica gravado em `proposal.expiresAtMs`. Proposta antiga sem prazo usa `atMs` + 24 h.
- Proposta vencida sai do desafio sem mudar nada (`lastProposal.status = "expired"`, aviso `COMPETITION_PROPOSAL_EXPIRED`), e o desafio segue a regra normal na MESMA transação: começa, expira ou é cancelado, e consome ou libera o passe pelas regras existentes.
- Isso acontece na rotina a cada 5 min (`advanceCompetition`), na resposta tardia (recusada com "Esta proposta expirou…") e numa nova proposta (substitui a vencida). Repetir não processa de novo: transação + `refKey` nos avisos.
- Com menos de 10 min para o início não dá para propor alteração; depois do início, nem propor nem responder.

**P0.4 — alterações materiais entre empresas (B4.1 → CORRIGIDO; B4.2–B4.3 BASE novos).**
- No confronto entre empresas, uma alteração material aplicada (`isMaterialChange`: horário, critério, meta, teto, carga, reboque, simulador, veículos) apaga as autorizações da versão anterior.
- A gestão de TODAS as empresas recebe `COMPETITION_AUTH` ("Autorize a nova versão") e autoriza de novo pela ação existente (`authorizeRepresentation`). Até lá o desafio fica "convidado" e não começa.
- Mudança só em `transport.notes` mantém as autorizações, copiadas para a nova versão. Troca de representante continua exigindo a autorização da empresa dele, e agora a gestão também é avisada. Duelos e duplas não mudam.

**P0.5 — varredura (B5.2, B6.1 → CORRIGIDO).**
- `syncProgress` busca as viagens por `driverId` E por `motoristaId`, sem repetir a mesma viagem.
- A busca é em páginas de 500 por id do documento: `orderBy(FieldPath.documentId())` + `startAfter`, até 40 páginas por campo, com `truncated` no retorno se passar disso.
- O mesmo padrão de `companyDeletion` usa os índices automáticos e não exige índice composto novo. O emulador não valida índices; confirmar no primeiro uso real.
- O livro também é lido em páginas (antes era `limit(5000)`).
- Viagem fora do período que não está no livro é descartada antes de qualquer leitura extra.
- O livro continua com UMA entrada por viagem (B10.1, B10.2).

**P0.6 — refazer apuração e valor corrigido (B7.1, B8.1 → CORRIGIDO; B7.2, B8.2 BASE novos).**
- "Refazer a apuração" (`resolveContest` com `recompute`) RECONTA as viagens do período antes de recalcular: as confirmadas depois do resultado entram e as que deixaram de valer saem.
- A recontagem só roda para a organização sem conflito de interesse e com a contestação aberta. Fica registrada em `result.recount` e `recounts[]` (quem, quando, `added`/`removed`/`adjusted`).
- "Manter resultado" não reconta. Fora da recontagem, o resultado publicado não muda sozinho.
- Valor corrigido pelo Sênior numa viagem já contada ajusta o placar pela diferença e o livro (`valueAdjustments` guarda de → para).
  - Ao vivo, o ajuste acontece no gatilho e na varredura.
  - Depois do resultado, só com "refazer apuração".
  - Valor acima do teto ou zerado no faturamento retira a viagem.
- Pendência pré-existente (carteira fora do escopo): em evento patrocinado, o prêmio criado no encerramento não é redistribuído se a recontagem mudar os vencedores.

**P0.7 — documentos antigos (B9.1–B9.3 → CORRIGIDO).**
- Servidor: `storedTerms` completa, só na leitura, `transport` ("qualquer reboque") e `vehicles` ("qualquer veículo") de desafios antigos em `judgeTrip`, `vehicleAllowed`, `changedAspects` e na base de `normalizeTerms`. O documento não é regravado e `termsFingerprint` não muda (hashes v1 congelados, B11.1).
- App: `normalizeCompetition` normaliza a proposta (`replace`, `aspects`, `acceptances`, `terms`) e o resultado (`contests`, `standing`, `winnerIds`, `tie`). Proposta e resultado antigos abrem a sala sem erro.

**Situação ao fim da etapa 1:** todos os 18 itens REPRODUZ da etapa 0 viraram CORRIGIDO (Grupo A: 6; Grupo B: 12). Nenhum foi removido. BASE: Grupo A 16, Grupo B 17, Grupo C 7.

## Pendências da solicitação original (fora da P0; não misturar com as correções de segurança)
- **Durações de 30 min, 45 min e 1 h**: hoje o servidor exige no mínimo 1 h (`LIMITS.minDurationMs`); 30 e 45 min pedem novo limite, revisão da carência de conferência (6 h) e da rotina de 5 min.
- ~~**Valor mínimo por viagem**~~ **FEITO (1.0.658)**: `terms.minValueCents` — viagem abaixo do mínimo é desconsiderada (`value_below_min`; no valor exato conta; sem valor lido fica abaixo). Entra no `termsFingerprint` e em `changedAspects` só quando definido (hashes v1 intactos). O app pede o MÍNIMO (no lugar do antigo "máximo"); `valueCapCents` continua sendo lido e aplicado só para desafios/eventos criados antes, e as telas de detalhe mostram os dois.
- **Busca automática de adversários**: reaproveitar a estrutura de convites existente (`invitedIds`, diretório de convites, limite de 5 a cada 30 min) e avisar automaticamente quando um adversário aceitar (`notifications`).
- **Escolha do veículo na criação do desafio**, associada ao desafio (hoje o veículo é escolhido na presença).
