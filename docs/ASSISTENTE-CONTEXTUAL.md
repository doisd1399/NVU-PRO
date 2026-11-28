# NVU — Assistente contextual de voz (1.0.602 → 1.0.603)

Camada sobre o canal único de voz existente. As 49 frases originais (saudações, Modo Pro e eventos) **não foram alteradas**: os 98 MP3 e o `manifest.json` original continuam byte a byte iguais (verificado por hash em `scripts/test-context-assets.mjs`).

## O que entrou

- **207 frases × 2 vozes = 414 MP3** (174 do pacote original + 33 do boletim, integradas na 1.0.605) em `public/audio/nvu/{male,female}/ctx_*.mp3` (vozes pt-BR-AntonioNeural 1,24× e pt-BR-FranciscaNeural 1,12×, as do pacote), `context-roteiro.json` e `context-manifest.json` (hash, duração e texto de cada arquivo). 74 falas de acompanhamento e gestão + posições 1–100 do ranking.
- `src/lib/assistant/contextCatalog.ts` e `android/.../NvuVoiceContextCues.java`: **gerados** do roteiro por `scripts/build-context-voice-catalog.mjs` (`--check` no QA).
- `selector.ts`: seletor tipado (porte do de referência). Os 63 cenários do pacote rodam contra ele (`scripts/fixtures/context-voice-scenarios.json`).
- `appFacts.ts`: fatos oficiais a partir dos dados já carregados (progresso = viagens confirmadas ÷ meta; prazo = `dueAt`/`deadlineDate`; tempo consumido a partir do início real; resultado dentro/fora do prazo = mesma comparação do resumo do resultado; pagamento ligado a um trabalho só via pagamento → oferta → `jobId`).
- `memory.ts`: memória persistente **por conta + papel + empresa + simulador** (última consulta, fatos comunicados, marcos por trabalho, última classificação por escopo de ranking, fatos detectados ainda não falados, trabalhos citados em avisos).
- `engine.ts`: detecta mudanças reais **depois de uma primeira carga silenciosa**, mantém pendências com validade, reavalia/descarta fatos resolvidos, monta resumos de até 3 informações (≤ 25 s) e as ações "abrir registro".
- `runtime.ts`: liga motor e canal de voz; filtro das falas originais já cobertas (uma fala por acontecimento).
- `VoiceContextBridge.tsx`: alimenta o motor com as fontes **já carregadas** (store de trabalhos, vínculos e as observações dos serviços existentes). Sem nova assinatura, sem consulta periódica; um relógio local de 20 s reavalia dados em memória.
- Controlador (`voiceAssistantCore.ts`): `contextual()` (revalidação antes de tocar, `onStart` real), `speakSummary()` (até 3 frases em sequência, sem o intervalo mínimo), troca de conta/papel/empresa/simulador **interrompe a fala e limpa a fila**, filtro das falas originais cobertas, configuração `context` (Acompanhamento contextual) persistida por conta.
- Android: lista fechada de frases contextuais e parâmetro `chain` para resumos em sequência (`NvuVoicePlayback`/`NvuVoicePlugin`).
- Ranking: `RankingGlobal` e `useProfileRanking` emitem a **posição oficial já calculada** (nunca recalculada) como observação `ranking`.
- Interface (`VoiceAssistantSettings`, mesmo painel compacto dos menus): Ouvir meu trabalho / situação da empresa / meu ranking / O que precisa de atenção / Parar reprodução, detalhes que justificam cada fala, "Abrir" (Trabalhos ativos e Parcerias já filtrados) e "Último aviso".

## Regras que o código garante (e os testes exercitam)

- Primeira carga e reinício não narram histórico. Salto de 20% → 80% fala só o marco de 75%; marcos falados persistem.
- "Comunicado" = o áudio **começou**. Fila, cancelamento ou falha deixam o fato reavaliável (validade de 30 min); fato resolvido nunca toca.
- Inatividade só com trabalho ativo, dados sincronizados, sem registros locais pendentes e acima de 15% da duração (15 min–24 h). Offline não comprova abandono. Retomada só após aviso falado e avanço confirmado.
- Meta atingida (`awaiting_completion`) ≠ finalizado. Progresso/prazo/pagamento/ranking desconhecidos ou carregando **não viram zero nem sucesso**.
- Combinadas só com todos os fatos confirmados: pagamento do **mesmo** trabalho; subida no ranking só com subida comprovada, mesmo sujeito/contexto/período e dentro de 10 min; avisos individuais cobertos pelos mesmos fatos são substituídos.
- Ranking: comparação só com o mesmo conta/sujeito/papel/empresa/simulador/tipo/período; primeira observação, virada de período e empate não geram subida/queda; 1–100 usam a gravação exata, acima disso a universal (a tela mostra a posição real).
- Modo Discreto deixa passar só frases de prioridade ≥ 80. Nada interrompe a fala em andamento, exceto o pedido explícito do usuário e a troca de contexto; a fala do Modo Pro nunca é cortada.
- Falas originais **cobertas** por frases contextuais (conclusão, início, cancelamento, oferta, prazo, meio/última viagem, atraso e aceite/recusa/candidatura/proposta/crédito da empresa) são descartadas **somente** com o acompanhamento ligado e a fonte carregada. As confirmações do Modo Pro (`event_pro_ready`, `event_trip_detected`, `event_trip_saved*`, `event_pause_needed`, `event_trip_failed`, `event_offline`, `event_back_online`) nunca são filtradas.

## Testes

Controlados, com dados fictícios, relógio e áudio simulados — **não substituem validação em aparelho**:

- `test-context-assets.mjs` — 414 MP3, hashes, 98 originais intactos, catálogo/lista nativa, cache offline.
- `test-context-selector.mts` — 63 cenários do pacote.
- `test-context-assistant.mts` — 28 testes (marcos, prazo, inatividade, ranking, empresa, memória, reinício).
- `test-context-playback.mts` — 10 testes do canal.
- `test-context-runtime.mts` — 10 testes do runtime (troca de contexto, reinício, filtro das originais).
- Java: `test-voice-native.mjs` (24 verificações, inclui frases contextuais e `chain`).

## Página do assistente e chat (1.0.607)
- O painel do menu foi substituído por dois atalhos (`MenuShortcuts`): **Assistente de voz** → `/{admin|driver}/assistente` (`AssistantPageView`: estado, Situação e Configurações) e **Chat** → `/{admin|driver}/chat`.
- "Cobrar motorista" agora é **Enviar mensagem**: abre `MessageComposer` com texto sugerido (`suggestedMessage`, editável) e envia pelo chat com o `jobId`; a função avulsa `nudgeDriverAboutWork` (já publicada na 1.0.606) deixa de ser usada pelo app.
- **Chat:** `sendChatMessage` (única escrita), `chat_threads/{id}/messages`, caixa por pessoa em `chat_inbox/{uid}/threads/{id}` (título, prévia, não lidas) e `chat_limits`. Conversas `cd_{empresa}_{motorista}` e `cc_{empresaA}_{empresaB}`. Regras: só participantes leem mensagens; o cliente só zera `unread` da própria caixa. Aviso `CHAT_MESSAGE` (um por conversa e destinatário) abre a conversa.
- **Limites:** não validado em aparelho real; gestores que entram na empresa depois só veem as mensagens novas (participantes são fixados no envio); sem anexos, sem edição/apagar, sem confirmação de leitura por mensagem.

## Painel, Situação agora e novas funções (1.0.606)
- **Menu:** cabeçalho + botões "Configurações" e "Situação agora" (indicador de atenção). As telas abrem fora do menu (`VoiceAssistantSheets`, estado em `sheetStore`), então fechar o menu não perde a tela. Volume padrão 20% (migração única de 75%).
- **Situação agora** (`situation.ts`, funções puras): cartões por trabalho/item com motorista, tempo parado, entregas que faltam, prazo, previsão pelo ritmo real (≥ 1 entrega e ≥ 10 min) e aviso de risco de atrasar. O áudio continua universal: nomes e números só na tela. Sem carimbo de avanço do servidor (`progressUpdatedAt`), o cartão diz "desde que este aparelho acompanha", nunca "último avanço".
- **Ciente / Daqui 1 h:** adiamento por `categoria|id` na memória (persistente, expira sozinho). Item adiado sai da lista, da fala e do boletim; o boletim não diz "em ordem" se houver algo silenciado (`hiddenByPreference`).
- **Categorias:** Prazos, Parado, RH, Parcerias e pagamentos, Ranking (`categories.ts`). Só afetam o que é falado; conclusões, saudações e o estado geral nunca são silenciados.
- **Resumo do dia / 7 dias** (empresário): concluídos, no prazo, fora do prazo, em andamento, vencidos e parados agora, e quem está há mais tempo sem avanço. Só trabalhos já carregados neste aparelho.
- **Cobrar motorista:** `nudgeDriverAboutWork` (nas duas regiões). Só gestor da empresa do trabalho; só trabalho `active`/`delayed` com motorista; 1 aviso a cada 2 h por trabalho; cria uma notificação `JOB_NUDGE` só para o motorista e um controle em `driver_nudges/{trabalho}`. Não altera o trabalho.
- **Limites:** não validado em aparelho real; o app não sabe se o celular do motorista está sem internet (só o próprio motorista vê isso); horário de silêncio não existe.

## Áudios do boletim (1.0.605)
Os 66 MP3 das 33 frases do boletim foram gerados com o mesmo método e as mesmas vozes, validados (texto, voz, velocidade, hash, as duas vozes, 44,1 kHz mono 128 kbit/s, 1–15 s) por `scripts/merge-context-audios.mjs` e integrados: manifesto 414/414. As frases antigas de "parado", "retomada" e "concluído" seguem no catálogo só como reserva. **Não houve revisão auditiva humana** dos 66 arquivos: ouça pelo menos uma frase de cada grupo nas duas vozes.

## Pendente (exige aparelho/dados reais)

Teste em Android físico com o áudio dos simuladores, conta real de motorista e de empresário, ETS2/ATS/TOE 3 e Windows; calibração do limite de inatividade e da janela "subida ↔ conclusão" com operações reais; coordenação entre dois aparelhos da mesma conta (cada aparelho tem a sua memória local).

## 1.0.603 — Boletim (substitui os botões de ouvir)

- **Sem botões de ouvir.** O painel do assistente mostra a situação atual com números, o último aviso (com "Abrir") e "Parar reprodução".
- **Motorista:** estado qualitativo calculado de progresso × tempo consumido do prazo oficial (sem afirmar "no prazo" sem comparação válida, sem avanço ou sem prazo): `ontrack` (|p−t| < 20 pontos), `ahead` (p−t ≥ 20), `prazo próximo no ritmo` (t ≥ 75% e p ≥ t−10), e os avisos atuais para atrasado/crítico/vencido/parado.
- **Uma vez por abertura:** a sessão é a do canal de voz (30 min sem atividade). Navegar de volta à Central com o app aberto não repete. O boletim entra logo depois da saudação, sem o intervalo de 8 s.
- **Empresário:** situação + UMA ação, na ordem: finalizar → vencidos → parados → designar → propostas → candidaturas → pagamentos. Espera até 8 s uma fonte de maior prioridade ainda carregando; depois fala só o que é verdadeiro com o que existe.
- **Variações** das frases alternam (a próxima só avança quando uma tocou de fato). **Reserva:** frase nova sem MP3 usa a frase atual equivalente; sem equivalente, silêncio.
- **Modo Discreto:** só prioridade ≥ 80 (prazo próximo, parado, vencido, conclusão, ação do empresário).
- **Ranking sem a tela aberta (1.0.604):** ao abrir a Central (empresário) ou a área do motorista, **uma vez por abertura do app**, o app chama a função `getRankingStanding` (somente leitura, 1 documento): ela devolve só a posição de quem pediu, no **agregado oficial do período atual** (semana), com a mesma ordenação da tela (valor, viagens, nome, id). Empresa só para quem administra aquela empresa. Agregado com mais de 6 h, sem carimbo, de outra versão, incompleto ou ausente = **silêncio** sobre ranking (nunca posição antiga). A função **não reconstrói** o agregado (isso continua sendo do `ensureRankingAggregates`, acionado pela tela de Ranking). As leituras do servidor têm origem própria (`srv:global` / `srv:entre`): só se comparam entre si (subiu/caiu entre duas aberturas do app, com referência de até 72 h) e **nunca** com a posição da tela. **Limite:** o agregado já vem filtrado por empresa elegível na última reconciliação, mas a tela ainda refiltra com vínculos e nomes ao vivo; em empate exato de valor e viagens o desempate por nome pode diferir da tela em uma posição. Por isso o áudio de ranking é qualitativo e o texto "Situação agora" marca a origem como "(resumo)". Testes: `ranking-standing-policy`, `ranking-standing-client` (QA) e `npm run verify:ranking-standing` (emulador, 8 cenários).
