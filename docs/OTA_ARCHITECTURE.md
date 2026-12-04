# Atualização OTA (LiveUpdate) — arquitetura e continuidade

Este documento descreve o contrato verificado por `scripts/test-ota-manager-contract.mjs`
(código em `src/lib/otaManager.ts` e `src/lib/liveUpdateStatus.ts`).

## Estado padrão: desligado

- A OTA só é ativada quando **todas** as condições valem: `VITE_NVU_SELF_HOSTED_OTA_ENABLE=true`,
  `VITE_NVU_OTA_MANIFEST_URL` com endereço `https://` válido e o pacote nativo não está marcado como
  imutável (`NATIVE_OPERATIONAL_BUNDLE_IMMUTABLE`).
- `capacitor.config.ts` mantém `LiveUpdate.autoUpdateStrategy = "none"`; nenhuma atualização
  é aplicada sem a verificação do gerenciador.
- `package.json` define `selfHostedOtaEnabled: false` e `otaManifestUrl: ""`; enquanto o build não
  sobrescrever essas variáveis (o build de QA não o faz), a OTA permanece **desligada**.

## Verificação antes de preparar um pacote

Cada manifesto passa por validação com códigos estruturados: `OTA_MANIFEST_INVALID`,
`OTA_CHANNEL_MISMATCH`, `OTA_NATIVE_VERSION_MISMATCH`, `OTA_RUNTIME_MISMATCH`,
`OTA_CHECKSUM_INVALID`, `OTA_SIGNATURE_INVALID` e `OTA_DOWNLOAD_FAILED`. Verificações simultâneas
compartilham a mesma promessa, e um pacote já atual ou já preparado não é baixado de novo.

## Continuidade durante o uso (viagem)

Um pacote preparado (`phase: "staged"`) é registrado com `setNextBundle` e só passa a valer na
próxima abertura do aplicativo. O gerenciador não força reload durante o uso: uma viagem ou
operação em andamento nunca é interrompida por uma atualização. `LiveUpdate.ready()` não bloqueia
a inicialização, e o estado da OTA é persistido (`OTA_STATE_KEY`) para sobreviver a reinícios;
o contrato de estado inclui `rolled_back`.
