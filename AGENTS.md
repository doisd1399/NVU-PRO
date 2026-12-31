# NVU — verificações obrigatórias

- Leia `qa/README.md` antes de alterar o processo de qualidade.
- Para mudanças no aplicativo ou no servidor, execute `npm run qa` e reporte os resultados da fonte atual.
- Para Release oficial e para qualquer mudança fora do perfil visual elegível, execute `npm run qa:release` e `npm run qa:gate`. O Gradle e o script de release exigem o relatório completo e atual.
- `qa:quick` e `qa` não aprovam APK. Falha, timeout, etapa ausente, fonte modificada, relatório antigo ou Android indisponível bloqueiam a liberação.
- Use somente o projeto fictício `demo-nvu-v36-4-staging` nos testes. Não leia nem modifique dados de produção para montar fixtures.
- Não declare Google OAuth, Android instrumental, jogo GTO ou latência de produção validados por testes com transportes controlados ou por emuladores do Firebase.
- Registre separadamente as etapas executadas, falhas e limitações do ambiente. Preserve os comprovantes e diários reais do usuário.
- Não gere APK, não publique backend nem envie mensagens externas como consequência de criar/rodar testes. Essas ações seguem o escopo solicitado pelo usuário.
- Achados P0/P1 abertos em `qa/audit-blockers.json` bloqueiam aprovação/liberação de APK mesmo com testes funcionais aprovados. Não remova bloqueios para obter verde; registre evidências de correção antes de resolver cada achado.

## Android • entregas futuras

- Quando o pedido for gerar um APK, o padrão é **Release assinado com a chave original**. Use o fluxo unificado desta revisão. Preserve estas mudanças ao abrir novas branches. Confira a lista de branches e caminhos em `.github/workflows/unified-qa.yml` antes do envio. A autorização para uma entrega não se estende a outras.
- No fluxo unificado, a cobertura Web é a soma das etapas exclusivas de `web-extra` e das etapas comuns executadas em `qa:release` no mesmo commit. Não repita a bateria Web completa antes desse fluxo. Fora dele, mantenha `npm run qa` para mudanças no aplicativo ou servidor.
- Preserve todos os testes obrigatórios, o bloqueio de assinatura e a instalação do binário final no emulador. Não distribua o pacote QA interno. Não acione Windows, publicação ou Firebase para um pedido só de Android. Consulte `qa/README.md`.

### Segunda etapa • Release de desenvolvimento

- Para um APK Release assinado de uso interno autorizado, use por padrão `build/nvu-android-716` com `[nvu-auto]` no último commit. A marca anterior `[nvu-dev]` continua aceita. O seletor cobre recursos visuais e os módulos de apresentação listados em `scripts/qa/dev-release.mjs`. Para lógica de negócio ou escopo incerto, use `[nvu-full]`. Para distribuição, use `[nvu-full]` nessa branch ou o fluxo completo existente. Só envie uma entrega quando autorizada. Não altere a lista de branches a cada ajuste.
- O fluxo calcula o escopo cumulativo desde uma execução completa aprovada. Na falta de referência compatível ou em caso de dúvida ele exige o perfil integral. Para pedir o modo rápido, preserve a ancestralidade da última entrega completa e evite incluir alterações de infraestrutura no mesmo ajuste.
- O DEV usa o pacote real e a chave original. Identifique o arquivo como DEV-RELEASE, informe o escopo validado e não o publique. Somente esse fluxo pode usar a cobertura seletiva no lugar da bateria Web e do Release completo. Nunca substitua uma etapa que falhou por um perfil menor.

- No Release completo, preserve a matriz de cinco cenários de navegador e a conferência das evidências da mesma tentativa. Em caso de falha, corrija a causa e repita a execução inteira. Não reúna resultados de tentativas diferentes.
