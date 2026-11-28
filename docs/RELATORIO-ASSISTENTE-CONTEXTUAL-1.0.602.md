# NVU 1.0.602 — Assistente contextual de voz: relatório

Base: projeto 1.0.601 (commit 57662c2). Commit desta entrega: `cb45fd7` (local, sem push). Android 1.0.602 (versionCode 602), Web 2.3.259.

## O que foi implementado

**Áudios.** Os 348 MP3 do pacote (174 frases × 2 vozes: 74 de acompanhamento/gestão + posições 1–100 do ranking) estão em `public/audio/nvu/{male,female}/ctx_*.mp3`, com `context-roteiro.json` e `context-manifest.json` (hash, duração e texto). Vozes, velocidade e qualidade preservadas. Os 98 MP3 originais e as confirmações do Modo Pro **não foram alterados** (conferidos por hash).

**Fontes reais.** Nenhuma consulta nova. O assistente usa o que as telas já carregam: store de trabalhos (progresso, prazo, estado), vínculos da empresa, e as observações já emitidas por parcerias, ofertas, pagamentos e candidaturas; a posição de ranking vem da própria tela de ranking/perfil (`RankingGlobal`, `useProfileRanking`), já calculada, nunca recalculada. Fonte carregando ou valor desconhecido não vira zero nem sucesso.

**Motorista.** Trabalho recebido, iniciado, cancelado por terceiros e prazo alterado; marcos 25/50/75/90 e meta atingida aguardando finalização (≠ finalizado); cruzamento progresso × tempo consumido; falta de avanço (só com dados sincronizados, sem registros locais pendentes e acima de 15% da duração, 15 min–24 h) e retomada; prazo curto/crítico/vencido; conclusão dentro/fora do prazo; combinadas com pagamento (somente do mesmo trabalho) e com subida no ranking (somente comprovada).

**Empresário.** Aceite/recusa de ofertas, trabalhos vencidos, com prazo curto e pouco avanço, sem avanço, aguardando finalização e concluídos; motoristas sem designação; candidaturas e mudanças de vínculo; propostas, aceite, recusa, atenção e conclusão de parcerias; crédito, pagamento e ajuste da carteira; riscos anteriores resolvidos; "desde sua última consulta". Resumos de até 3 informações (≤ 25 s) com ação "Abrir" já filtrada (Trabalhos ativos e Parcerias).

**Memória.** Por conta + papel + empresa + simulador: última consulta, fatos comunicados (só quando o áudio começou), marcos por trabalho, última classificação por escopo de ranking, fatos detectados ainda não falados (validade 30 min), trabalhos citados em avisos. Primeira carga e reinício não narram histórico; abrir uma pendência não a resolve.

**Ranking.** Comparação apenas no mesmo conta/sujeito/papel/empresa/simulador/tipo/período; primeira observação, virada de período e empate não geram subida/queda; 1–100 usam a gravação exata, acima disso a universal (a tela mostra a posição real).

**Reprodução e Modo Pro.** Um único canal: `contextual()` revalida antes de tocar; troca de conta/papel/empresa/simulador interrompe a fala e limpa a fila; Modo Discreto só deixa passar prioridade ≥ 80; resumos em sequência sem intervalo; a fala do Modo Pro nunca é cortada. Falas originais já cobertas por uma frase contextual (conclusão, início, cancelamento, oferta, prazo, meio/última viagem, atraso, aceite/recusa/candidatura/proposta/crédito da empresa) são descartadas **só** com o acompanhamento ligado e a fonte carregada; as confirmações do Modo Pro (`event_pro_ready`, `event_trip_detected`, `event_trip_saved*`, `event_pause_needed`, `event_trip_failed`, `event_offline`, `event_back_online`) nunca são filtradas.

**Interface.** No painel compacto do assistente: Ouvir meu trabalho, Ouvir situação da empresa, Ouvir meu ranking, O que precisa de atenção e Parar reprodução (os botões variam por papel), detalhes que justificam cada fala, "Abrir", "Último aviso" e a opção Acompanhamento contextual.

**Decisão que muda comportamento anterior:** trocar empresa/papel/simulador agora **interrompe** a fala em andamento (pedido novo); o teste antigo que dizia o contrário foi atualizado.

## Testes executados (todos controlados: dados fictícios, relógio e áudio simulados)

| Teste | Resultado |
| --- | --- |
| `npm run qa` (todos os passos, incluindo os 5 novos) | QA_PASS |
| 63 cenários do pacote contra o seletor TypeScript | 63/63 |
| `test-context-assistant` (marcos, salto 20→80, prazo, inatividade/offline, retomada, ranking, empresa, memória, reinício, contexto isolado) | 28/28 |
| `test-context-playback` (revalidação, Discreto, papel, troca de contexto, resumo em sequência, prioridade, Modo Pro) | 10/10 |
| `test-context-runtime` (fluxo completo, troca de contexto, reinício com a mesma memória, filtro das originais) | 10/10 |
| `test-context-assets` (348 MP3, 98 originais intactos, catálogo/lista nativa, cache offline) | passou |
| Java `test-voice-native` (inclui frases contextuais e resumo em sequência) | 24 verificações, sem sobreposição de áudio |
| Testes de voz existentes (controlador, eventos, controles, UI Chromium, ponte, offline, assets) | passaram após ajustes intencionais |

Durante os testes foram achados e corrigidos 4 defeitos reais: a primeira observação de ranking não gravava referência; o carimbo de progresso do servidor não zerava a contagem de inatividade; a janela "subida ↔ conclusão" usava o relógio real; a situação de atenção da empresa era narrada já na primeira carga.

## Builds

- Web 2.3.259: aprovado (`verify-release-web-source`).
- **APK release assinado**: `NVU-PRO-1.0.602-RELEASE.apk` (100 MB; era 75 MB: +28 MB de áudio). Assinatura v2/v3 verificada, **mesmo certificado do 1.0.601** (SHA-256 `806a03ea…4246ea`), alinhamento conferido, integridade (659 arquivos, sem OTA).
- MP3 nos assets finais: 446 (348 novos + 98 originais) conferidos por hash no APK e no `dist`, todos idênticos ao manifesto.

## Pendências concretas

1. **Nada foi validado em aparelho real**: Android físico com o áudio dos simuladores (ETS2/ATS/TOE 3/GTO), contas reais de motorista e de empresário, Windows com o jogo em foco.
2. Calibrar com operações reais: janela de inatividade (15% / 15 min–24 h), faixas de prazo (75%/90%) e a janela de 10 min entre subida no ranking e conclusão.
3. A posição do ranking só chega ao assistente quando o Ranking ou um cartão de ranking do perfil foi carregado na sessão; sem isso, "Ouvir meu ranking" diz que a posição ainda não está confirmada (não inventa).
4. Cada aparelho tem a sua memória local; não há coordenação entre dois aparelhos da mesma conta.
5. `qa:release` e `qa:gate` não foram reexecutados nesta entrega (o gate de dispositivo Android continua dependendo de aparelho/emulador).
6. Nada foi enviado ao GitHub nem publicado no servidor (o assistente é só cliente).

## Arquivos alterados (exceto os 348 MP3 novos em `public/audio/nvu/*/ctx_*.mp3`)

- alterado: `.github/workflows/apk-debug.yml`
- alterado: `.github/workflows/dist-build.yml`
- alterado: `NVU_RELEASE_METADATA.json`
- alterado: `README.md`
- alterado: `android/app/build.gradle`
- novo: `android/app/src/main/java/com/nvu/operacional/NvuVoiceContextCues.java`
- alterado: `android/app/src/main/java/com/nvu/operacional/NvuVoicePlayback.java`
- alterado: `android/app/src/main/java/com/nvu/operacional/NvuVoicePlugin.java`
- alterado: `capacitor.config.ts`
- novo: `docs/ASSISTENTE-CONTEXTUAL.md`
- novo: `docs/assistente-contextual/GUIA-INTEGRACAO.md`
- novo: `docs/assistente-contextual/PLANO-IMPLEMENTACAO.md`
- novo: `docs/assistente-contextual/PROVENIENCIA.json`
- novo: `docs/assistente-contextual/ROTEIRO.md`
- alterado: `package-lock.json`
- alterado: `package.json`
- novo: `public/audio/nvu/context-manifest.json`
- novo: `public/audio/nvu/context-roteiro.json`
- alterado: `qa/config.json`
- novo: `scripts/build-context-voice-catalog.mjs`
- novo: `scripts/fixtures/context-voice-scenarios.json`
- novo: `scripts/test-context-assets.mjs`
- novo: `scripts/test-context-assistant.mts`
- novo: `scripts/test-context-playback.mts`
- novo: `scripts/test-context-runtime.mts`
- novo: `scripts/test-context-selector.mts`
- alterado: `scripts/test-voice-assistant.mts`
- alterado: `scripts/test-voice-controls.mjs`
- alterado: `scripts/test-voice-native.mjs`
- alterado: `scripts/test-voice-ui.mjs`
- alterado: `src/App.tsx`
- alterado: `src/components/VoiceAssistantSettings.css`
- alterado: `src/components/VoiceAssistantSettings.tsx`
- novo: `src/components/VoiceContextBridge.tsx`
- alterado: `src/hooks/useProfileRanking.ts`
- novo: `src/lib/assistant/appFacts.ts`
- novo: `src/lib/assistant/contextCatalog.ts`
- novo: `src/lib/assistant/engine.ts`
- novo: `src/lib/assistant/memory.ts`
- novo: `src/lib/assistant/runtime.ts`
- novo: `src/lib/assistant/selector.ts`
- alterado: `src/lib/voiceAssetCache.ts`
- alterado: `src/lib/voiceAssistant.ts`
- alterado: `src/lib/voiceAssistantCore.ts`
- alterado: `src/lib/voiceEventSource.ts`
- alterado: `src/pages/RankingGlobal.tsx`
- alterado: `src/pages/admin/ActiveJobs.tsx`
- alterado: `src/pages/admin/Partnerships.tsx`
- alterado: `src/pages/admin/fleet/OperationsTab.tsx`
- alterado: `src/services/rewardService.ts`
