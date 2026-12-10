# Proteção de artefatos — NVU-PRO Android

O repositório contém código-fonte, não binários de entrega nem credenciais de assinatura.

## Entradas privadas
- Preserve a keystore original e o alias `nvukey`. Nunca faça commit de keystores, senhas, arquivos de contas de serviço, arquivos `.env` ou `android/app/google-services.json`.
- No GitHub Actions, as entradas de assinatura são fornecidas por Secrets. Não imprima os valores nos logs nem inclua os arquivos nos artefatos.
- O aplicativo de produção usa `com.nvu.operacional` e o projeto Firebase `vtc-frota-log`. O QA usa exclusivamente o projeto demo isolado conforme `qa/README.md`.

## Validação antes de entregar
- `scripts/android-release.sh` limpa saídas anteriores, executa verificações de fonte e preflight, exige `qa:gate` aprovado para a fonte atual, reconstrói o bundle Web e sincroniza os assets nativos.
- O APK precisa passar pelos testes unitários Release, pela comparação dos assets com o build, pelo alinhamento ZIP, pelas assinaturas v2/v3, pelo SHA-256 do certificado original e pela validação de applicationId/versionCode/versionName.
- `dist-apk/` e os binários APK/AAB/APKS são ignorados pelo Git. Os relatórios de QA e os artefatos do GitHub Actions não são fontes de build.
- Somente uma execução bem-sucedida, com relatório de assinatura, proveniência e SHA-256 do arquivo, comprova um APK apto à entrega. Um artefato de execução falha pode conter apenas relatórios ou saídas não validadas; não o distribua como release.
- O build candidato não publica OTA, Firebase, Play Store ou dados de produção. Publicação exige autorização e fluxo separado.

Consulte `qa/README.md`, `scripts/preflight-release.mjs`, `scripts/android-release.sh` e `.gitignore` para os controles executáveis.
