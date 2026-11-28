# NVU — Guia de integração do pacote contextual

Revisão 3 · 16/11/2026

## 1. Limite do material entregue

O pacote contém gravações e uma seleção de referência com dados fictícios. A integração exige o código atual da NVU. O módulo seletor.mjs não acessa Firebase, não consulta contas, não reproduz áudio e não publica alterações.

Suas funções cobrem:
- selectDriver: situação atual, progresso e prazo combinados, falta de avanço e retomada já comprovadas, finalização, resultado e vínculo financeiro.
- selectRanking: posição atual, direção e mudança de faixa com escopo comparável.
- selectBusiness: prioridades e algumas combinações de mudanças da empresa.
- highestNewMilestone: maior marco novo, com tratamento de salto, primeira carga e correções.

Os demais eventos do roteiro, como nova candidatura e crédito, devem ser conectados aos observadores existentes. O catálogo sozinho não implementa esses observadores.

## 2. Fatos oficiais e autorização

O adaptador do aplicativo fornece os fatos já autorizados do mesmo contexto dos painéis:
- Usuário e papel em uso.
- Empresa, simulador, período e tipo de ranking.
- Identificador do sujeito ranqueado: motorista ou empresa.
- Identificador do trabalho e dos registros mencionados.
- Fontes carregadas, sincronização e pendências locais relevantes.
- Progresso oficial, prazo e estados de conclusão.
- Referências de consulta e de fatos já comunicados.

A propriedade contextValid exige que o app tenha conferido identidade, papel, empresa, simulador e permissões. Não usar um valor constante para contornar essa verificação.

A propriedade complete se refere às fontes necessárias para a consulta em questão. Uma tela de RH não deve bloquear o resumo do motorista se seus dados forem irrelevantes para os fatos escolhidos.

## 3. Contrato do motorista

| Campo | Origem/semântica |
| --- | --- |
| workId | Identificador real e estável do trabalho |
| status | Estado oficial: active, awaiting_completion, completed ou canceled conforme mapeamento |
| progressPercent | Percentual oficial entre 0 e 100; ausência permanece desconhecida |
| elapsedPercent | Percentual de tempo consumido, calculado com a referência oficial; pode superar 100 |
| deadlinePassed | Vencimento oficial validado |
| canFinalize | Ação de finalização realmente disponível no estado atual |
| completedOnTime | Resultado oficial de comparação de conclusão e prazo; null quando desconhecido |
| stalledVerified | Regra de falta de avanço já satisfeita, com fila sincronizada e intervalo mínimo |
| resumedAfterReminder | Avanço confirmado depois de orientação anterior de inatividade |
| payment.workId | Vínculo financeiro com o trabalho em questão |
| payment.state | pending ou recorded_paid, segundo o estado real do sistema |
| rankUpVerified | Subida já conferida, mesmo sujeito, contexto e período, na janela do resumo |

Em uma aplicação com outros nomes de estado, mapear explicitamente. Não converter awaiting_completion em completed.

A seleção automática e o resumo solicitado têm políticas diferentes:
- O resumo pode informar o estado atual novamente.
- O automático precisa de uma transição, fato novo ou lembrete permitido.
- A função selectDriver escolhe a mensagem adequada à situação; o controle de eventos deve decidir quando há motivo para reproduzi-la.

## 4. Progresso, prazo e inatividade

Os cálculos usam os seletores oficiais da aplicação.

Para comparar prazo e progresso:
1. Determinar a referência de início e o vencimento efetivo do trabalho segundo o produto.
2. Considerar prorrogações e suspensões suportadas.
3. Calcular o tempo consumido sem reiniciá-lo ao abrir o app.
4. Comparar apenas quando as referências forem válidas.

Uma diferença entre progresso e tempo consumido indica condição para orientação, sem prever com certeza quando a pessoa terminará.

A falta de avanço exige observação válida da última mudança de progresso. Perda de internet ou fila de registros pendentes não comprova que a pessoa deixou de trabalhar.

## 5. Memória da conta

Criar referências separadas por conta, papel, empresa, simulador e período:
- Snapshot completo da última consulta.
- Fatos efetivamente comunicados e horário.
- Marcos já anunciados por workId.
- Última classificação comparável e última classificação comunicada.
- Trabalhos citados em avisos anteriores de atenção.

Na primeira carga, registrar uma referência e permitir resumo da situação atual. Não narrar acontecimentos históricos como novidades.

A expressão “desde sua última consulta” exige um intervalo com referência conhecida. O snapshot deve ser atualizado na consulta bem-sucedida ao contexto; o controle de reprodução registra separadamente o que foi ouvido ou ao menos efetivamente iniciado.

Não considerar um aviso comunicado apenas porque foi colocado na fila. Cancelamento, mudança de contexto ou falha de reprodução devem permitir a reavaliação sem perder o fato.

Abrir um registro é diferente de resolver a pendência. O estado do dado determina a resolução.

Persistência dessa memória e coordenação entre dispositivos são trabalho do aplicativo. O pacote não promete prevenção de duplicidade entre aparelhos.

## 6. Mensagens combinadas e substituição

As mensagens combinadas precisam de todos os fatos necessários, no mesmo contexto e atualizados.

O campo supersedes indica as famílias de mensagens que podem ser substituídas. A substituição só vale para os mesmos identificadores de fatos:
- Um resultado com pagamento pendente cobre o pagamento daquele trabalho.
- Não cobre pagamentos de outros trabalhos.
- Uma conclusão e subida no ranking não provam relação de causa entre os fatos.
- Uma frase que afirma uma conclusão e uma proposta exige exatamente um evento de cada no intervalo.

Cada item da fila deve incluir ao menos cueId, scopeKey, factIds, workId quando aplicável, validade, prioridade e destino. Antes de reproduzir, revalidar se o conteúdo permanece verdadeiro.

As funções de referência retornam um ID por consulta. O montador de resumo do app deve reunir até três informações distintas, removendo apenas os factIds já cobertos e respeitando o tempo dos arquivos. Esse montador não está implementado no módulo entregue.

## 7. Ranking

Usar a posição oficial, incluindo seu critério de empates. Não recalcular a classificação a partir de dados parciais.

A comparação exige igualdade de:
accountId, subjectId, role, companyId, simulatorKey, rankingType e periodId.

Uma nova semana ou mês inicia outra referência. Troca de empresa ou simulador também impede comparação direta.

Na primeira observação:
- Consulta explícita pode informar a posição.
- Não há direção de subida/queda conhecida.
- A entrada no ranking exige ausência anterior comprovada no mesmo contexto.

O banco de voz cobre posições de 1 a 100. Acima disso, mostrar o número correto na tela e usar a gravação universal. Nunca substituir a posição real por 100.

## 8. Integração de reprodução e interface

Reutilizar o canal único de áudio e as preferências existentes após confirmar o estado do código atual.

Acrescentar:
- Ouvir meu trabalho.
- Ouvir situação da empresa.
- Ouvir meu ranking.
- O que precisa de atenção.
- Parar.
- Categorias, frequência, volume e escolha de voz.

Mostrar ao lado do áudio:
- Empresa e simulador.
- Registro ou conjunto de registros que justificam a fala.
- Percentual atual exato e vencimento quando aplicáveis.
- Valor e estado financeiro quando autorizado.
- Posição e período do ranking.
- Acesso à tela já filtrada.

Preservar as confirmações originais do Modo Pro. Um mesmo fato precisa de um único emissor de áudio. Resumos administrativos longos ficam para solicitação explícita ou momento apropriado identificado de forma confiável.

## 9. Priorização e teste real

Dar prioridade à intervenção operacional e à situação atual. Mensagens positivas não encobrem prazo crítico.

O teste de referência verificou 63 cenários. Antes de liberar o app, ainda validar:
- Mapeamento de dados e permissões com contas reais permitidas.
- Reconexão, cache, fila offline e reinício.
- Persistência de marcos e referência de consultas.
- Troca de conta, papel, empresa e simulador durante uma fala.
- Eventos simultâneos e substituição por factIds.
- Reprodução em Android físico e convivência com o áudio do simulador.
- Navegação e execução em Web e Windows aplicáveis.
- Integridade dos arquivos no build final.

