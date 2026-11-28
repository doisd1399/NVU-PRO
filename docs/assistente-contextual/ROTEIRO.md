# NVU — Roteiro de produção

Revisão 7 · 223 frases completas · 446 gravações previstas nas duas vozes.

Cada frase é selecionada por uma condição real. As condições abaixo são requisitos funcionais e precisam do adaptador do projeto atual.

## ctx_driver_offer

Você recebeu um novo trabalho. Confira os detalhes e o prazo para começar.

- Papel: motorista.
- Condição: Novo trabalho/oferta confirmado para o motorista.
- Destino: trabalho_atual.

## ctx_driver_started

Trabalho iniciado. Seu progresso e o prazo serão acompanhados até a conclusão.

- Papel: motorista.
- Condição: Início do trabalho confirmado.
- Destino: trabalho_atual.

## ctx_driver_current_zero

Seu trabalho está ativo e ainda não tem progresso registrado. Organize o início da operação.

- Papel: motorista.
- Condição: Trabalho ativo, progresso confirmado igual a zero.
- Destino: trabalho_atual.

## ctx_driver_current_early

Sua operação está na fase inicial. Continue avançando e acompanhe o prazo do trabalho.

- Papel: motorista.
- Condição: Consulta do trabalho atual; 0 < P < 25; nenhuma condição de maior prioridade.
- Destino: trabalho_atual.

## ctx_driver_progress_25

Você já concluiu um quarto da operação. Continue avançando para atingir a meta.

- Papel: motorista.
- Condição: Cruzou o marco de vinte e cinco por cento.
- Destino: trabalho_atual.

## ctx_driver_progress_50

Metade da operação concluída. Continue avançando até atingir a meta.

- Papel: motorista.
- Condição: Cruzou o marco de cinquenta por cento.
- Destino: trabalho_atual.

## ctx_driver_progress_75

Você já concluiu três quartos da operação. Continue avançando até a conclusão.

- Papel: motorista.
- Condição: Cruzou o marco de setenta e cinco por cento.
- Destino: trabalho_atual.

## ctx_driver_progress_90

Sua operação atingiu noventa por cento de progresso. Falta pouco para atingir a meta.

- Papel: motorista.
- Condição: Cruzou o marco de noventa por cento.
- Destino: trabalho_atual.

## ctx_driver_progress_stalled

Sua operação permanece sem novos avanços registrados. Confira o prazo antes de retomar o trabalho.

- Papel: motorista.
- Condição: Sem avanço registrado pelo intervalo definido, dados sincronizados.
- Destino: trabalho_atual.

## ctx_driver_progress_resumed

A operação voltou a avançar depois de um período sem novos registros.

- Papel: motorista.
- Condição: Primeiro avanço confirmado após alerta de inatividade.
- Destino: trabalho_atual.

## ctx_driver_time_ahead_of_progress

O prazo avançou mais que o progresso da operação. Dê atenção a este trabalho.

- Papel: motorista.
- Condição: Tempo consumido supera significativamente o progresso, pela regra definida.
- Destino: trabalho_atual.

## ctx_driver_half_time_low_progress

Metade do prazo já passou e sua operação ainda está na fase inicial. Priorize o avanço.

- Papel: motorista.
- Condição: Metade do prazo consumida e progresso abaixo de vinte e cinco por cento.
- Destino: trabalho_atual.

## ctx_driver_deadline_short

O prazo da sua operação está curto. Confira o que falta e priorize a conclusão.

- Papel: motorista.
- Condição: Prazo na faixa final, progresso abaixo de cem por cento.
- Destino: trabalho_atual.

## ctx_driver_deadline_critical

Sua operação entrou na fase final do prazo e a meta ainda está pendente. Dê prioridade a este trabalho.

- Papel: motorista.
- Condição: Última faixa do prazo e meta ainda não atingida.
- Destino: trabalho_atual.

## ctx_driver_deadline_passed

O prazo da operação terminou e o trabalho continua aberto. Confira como regularizar a situação.

- Papel: motorista.
- Condição: Prazo vencido e trabalho ainda aberto.
- Destino: trabalho_atual.

## ctx_driver_ready_to_finish

Meta da operação atingida. Abra o trabalho e finalize para concluir a operação.

- Papel: motorista.
- Condição: Progresso cem por cento, aguardando finalização.
- Destino: trabalho_atual.

## ctx_driver_completed_ontime

Operação concluída dentro do prazo. O resultado foi registrado no histórico do trabalho.

- Papel: motorista.
- Condição: Conclusão confirmada dentro do prazo oficial.
- Destino: trabalho_atual.

## ctx_driver_completed_late

Operação concluída após o prazo. Confira o resultado e as condições aplicadas ao trabalho.

- Papel: motorista.
- Condição: Conclusão confirmada depois do prazo oficial.
- Destino: trabalho_atual.

## ctx_driver_completed_no_deadline

Operação concluída. Confira o resultado no histórico do trabalho.

- Papel: motorista.
- Condição: Conclusão confirmada, sem prazo comparável disponível.
- Destino: trabalho_atual.

## ctx_driver_cancelled

Seu trabalho atual foi cancelado. Confira os detalhes antes de iniciar outra operação.

- Papel: motorista.
- Condição: Cancelamento do trabalho atual confirmado.
- Destino: trabalho_atual.

## ctx_driver_deadline_changed

O prazo do seu trabalho foi atualizado. Confira a nova data para organizar a operação.

- Papel: motorista.
- Condição: Alteração do prazo do trabalho confirmada.
- Destino: trabalho_atual.

## ctx_admin_work_accepted

Um trabalho da empresa foi aceito e está aguardando início. Acompanhe a operação.

- Papel: empresario.
- Condição: Aceite confirmado e trabalho ainda aguardando início no momento da reprodução.
- Destino: operacoes.

## ctx_admin_work_declined

Um trabalho da empresa foi recusado. Revise a designação para dar continuidade à operação.

- Papel: empresario.
- Condição: Recusa confirmada de trabalho da empresa.
- Destino: operacoes.

## ctx_admin_majority_final

A maioria dos trabalhos ativos está na fase final. Acompanhe as próximas conclusões.

- Papel: empresario.
- Condição: Maioria dos trabalhos ativos com progresso de pelo menos setenta e cinco por cento.
- Destino: operacoes.

## ctx_admin_work_stalled

Um trabalho está parado, sem novos registros. Abra Trabalhos ativos e cobre o motorista agora.

- Papel: empresario.
- Condição: Há trabalhos ativos com inatividade registrada, após checagem de sincronização.
- Destino: operacoes.

## ctx_admin_short_low_progress

Prazo curto e pouco avanço em um trabalho. Abra Trabalhos ativos, fale com o motorista e, se não der tempo, passe a operação para outro.

- Papel: empresario.
- Condição: Há trabalhos na faixa final do prazo e com pouco progresso.
- Destino: operacoes.

## ctx_admin_short_low_progress_many

Prazo curto e pouco avanço em vários trabalhos. Abra Trabalhos ativos e fale com os motoristas, começando pelo mais perto do prazo.

- Papel: empresario.
- Condição: Vários trabalhos na faixa final do prazo e com pouco progresso.
- Destino: operacoes.

## ctx_admin_work_overdue

Prazo vencido em um trabalho. Abra Trabalhos ativos, fale com o responsável e decida: cobrar a entrega ou ajustar o prazo.

- Papel: empresario.
- Condição: Há trabalhos abertos com prazo vencido.
- Destino: operacoes.

## ctx_admin_ready_to_finish

Meta atingida em um trabalho. Abra Trabalhos ativos e finalize para concluir a operação.

- Papel: empresario.
- Condição: Há trabalhos que atingiram a meta e aguardam finalização.
- Destino: operacoes.

## ctx_admin_completed_ontime

Um trabalho da empresa foi concluído dentro do prazo. Confira o resultado da operação.

- Papel: empresario.
- Condição: Conclusão de trabalho da empresa confirmada dentro do prazo.
- Destino: operacoes.

## ctx_admin_completed_late

Um trabalho da empresa foi concluído após o prazo. Confira o resultado e as condições aplicadas.

- Papel: empresario.
- Condição: Conclusão de trabalho da empresa confirmada após o prazo.
- Destino: operacoes.

## ctx_admin_no_active_work

Sua empresa está sem trabalhos em andamento. Abra Designar trabalho e coloque os motoristas para operar.

- Papel: empresario.
- Condição: Consulta completa confirma ausência de trabalhos em andamento.
- Destino: operacoes.

## ctx_admin_drivers_without_work

Há motoristas sem trabalho. Abra Designar trabalho e distribua as operações disponíveis.

- Papel: empresario.
- Condição: Há membros motoristas sem trabalho designado, com escopo completo.
- Destino: operacoes.

## ctx_rh_candidate_received

Você recebeu uma nova candidatura. Analise o perfil e dê continuidade ao recrutamento.

- Papel: empresario.
- Condição: Nova candidatura recebida.
- Destino: rh.

## ctx_rh_candidates_pending

Há candidatura esperando análise. Abra Recursos Humanos e aprove ou recuse.

- Papel: empresario.
- Condição: Há candidaturas ainda pendentes de análise.
- Destino: rh.

## ctx_rh_member_added

Um novo motorista passou a fazer parte da equipe. Confira o cadastro e as primeiras designações.

- Papel: empresario.
- Condição: Novo vínculo de motorista efetivamente criado.
- Destino: rh.

## ctx_rh_member_left

Um motorista deixou a equipe. Confira os trabalhos vinculados e ajuste as próximas designações.

- Papel: empresario.
- Condição: Encerramento confirmado de vínculo de motorista.
- Destino: rh.

## ctx_partner_offer_received

Sua empresa recebeu uma proposta de parceria. Abra Parcerias e responda antes do prazo.

- Papel: empresario.
- Condição: Nova proposta recebida pela empresa.
- Destino: parcerias.

## ctx_partner_offer_accepted

Sua proposta de parceria foi aceita. Confira os próximos passos para iniciar o trabalho.

- Papel: empresario.
- Condição: Proposta enviada pela empresa foi aceita.
- Destino: parcerias.

## ctx_partner_offer_declined

Sua proposta de parceria foi recusada. Confira a resposta e revise a negociação.

- Papel: empresario.
- Condição: Proposta enviada pela empresa foi recusada.
- Destino: parcerias.

## ctx_partner_offer_pending

Há proposta de parceria esperando resposta. Abra Parcerias e aceite ou recuse.

- Papel: empresario.
- Condição: Há propostas recebidas ainda sem resposta.
- Destino: parcerias.

## ctx_partner_service_attention

Um trabalho de parceria está com progresso ou prazo em risco. Abra Parcerias e acompanhe a operação.

- Papel: empresario.
- Condição: Serviço de parceria em faixa de atenção de progresso/prazo.
- Destino: parcerias.

## ctx_partner_service_completed

Um trabalho de parceria foi concluído. Confira o resultado e o acerto previsto no acordo.

- Papel: empresario.
- Condição: Serviço contratado concluído e confirmado.
- Destino: parcerias.

## ctx_wallet_credit_recorded

Um novo crédito foi registrado na sua carteira. Confira a origem e os detalhes do lançamento.

- Papel: empresario.
- Condição: Novo lançamento de crédito confirmado na carteira do sistema.
- Destino: carteira.

## ctx_wallet_payment_recorded

Um pagamento foi registrado como pago. Confira o lançamento e os detalhes na carteira.

- Papel: empresario.
- Condição: Pagamento com estado registrado como pago no sistema.
- Destino: carteira.

## ctx_wallet_receivable_pending

Há recebimentos pendentes na sua carteira. Abra a Carteira e acompanhe o que ainda falta receber.

- Papel: empresario.
- Condição: Há valores classificados como a receber.
- Destino: carteira.

## ctx_wallet_payable_pending

Há pagamento pendente. Abra a Carteira e confirme o valor e quem vai receber.

- Papel: empresario.
- Condição: Há pagamentos devidos pela empresa ainda pendentes.
- Destino: carteira.

## ctx_wallet_entry_adjusted

Um lançamento da carteira foi ajustado. Confira os detalhes e o saldo atualizado.

- Papel: empresario.
- Condição: Ajuste ou estorno confirmado de lançamento.
- Destino: carteira.

## ctx_rank_joined

Você passou a aparecer no ranking deste período. Confira sua posição atual.

- Papel: ambos.
- Condição: Entrada confirmada no ranking após estado anterior conhecido de ausência.
- Destino: ranking.

## ctx_rank_up

Você subiu no ranking deste período. A classificação já foi atualizada.

- Papel: ambos.
- Condição: Posição numérica menor que a última posição comparável.
- Destino: ranking.

## ctx_rank_down

Sua posição no ranking deste período caiu. A classificação já foi atualizada.

- Papel: ambos.
- Condição: Posição numérica maior que a última posição comparável.
- Destino: ranking.

## ctx_rank_leader

Você assumiu a liderança do ranking. Acompanhe sua posição ao longo do período.

- Papel: ambos.
- Condição: Entrada confirmada na primeira posição.
- Destino: ranking.

## ctx_rank_podium

Você entrou entre os três primeiros do ranking. Confira sua posição atual.

- Papel: ambos.
- Condição: Entrada nas posições dois ou três.
- Destino: ranking.

## ctx_rank_top10

Você entrou entre os dez primeiros do ranking. Acompanhe a evolução da sua posição.

- Papel: ambos.
- Condição: Entrada nas posições de quatro a dez.
- Destino: ranking.

## ctx_rank_lost_lead

A liderança do ranking mudou. Confira sua posição atual e acompanhe a classificação.

- Papel: ambos.
- Condição: Saída confirmada da primeira posição, mesmo escopo e período.
- Destino: ranking.

## ctx_driver_half_time_available

Você já concluiu pelo menos metade da operação e ainda tem mais da metade do prazo disponível. Continue avançando.

- Papel: motorista.
- Condição: P >= 50 e P < 75; T < 50; trabalho ativo; fontes completas.
- Destino: trabalho_atual.

## ctx_driver_underhalf_final_deadline

O prazo está na fase final e sua operação ainda não chegou à metade. Priorize este trabalho.

- Papel: motorista.
- Condição: P < 50; 75 <= T < 100; trabalho ativo.
- Destino: trabalho_atual.

## ctx_driver_nearfinish_short_deadline

Sua operação está perto da meta e o prazo está curto. Concentre os próximos avanços na conclusão.

- Papel: motorista.
- Condição: 90 <= P < 100; 75 <= T < 100; trabalho ativo.
- Destino: trabalho_atual.

## ctx_driver_stalled_short_deadline

Sua operação está sem novos avanços registrados e o prazo está curto. Priorize a retomada deste trabalho.

- Papel: motorista.
- Condição: Sem avanço confirmado; 50 <= P < 90; 75 <= T < 100; fila sincronizada.
- Destino: trabalho_atual.

## ctx_driver_resumed_short_deadline

A operação voltou a avançar e o prazo continua curto. Dê prioridade à conclusão deste trabalho.

- Papel: motorista.
- Condição: Avanço confirmado após aviso de inatividade; P < 90; 75 <= T < 100.
- Destino: trabalho_atual.

## ctx_driver_result_ontime_payment_pending

Operação concluída dentro do prazo. O pagamento deste trabalho ainda está pendente.

- Papel: motorista.
- Condição: Conclusão no prazo confirmada; pagamento desta mesma operação classificado como pendente.
- Destino: trabalho_atual.

## ctx_driver_result_late_payment_pending

Operação concluída após o prazo. O pagamento deste trabalho ainda está pendente. Confira o resultado e as condições aplicadas.

- Papel: motorista.
- Condição: Conclusão após prazo confirmada; pagamento da mesma operação pendente.
- Destino: trabalho_atual.

## ctx_driver_result_ontime_rank_up

Operação concluída dentro do prazo. Você também subiu no ranking deste período.

- Papel: motorista.
- Condição: Conclusão no prazo; subida no mesmo ranking e janela de resumo confirmada; sem afirmar relação causal.
- Destino: trabalho_atual.

## ctx_driver_result_ontime_payment_recorded

Operação concluída dentro do prazo. O pagamento deste trabalho foi registrado como pago na carteira.

- Papel: motorista.
- Condição: Conclusão no prazo; pagamento da mesma operação registrado como pago.
- Destino: trabalho_atual.

## ctx_admin_since_completed_partner

Desde sua última consulta, um trabalho foi concluído e uma proposta de parceria foi recebida.

- Papel: empresario.
- Condição: Desde a referência anterior houve exatamente uma conclusão de trabalho e exatamente uma nova proposta recebida.
- Destino: operacoes.

## ctx_admin_declined_unassigned

Há trabalho recusado e motorista sem designação na empresa. Revise a distribuição das operações.

- Papel: empresario.
- Condição: Existe trabalho recusado e motorista sem designação no mesmo contexto; sem inferir que se trata do mesmo vínculo.
- Destino: operacoes.

## ctx_admin_previous_risks_resolved

Os trabalhos que estavam em atenção foram concluídos. A situação atual está sem novos alertas operacionais.

- Papel: empresario.
- Condição: Todos os trabalhos citados no último aviso de atenção foram concluídos; não restam alertas de trabalhos no escopo.
- Destino: operacoes.

## ctx_rank_up_top10

Você subiu no ranking e entrou entre os dez primeiros deste período.

- Papel: ambos.
- Condição: Posição anterior > 10 e atual entre 4 e 10, mesma classificação.
- Destino: ranking.

## ctx_rank_up_podium

Você subiu no ranking e entrou entre os três primeiros deste período.

- Papel: ambos.
- Condição: Posição anterior > 3 e atual entre 2 e 3, mesma classificação.
- Destino: ranking.

## ctx_admin_since_progress_short

Desde sua última consulta, houve avanço nos trabalhos da equipe. Há operações na fase final do prazo.

- Papel: empresario.
- Condição: Houve avanço confirmado em trabalhos desde referência anterior; existe trabalho com prazo na faixa final.
- Destino: operacoes.

## ctx_driver_current_middle

Seu trabalho atual já atingiu pelo menos metade da meta. Continue acompanhando o progresso e o prazo.

- Papel: motorista.
- Condição: Consulta; 50 <= P < 75; prazo não disponível para comparar ou T >= 50 sem faixa urgente.
- Destino: trabalho_atual.

## ctx_driver_current_advanced

Seu trabalho atual já atingiu pelo menos três quartos da meta. Continue avançando até a conclusão.

- Papel: motorista.
- Condição: Consulta; 75 <= P < 90; sem condição de maior prioridade.
- Destino: trabalho_atual.

## ctx_driver_current_final

Seu trabalho atual está com pelo menos noventa por cento de progresso. Falta pouco para atingir a meta.

- Papel: motorista.
- Condição: Consulta; 90 <= P < 100; sem condição de prazo curto.
- Destino: trabalho_atual.

## ctx_driver_current_quarter

Seu trabalho atual já atingiu pelo menos um quarto da meta. Continue avançando.

- Papel: motorista.
- Condição: Consulta; 25 <= P < 50; sem condição de maior prioridade.
- Destino: trabalho_atual.

## ctx_rank_current_uncovered

Sua posição atual está disponível na classificação deste período. Abra o ranking para consultar.

- Papel: ambos.
- Condição: Consulta; posição válida acima da cobertura de gravações exatas.
- Destino: ranking.

## ctx_rank_position_001

Você ocupa a posição 1 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 1; contexto válido.
- Destino: ranking.

## ctx_rank_position_002

Você ocupa a posição 2 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 2; contexto válido.
- Destino: ranking.

## ctx_rank_position_003

Você ocupa a posição 3 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 3; contexto válido.
- Destino: ranking.

## ctx_rank_position_004

Você ocupa a posição 4 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 4; contexto válido.
- Destino: ranking.

## ctx_rank_position_005

Você ocupa a posição 5 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 5; contexto válido.
- Destino: ranking.

## ctx_rank_position_006

Você ocupa a posição 6 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 6; contexto válido.
- Destino: ranking.

## ctx_rank_position_007

Você ocupa a posição 7 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 7; contexto válido.
- Destino: ranking.

## ctx_rank_position_008

Você ocupa a posição 8 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 8; contexto válido.
- Destino: ranking.

## ctx_rank_position_009

Você ocupa a posição 9 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 9; contexto válido.
- Destino: ranking.

## ctx_rank_position_010

Você ocupa a posição 10 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 10; contexto válido.
- Destino: ranking.

## ctx_rank_position_011

Você ocupa a posição 11 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 11; contexto válido.
- Destino: ranking.

## ctx_rank_position_012

Você ocupa a posição 12 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 12; contexto válido.
- Destino: ranking.

## ctx_rank_position_013

Você ocupa a posição 13 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 13; contexto válido.
- Destino: ranking.

## ctx_rank_position_014

Você ocupa a posição 14 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 14; contexto válido.
- Destino: ranking.

## ctx_rank_position_015

Você ocupa a posição 15 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 15; contexto válido.
- Destino: ranking.

## ctx_rank_position_016

Você ocupa a posição 16 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 16; contexto válido.
- Destino: ranking.

## ctx_rank_position_017

Você ocupa a posição 17 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 17; contexto válido.
- Destino: ranking.

## ctx_rank_position_018

Você ocupa a posição 18 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 18; contexto válido.
- Destino: ranking.

## ctx_rank_position_019

Você ocupa a posição 19 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 19; contexto válido.
- Destino: ranking.

## ctx_rank_position_020

Você ocupa a posição 20 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 20; contexto válido.
- Destino: ranking.

## ctx_rank_position_021

Você ocupa a posição 21 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 21; contexto válido.
- Destino: ranking.

## ctx_rank_position_022

Você ocupa a posição 22 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 22; contexto válido.
- Destino: ranking.

## ctx_rank_position_023

Você ocupa a posição 23 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 23; contexto válido.
- Destino: ranking.

## ctx_rank_position_024

Você ocupa a posição 24 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 24; contexto válido.
- Destino: ranking.

## ctx_rank_position_025

Você ocupa a posição 25 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 25; contexto válido.
- Destino: ranking.

## ctx_rank_position_026

Você ocupa a posição 26 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 26; contexto válido.
- Destino: ranking.

## ctx_rank_position_027

Você ocupa a posição 27 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 27; contexto válido.
- Destino: ranking.

## ctx_rank_position_028

Você ocupa a posição 28 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 28; contexto válido.
- Destino: ranking.

## ctx_rank_position_029

Você ocupa a posição 29 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 29; contexto válido.
- Destino: ranking.

## ctx_rank_position_030

Você ocupa a posição 30 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 30; contexto válido.
- Destino: ranking.

## ctx_rank_position_031

Você ocupa a posição 31 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 31; contexto válido.
- Destino: ranking.

## ctx_rank_position_032

Você ocupa a posição 32 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 32; contexto válido.
- Destino: ranking.

## ctx_rank_position_033

Você ocupa a posição 33 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 33; contexto válido.
- Destino: ranking.

## ctx_rank_position_034

Você ocupa a posição 34 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 34; contexto válido.
- Destino: ranking.

## ctx_rank_position_035

Você ocupa a posição 35 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 35; contexto válido.
- Destino: ranking.

## ctx_rank_position_036

Você ocupa a posição 36 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 36; contexto válido.
- Destino: ranking.

## ctx_rank_position_037

Você ocupa a posição 37 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 37; contexto válido.
- Destino: ranking.

## ctx_rank_position_038

Você ocupa a posição 38 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 38; contexto válido.
- Destino: ranking.

## ctx_rank_position_039

Você ocupa a posição 39 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 39; contexto válido.
- Destino: ranking.

## ctx_rank_position_040

Você ocupa a posição 40 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 40; contexto válido.
- Destino: ranking.

## ctx_rank_position_041

Você ocupa a posição 41 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 41; contexto válido.
- Destino: ranking.

## ctx_rank_position_042

Você ocupa a posição 42 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 42; contexto válido.
- Destino: ranking.

## ctx_rank_position_043

Você ocupa a posição 43 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 43; contexto válido.
- Destino: ranking.

## ctx_rank_position_044

Você ocupa a posição 44 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 44; contexto válido.
- Destino: ranking.

## ctx_rank_position_045

Você ocupa a posição 45 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 45; contexto válido.
- Destino: ranking.

## ctx_rank_position_046

Você ocupa a posição 46 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 46; contexto válido.
- Destino: ranking.

## ctx_rank_position_047

Você ocupa a posição 47 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 47; contexto válido.
- Destino: ranking.

## ctx_rank_position_048

Você ocupa a posição 48 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 48; contexto válido.
- Destino: ranking.

## ctx_rank_position_049

Você ocupa a posição 49 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 49; contexto válido.
- Destino: ranking.

## ctx_rank_position_050

Você ocupa a posição 50 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 50; contexto válido.
- Destino: ranking.

## ctx_rank_position_051

Você ocupa a posição 51 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 51; contexto válido.
- Destino: ranking.

## ctx_rank_position_052

Você ocupa a posição 52 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 52; contexto válido.
- Destino: ranking.

## ctx_rank_position_053

Você ocupa a posição 53 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 53; contexto válido.
- Destino: ranking.

## ctx_rank_position_054

Você ocupa a posição 54 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 54; contexto válido.
- Destino: ranking.

## ctx_rank_position_055

Você ocupa a posição 55 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 55; contexto válido.
- Destino: ranking.

## ctx_rank_position_056

Você ocupa a posição 56 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 56; contexto válido.
- Destino: ranking.

## ctx_rank_position_057

Você ocupa a posição 57 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 57; contexto válido.
- Destino: ranking.

## ctx_rank_position_058

Você ocupa a posição 58 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 58; contexto válido.
- Destino: ranking.

## ctx_rank_position_059

Você ocupa a posição 59 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 59; contexto válido.
- Destino: ranking.

## ctx_rank_position_060

Você ocupa a posição 60 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 60; contexto válido.
- Destino: ranking.

## ctx_rank_position_061

Você ocupa a posição 61 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 61; contexto válido.
- Destino: ranking.

## ctx_rank_position_062

Você ocupa a posição 62 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 62; contexto válido.
- Destino: ranking.

## ctx_rank_position_063

Você ocupa a posição 63 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 63; contexto válido.
- Destino: ranking.

## ctx_rank_position_064

Você ocupa a posição 64 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 64; contexto válido.
- Destino: ranking.

## ctx_rank_position_065

Você ocupa a posição 65 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 65; contexto válido.
- Destino: ranking.

## ctx_rank_position_066

Você ocupa a posição 66 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 66; contexto válido.
- Destino: ranking.

## ctx_rank_position_067

Você ocupa a posição 67 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 67; contexto válido.
- Destino: ranking.

## ctx_rank_position_068

Você ocupa a posição 68 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 68; contexto válido.
- Destino: ranking.

## ctx_rank_position_069

Você ocupa a posição 69 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 69; contexto válido.
- Destino: ranking.

## ctx_rank_position_070

Você ocupa a posição 70 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 70; contexto válido.
- Destino: ranking.

## ctx_rank_position_071

Você ocupa a posição 71 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 71; contexto válido.
- Destino: ranking.

## ctx_rank_position_072

Você ocupa a posição 72 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 72; contexto válido.
- Destino: ranking.

## ctx_rank_position_073

Você ocupa a posição 73 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 73; contexto válido.
- Destino: ranking.

## ctx_rank_position_074

Você ocupa a posição 74 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 74; contexto válido.
- Destino: ranking.

## ctx_rank_position_075

Você ocupa a posição 75 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 75; contexto válido.
- Destino: ranking.

## ctx_rank_position_076

Você ocupa a posição 76 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 76; contexto válido.
- Destino: ranking.

## ctx_rank_position_077

Você ocupa a posição 77 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 77; contexto válido.
- Destino: ranking.

## ctx_rank_position_078

Você ocupa a posição 78 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 78; contexto válido.
- Destino: ranking.

## ctx_rank_position_079

Você ocupa a posição 79 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 79; contexto válido.
- Destino: ranking.

## ctx_rank_position_080

Você ocupa a posição 80 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 80; contexto válido.
- Destino: ranking.

## ctx_rank_position_081

Você ocupa a posição 81 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 81; contexto válido.
- Destino: ranking.

## ctx_rank_position_082

Você ocupa a posição 82 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 82; contexto válido.
- Destino: ranking.

## ctx_rank_position_083

Você ocupa a posição 83 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 83; contexto válido.
- Destino: ranking.

## ctx_rank_position_084

Você ocupa a posição 84 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 84; contexto válido.
- Destino: ranking.

## ctx_rank_position_085

Você ocupa a posição 85 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 85; contexto válido.
- Destino: ranking.

## ctx_rank_position_086

Você ocupa a posição 86 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 86; contexto válido.
- Destino: ranking.

## ctx_rank_position_087

Você ocupa a posição 87 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 87; contexto válido.
- Destino: ranking.

## ctx_rank_position_088

Você ocupa a posição 88 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 88; contexto válido.
- Destino: ranking.

## ctx_rank_position_089

Você ocupa a posição 89 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 89; contexto válido.
- Destino: ranking.

## ctx_rank_position_090

Você ocupa a posição 90 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 90; contexto válido.
- Destino: ranking.

## ctx_rank_position_091

Você ocupa a posição 91 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 91; contexto válido.
- Destino: ranking.

## ctx_rank_position_092

Você ocupa a posição 92 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 92; contexto válido.
- Destino: ranking.

## ctx_rank_position_093

Você ocupa a posição 93 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 93; contexto válido.
- Destino: ranking.

## ctx_rank_position_094

Você ocupa a posição 94 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 94; contexto válido.
- Destino: ranking.

## ctx_rank_position_095

Você ocupa a posição 95 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 95; contexto válido.
- Destino: ranking.

## ctx_rank_position_096

Você ocupa a posição 96 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 96; contexto válido.
- Destino: ranking.

## ctx_rank_position_097

Você ocupa a posição 97 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 97; contexto válido.
- Destino: ranking.

## ctx_rank_position_098

Você ocupa a posição 98 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 98; contexto válido.
- Destino: ranking.

## ctx_rank_position_099

Você ocupa a posição 99 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 99; contexto válido.
- Destino: ranking.

## ctx_rank_position_100

Você ocupa a posição 100 no ranking deste período.

- Papel: ambos.
- Condição: Consulta explícita; posição oficial atual igual a 100; contexto válido.
- Destino: ranking.

## ctx_driver_status_ontrack_1

Seu trabalho está no prazo e avançando bem. Continue assim.

- Papel: motorista.
- Condição: Trabalho em andamento, com avanço, no ritmo do prazo (sem comparação numérica falada).
- Destino: trabalho_atual.

## ctx_driver_status_ontrack_2

Tudo certo com a sua operação: dentro do prazo e no ritmo. Siga firme.

- Papel: motorista.
- Condição: Trabalho em andamento, com avanço, no ritmo do prazo (sem comparação numérica falada).
- Destino: trabalho_atual.

## ctx_driver_status_ontrack_3

Operação no prazo e com bom andamento. Você está no caminho certo.

- Papel: motorista.
- Condição: Trabalho em andamento, com avanço, no ritmo do prazo (sem comparação numérica falada).
- Destino: trabalho_atual.

## ctx_driver_status_ahead_1

Você está adiantado na operação. Excelente ritmo.

- Papel: motorista.
- Condição: Trabalho em andamento com progresso bem à frente do tempo consumido.
- Destino: trabalho_atual.

## ctx_driver_status_ahead_2

Seu trabalho está à frente do prazo. Ótimo desempenho, continue.

- Papel: motorista.
- Condição: Trabalho em andamento com progresso bem à frente do tempo consumido.
- Destino: trabalho_atual.

## ctx_driver_progress_made_1

Mais um avanço registrado na sua operação. Siga em frente.

- Papel: motorista.
- Condição: Avanço confirmado pelo servidor com o trabalho em bom estado; no máximo uma vez a cada 30 minutos e sem marco no mesmo momento.
- Destino: trabalho_atual.

## ctx_driver_progress_made_2

Seu trabalho avançou. Bom andamento.

- Papel: motorista.
- Condição: Avanço confirmado pelo servidor com o trabalho em bom estado; no máximo uma vez a cada 30 minutos e sem marco no mesmo momento.
- Destino: trabalho_atual.

## ctx_driver_progress_made_3

Avanço confirmado. Continue nesse ritmo.

- Papel: motorista.
- Condição: Avanço confirmado pelo servidor com o trabalho em bom estado; no máximo uma vez a cada 30 minutos e sem marco no mesmo momento.
- Destino: trabalho_atual.

## ctx_driver_deadline_near_ontrack_1

O prazo está chegando, e você está no ritmo. Mantenha o foco.

- Papel: motorista.
- Condição: Prazo próximo com o progresso acompanhando o tempo.
- Destino: trabalho_atual.

## ctx_driver_deadline_near_ontrack_2

Falta pouco para o prazo, mas ainda dá tempo. Siga firme.

- Papel: motorista.
- Condição: Prazo próximo com o progresso acompanhando o tempo.
- Destino: trabalho_atual.

## ctx_driver_stalled_nudge_1

Sua operação está parada há um tempo. Quando puder, retome o trabalho.

- Papel: motorista.
- Condição: Sem avanço confirmado acima do limite, com dados sincronizados e sem registros locais pendentes.
- Destino: trabalho_atual.

## ctx_driver_stalled_nudge_2

Faz um tempo que não há avanço na operação. Vamos retomar?

- Papel: motorista.
- Condição: Sem avanço confirmado acima do limite, com dados sincronizados e sem registros locais pendentes.
- Destino: trabalho_atual.

## ctx_driver_resumed_warm

Você retomou o trabalho. Bom ver o avanço de volta.

- Papel: motorista.
- Condição: Avanço confirmado depois de aviso de inatividade já falado.
- Destino: trabalho_atual.

## ctx_driver_done_early_1

Operação concluída antes do prazo. Desempenho excelente, parabéns!

- Papel: motorista.
- Condição: Concluída com boa folga em relação ao prazo oficial.
- Destino: trabalho_atual.

## ctx_driver_done_early_2

Você finalizou com folga no prazo. Que ótimo trabalho!

- Papel: motorista.
- Condição: Concluída com boa folga em relação ao prazo oficial.
- Destino: trabalho_atual.

## ctx_driver_done_ontime_1

Operação concluída dentro do prazo. Parabéns pelo trabalho!

- Papel: motorista.
- Condição: Concluída dentro do prazo, sem folga relevante.
- Destino: trabalho_atual.

## ctx_driver_done_ontime_2

Trabalho finalizado no prazo. Missão cumprida.

- Papel: motorista.
- Condição: Concluída dentro do prazo, sem folga relevante.
- Destino: trabalho_atual.

## ctx_driver_done_late_1

Operação concluída, mas fora do prazo. Confira o resultado e siga em frente.

- Papel: motorista.
- Condição: Concluída depois do prazo oficial.
- Destino: trabalho_atual.

## ctx_driver_done_late_2

Trabalho finalizado depois do prazo. Na próxima, você faz ainda melhor.

- Papel: motorista.
- Condição: Concluída depois do prazo oficial.
- Destino: trabalho_atual.

## ctx_driver_done_nodeadline

Operação concluída. Bom trabalho!

- Papel: motorista.
- Condição: Concluída sem prazo comparável.
- Destino: trabalho_atual.

## ctx_driver_done_generic

Operação finalizada. Confira o resultado no histórico.

- Papel: motorista.
- Condição: Concluída (reserva quando o resultado de prazo não puder ser classificado).
- Destino: trabalho_atual.

## ctx_admin_status_ok_1

Sua empresa está em ordem. Nenhum ponto de atenção no momento.

- Papel: empresario.
- Condição: Todas as fontes carregadas e nenhum ponto de atenção encontrado.
- Destino: operacoes.

## ctx_admin_status_ok_2

Tudo em ordem na empresa. As operações seguem dentro do esperado.

- Papel: empresario.
- Condição: Todas as fontes carregadas e nenhum ponto de atenção encontrado.
- Destino: operacoes.

## ctx_admin_status_ok_3

A empresa está bem: trabalhos no prazo e sem pendências importantes.

- Papel: empresario.
- Condição: Todas as fontes carregadas e nenhum ponto de atenção encontrado.
- Destino: operacoes.

## ctx_admin_status_attention_1

Há itens que precisam de ação na empresa. Abra a Situação e comece pelo primeiro da lista.

- Papel: empresario.
- Condição: Há ao menos um ponto que exige decisão.
- Destino: operacoes.

## ctx_admin_status_attention_2

Sua empresa tem itens que precisam da sua decisão. Abra a Situação e resolva o primeiro da lista.

- Papel: empresario.
- Condição: Há ao menos um ponto que exige decisão.
- Destino: operacoes.

## ctx_admin_next_finish

Comece por finalizar os trabalhos que já atingiram a meta.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: operacoes.

## ctx_admin_next_overdue

Comece por acompanhar os trabalhos com prazo vencido.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: operacoes.

## ctx_admin_next_stalled

Comece por verificar os motoristas parados.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: operacoes.

## ctx_admin_next_assign

Comece designando trabalho aos motoristas disponíveis.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: operacoes.

## ctx_admin_next_proposals

Comece respondendo às propostas de parceria.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: parcerias.

## ctx_admin_next_candidates

Comece analisando as candidaturas do RH.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: rh.

## ctx_admin_next_payments

Comece conferindo os pagamentos pendentes.

- Papel: empresario.
- Condição: Ação prioritária do boletim (uma por boletim, na ordem de prioridade).
- Destino: carteira.

## ctx_achievement_unlocked

Confira, você desbloqueou uma nova conquista.

- Papel: ambos.
- Condição: Conquista nova desbloqueada (nível novo de uma conquista do perfil).
- Destino: conquistas.

## ctx_admin_risk_late

Prazo em risco. No ritmo atual, há operação que deve terminar depois do prazo. Abra Trabalhos ativos e converse com o responsável.

- Papel: empresario.
- Condição: Uma operação deve terminar depois do prazo no ritmo atual.
- Destino: operacoes.

## ctx_admin_risk_late_many

Prazo em risco. No ritmo atual, várias operações devem terminar depois do prazo. Abra Trabalhos ativos e comece pela mais próxima do vencimento.

- Papel: empresario.
- Condição: Várias operações devem terminar depois do prazo no ritmo atual.
- Destino: operacoes.

## ctx_admin_work_waiting_start

Há operação designada que ainda não foi iniciada. Abra Trabalhos ativos e peça ao motorista para iniciar.

- Papel: empresario.
- Condição: Operação designada e ainda não iniciada.
- Destino: operacoes.

## ctx_admin_work_waiting_start_many

Várias operações designadas ainda não foram iniciadas. Abra Trabalhos ativos e cobre o início de cada uma.

- Papel: empresario.
- Condição: Várias operações designadas e ainda não iniciadas.
- Destino: operacoes.

## ctx_admin_work_overdue_many

Prazo vencido em vários trabalhos. Abra Trabalhos ativos e comece pelo mais atrasado: cobre a entrega ou ajuste o prazo.

- Papel: empresario.
- Condição: Várias operações com prazo vencido.
- Destino: operacoes.

## ctx_admin_work_stalled_many

Vários trabalhos estão parados, sem novos registros. Abra Trabalhos ativos e cobre os motoristas, começando pelo mais antigo.

- Papel: empresario.
- Condição: Várias operações sem novos registros.
- Destino: operacoes.

## ctx_admin_work_stalled_long

Um trabalho está parado há mais de um dia. Cobre o motorista agora ou passe a operação para outro.

- Papel: empresario.
- Condição: Operação sem novos registros há mais de um dia.
- Destino: operacoes.

## ctx_admin_ready_to_finish_many

Meta atingida em vários trabalhos. Abra Trabalhos ativos e finalize cada um para concluir as operações.

- Papel: empresario.
- Condição: Várias operações com a meta atingida aguardando finalização.
- Destino: operacoes.

## ctx_rh_candidates_many

Há várias candidaturas esperando análise. Abra Recursos Humanos e aprove ou recuse cada uma para fechar a equipe.

- Papel: empresario.
- Condição: Várias candidaturas aguardando análise.
- Destino: rh.

## ctx_wallet_payable_many

Há vários pagamentos pendentes. Abra a Carteira e confirme os valores e quem vai receber.

- Papel: empresario.
- Condição: Vários pagamentos pendentes da empresa.
- Destino: carteira.

## ctx_partner_offers_many

Há várias propostas de parceria esperando resposta. Abra Parcerias e responda começando pela de prazo mais curto.

- Papel: empresario.
- Condição: Várias propostas de parceria aguardando resposta.
- Destino: parcerias.

## ctx_driver_risk_late

Atenção ao ritmo. No ritmo atual, sua operação deve terminar depois do prazo. Acelere as próximas viagens e priorize este trabalho.

- Papel: motorista.
- Condição: Operação do motorista deve terminar depois do prazo no ritmo atual.
- Destino: trabalho_atual.

## ctx_driver_stalled_long

Sua operação está parada há mais de um dia. Retome as viagens ou avise a empresa se houver algum problema.

- Papel: motorista.
- Condição: Operação do motorista sem novos registros há mais de um dia.
- Destino: trabalho_atual.

## ctx_driver_offers_many

Você tem vários trabalhos aguardando resposta. Abra Trabalhos recebidos e escolha por qual começar.

- Papel: motorista.
- Condição: Vários trabalhos recebidos aguardando resposta do motorista.
- Destino: trabalho_atual.
