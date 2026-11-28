# NVU PRO — projeto com patch ETS2/ATS ônibus

Código-fonte completo preparado para edição na branch `projeto-1.0.597-modo-pro-audios` do repositório `doisd1399/NVU-PRO`.

## Estado desta entrega

- Base: versão Android **1.0.603 / versionCode 603**, Web **2.3.260**, com os áudios originais do Modo Pro restaurados.
- O patch de OCR do resumo de viagem de ônibus foi aplicado. A atualização de versão para Android 1.0.597 e Web 2.3.254 permanece pendente da validação.
- A versão **1.0.597 ainda não é uma release aprovada**. Nenhum APK novo é apresentado como validado.
- Verificação de 14/11/2026: instalação das dependências concluída; TypeScript aprovado; parser `SCS_SUMMARY_WORDS_PASS 6/6`; OCR real da imagem bloqueado pela indisponibilidade do Chromium. A sequência de validação foi interrompida nessa etapa.
- `npm run qa`, `npm run qa:release` e `npm run qa:gate` precisam de execução integral e atual antes de gerar o APK.

## 1.0.622 — Assistente de voz: interativo × de consulta, volume padrão de 65% e preferências na conta

**O que mudou**

- **Volume padrão de 65% para todos.** Contas novas já começam em 65%. Quem ainda estava em um padrão anterior (20% ou 75%) passa **uma única vez** para 65%; quem tinha escolhido outro valor mantém o seu. A partir daí o volume é da pessoa e fica salvo. (A curva continua perceptual: 65% equivale a cerca de 42% de amplitude.)
- **Dois tipos de assistente** (página Assistente de voz e Preferências):
  - **Interativo** (padrão, como era): fala durante o uso do app — saudação e boletim a cada abertura, avisos e acompanhamento do trabalho.
  - **De consulta**: não fala sozinho; só fala quando a pessoa pede, no botão **Ouvir** da página do assistente (e no "Testar volume"). As **confirmações do Modo Pro continuam falando** nos dois tipos (são o retorno da viagem registrada no jogo); desligar o assistente silencia tudo. Na consulta, os ajustes de fala automática (modo, horário de silêncio, limite por hora, acompanhamento e categorias) ficam desativados com um aviso.
- **Áudio a cada nova abertura.** Cada partida do app é uma abertura nova: a saudação e o boletim tocam de novo (antes, reabrir em menos de 30 minutos reaproveitava a sessão e ficava mudo). Voltar ao app depois de **3 minutos ou mais** fora também é uma nova abertura; voltas mais rápidas não repetem. No tipo de consulta nada disso fala sozinho.
- **Escuta manual sempre à mão**: o botão Ouvir da página funciona nos dois tipos e, na consulta, fica sempre visível.
- **Ajustes salvos**: cada alteração (volume, voz, tipo, modo, limites, categorias…) é salva na hora no aparelho **e na conta** (`assistantSettings/{uid}`), para acompanhar a pessoa em outro aparelho ou depois de reinstalar o app; a cópia mais recente vence e falha de rede nunca atrapalha. **A cópia na conta só passa a funcionar depois de publicar as regras do Firestore** (sem elas, o app continua salvando no aparelho).
- Android: o volume padrão de reserva do áudio nativo também passou para 65%.

**Testes**: `scripts/test-assistant-types.mts` (15 cenários, com checagem por mutação), ajustes nos testes de voz existentes, regras de `assistantSettings` no emulador (`test-assistant-events-emulator.mjs`) e a interface em Chromium (`test-voice-situation-ui.mjs`). **Não testado em aparelho real.**

## 1.0.621 — Conquistas (motorista e empresa), metas, histórico de classificação confirmado e aviso do assistente

**O que há de novo**

- **Seção Conquistas** no Painel do motorista (menu) e **bloco público no perfil** do motorista e da empresa (qualquer pessoa logada vê; só o servidor grava). 14 conquistas de motorista e 13 de empresa, cada uma com **níveis** (Bronze, Prata, Ouro…) e a data de cada nível: estrada (viagens, operações, maratona, parceiro, veterano), pontualidade, constância (dias seguidos) e metas, e ranking (Top 10, pódio, líder).
- **Metas do dia, da semana e do mês**, que acompanham o ritmo recente da pessoa (degraus fixos, sempre um pouco acima do ritmo) e ficam **congeladas ao começar o período**; bater a meta conta uma vez e vira conquista. Semana de domingo a sábado, mês do calendário, dias no horário de Brasília.
- **Histórico desde o início da carreira**: uma carga única (`rebuildAchievementsCallable`, só Senior, `dryRun` por padrão) refaz o perfil lendo as viagens e os trabalhos antigos na ordem cronológica, com a data real de cada nível. O que vem da carga é marcado como **retroativo** e **nunca é anunciado**.
- **O assistente avisa sozinho** quando um nível novo é desbloqueado: "Confira, você desbloqueou uma nova conquista." Só desbloqueio **novo e confirmado pelo servidor** (a abertura do app é só referência), uma vez, vários ao mesmo tempo viram um único aviso, nunca o histórico importado, respeitando assistente/acompanhamento desligados e a nova categoria **Conquistas** nas preferências. A frase **ainda não tem MP3**: aparece como aviso de texto na tela (com "Ver" levando ao perfil) e **não é falada por outra voz**; quando o MP3 for gravado, passa a ser falada e continua aparecendo.
- **Histórico de classificação semanal e mensal** (ranking e perfis): mostra só o **período atual (parcial)** e **períodos já encerrados com classificação confirmada**; nunca um período que ainda não começou, e o seletor de datas do Ranking não aceita datas futuras.

**Servidor (publicado em produção em 24/11/2026)**: gatilhos `updateAchievementsOnTripWrite` e `updateAchievementsOnJobWrite` (idempotentes por livro-razão, aceitam correção de viagem sem retirar o que já foi conquistado), `achievementRankingTick` (prêmios de ranking a partir dos agregados **consolidados** de períodos fechados, com mínimo de participantes) e `rebuildAchievementsCallable`. Regras novas em `firestore.rules` (`achievement_profiles`). Publicar exige `--force` por causa de `failurePolicy` nos gatilhos novos. Os prêmios de ranking levam a **data do fim do período** (e só são "novos", anunciáveis, se o período fechou há menos de 3 dias).

**Testes**: motor (`test-achievements-engine`), emulador do Firestore (`test-achievements-emulator`: gatilhos, correção, parceria, carga do histórico sem anúncio, ranking, regras), tela (`test-achievements-ui`), assistente (`test-achievement-assistant`, com checagem por mutação), histórico confirmado (`test-ranking-history-confirmed`) e perfil/ranking em Chromium (`test-profile-ranking-ui`). **Não testado em aparelho real.**

## 1.0.620 — Modo Pro: bolha temporária junto da permanente e guia da permissão

**Como cada bolha funciona (resultado da revisão do código)**

- **Bolha permanente**: o motorista liga "Sobrepor a outros apps" para a NVU. A bolha fica sempre disponível, mas **a cada viagem finalizada o Android pede de novo a autorização de captura** do recebimento (consentimento de uso único).
- **Bolha temporária**: **uma** autorização de captura de tela vale para todo o Modo Pro; enquanto a captura vive, o Android empresta a sobreposição à NVU (sem liberar configurações restritas) e o recebimento de cada viagem é lido **na mesma captura, sem novo pedido**. Termina ao encerrar o Modo Pro (botão da notificação) ou quando o Android encerra a captura.

**O que mudou**

- A **bolha temporária agora aparece e funciona também com a permanente ativada** (antes o cartão sumia e, se tocado, o app pulava a captura). Ela é pedida de propósito (`allowPersistentOverlay`), então o motorista tem um único pedido por sessão em vez de um por viagem.
- **Permissão permanente e temporária deixaram de se confundir.** Enquanto a captura vive, o Android responde "pode sobrepor" sem distinguir a causa; o app passou a guardar a permissão real do motorista lida quando **não** há captura. Com isso: o status "permanente pronta" é verdadeiro mesmo com a captura ativa, e **ao fim da captura a bolha permanente continua** (antes ela sumia). O motorista é avisado: "Captura única encerrada. O Android pedirá autorização ao finalizar a viagem."
- Diálogo do Modo Pro: duas bolhas sempre visíveis, com situação ("Pronta", "Requer liberar no Android", "Captura ativa") e o que cada uma exige; sem códigos internos (`OVERLAY_OK`, `DENIED`…) e sem o botão "Ver resultado" que escondia o resultado; mensagens claras para recusa/falha, apontando a outra bolha.
- **Guia da bolha permanente** (a ordem é imposta pelo Android 13+: tentar o interruptor → Informações do app › ⋮ › "Permitir configurações restritas" → ligar): um só diálogo com os passos marcados (feito/atual/pendente), **lembra até onde o motorista foi** (retoma em vez de recomeçar), só mostra o passo de configurações restritas no Android 13+, orienta o caso em que a opção não aparece no menu e **termina sozinho** quando o Android libera.
- Ao voltar do Android com a permissão liberada, o diálogo **inicia o Modo Pro sozinho** (contagem de 3 s com "Cancelar"); antes era preciso reabrir Iniciar trabalho › Modo pro › bolha permanente.
- Restrições respeitadas: o app **não tenta contornar** as configurações restritas (nenhum AppOps, acessibilidade ou comando); a liberação continua sendo decisão do motorista na tela do Android.

**Testes**: `ProOverlayAuthorizationPolicyTest` (12) e `ProOverlaySetupPolicyTest` (10) (JUnit); `scripts/test-pro-bubble-choice.mjs` (26 verificações do contrato); `scripts/test-pro-bubble-dialog.mts` (diálogo real em React DOM sobre uma ponte Android simulada). **Não foram testados em aparelho real** — o comportamento do Android (empréstimo da sobreposição durante a captura, o menu de configurações restritas) segue como observado antes e precisa de conferência no celular.

## 1.0.619 — Cancelar na Central um trabalho de campanha encerra também a campanha

- **Regra nova** (servidor, `closeRewardOnJobCancel`): quando a empresa cancela na Central um trabalho que foi designado por **campanha de recompensa**, a **oferta** ligada a ele deixa de valer e a **campanha** que ficou sem nenhuma oferta aberta é **encerrada** (motivo "trabalho cancelado"). O motorista recebe o aviso "Campanha encerrada".
- Campanha com **outros motoristas ativos continua** para eles (só a oferta do trabalho cancelado termina; quando o último trabalho for cancelado, a campanha encerra). **Pagamentos já gerados e ganhos já registrados não são tocados.**
- Vale para qualquer caminho que cancele ou retire o trabalho (Central, Painel Sênior, remoção da frota); é idempotente: oferta já recusada/encerrada não é reescrita, então "recusar", "encerrar campanha" e remoção não geram efeito duplo.
- **Precisa publicar a função** `closeRewardOnJobCancel` (nova) para valer em produção. Teste: `scripts/test-reward-job-cancel-emulator.mjs` (5 cenários, fluxo real no emulador).

## 1.0.618 — Assistente: layout por papel, botões discretos, preferências por contexto e dicas

- **"Ligue o assistente para ouvir" com ele ligado**: o aviso estava *adiado* ("Estou ciente"), a revalidação o descartava antes de tocar e o sistema respondia "desligado" para qualquer descarte. Agora um item que a pessoa está vendo e pediu para ouvir continua válido, e o motivo é dito corretamente (desligado × em pausa × aviso que mudou antes de tocar).
- **Layout com a cara de cada papel**: a **empresa** tem um painel (Em andamento · Aguardando início · Prazo vencido · Decisões) e os trabalhos com barra de progresso e informações em colunas (Responsável, Prazo, Previsão); o **motorista** tem o cartão da própria operação (progresso, prazo e o ritmo necessário × o seu ritmo).
- **Textos alinhados e organizados** no andamento: situação, título, progresso e informações em colunas; **botões discretos** (tonais, azul-petróleo, sem preenchimento forte), consulta selecionada só com tom mais forte.
- **Preferências por seção**: Voz e volume · Quando falar · um cartão por contexto de aviso (a empresa vê Prazos, Trabalho parado, RH, Parcerias e pagamentos, Ranking; o motorista não vê RH), cada um com liga/desliga, volume próprio e exemplo · Histórico.
- **Dicas com utilidade real** (dispensáveis, só com dados já carregados): empresa — prazos apertados nos últimos 30 dias, ritmo exigido acima do habitual, aviso adiado que continua vencido, equipe livre; motorista — ritmo para cumprir o prazo, plano do trabalho recebido, registros ainda não enviados, histórico de prazos; mais dicas de recurso do assistente (aparecem depois das de dados).
- Testes: `scripts/test-assistant-overview.mts` (37 cenários) e `test-voice-situation-ui.mjs` atualizados.

## 1.0.617 — Assistente refinado: situação clara, recomendação principal e ações concretas

- **Inconsistência corrigida**: ao marcar "Estou ciente"/adiar um aviso de prazo vencido, a visão da empresa passava a dizer "Nenhum trabalho em atenção" (o adiamento escondia o cartão da contagem) e a pendência chegava a ser marcada como "resolvida". Agora **adiar muda só o aviso**: o resumo continua contando o prazo vencido e a pendência segue ativa. Empresa e motorista usam **a mesma regra oficial** (`isOverdueWork`/`isReadyWork`), que reavalia prorrogação, cancelamento, finalização, dados sem confirmação e carregamento incompleto.
- **Interface**: resumo compacto + **uma recomendação principal** + até **duas** pendências secundárias + o resto em "Ver mais". "Assistente ligado" virou um controle de uma linha com a **engrenagem** de preferências; as abas duplicadas saíram (só as três consultas); a situação detalhada (cobrar, adiar, resumo do período) abre sob demanda.
- **Texto natural** com dados reais: "BLS - 30 está com o prazo vencido. · 5 de 12 viagens confirmadas; faltam 7. · [Revisar BLS - 30]". Percentuais de tempo (ex.: 254,4%) ficam internos; plural e formato corretos ("1 trabalho", "7 viagens", "41,7%"); carregamento aparece à parte ("Atualizando candidaturas…"), nunca dentro da frase de resultado.
- **Consultas com conteúdo próprio** — Empresa: *O que aconteceu?* (mudanças desde a última consulta válida), *Como está a empresa?* (situação atual; resultados das últimas 24 h separados e rotulados), *O que precisa de mim?* (decisões por prioridade). Motorista: *Novidades do trabalho*, *Andamento atual*, *Próxima ação*.
- **Recomendações com ação específica**: trabalho em atenção (operação, responsável, progresso, prazo), aguardando início, motoristas sem designação (+ fila só quando os dados mostram trabalho sem responsável), meta atingida, acerto pendente (abre o acerto), proposta (abre a proposta; "perto do vencimento" só se o registro trouxer a validade), conferir trabalho recebido, finalizar.
- **Resolvidas só com confirmação**: ranking é informativo; sumiço temporário de dados, fonte ainda carregando ou dado local não confirmado não resolvem.
- **Reprodução**: situação → frase aprovada → MP3 da voz escolhida, fila única, frases distintas (várias pendências do mesmo tipo falam uma vez), revalidação antes de tocar, sem repetir o que acabou de ser falado e sem TTS substituto; sem gravação compatível, fica só o texto (lista no relatório).
- Testes novos: `scripts/test-assistant-overview.mts` (27 cenários) e a interface em `scripts/test-voice-situation-ui.mjs`/`test-voice-ui.mjs` atualizada.

## 1.0.616 — Internet fraca não trava mais em "Não foi possível confirmar seu vínculo" / "Pendências"

- **Causa**: com internet fraca ou instável, o login esperava até 12 s por uma série de leituras feitas **em fila** e, se passasse disso, marcava a identidade como falha **e ignorava o resultado quando ele chegava depois**; a conta ficava presa em "Não foi possível confirmar seu vínculo". Além disso, a tela **Pendências** tratava a resposta vazia do **cache local** como se fosse do servidor e dizia "Nenhuma inscrição ou cadastro pendente" (sem botão para tentar de novo), e a recuperação automática da sessão fica pausada nessas telas. Os dados no servidor estavam corretos (todas as contas têm vínculo ativo).
- **Correções**: as leituras do login agora rodam **em paralelo**; um resultado tardio **volta a "concluído" sozinho**; Pendências só diz "nenhuma pendência" quando o **servidor** confirmou (senão mostra "Confirmando seu vínculo" com **Tentar novamente**); as telas de Pendências e de seleção de perfil **tentam de novo sozinhas** ao voltar a conexão e a cada 10 s (até 8 vezes); corrigida também a ordem dos hooks em Pendências (quebrava quando os vínculos chegavam).
- Testes novos: `scripts/test-weak-network-session.mjs` e novo cenário em `scripts/test-personal-area-ui.mts` (navegador). Mudança só no aplicativo; nada a publicar no servidor.

## 1.0.615 — Assistente inteligente: três consultas com memória e diário de acontecimentos

- **Três consultas** na página do Assistente (aba padrão "Consultas"): **O que aconteceu?**, **Como está o andamento?** e **O que faço agora?**. Cada item traz o **fato confirmado**, o **motivo da prioridade**, a **ação direta** (revalidada ao abrir) e a **condição que confirma a resolução**. Até 3 itens por consulta; o resto fica em "Mais novidades".
- **Memória por contexto** (pessoa + papel + empresa + simulador): última referência válida, o que já foi apresentado, áudios concluídos/interrompidos e pendências (ativa / adiada / resolvida / substituída). Abrir o app **não consome** novidades; apresentar 3 **não marca** as demais como apresentadas; a referência só avança quando nada sobra.
- **Diário no servidor** (`assistantEvents`, gravado pelo gatilho `recordAssistantJournal`): atribuição, início, conclusão, cancelamento, recusa e troca de prazo, com ids determinísticas (repetir é inofensivo) e cobertura declarada (`assistantEventCoverage`). Trabalho criado e concluído durante a ausência aparece mesmo assim, também pelos registros já carregados.
- **Continuidade entre aparelhos** pela coleção `assistantMemory` (referência máxima, união dos apresentados, pendência resolvida em outro aparelho vence). Adiamentos continuam locais de propósito.
- **Voz**: usa só as frases aprovadas e os MP3 existentes, na fila única, com revalidação antes de tocar; o Modo Pro tem prioridade. Item sem frase aprovada fica só em texto.
- **Pendente de publicação** (precisa de autorização): função `recordAssistantJournal`, regras do Firestore e dois índices. Sem isso o app funciona só com os registros que carrega (diário e sincronização entre aparelhos ficam desligados, sem erro).
- Testes novos: `scripts/test-assistant-briefing.mts` (28 cenários) e `scripts/test-assistant-events-emulator.mjs` (gatilho + regras no emulador).

## 1.0.614 — Ícone de carregando em toda ação e saída da frota cancela campanhas

- **Ícone de carregando**: um pequeno círculo girando, discreto, fixo no topo e centralizado (na altura da barra do app, acima de janelas e menus). Aparece quando qualquer ação espera o servidor (excluir, editar, confirmar, enviar, designar, aprovar…): chamadas de função, gravações no banco e envios de arquivo. Só aparece se a espera passar de ~0,2 s (ação rápida não pisca) e fica ao menos ~0,5 s; sem rede não fica preso; erro continua chegando a quem chamou. Leituras de fundo (ranking, filas) não acendem o ícone.
- **Motorista removido ou que sai da empresa**: além de cancelar as operações abertas (já feito), agora as **ofertas de campanha de recompensa** dele nessa empresa (esperando resposta ou aceitas) são canceladas, o contador de aceitos da campanha é ajustado e a campanha que ficou sem nenhum motorista ativo é encerrada. Pagamentos já gerados e ganhos já registrados não são alterados. Vale para "Remover da frota" (gestão e Painel Sênior) e para "Sair da empresa".
- Aviso de foto do veículo agora abre direto a operação em andamento também pelo sino do app.
- Testes novos: ícone (unidade e navegador real) e saída/remoção com recompensas (emulador, 3 cenários).
- Correção vinda dos testes: o relógio do ícone chamava `setTimeout` como método (erro "Illegal invocation") — corrigido antes da entrega.

## 1.0.613 — Fotos no Ranking, aviso de foto do veículo e mais velocidade

- **Ranking/chat/perfis**: fotos antigas guardadas dentro do cadastro (formato `data:image`) não chegavam à lista pública e apareciam só como iniciais (caso do 2º colocado). O servidor agora as converte em arquivo no Storage e usa o link; as 10 fotos nessa situação entram no backfill. (Fotos que são só a do Google continuam como iniciais por regra do app.)
- **Foto do veículo**: ao começar uma operação sem foto do veículo, o motorista recebe **um aviso** (no app e push) — "Adicione a foto do veículo" — que abre a operação. Quem já está em operação sem foto vê um cartão no painel com **Adicionar foto** / **Depois**.
- **Velocidade**: salvar pastas de contratos/veículos/reboques grava tudo ao mesmo tempo; o Painel Sênior acorda as funções de ler perfis, remover e suspender ao abrir; chat sem misturar mensagens pendentes entre conversas.
- Testes novos: foto antiga → Storage (emulador), aviso de foto do veículo (emulador), destino da notificação.

## 1.0.612 — Ações mais rápidas e estáveis

- **Chat**: ao tocar em Enviar a mensagem aparece na hora ("Enviando…") e a caixa esvazia; se falhar (sem rede, limite), a mensagem fica na conversa com **Tentar de novo** / **Descartar**, sem perder o texto. Medido no navegador de teste: toque → mensagem visível em ~50 ms.
- **Assistente de voz (Android)**: pedido seu ("Ouvir"/resumo/exemplo) e boletim logo após a saudação não esperam mais o intervalo de 8 s entre falas automáticas; a configuração do áudio nunca trava a fala por mais de 1,5 s.
- **Editar perfil (empresa e motorista)**: logo/foto e capa sobem ao mesmo tempo, as empresas do grupo são atualizadas em paralelo, simuladores adicionados e desativados juntos.
- **Designar trabalho**: confirmação "Trabalho encaminhado." ao concluir.
- **Partida a frio**: o chat e o ranking do assistente "acordam" a função ao abrir a tela (um ping por função, no máximo a cada 10 min, só com o app visível). Funções do servidor (precisam de publicação autorizada): envio do chat com leituras em paralelo e `getOperationalQueues` respondendo ao ping de aquecimento.

## 1.0.611 — Situação inteligente e assistente de voz mais discreto

- **Situação agora, ações por tipo**: trabalho vencido, sem avanço, com prazo curto ou com risco → **Cobrar** (mensagem pronta) e **Ver trabalho**; pronto para finalizar → Ver trabalho; motorista sem trabalho → **Designar trabalho** (abre a designação com o motorista já escolhido); candidatura → Analisar candidatura; proposta de parceria → Responder proposta; pagamento → Pagar. Trabalho **seu** não oferece "Cobrar" (não há a quem cobrar) e avisa "Este trabalho é seu".
- **Cobranças lembradas**: depois de cobrar, o cartão mostra "Cobrado há 35 min · sem avanço desde então" e o botão vira "Cobrar de novo". Com **duas cobranças sem avanço** o app sugere **Reatribuir trabalho**.
- **Adiar com sentido**: nos trabalhos, "Até avançar" (volta sozinho quando o motorista avança, com limite de 6 h); pronto para finalizar, "Daqui 30 min"; RH, propostas e pagamentos, "Daqui 2 h".
- **Cobrar todos**: com 3 ou mais trabalhos na mesma situação aparece "Cobrar todos"; cada motorista recebe uma mensagem própria, depois de uma confirmação (até 15 por vez).
- **Urgência real**: a lista ordena por gravidade e tempo; quem acabou de ser cobrado e segue parado desce por 30 min.
- **Assistente de voz — Configurações**: **Testar volume** (também ao soltar o controle), **volume máximo**, **volume por categoria**, **horário de silêncio** (só avisos críticos e confirmações do Modo Pro), **limite de falas automáticas por hora** (padrão 12), **Respeitar o celular** e **Últimas falas** (por que falou). Na Situação, **Resumo agora** em vez de falar sozinho.
- **Android**: não fala em chamada; no silencioso, vibrar ou Não perturbe só as confirmações do Modo Pro; usa foco de áudio que **abaixa a música** dos outros apps; entrada suave da voz (sem estalo); volume por fala vindo do app.
- **Níveis dos MP3 medidos**: os 550 arquivos já estão uniformes (mediana −18,6 LUFS, todos dentro de ±1,5 LU, picos até −1,8 dBFS); por isso não foram reprocessados.
- **Painel Sênior**: botão "Ver perfil" dos funcionários no mesmo estilo e ao lado de "Ações".
- Testes: unitários de situação (26) e do controlador de voz (32), Java nativo (36 verificações com chamada, silencioso, Não perturbe, foco e fade), navegador da página do assistente e QA completo.

## 1.0.610 — Perfil do motorista com fotos, volume do assistente e Painel Sênior

- **Perfil do motorista aberto pelo ranking ou pelo chat**: a página completa (dados privados da empresa) só abre para a empresa **atual** do motorista. Antes, um vínculo antigo ou paralelo (ex.: ainda membro da DC, mas hoje na Tijoleira) trocava o perfil por uma visão de outra empresa, sem capa nem veículo e com números diferentes do card. Agora mostra a mesma coisa do card: capa, veículo atual, ganhos e viagens do ranking e a empresa atual.
- **Volume do assistente**: o valor escolhido (0–100%) agora segue curva perceptual (amplitude = valor²). 20% passa de −14 dB para −28 dB; 100% continua no máximo. Vale para o áudio no app e no Android.
- **Situação agora**: botões dos cartões em duas linhas organizadas (Abrir / Enviar mensagem; Estou ciente / Daqui 1 h), mesma largura, altura de toque confortável e texto centralizado.
- **Painel Sênior**: busca por nome de motorista ou empresa e botão **Ver perfil** nas empresas, nos funcionários e no detalhe da empresa, com voltar para a tela anterior do painel. A busca por nome depende dos perfis públicos com `searchKeys` (perfis antigos aparecem depois da próxima gravação ou de um preenchimento único).
- Testes: `npm run qa`, e2e de perfis com vínculo paralelo (`npm run verify:e2e:profiles`, 12 cenários), `voiceGain` e geometria dos botões da Situação.

## 1.0.609 — Perfis iguais à página real, chat entre todos e voltar correto

- **Perfis**: empresa e motorista de qualquer empresa abrem na **mesma página** do perfil real (capa, logo/foto, Resumo do período, veículo atual, Estatísticas) em modo leitura, a partir do ranking, do chat e do diretório. Os números vêm do ranking e os dados do perfil público, que qualquer usuário pode ver. O gestor continua abrindo a página completa e editável dos próprios motoristas e da própria empresa.
- **Ranking**: o card da empresa mostra a **capa da empresa** (estilo do veículo atual do motorista) e a descrição; "Ver perfil" e "Mensagem" funcionam para motorista e empresa.
- **Resumo do período (empresa)**: a capa não aparece mais repetida embaixo; ela fica só no topo, ao lado do logo.
- **Chat entre todos**: motorista↔motorista, motorista↔empresa (qualquer uma), empresa↔motorista e empresa↔empresa, sem exigir vínculo. Busca por nome no diretório (`searchKeys` nos perfis públicos). Limite de 20 mensagens por minuto e de 15 conversas novas por hora por pessoa.
- **Avisos e push a cada mensagem**: cada mensagem nova atualiza o aviso da conversa no app e dispara um push por destinatário (gatilho `pushOnChatMessageCreated`, chave de deduplicação por mensagem, mesma tag por conversa).
- **Voltar**: o chat aberto pelo perfil ou pelo ranking volta para onde você estava; o ranking reabre o card e mantém filtros, aba e busca da lista ao voltar.
- **Imagens e desempenho**: cópia local dos perfis públicos (mostra na hora e confirma no servidor), avatares do chat com cache e pré-carregamento do perfil ao abrir o card ou a conversa.
- **Precisa publicar**: função `sendChatMessage` (nova política), novo gatilho `pushOnChatMessageCreated`, `pushOnNotificationCreated` (ignora avisos de chat) e as projeções públicas com `searchKeys`. Nada foi publicado ainda. Perfis antigos só aparecem na busca depois da próxima gravação do perfil, ou após um preenchimento único autorizado.
- Testes: `npm run qa` (61 verificações), emulador `npm run verify:chat` (12 cenários), `npm run verify:e2e:profiles` (11) e `npm run verify:e2e:chat` (9) no app real com Chromium e emuladores.

## 1.0.608 — Perfis, ranking entre empresas e RH

- **Perfil**: o botão de perfil do chat abre a página de perfil do motorista ou da empresa parceira (nova página `/admin|driver/empresa/:id`, com resumo do período vindo do ranking).
- **Chat**: ações do contato em um card compacto só com ícones (perfil e mensagem); mensagem entre empresas disponível a gestores.
- **Ranking**: o card do participante tem "Ver perfil" (e "Mensagem" quando permitido); o ranking entre empresas agora abre o card da empresa.
- **RH**: contador de pendências no botão de Recursos Humanos; removidos "veículo principal/secundário" da análise de candidatura.
- **Notificações (correção)**: a empresa não recebia aviso de nova inscrição no RH, pedido de entrada e pedido de trabalho, porque o app do candidato/motorista tentava gravar o aviso em nome dos gestores e a regra do Firestore (corretamente) recusa. Agora o servidor cria esses avisos (gatilhos `noticeManagersOn*`, ids idênticos aos do app, sem duplicar). Avisos de parcerias, recompensas e pagamentos eram gravados com `targetProfile: "admin"` e o app os tratava como de motorista (o gestor só via o push): o app agora aceita "admin" como corporativo. **As funções novas precisam ser publicadas** (`firebase deploy --only functions:noticeManagersOnRecruitmentApplication,functions:noticeManagersOnJoinRequest,functions:noticeManagersOnJobDemand`); teste: `npm run verify:notices`.

## 1.0.607 — Página do assistente, Chat e diretório
- **Página do Assistente de voz** (`/admin/assistente` e `/driver/assistente`), no mesmo padrão da Central de gestão (título e descrição centralizados, empresa e simulador): liga/desliga, **Situação** (com indicador) e **Configurações**. O menu flutuante agora só tem dois atalhos: **Assistente de voz** e **Chat**.
- **Chat** (`/admin/chat`, `/driver/chat`, conversa em `/chat/:id`): conversas empresário ↔ motorista e empresa ↔ empresa, com **Diretório** (busca, **Perfil** e **Mensagem**). Motorista só conversa com a própria empresa; gestor com seus motoristas e com outras empresas; motorista ↔ motorista não existe.
- **Cobrar motorista virou mensagem:** em "Situação", **Enviar mensagem** abre um texto sugerido e editável; o motorista lê no chat (mensagem marcada com o trabalho, atalho para abrir) e recebe um aviso que abre a conversa.
- **Segurança:** conversas e mensagens só são gravadas pela função `sendChatMessage` (valida vínculo ativo, limite de 20 mensagens por minuto, texto até 1000 caracteres, até 20 destinatários). O app só lê a própria caixa e zera o contador de não lidas. Regras novas do Firestore.
- **Precisa publicar:** função `sendChatMessage` e as **regras do Firestore**; sem isso o chat mostra "ainda não disponível". Nada foi publicado ainda.
- Testes: QA `chat-client`, `chat-ui` (Chromium), `voice-*` atualizados; emulador `npm run verify:chat` (9 cenários, função + regras).

## 1.0.606 — Assistente: painel limpo, Situação agora específica e novas funções
- **Volume padrão 20%.** Quem ainda estava no padrão antigo (75%) passa para 20% uma única vez; quem já tinha ajustado outro valor não muda.
- **Painel do menu limpo:** só cabeçalho (liga/desliga, voz e modo), dois botões — **Configurações** e **Situação agora** (com um indicador de quantos pontos pedem atenção) — e um botão de parar só enquanto o assistente fala. Ambos abrem em telas inferiores próprias.
- **Situação agora específica:** um cartão por trabalho/item com quem é o motorista, há quanto tempo está parado ("Parado há 5 h 20 min, último avanço 14:12"), quantas entregas faltam, prazo, previsão pelo ritmo real e botão **Abrir** direto no trabalho. Candidaturas, propostas, pagamentos e motoristas sem trabalho (com o tempo livre) também têm cartão próprio. Nenhuma causa é inventada; sem carimbo do servidor o app não afirma "último avanço".
- **Novas funções:** previsão de entrega e **risco de atrasar** (aviso antecipado); **Estou ciente** (24 h) e **Daqui 1 h** por item (também silenciam a fala); **liga/desliga por categoria** (Prazos, Parado, RH, Parcerias e pagamentos, Ranking — só afeta a voz); **resumo de hoje / 7 dias** do empresário; **Cobrar motorista** (notificação ao motorista de um trabalho parado/atrasado, no máximo 1 a cada 2 h por trabalho).
- Se algo ficou silenciado, o boletim **não diz "empresa em ordem"**. Horário de silêncio não foi feito (não solicitado).
- **Precisa publicar a função `nudgeDriverAboutWork`** para o botão Cobrar motorista funcionar; sem ela o botão mostra "recurso ainda não disponível" e o resto funciona igual.
- Testes: QA `assistant-situation`, `driver-nudge-contract`, `voice-situation-ui` (Chromium); emulador `npm run verify:driver-nudge` (6 cenários).

## 1.0.605 — Áudios do boletim integrados (414/414)
- Os 66 MP3 das 33 frases do boletim (motorista: no prazo, adiantado, deu andamento, prazo próximo, parado, retomou, 8 conclusões; empresário: situação + 7 ações) estão no app, nas duas vozes. Validação automática de texto, voz, velocidade, hash e formato; **sem revisão auditiva humana** ainda.
- Sem mudança no servidor. Testes de conclusão, retomada e boletim ajustados para o catálogo completo; a reserva (frase antiga) continua testada por simulação.

## 1.0.604 — Ranking no assistente sem abrir a tela (servidor)
- Nova função `getRankingStanding` (nas duas regiões, **somente leitura**): devolve a posição do **próprio** motorista (ou da empresa, só para quem a administra) no agregado oficial da semana atual. Não devolve nomes, valores nem a lista. Agregado com mais de 6 h, sem carimbo ou incompleto = sem posição (o assistente fica em silêncio sobre ranking).
- O app lê **uma vez por abertura** (Central ou área do motorista) e entrega ao assistente como observação própria (`srv:`), que nunca é comparada com a posição da tela. O áudio de ranking continua qualitativo.
- **Precisa publicar a função `getRankingStanding`** para valer; sem ela o app segue como na 1.0.603 (silêncio sobre ranking até abrir a tela de Ranking).
- Testes: QA `ranking-standing-policy` e `ranking-standing-client`; emulador `npm run verify:ranking-standing`.

## 1.0.603 — Boletim do assistente (incentivo e estado, sem números no áudio)
- O assistente **fala sozinho**, sem botões de ouvir: boletim ao abrir o app, mudanças de estado e conclusão. Os números ficam na tela ("Situação agora"); o áudio é universal e qualitativo.
- **Motorista:** no prazo, adiantado, deu andamento (máx. 1 a cada 30 min, só em bom estado), prazo próximo, parado e retomou; ao finalizar, frase de **conclusão** antes do prazo / no prazo / fora do prazo / sem prazo comparável.
- **Empresário:** ao abrir a Central, **uma vez por abertura do app** (abertura = app aberto do zero ou depois de 30 min fora): situação da empresa + **uma** ação prioritária, com a tela já filtrada. "Em ordem" só com todas as fontes carregadas; os pagamentos pendentes são lidos uma vez (até 25 documentos).
- 33 frases novas aprovadas (66 MP3) aguardam gravação: até chegarem, o app usa a frase atual equivalente ou fica em silêncio. `COMO-GERAR.md` (pacote de áudios) e `scripts/merge-context-audios.mjs` fecham o ciclo.
- Ranking no áudio só qualitativo (subiu, caiu, pódio, líder), e só quando a tela de ranking/perfil já calculou a posição oficial.
- Testes: `context-bulletin`, `context-merge-audios` e os de voz anteriores. Detalhes em `docs/ASSISTENTE-CONTEXTUAL.md`.

## 1.0.602 — Assistente contextual de voz
- 174 frases × 2 vozes (348 MP3) do pacote de produção, ligadas a trabalho, prazo, empresa, RH, parcerias, carteira e ranking **reais**, sobre o canal único de voz (os 98 áudios originais e as confirmações do Modo Pro permanecem intactos).
- Memória persistente por conta/papel/empresa/simulador, primeira carga silenciosa, marcos 25/50/75/90/meta (salto fala só o maior), prazo curto/crítico/vencido, falta de avanço e retomada, mensagens combinadas só com fatos confirmados, ranking comparável (empate, virada de período e primeira observação sem falsa subida/queda).
- Controles no painel do assistente: Ouvir meu trabalho, Ouvir situação da empresa, Ouvir meu ranking, O que precisa de atenção, Parar reprodução, com os detalhes que justificam cada fala e "Abrir" já filtrado.
- Documentação: `docs/ASSISTENTE-CONTEXTUAL.md`. Testes: `context-assets`, `context-selector` (63 cenários), `context-assistant`, `context-playback`, `context-runtime` e o teste Java de voz.
- **Não validado em aparelho real** (Android físico, simuladores, Windows): ver "Pendente" no documento.

## 1.0.601 — Viagens circulares (ônibus de turismo) e pagamento de Parcerias
- **Viagem circular recusada:** o servidor recusava toda viagem com origem igual ao destino (`invalid-argument: Rota inválida.`), o que bloqueava os passeios de ônibus de turismo do jogo (ex.: Saragoça → Saragoça). A regra foi removida do registro da viagem e da evidência de telemetria do Windows; origem ou destino vazios continuam recusados. A pendência antiga agora é explicada ("versão antiga do servidor recusou a rota") e pode ser reenviada com o comprovante preservado. Teste: `scripts/test-circular-route-trip.ts`.
- **Pix de quem recebe (Parcerias):** com valor do acordo, a executora informa a chave Pix **ao aceitar** a oferta (ou usa a da oferta/a salva da empresa). Também dá para cadastrar a chave da empresa **antes**, na Carteira, e informá-la pela oferta antes de aceitar. A contratante recebe a chave no aviso do aceite.
- **Comprovante com valor exato:** a contratante é orientada a pagar exatamente o valor que o app informa. O comprovante com valor diferente não é aceito (sem "confirmar mesmo assim"). Comprovante conferido **confirma o recebimento** automaticamente; se o app não conseguir ler o valor, a executora confirma.
- **Caixa da prestadora:** o dinheiro real do acordo entra no caixa da empresa que prestou o serviço (registro `cash` na parceria quando liquidada); a contratante registra o investimento.
- **Servidor:** `respondPartnershipOffer`, `setPartnershipPix`, `settlePartnershipPayment` e a nova `setCompanyPartnershipPix` precisam ser publicadas para valer.
- Testes: `scripts/test-partnership-pix-proof.mts` (QA `partnership-pix-proof`) e 17 cenários de emulador em `scripts/test-partnerships-emulator.mjs`.

## 1.0.600 — Moeda do jogo: ETS2 em euro (€), ATS em dólar (US$)
- **Sintoma:** com o ETS2, o Ranking Global mostrava "—" no lugar dos ganhos, a Central de gestão mostrava "R$ 0,00" e o lançamento pedia "Valor ganho (R$)".
- **Causa raiz:** o registro compartilhado de moedas por simulador (`functions/src/simulatorCurrencyRegistry.ts`, usado pelo app, pelo servidor e pela cópia nativa em Java `ProHistoryMoney.java`) só conhecia GTO, WTDS, WBDS e TOE3. **ETS2 e ATS não estavam nele**: as viagens ficavam com "moeda desconhecida" e o valor era escondido; onde não havia viagem, o padrão era R$.
- **Correção:** ETS2 = EUR e ATS = USD no registro (TS e Java, com teste de paridade); zero e meta da Central na moeda do simulador; "Valor ganho" e avisos do lançamento com o símbolo do simulador; metas e ganhos de Parcerias e Recompensas na moeda do jogo.
- **Dinheiro real continua em R$:** pagamento por Pix a motoristas (valor por viagem, folha, carteira), valor do acordo e pagamentos entre empresas. Todos os valores usam o mesmo formato (`€ 10.595,00`, `US$ 1.000,00`, `R$ 8,50`).
- **Servidor:** o Ranking Global vem de agregados calculados nas Functions, e viagens sem moeda reconhecida **não somam valor** neles. Para o Ranking do ETS2 mostrar euro é preciso publicar as Functions com o registro novo e recalcular os agregados. O restante (histórico, Central, perfil, relatórios, lançamento) já muda só com o app.
- Testes: `scripts/test-game-currency.mts` (QA `game-currency`) e `scripts/test-pro-history-money.mjs` (paridade TS × Java).

## 1.0.599 — Modo print (ETS2/ATS): leitura não prende mais o envio
- **Sintoma:** em "Enviar imagem" a tela ficava em "Validando comprovante..." / "ENVIANDO..." (botão e "Remover" travados) e a leitura demorava.
- **Causas:** (1) o envio do print esperava o OCR terminar dentro do bloco de validação; (2) o OCR do ETS2/ATS baixava worker e núcleo do CDN a cada leitura; (3) a leitura só começava depois da checagem de duplicidade.
- **Correção:** a leitura (todos os simuladores) roda em segundo plano e em paralelo com hash/duplicidade/envio; só o aviso "Leitura automática" aparece; dá para trocar/remover a imagem (a leitura é cancelada); enviar durante a leitura segue se já está preenchido; o valor digitado nunca é sobrescrito. No ETS2/ATS: motor local, limite de 15 s por leitura e 40 s no total, e quando a rota não é reconhecida (ônibus) vai direto à leitura por palavras.
- **Robustez (ETS2/ATS):** limite de contraste por imagem (Otsu), releitura por célula de km e de dinheiro com votação, soma das linhas confere o Total (única combinação), rótulos em vários idiomas, milhar separado pelo OCR. Imagens ruins (≤ 540p, borradas) podem não ser lidas, mas **nunca devolvem dado errado**: o campo fica para o motorista preencher.
- Testes: `scripts/test-scs-summary-words.mjs`, `scripts/test-scs-bus-ocr.mjs` (OCR real em Chromium, 8 variações do print), `scripts/test-print-ocr-nonblocking.mjs`.

## Abrir e executar

Use Node.js 22 ou superior e npm. Na raiz do projeto:

```bash
npm ci
npm --prefix functions ci
npm run dev
```

A configuração privada do Firebase deve ser fornecida pelo proprietário em ambiente local. Credenciais, contas de serviço, arquivos `.env*`, `google-services.json` real e materiais de assinatura não fazem parte deste repositório. Configure-os fora do controle de versão. Não substitua a configuração por dados inventados.

Para preparar e validar a aplicação:

```bash
npm run qa:setup
npx tsc --noEmit -p .
node --import tsx scripts/test-scs-summary-words.mjs
node scripts/test-scs-bus-ocr.mjs
npm run qa
```

O setup reconstrói os recursos locais de OCR e imagens a partir das dependências e do modelo de idioma comprimido incluído no projeto. A leitura real de OCR exige Chromium funcional. Leia `AGENTS.md` e `qa/README.md` para os requisitos completos. Os testes usam somente o projeto fictício `demo-nvu-v36-4-staging`.

## Android

O processo exige JDK 21, Android SDK 36, Build Tools 35 e Android/AVD conectado para a instrumentação. Com a configuração privada de assinatura disponível e todas as pendências resolvidas:

```bash
npm run qa:release
npm run qa:gate
```

Gere o APK somente após os dois comandos aprovarem a fonte atual. Não reutilize relatórios antigos, não contorne o gate e não trate indisponibilidade como aprovação. O envio desta branch não inicia publicação nem build automático de release.

## Escopo do patch

O único arquivo de implementação do aplicativo alterado pelo patch é `src/services/scsTripOcrService.ts`. Também foram adicionados `LEIAME-PATCH.txt`, `qa-config-trecho.json`, dois testes e dois fixtures; `qa/config.json` recebeu os passos correspondentes.

O OCR da base tinha SHA-256 `ea45d4b221f14036f5604e46f30a5ecc0a64e91c515c66d3a026c5631359a80a`. Após o patch, o SHA-256 é `5eeeab469e0a6416ffd76e69674f11e998056eec8c30ba099e374dcef37c855a`.

A revisão estática identificou pendências nas regras exigidas: há aceitação de km sem três votos, a votação pode aceitar somente uma posição e o Total pode ser aceito sem linhas de dinheiro quando a confiança é alta. Essas divergências não foram alteradas nesta importação e precisam ser resolvidas antes de declarar conformidade com as regras solicitadas.

## Arquivos excluídos do Git

O `.gitignore` exclui credenciais e chaves, dependências instaladas, caches, resultados de QA, saídas Web/Android/Functions, arquivos sincronizados do Capacitor e pacotes de entrega (`.apk`, `.aab`, `.exe`, `.zip`). Os áudios e as imagens necessários ao projeto permanecem na fonte. Nenhum arquivo desta importação excede 50 MB.

Os relatórios existentes em `verification/` registram verificações históricas. Eles não aprovam esta fonte nem substituem uma nova execução completa.
