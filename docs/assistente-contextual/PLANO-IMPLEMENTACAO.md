# NVU — Plano de implementação do assistente contextual
Atualizado em 16 de novembro de 2026  
Revisão 3 — mensagens combinadas, memória de mudanças e pacote de produção  
Status: 348 MP3 produzidos e verificados quanto a integridade; seletor de referência aprovado em 63 cenários. Integração no app e APK permanecem pendentes.

## 1. Direção definida

O assistente acompanha a evolução registrada da missão e comunica acontecimentos reais da conta. Seu conteúdo central é trabalho atual, recebimento de trabalhos, progresso percentual, tempo restante, falta de avanço, retomada, conclusão e resultado.

Para o empresário, a seleção também cobre a situação dos trabalhos, RH, parcerias, carteira e ranking da empresa. Para o motorista, cobre seu trabalho, recebimentos, resultados e ranking pessoal.

A reprodução seguirá o formato já utilizado: frases completas em MP3, geradas previamente nas duas vozes aprovadas. O app escolhe a gravação adequada usando dados reais. Esta revisão substitui a proposta anterior de síntese de voz do aparelho para os resumos.

As confirmações originais restauradas do Modo Pro permanecem como base de compatibilidade. O trabalho técnico deve identificar o que pode ser reaproveitado e garantir que cada acontecimento tenha um único emissor de áudio.

## 2. Como a voz se torna informativa e universal

Uma frase pode servir a qualquer conta e ainda comunicar uma situação específica, desde que sua condição de execução seja precisa.

Exemplo: “Há trabalhos com pouco avanço e prazo curto” só pode tocar quando existirem trabalhos que satisfaçam os dois critérios. Não é uma saudação genérica.

O aviso visual apresenta os detalhes variáveis: empresa, simulador, nome da operação, progresso percentual atual, vencimento, responsáveis, valores e posição exata no ranking. Um botão abre o registro ou a lista filtrada correspondente.

Nos resumos, a pessoa ouve até três informações, ordenadas por urgência e novidade. Nos avisos automáticos, a unidade é a mudança relevante de estado, não cada viagem registrada.

## 3. Motorista: acompanhamento do trabalho

### Progresso

Usar o percentual oficial do card de trabalho. Para meta de quantidade, corresponde às viagens válidas confirmadas divididas pela meta configurada. Para outro tipo de meta, reutilizar o cálculo oficial específico.

Marcos iniciais: 25%, 50%, 75%, 90% e 100%.

Regras:
- Cada marco é anunciado uma vez por trabalho.
- Se o percentual saltar de 20% para 80%, anunciar o marco de 75%; não reproduzir 25%, 50% e 75% em sequência.
- O aviso identifica o marco atingido; o card mostra o percentual atual exato.
- A primeira carga de um trabalho antigo não dispara todos os marcos passados.
- Ao consultar “Meu trabalho”, selecionar a faixa atual. A redação do resumo deve usar “pelo menos metade”, por exemplo, quando o progresso já superar o marco.
- Uma correção que reduza o progresso atualiza a tela e a avaliação; não provoca falsa mensagem de retomada nem repetição de marcos já anunciados.
- Atingir 100% e finalizar o trabalho são acontecimentos distintos. Se estiver aguardando finalização, orientar o motorista a concluir pela tela existente.

### Tempo consumido e progresso

Cruzar duas medidas independentes:
- P: percentual de progresso confirmado.
- T: percentual de tempo consumido do prazo oficial, com início de referência e vencimento efetivo definidos pelas regras atuais do trabalho.

A revisão do código precisa confirmar qual referência inicia a contagem. Não presumir que abrir o app ou iniciar o simulador reinicia o prazo. Considerar prorrogações e suspensões quando o produto as oferecer.

Parâmetros iniciais para teste:

| Estado | Condição proposta |
| --- | --- |
| Fase inicial | P menor que 25% |
| Atenção ao avanço | T de pelo menos 50% e diferença T menos P de pelo menos 20 pontos percentuais |
| Metade do prazo com pouco progresso | T de pelo menos 50% e P menor que 25% |
| Prazo curto | T de pelo menos 75% e P menor que 100% |
| Prazo crítico | T de pelo menos 90% e P menor que 100% |
| Prazo vencido | Vencimento efetivo ultrapassado e trabalho ainda aberto |
| Aguardando finalização | P igual a 100% e estado oficial exige finalização |

Esses parâmetros selecionam orientações; não constituem previsão de atraso. Um trabalho com 50% de progresso e 20% do tempo consumido recebe tratamento diferente de outro com o mesmo progresso e 90% do tempo consumido.

Se o início de referência estiver ausente ou não for confiável, desativar a comparação proporcional e usar somente o vencimento que puder ser validado. A falta de prazo não impede avisos de progresso e conclusão.

### Sem avanço e retomada

O sistema observa a última mudança do progresso confirmado, sem confundir falta de novos registros com abandono.

Regra inicial de teste: considerar inatividade depois de 15% da duração total do trabalho sem avanço, limitado ao intervalo de 15 minutos a 24 horas. Esse parâmetro será calibrado com operações reais. Não criar alerta apenas com base no tempo desde o último acesso ao app.

Só emitir quando:
- O trabalho continua ativo e abaixo de 100%.
- As fontes necessárias estão carregadas e sincronizadas.
- Não há registros locais pendentes que possam explicar o progresso desatualizado.
- A pessoa ainda não recebeu esse aviso dentro do intervalo mínimo.

A retomada exige avanço confirmado depois de um alerta de inatividade emitido. Progresso “voltando a chegar” após reconexão é reavaliado antes de anunciar qualquer orientação.

### Conclusão e resultado

Selecionar um resultado confirmado:
- Concluída dentro do prazo.
- Concluída após o prazo.
- Concluída sem informação de prazo comparável.
- Meta atingida, aguardando finalização.
- Cancelada.

No resultado visual, mostrar percentual final, duração, cumprimento do prazo e situação financeira quando aplicável. Qualquer redução de pagamento segue a regra efetivamente aplicada pelo app ao trabalho; o assistente não calcula penalidade por conta própria.

As confirmações de viagem do Modo Pro continuam sendo tratadas por sua política existente. O acompanhamento contextual acrescenta marcos e orientação, sem uma nova fala após cada viagem.

## 4. Empresário: situação real da conta

| Área | Fatos que justificam o aviso | Destino |
| --- | --- | --- |
| Trabalhos | Aceite, recusa, pouco avanço, prazo curto, atraso, meta atingida sem finalização | Operações filtradas |
| Evolução da equipe | Maioria dos trabalhos na fase final, trabalhos retomados ou conclusões recentes | Visão operacional |
| RH | Nova candidatura, candidaturas pendentes, novo vínculo, encerramento de vínculo | RH ou equipe |
| Parcerias | Oferta recebida, pendência de resposta, aceite, recusa, serviço em atenção, conclusão | Proposta ou serviço |
| Carteira | Crédito registrado, pagamento registrado, contas a pagar/a receber, ajuste | Carteira filtrada |
| Ranking | Posição atual, entrada, subida, queda, liderança, pódio e Top 10 | Ranking correto |

Os resumos usam o contexto e as permissões do papel ativo. Proprietário e administrador podem ter permissões distintas.

Regras de interpretação:
- “Maioria dos trabalhos na fase final” exige mais de metade dos trabalhos ativos com progresso de pelo menos 75%.
- “Sem trabalho designado” descreve atribuição, não disponibilidade ou presença online.
- “Há trabalhos com prazo curto e pouco avanço” exige a condição combinada em trabalhos identificados.
- Os fatos por trabalho mantêm seus identificadores; dois contratos com o mesmo nome não podem misturar progresso.
- O ranking e os relatórios preservam as regras de crédito das viagens de parceria à empresa contratante.
- Mensagem no singular é usada quando o fato exige singular. Frases coletivas com “há trabalhos” podem incluir um ou mais registros, desde que a tela esclareça o conjunto; quando a precisão linguística importar, incluir a variante singular na produção.

## 5. Ranking atual, subida e queda

A comparação deve guardar:
- Identidade da pessoa ou empresa ranqueada.
- Tipo do ranking, empresa, simulador e filtros.
- Período e fuso oficiais.
- Posição anterior e posição atual, respeitando empates.
- Horário e versão da classificação completa usada na comparação.

Uma posição numericamente menor indica subida; uma maior indica queda. Na primeira observação, informar a posição atual sem inventar uma direção. A entrada no ranking exige evidência de ausência anterior, no mesmo contexto.

Regras:
- Não comparar ranking de semanas, meses, empresas ou simuladores diferentes.
- A virada de período inicia uma nova referência.
- Uma leitura parcial ou provisória não gera anúncio.
- Atingir liderança tem prioridade sobre “subiu”; sair da liderança pode substituir o aviso de queda.
- Empates seguem o critério oficial já mostrado pelo produto.
- Mudança de posição não prova perda de produtividade; outros participantes também podem ter avançado.
- Agrupar oscilações e respeitar intervalo entre anúncios. Uma subida seguida de queda antes da reprodução é reavaliada em relação à última posição comunicada.

### Como falar a posição exata com MP3

Acrescentar um banco de frases completas, no mesmo padrão de gravação:
- “Você ocupa a posição um no ranking.”
- “Você ocupa a posição dois no ranking.”
- “Você ocupa a posição três no ranking.”
- E assim por diante, dentro da faixa coberta pelo catálogo.

A posição exata entra principalmente na consulta “Ouvir meu ranking”. Os avisos automáticos priorizam direção e mudanças de faixa.

O banco inicial desta entrega cobre R = 100 posições. Cada posição corresponde a duas gravações, uma por voz. A posição real continua sendo validada no ranking oficial; o catálogo finito não implica cobertura ilimitada.

Se houver posições além de R, a tela continua mostrando a posição exata; a gravação universal orienta consultar a classificação, até que o banco seja ampliado. Nessa situação, o relatório da entrega deve declarar a cobertura disponível.

## 6. Catálogo inicial proposto

O roteiro abaixo contém 54 frases-base, correspondentes a 108 MP3 nas duas vozes, antes de descontar reaproveitamentos. São identificadores propostos, não caminhos confirmados no projeto.

Além desse núcleo:
- Banco de R posições exatas: 2 × R MP3.
- Variantes para resumo por faixa de progresso e ajustes de singular/plural, quando necessários.
- Preservação dos áudios existentes que forem mantidos no produto.

Nenhum áudio novo foi gerado nesta revisão do plano. A produção deverá verificar os arquivos reaproveitáveis antes de gerar duplicatas.

### Motorista — trabalho, progresso, orientação e resultado

| Identificador proposto | Condição real | Frase para gravação |
| --- | --- | --- |
| ctx_driver_offer | Novo trabalho/oferta confirmado para o motorista | Você recebeu um novo trabalho. Confira os detalhes e o prazo para começar. |
| ctx_driver_started | Início do trabalho confirmado | Trabalho iniciado. Acompanhe o progresso e mantenha a operação dentro do prazo. |
| ctx_driver_current_zero | Trabalho ativo, progresso confirmado igual a zero | Seu trabalho está ativo e ainda não tem progresso registrado. Organize o início da operação. |
| ctx_driver_current_early | Consulta do trabalho atual, progresso entre zero e vinte e cinco por cento | Seu trabalho atual está na fase inicial. Continue avançando para cumprir a operação. |
| ctx_driver_progress_25 | Cruzou o marco de vinte e cinco por cento | Você já concluiu um quarto da operação. Continue avançando. |
| ctx_driver_progress_50 | Cruzou o marco de cinquenta por cento | Metade da operação concluída. Mantenha o avanço para cumprir o prazo. |
| ctx_driver_progress_75 | Cruzou o marco de setenta e cinco por cento | Você concluiu três quartos da operação. A conclusão está próxima. |
| ctx_driver_progress_90 | Cruzou o marco de noventa por cento | Sua operação atingiu noventa por cento de progresso. Priorize a conclusão. |
| ctx_driver_progress_stalled | Sem avanço registrado pelo intervalo definido, dados sincronizados | Seu trabalho continua com o mesmo progresso. Confira o prazo e retome a operação quando puder. |
| ctx_driver_progress_resumed | Primeiro avanço confirmado após alerta de inatividade | Sua operação voltou a avançar. Continue acompanhando o prazo até a conclusão. |
| ctx_driver_time_ahead_of_progress | Tempo consumido supera significativamente o progresso, pela regra definida | O prazo avançou mais que o progresso da operação. Dê atenção a este trabalho. |
| ctx_driver_half_time_low_progress | Metade do prazo consumida e progresso abaixo de vinte e cinco por cento | Metade do prazo já passou e sua operação ainda está na fase inicial. Priorize o avanço. |
| ctx_driver_deadline_short | Prazo na faixa final, progresso abaixo de cem por cento | O prazo da sua operação está curto. Confira o que falta e priorize a conclusão. |
| ctx_driver_deadline_critical | Última faixa do prazo e meta ainda não atingida | Sua operação entrou na fase final do prazo e a meta ainda está pendente. Dê prioridade a este trabalho. |
| ctx_driver_deadline_passed | Prazo vencido e trabalho ainda aberto | O prazo da operação terminou e o trabalho continua aberto. Confira como regularizar a situação. |
| ctx_driver_ready_to_finish | Progresso cem por cento, aguardando finalização | Meta da operação atingida. Abra o trabalho e finalize para concluir a operação. |
| ctx_driver_completed_ontime | Conclusão confirmada dentro do prazo oficial | Operação concluída dentro do prazo. O resultado já está disponível no histórico. |
| ctx_driver_completed_late | Conclusão confirmada depois do prazo oficial | Operação concluída após o prazo. Confira o resultado e as condições aplicadas ao trabalho. |
| ctx_driver_completed_no_deadline | Conclusão confirmada, sem prazo comparável disponível | Operação concluída. Confira o resultado no histórico do trabalho. |
| ctx_driver_cancelled | Cancelamento do trabalho atual confirmado | Seu trabalho atual foi cancelado. Confira os detalhes antes de iniciar outra operação. |
| ctx_driver_deadline_changed | Alteração do prazo do trabalho confirmada | O prazo do seu trabalho foi atualizado. Confira a nova data para organizar a operação. |

### Empresário — situação dos trabalhos e equipe

| Identificador proposto | Condição real | Frase para gravação |
| --- | --- | --- |
| ctx_admin_work_accepted | Aceite confirmado de trabalho da empresa | Um trabalho da sua empresa foi aceito. Acompanhe o início e o progresso da operação. |
| ctx_admin_work_declined | Recusa confirmada de trabalho da empresa | Um trabalho da sua empresa foi recusado. Revise a designação para manter a operação em andamento. |
| ctx_admin_majority_final | Maioria dos trabalhos ativos com progresso de pelo menos setenta e cinco por cento | A maioria dos trabalhos ativos está na fase final. Acompanhe as próximas conclusões. |
| ctx_admin_work_stalled | Há trabalhos ativos com inatividade registrada, após checagem de sincronização | Há trabalhos sem avanço registrado. Confira os responsáveis e os prazos. |
| ctx_admin_short_low_progress | Há trabalhos na faixa final do prazo e com pouco progresso | Há trabalhos com pouco avanço e prazo curto. Revise as operações que precisam de atenção. |
| ctx_admin_work_overdue | Há trabalhos abertos com prazo vencido | Há trabalhos com prazo vencido na sua empresa. Confira as pendências e os responsáveis. |
| ctx_admin_ready_to_finish | Há trabalhos que atingiram a meta e aguardam finalização | Há trabalhos que atingiram a meta e ainda aguardam finalização. Confira as operações pendentes. |
| ctx_admin_completed_ontime | Conclusão de trabalho da empresa confirmada dentro do prazo | Um trabalho da empresa foi concluído dentro do prazo. Confira o resultado da operação. |
| ctx_admin_completed_late | Conclusão de trabalho da empresa confirmada após o prazo | Um trabalho da empresa foi concluído após o prazo. Confira o resultado e as condições aplicadas. |
| ctx_admin_no_active_work | Consulta completa confirma ausência de trabalhos em andamento | Sua empresa está sem trabalhos em andamento. Confira a fila operacional e as próximas designações. |
| ctx_admin_drivers_without_work | Há membros motoristas sem trabalho designado, com escopo completo | Há motoristas sem trabalho designado. Confira a equipe e as próximas operações. |

### RH

| Identificador proposto | Condição real | Frase para gravação |
| --- | --- | --- |
| ctx_rh_candidate_received | Nova candidatura recebida | Você recebeu uma nova candidatura. Analise o perfil e dê continuidade ao recrutamento. |
| ctx_rh_candidates_pending | Há candidaturas ainda pendentes de análise | Há candidaturas aguardando análise no RH. Confira os perfis para dar retorno aos candidatos. |
| ctx_rh_member_added | Novo vínculo de motorista efetivamente criado | Um novo motorista passou a fazer parte da equipe. Confira o cadastro e as primeiras designações. |
| ctx_rh_member_left | Encerramento confirmado de vínculo de motorista | Um motorista deixou a equipe. Confira os trabalhos vinculados e ajuste as próximas designações. |

### Parcerias

| Identificador proposto | Condição real | Frase para gravação |
| --- | --- | --- |
| ctx_partner_offer_received | Nova proposta recebida pela empresa | Sua empresa recebeu uma proposta de parceria. Confira as condições e o prazo para responder. |
| ctx_partner_offer_accepted | Proposta enviada pela empresa foi aceita | Sua proposta de parceria foi aceita. Confira os próximos passos para iniciar o trabalho. |
| ctx_partner_offer_declined | Proposta enviada pela empresa foi recusada | Sua proposta de parceria foi recusada. Confira a resposta e revise a negociação. |
| ctx_partner_offer_pending | Há propostas recebidas ainda sem resposta | Há propostas de parceria aguardando sua resposta. Confira as condições para dar continuidade. |
| ctx_partner_service_attention | Serviço de parceria em faixa de atenção de progresso/prazo | Um trabalho de parceria precisa de atenção ao progresso e ao prazo. Confira a operação. |
| ctx_partner_service_completed | Serviço contratado concluído e confirmado | Um trabalho de parceria foi concluído. Confira o resultado e o acerto previsto no acordo. |

### Carteira e pagamentos

| Identificador proposto | Condição real | Frase para gravação |
| --- | --- | --- |
| ctx_wallet_credit_recorded | Novo lançamento de crédito confirmado na carteira do sistema | Um novo crédito foi registrado na sua carteira. Confira a origem e os detalhes do lançamento. |
| ctx_wallet_payment_recorded | Pagamento com estado registrado como pago no sistema | Um pagamento foi registrado como pago. Confira o lançamento e os detalhes na carteira. |
| ctx_wallet_receivable_pending | Há valores classificados como a receber | Há recebimentos pendentes na sua carteira. Confira os trabalhos vinculados. |
| ctx_wallet_payable_pending | Há pagamentos devidos pela empresa ainda pendentes | Há pagamentos pendentes da sua empresa. Confira os valores e os beneficiários. |
| ctx_wallet_entry_adjusted | Ajuste ou estorno confirmado de lançamento | Um lançamento da carteira foi ajustado. Confira os detalhes e o saldo atualizado. |

### Ranking — motorista ou empresa, no contexto escolhido

| Identificador proposto | Condição real | Frase para gravação |
| --- | --- | --- |
| ctx_rank_joined | Entrada confirmada no ranking após estado anterior conhecido de ausência | Você passou a aparecer no ranking deste período. Confira sua posição atual. |
| ctx_rank_up | Posição numérica menor que a última posição comparável | Você subiu no ranking. Confira sua nova posição e continue acompanhando o resultado. |
| ctx_rank_down | Posição numérica maior que a última posição comparável | Sua posição no ranking caiu. Confira o resultado atual e planeje os próximos trabalhos. |
| ctx_rank_leader | Entrada confirmada na primeira posição | Você assumiu a liderança do ranking. Acompanhe sua posição ao longo do período. |
| ctx_rank_podium | Entrada nas posições dois ou três | Você entrou entre os três primeiros do ranking. Confira sua posição atual. |
| ctx_rank_top10 | Entrada nas posições de quatro a dez | Você entrou entre os dez primeiros do ranking. Acompanhe a evolução da sua posição. |
| ctx_rank_lost_lead | Saída confirmada da primeira posição, mesmo escopo e período | A liderança do ranking mudou. Confira sua posição atual e acompanhe a classificação. |

## 7. Produção dos áudios no padrão existente

Parâmetros registrados no relatório consultado do pacote v2:
- Masculina: pt-BR-AntonioNeural, ritmo 1,24×.
- Feminina: pt-BR-FranciscaNeural, ritmo 1,12×.

Produção proposta:
1. Reutilizar o processo de geração em lote do pacote anterior, confirmando que continua disponível no ambiente de produção.
2. Gerar cada frase completa nas duas vozes.
3. Igualar volume percebido e pausas aos arquivos aprovados; conferir cortes, silêncios e pronúncia.
4. Preservar os MP3 originais do Modo Pro que devem permanecer.
5. Criar manifesto com ID, texto, voz, arquivo, duração e SHA-256.
6. Validar presença das duas vozes para todo ID habilitado.
7. Conferir o texto por transcrição e fazer escuta humana de uma amostra representativa, especialmente porcentagens, posições e orientações críticas.
8. Empacotar os arquivos para reprodução local e verificar integridade no build final.

A geração acontece antes da publicação. Durante o uso, o app consulta os dados permitidos e reproduz arquivos locais. O plano não adiciona síntese por mensagem no aparelho nem chamadas a uma IA generativa para escolher ou calcular resultados. Os custos e a disponibilidade do processo de geração serão verificados na execução; os custos normais de dados da aplicação continuam existindo.

## 8. Comportamento e frequência

O acompanhamento atua quando o app e os mecanismos existentes de execução estão disponíveis. Alertas com o processo encerrado dependem do mecanismo de notificações já existente e de validação específica.

Prioridade:
1. Falha operacional ou cancelamento que exija intervenção.
2. Prazo crítico/vencido e trabalho aguardando finalização.
3. Falta de avanço com prazo em atenção.
4. Novo trabalho e mudanças relevantes de RH, parceria e carteira.
5. Progresso, conclusão, resultado e ranking, ajustando a ordem ao contexto.

Parâmetros iniciais para homologação:
- Até três informações por resumo solicitado.
- Resumo automático ao entrar, uma vez ao dia por contexto, se ativado.
- Reavaliação do progresso quando os dados ou o estado do trabalho mudarem.
- Reavaliação de prazo usando o agendamento disponível no contexto de execução; não consultar todo o histórico repetidamente.
- Uma ocorrência por marco de progresso e por faixa de prazo.
- Orientação de falta de avanço no máximo uma vez a cada 6 horas por trabalho; a chegada a uma faixa de urgência pode substituí-la.
- Ranking com mudanças agrupadas e intervalo mínimo inicial de 2 horas entre avisos do mesmo ranking.
- Uma fila de reprodução, com expiração e revalidação do conteúdo antes de tocar.
- Ao trocar usuário, papel, empresa ou simulador, interromper a fala e limpar mensagens do contexto anterior.
- Se vários fatos forem verdadeiros, escolher a orientação mais útil. Exemplo: prazo crítico substitui o lembrete genérico de inatividade.

Reabrir a mesma página não deve repetir os acontecimentos. A atualização da aplicação não deve disparar todos os eventos históricos.

### Memória das mudanças e das orientações

Manter duas referências separadas por usuário, papel, empresa, simulador e período:
- Última consulta válida ao contexto, para calcular o que mudou.
- Último fato efetivamente comunicado, para controlar repetição.

A referência deve se apoiar em snapshots completos e identificadores estáveis de acontecimentos, com a mesma fonte do painel. Carregamento de cache, sincronização tardia e primeira entrada não podem inventar novidades.

A frase “desde sua última consulta” exige referência anterior válida e fatos ocorridos no intervalo correto. A gravação que menciona “um trabalho” e “uma proposta” só vale para exatamente um de cada; outras quantidades usam avisos universais separados ou variantes compatíveis.

Abrir uma pendência não significa resolvê-la. Uma orientação deixa de ser necessária quando os dados confirmam a mudança de estado. A memória persistente e a integração dessa política à fila serão implementadas no app; o módulo de referência entregue não persiste essa memória.

### Mensagens combinadas

Uma combinação comunica dois fatos compatíveis e substitui seus avisos individuais na mesma janela. Cada fato tem seu identificador para não ser narrado novamente por outro áudio.

Exemplos:
- Progresso de pelo menos metade da meta, com mais de metade do prazo disponível.
- Operação abaixo da metade, com prazo na fase final.
- Conclusão no prazo e pagamento do mesmo trabalho pendente.
- Conclusão no prazo e subida de ranking também confirmada.
- Conclusão e proposta recebida desde a última consulta.
- Resolução de todos os trabalhos anteriormente citados em atenção.

O pagamento precisa estar vinculado ao mesmo trabalho do resultado. A subida de ranking precisa corresponder ao mesmo sujeito, contexto e período; a frase não atribui causalidade à operação. Se um fato combinado não for confiável, selecionar a mensagem simples que ainda puder ser comprovada.

### Ordem de atenção e orçamento de áudio

Escolher até três informações distintas, respeitando o tempo real dos arquivos no manifesto. Meta inicial: resumo de aproximadamente 15–25 segundos. Um arquivo mais longo não deve ser cortado para caber; ajustar a seleção ou a redação na produção.

Uma mudança pode ser atual sem ser novidade. Alertas automáticos dependem de transição ou de lembrete autorizado pela política. Consultas explícitas podem descrever a situação atual novamente.

Se não houver novidade relevante, evitar áudio automático. Se a pessoa solicitar um resumo, oferecer os fatos atuais verificáveis. Manter os avisos originais essenciais do Modo Pro e evitar resumos longos durante a condução.

## 9. Dados e integração

Responsabilidades propostas, com nomes de arquivos a definir após revisar a versão atual:

| Camada | Responsabilidade |
| --- | --- |
| Contexto | Conta, papel, empresa, simulador, período e permissões |
| Estado operacional | Progresso, tempo consumido, última evolução, status e resultado |
| Estado de gestão | RH, parcerias, carteira e trabalhos da empresa |
| Ranking | Classificação oficial e referência anterior comparável |
| Seleção | Escolher ID do áudio, prioridade, validade e ação |
| Reprodução | MP3, voz selecionada, volume, interrupção e falhas |
| Memória de avisos | Marcos já anunciados e mudanças já comunicadas |

A seleção usa dados dos mesmos observadores e cálculos dos painéis. Não duplicar fontes nem criar um segundo cálculo independente de ranking ou carteira.

Distinguir:
- Dados carregando de ausência real de pendências.
- Registro salvo localmente de confirmação do servidor.
- Pagamento registrado na carteira de recebimento bancário comprovado.
- Trabalho ativo de pessoa online.
- Progresso confirmado parado de abandono da missão.

O estado anterior de ranking e os marcos anunciados são isolados por conta e contexto. A primeira versão pode manter essa memória no dispositivo; prevenção de duplicidade entre dispositivos exige sincronização específica, a avaliar antes de prometer esse comportamento.

## 10. Etapas de implementação

| Etapa | Trabalho | Entrega verificável |
| --- | --- | --- |
| 1. Mapear a versão atual | Confirmar arquivos, áudio original restaurado, progresso, prazos, ranking, RH, parcerias e carteira | Lista de arquivos reais e mapa dos estados |
| 2. Fechar catálogo | Deduplicar roteiro com os MP3 existentes, definir banco de posições e variantes necessárias | Manifesto de frases e cobertura |
| 3. Produzir o pacote | Gerar frases completas nas duas vozes pelo fluxo existente e revisar qualidade | MP3 e manifesto verificado |
| 4. Implementar acompanhamento do motorista | Trabalho atual, recebimento, marcos, inatividade, prazo, retomada, conclusão e resultado | Cenários de missão reproduzíveis |
| 5. Implementar gestão e ranking | Alertas da empresa, RH, parceria, carteira, posição e movimentos | Avisos vinculados aos registros corretos |
| 6. Integrar interface e execução | Resumo, ações, preferências, fila e convivência com Modo Pro | Fluxo completo no app |
| 7. Homologar | Testes de estados, dados reais permitidos, áudio e plataformas aplicáveis | Relatório, arquivos alterados e builds solicitados |

Interfaces iniciais:
- “Ouvir meu trabalho”.
- “Ouvir situação da empresa”.
- “Ouvir meu ranking”.
- “O que precisa de atenção”.
- Categorias de aviso, voz, frequência, volume e “Parar”.

A interface apresenta os números e detalhes da conta com ações diretas. O catálogo de voz fornece as orientações universais.

### Estado da entrega desta revisão

| Parte | Estado |
| --- | --- |
| Roteiro de 174 frases e banco de posições de 1 a 100 | Produzido |
| Gravações nas duas vozes e manifesto | 348/348 MP3 presentes e íntegros; produção concluída |
| Seletor de referência | 63 cenários controlados aprovados |
| Memória persistente, observadores e fila no app | Integração pendente no projeto atual |
| Android/Web/Windows reais e APK | Ainda não homologados nesta revisão |

## 11. Critérios de aceite

| Cenário | Resultado exigido |
| --- | --- |
| Progresso de 20% para 80% | Um aviso de marco de 75%, com 80% na tela |
| Primeiro acesso a trabalho já em 80% | Sem reprodução dos marcos históricos |
| Mesmo progresso de 50%, mas prazos em fases diferentes | Orientações coerentes com o tempo consumido |
| Progresso parado com fila offline pendente | Sem acusar inatividade a partir de dados incompletos |
| Retomada após alerta e avanço confirmado | Uma orientação de retomada |
| Progresso 100%, aguardando finalização | Orienta finalizar; não anuncia conclusão antecipada |
| Trabalho concluído após o prazo | Resultado compatível com o estado oficial |
| Novo prazo confirmado | Descarta avisos do prazo antigo e reavalia a situação |
| Subida de posição, mesma classificação | Anuncia subida e apresenta a posição atual |
| Virada de semana ou troca de simulador | Não anuncia queda pela mudança de contexto |
| Ranking parcial, empate ou oscilação | Usa a classificação oficial e revalida antes de anunciar |
| Posição exata além do banco gravado | Mostra a posição correta e declara o limite de cobertura sonora |
| Mudança financeira registrada manualmente | Descreve o estado registrado sem afirmar liquidação bancária |
| Motorista e proprietário na mesma conta | Respeita o papel e a empresa escolhidos |
| Novo catálogo junto ao Modo Pro | Uma fala por acontecimento, com os originais preservados |
| Troca de voz | Toda frase habilitada disponível nas duas vozes |
| Reinício ou reconexão | Sem reprodução em massa de acontecimentos antigos |

Antes da liberação, medir latência de reprodução, uso de dados e convivência com o áudio do simulador em aparelho físico. A entrega deve separar testes controlados de homologação real.

## 12. Material produzido e validação

O pacote de produção inclui:
- roteiro.json com 174 frases e condições de execução.
- gerar_audios.py, adaptado do fluxo anterior para o catálogo JSON, com retomada por identidade de texto/voz e SHA-256.
- seletor.mjs para seleção de referência de estado do motorista, resultados, ranking, prioridades de gestão e marcos.
- cenarios.json, verificar_cenarios.mjs e resultado-cenarios.json.
- Guia de integração, roteiro legível e relatório da produção.
- Gravações e manifesto, conforme o estado final registrado no relatório.

O seletor de referência passou em **63 cenários com dados fictícios**. Isso valida suas decisões controladas e seus limites; não constitui QA do app nem validação de contas reais.

O próximo trabalho no projeto atual é conectar os fatos oficiais a esse contrato, implementar a memória e a fila, conferir navegação/permissões e homologar em Android, Web e Windows aplicáveis. Esta entrega não modifica o aplicativo, não publica backend e não gera APK.

## 13. Base consultada e limites desta revisão

- NVU-Roteiro-Voz-v2.csv: roteiro de 49 frases fixas.
- NVU-596-VOZ-v2-Relatorio.md: descrição do catálogo de 98 MP3 e das vozes/ritmos.
- NVU-Plano-Assistente-Contextual.md: revisão anterior lida e substituída por esta revisão.
- Orientação atual do usuário: priorizar progresso percentual, continuidade da missão, resultados e gestão universal, mantendo o formato dos áudios existentes.

Este documento contém o roteiro consolidado e as regras da integração. Os arquivos do projeto atual e os dados reais das contas ainda precisam ser mapeados antes de afirmar que o comportamento foi integrado e homologado no app.

