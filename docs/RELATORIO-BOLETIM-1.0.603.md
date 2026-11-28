# NVU 1.0.603 — Boletim do assistente: relatório

Base: 1.0.602. Commit local `c68579f` (sem push). Android 1.0.603 (versionCode 603), Web 2.3.260.

## O que mudou

**O assistente fala sozinho, sem botões de ouvir.** O painel mostra a "Situação agora" (com os números), o último aviso com "Abrir" e "Parar reprodução". O áudio é universal: nenhuma das frases novas fala número, nome ou valor.

**Motorista.** Estado qualitativo calculado de progresso × tempo consumido do prazo oficial: no ritmo, adiantado, prazo próximo no ritmo, e os avisos atuais para atrasado/crítico/vencido/parado. Nunca afirma "no prazo" sem comparação válida, sem avanço ou sem prazo. "Deu andamento" no máximo uma vez a cada 30 minutos, só em bom estado e nunca junto de um marco. Ao concluir: frase de conclusão antes do prazo, no prazo, fora do prazo, sem prazo comparável, ou genérica quando o resultado de prazo não pode ser confirmado (ex.: registros locais pendentes). As combinadas com pagamento do mesmo trabalho e subida comprovada no ranking continuam.

**Boletim por abertura.** A sessão é a do canal de voz (30 min sem atividade = nova abertura). Motorista: estado do trabalho ao entrar na área do motorista. Empresário: ao abrir a Central (aba Operações). Com o app aberto, voltar à Central não repete; reabrir o app fala de novo. O boletim entra logo depois da saudação, sem o intervalo de 8 s.

**Empresário.** Situação da empresa + UMA ação prioritária, na ordem: finalizar trabalhos com meta atingida → acompanhar vencidos → motoristas parados → designar motoristas livres → responder propostas → analisar candidaturas → pagamentos pendentes. "Em ordem" só quando todas as fontes carregaram e nada foi encontrado. Se uma fonte de maior prioridade ainda carrega, espera até 8 s e depois fala só o que é verdadeiro com o que existe. A tela abre já filtrada. Os pagamentos pendentes são lidos uma vez por abertura (até 25 documentos, sem assinatura).

**Variações e reserva.** As frases com variações alternam (a próxima só avança quando uma tocou de fato). Enquanto o MP3 novo não existe, o app usa a frase atual equivalente ou fica em silêncio. Quando os MP3 forem integrados, passam a ser usados automaticamente.

**Modo Discreto.** Só prioridade ≥ 80: prazo próximo, parado, conclusão e ação do empresário. Incentivo e "deu andamento" ficam de fora.

## Correção importante do roteiro
O roteiro aprovado tem **33 frases (66 MP3)**, não 32: o motorista tem 21 frases, e eu havia somado 20. Os textos são exatamente os aprovados.

## O que NÃO foi feito como prometido
Eu havia prometido que a posição do ranking seria lida uma vez ao abrir o app, sem depender da tela de Ranking. **Isso não foi implementado.** A posição oficial depende da elegibilidade das empresas (documentos de todas as empresas do agregado) e do critério de desempate por nome; recalcular isso numa leitura única criaria uma segunda "verdade" que pode divergir da tela. O que existe agora: o áudio de ranking só fala qualitativo (subiu, caiu, pódio, líder), e só depois que a tela de Ranking ou um cartão de ranking do perfil calculou a posição na sessão; a primeira observação compara com a última posição conhecida do mesmo escopo, se tiver até 72 h. A solução segura é um resumo de ranking calculado no servidor (exige publicar Functions), que eu posso fazer se você autorizar.

## Áudios a gerar por você (pendência principal)
`pacote-audios-incentivo.zip`: roteiro rev. 4 (207 frases), `gerar_audios.py`, `requirements.txt` e `COMO-GERAR.md`. O comando `--check` já mostra 33 frases / 66 MP3. Depois de gerar, envie a pasta `audios-novos` inteira. A integração é `node scripts/merge-context-audios.mjs --from audios-novos`, que só aceita o que confere (texto, voz e velocidade, hash, duas vozes) e não sobrescreve nada.

## Testes (controlados: dados fictícios, relógio e áudio simulados)
| Teste | Resultado |
| --- | --- |
| `npm run qa` completo (inclui os 2 passos novos) | QA_PASS |
| `test-context-bulletin` (estado qualitativo, uma vez por abertura, deu andamento, conclusão em 4 resultados, variações, reserva sem áudio, empresário) | 16/16 |
| `test-context-assistant`, `-playback`, `-runtime` (anteriores) | 48/48 |
| `test-context-assets` (inclui: nenhuma frase nova com número; as 33 aguardando áudio fora da lista nativa) | passou |
| `test-context-merge-audios` | passou |
| 63 cenários do pacote | 63/63 |
| Java do canal de voz | passou |

## Builds
- Web 2.3.260 aprovado.
- **APK release assinado**: `NVU-PRO-1.0.603-RELEASE.apk` (100 MB), **mesmo certificado** das versões anteriores (SHA-256 `806a03ea…4246ea`), assinatura v2/v3, integridade (658 arquivos, sem OTA). 446 MP3 no APK conferidos por hash.

## Pendências
1. Gerar e integrar os 66 MP3 do boletim (acima). Até lá, o boletim usa a frase atual equivalente.
2. Ranking no áudio depende da tela de Ranking/perfil carregada (acima).
3. **Nada validado em aparelho real**, nem com contas reais; calibrar com uso real o que é "no ritmo" (±20 pontos), "prazo próximo no ritmo" e a folga de "antes do prazo" (25% da duração).
4. `qa:release`/`qa:gate` não foram reexecutados; nada foi enviado ao GitHub nem publicado no servidor.

## Arquivos alterados desde a 1.0.602 (exceto MP3)

- alterado: `.github/workflows/apk-debug.yml`
- alterado: `.github/workflows/dist-build.yml`
- alterado: `NVU_RELEASE_METADATA.json`
- alterado: `README.md`
- alterado: `android/app/build.gradle`
- alterado: `capacitor.config.ts`
- alterado: `docs/ASSISTENTE-CONTEXTUAL.md`
- alterado: `package-lock.json`
- alterado: `package.json`
- alterado: `public/audio/nvu/context-roteiro.json`
- alterado: `qa/config.json`
- alterado: `scripts/build-context-voice-catalog.mjs`
- novo: `scripts/merge-context-audios.mjs`
- alterado: `scripts/test-context-assets.mjs`
- novo: `scripts/test-context-bulletin.mts`
- novo: `scripts/test-context-merge-audios.mjs`
- alterado: `src/components/VoiceAssistantSettings.css`
- alterado: `src/components/VoiceAssistantSettings.tsx`
- alterado: `src/components/VoiceContextBridge.tsx`
- alterado: `src/lib/assistant/contextCatalog.ts`
- alterado: `src/lib/assistant/engine.ts`
- alterado: `src/lib/assistant/memory.ts`
- alterado: `src/lib/assistant/runtime.ts`
- alterado: `src/lib/voiceAssetCache.ts`
- alterado: `src/lib/voiceAssistantCore.ts`
- alterado: `src/services/rewardService.ts`
