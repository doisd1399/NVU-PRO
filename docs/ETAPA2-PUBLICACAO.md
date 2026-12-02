# NVU — Etapa 2: diagnóstico de produção e preparação da publicação

Referência: branch `claude/nvu-pro-dist-build-mqttrj`, a partir do commit `cb831d0` (Etapa 1).
**Nada foi publicado nem gravado em produção.** Este documento é o plano; cada componente só é publicado com autorização expressa.

## 2A — Diagnóstico de produção

### Limitação de acesso (importante)

- Este ambiente de desenvolvimento **não tem credencial de produção** (nenhuma conta no gcloud, nenhum arquivo de credencial).
- A única credencial existente é o segredo `FIREBASE_SERVICE_ACCOUNT` do GitHub Actions.
- Um workflow de leitura que usaria esse segredo foi **recusado pelo controle de segurança do ambiente**. A recusa não foi contornada.
- O repositório `doisd1399/NVU-PRO` é **público**: qualquer log do Actions pode ser lido por qualquer pessoa.

Por isso o diagnóstico ao vivo foi preparado como um script para rodar **na máquina de quem tem acesso ao projeto**:

```bash
gcloud auth login                        # conta com leitura no projeto vtc-frota-log (Owner ou Firebase Viewer)
TOKEN="$(gcloud auth print-access-token)" node scripts/diagnostics/production-readonly.mjs
# gera diagnostico-producao.json (só contagens, categorias, configuração, regras publicadas, funções e índices)
```

**Garantias do script:**
- Recusa qualquer chamada que não seja leitura. Só aceita GET e três POSTs de leitura: `getIamPolicy`, `runQuery` e `runAggregationQuery`.
- Não grava nada.
- Não coloca no relatório ids, nomes, e-mails ou endereços de arquivo.
- O teste `scripts/test-production-diagnostic-guard.mjs` prova isso com uma rede falsa e roda na QA.

O que o script responde, item a item, está na tabela abaixo. Todo item marcado como *não verificado* continua **não verificado** até o script rodar. Nada foi presumido correto.

### Evidências obtidas sem credencial (histórico público de publicações do repositório)

| Execução do workflow "Publicar Functions" | Commit | Resultado |
|---|---|---|
| 46834263726 (2026-12-02 07:38 UTC) | `9532231` | **Sucesso**: `released rules firestore.rules to cloud.firestore` e as 30 funções da Arena publicadas ("Deploy complete!") |
| 46834143477 (2026-12-02 07:37) | `21bad46` | Falhou de propósito: regras de produção divergentes. Havia 1 linha só em produção, `allow get: if isAuthenticated();` em `competition_settings`. Foi substituída de propósito na execução seguinte. |
| 46288760657 (2026-11-29 17:17) | `184680c` | `deployed indexes in firestore.indexes.json successfully`. Houve falha em funções, publicadas depois. |
| Nenhuma execução | — | O alvo `storage` (regras do Storage) **nunca** foi publicado por este workflow. |
| Nenhuma execução | — | `ensureCompanyAccess`, `registerCanonicalSimpleTrip` e `registerGtoProReceipt` **nunca** foram publicadas por este workflow. Existem desde o código inicial (2026-10-29); se foram publicadas por outro meio, a data é desconhecida. |

### Itens 1–9

| # | Item | Estado encontrado | Estado esperado (cb831d0) | Diferença | Risco | Evidência |
|---|---|---|---|---|---|---|
| 1 | Regras do Storage publicadas | **Não verificado.** O workflow nunca publicou o Storage. Não se sabe se há regras publicadas, nem de quando são. | `storage.rules` atual: consulta o Firestore (conta ativa, vínculo, Sênior). Na Etapa 1, a pasta `company-logos` passou a aceitar só a gestão. | Desconhecida | **Alto.** Se produção tiver regras antigas ou padrão, os envios podem ser negados ou abertos demais. | Histórico do workflow; script, itens `regras` e `storage` |
| 2 | Regras do Firestore publicadas | Igual a `firestore.rules` do commit `9532231` (publicado em 2026-12-02 07:38 UTC), salvo mudança posterior pelo Console | `firestore.rules` do `cb831d0` | +47/−1 linhas: P0.1 (`preservesTripProofAndTime`) e P0.2 (leitura pela gestão das empresas) | Médio. A P0.1 nega ao app a alteração de 23 campos de prova e horário da viagem; um APK antigo que edite esses campos pelo ramo genérico passa a receber recusa. Exclusão e edição de rota usam outros ramos e não mudam. | Log 46834263726; `git diff 9532231 cb831d0 -- firestore.rules`; script, item `regras` |
| 3 | Storage consultando o Firestore | **Não verificado** | O agente `service-<nº>@gcp-sa-firebasestorage` com o papel `roles/firebaserules.firestoreServiceAgent` | Desconhecida | **Alto.** Sem esse papel, as 5 consultas `firestore.get/exists` das regras do Storage falham e **todo envio** de foto, logo, capa, veículo e cartaz é negado. | Script, item `iam`; o workflow de publicação também confere antes de publicar o Storage |
| 4 | Configuração do Firebase usada pelo app | App: projeto `vtc-frota-log`, bucket `vtc-frota-log.firebasestorage.app` (`src/lib/firebase.ts`). Produção: **não verificada** (web app, App Check, CORS, bucket). | Igual em app e produção, sem App Check obrigatório no Storage ou Firestore (o app não usa App Check) | Desconhecida | Alto se o App Check estiver obrigatório no Storage: os envios falham com "unauthorized". Médio se o bucket padrão for outro (`appspot.com`). | Script, item `configuracao` |
| 5 | Funções existentes × alterações | As 30 funções da Arena publicadas a partir de `9532231`. A Etapa 1 muda só módulos usados por essas 30 (a lista de `index.ts` é igual à de `.deploy-target`). | 30 funções do `cb831d0` | P0.1, P0.3–P0.7 (lógica). Nenhuma assinatura nova e nenhum gatilho novo. | **A P0.1 depende** de `pro_receipt_events` em produção ter `tripId` e `driverId`, gravados por `registerCanonicalSimpleTrip` e `registerGtoProReceipt`, cuja data de publicação é desconhecida. Sem isso, viagens PRO deixam de contar. **A P0.3** expira na primeira execução do agendador as propostas pendentes com mais de 24 h, e os participantes são **notificados**. | Logs; `functions/src/index.ts`; script, itens `funcoes` e `contagens` (`pro_receipt_events com tripId/driverId`) |
| 6 | Índices das consultas paginadas | `firestore.indexes.json` sem mudança desde a publicação bem-sucedida de 2026-11-29 (`184680c`) | Nenhum índice novo. A varredura P0.5 é igualdade + `__name__` crescente, servida pelos índices automáticos de campo único. | Nenhuma no arquivo | Baixo. Só falharia se houver isenção (`fieldOverride`) em `driverId`, `motoristaId` ou `competitionId` feita pelo Console. | `scripts/test-firestore-indexes.mjs` (16 consultas); o mesmo padrão já roda em `companyDeletion` e em `achievements`; script, item `indices`, que roda as consultas reais com valor inexistente e não lê nenhum documento |
| 7 | Atualização da foto da empresa | **Não verificado** (depende dos itens 1, 3, 4 e de `ensureCompanyAccess`) | Envio para `empresas/{id}/company-logos/{uid}/…`, depois `ensureCompanyAccess`, depois `logoUrl` em todas as frotas do grupo, depois `public_companies` | Desconhecida | O app chama `ensureCompanyAccess` **antes** de todo envio da empresa. Se a função não existir em produção, o envio falha. | `src/services/uploadService.ts`; script, itens `funcoes`, `logos` e `storage` (envios por pasta e datas) |
| 8 | Documentos antigos | **Não verificado** em produção (formato real dos documentos de `competitions`) | O app e as funções leem `terms`, `proposal` e `result` incompletos sem erro (P0.7, testes B9.1–B9.3) | — | Baixo depois da publicação. Antes dela, o app atual ainda pode quebrar com documentos antigos (comportamento anterior). | Script, item `documentosAntigos` (campos ausentes, por contagem) |
| 9 | Local × produção | Local: emulador `demo-nvu-v36-4-staging`, regras e funções do `cb831d0`, Node 22. Produção: regras do Firestore e funções do `9532231`; Storage, IAM, App Check e funções antigas desconhecidos. | — | Ver itens 1–8 | O emulador não aplica índices, App Check nem IAM entre serviços. Esses três só se confirmam em produção. | Este documento |

## 2B — Pendências técnicas (diagnóstico e proposta; nada foi alterado)

### 1. Referência antiga do logo (`logoStoragePath`)

**Comportamento atual:**
- O editor da empresa (`CompactProfileEditorModal`) grava só `logoUrl` em cada frota do grupo.
- `logoStoragePath` continua com o arquivo do **cadastro aprovado** (`SeniorPanel`).
- `addCompanySimulators` copia os dois campos para novas frotas.

**Quem usa `logoStoragePath`:**
- A auditoria de limpeza do Storage (`storageCleanupAudit.ts`). Ela está em **modo de simulação** (`dry_run`): só registra candidatos com retenção de 30 dias e **nunca apaga**.
- A tela usa só `logoUrl`.

**Risco:**
- Não há erro visível.
- A auditoria considera o arquivo antigo ainda referenciado, porque ele continua no caminho gravado. Isso é seguro, mas acumula arquivos.
- Se um dia a limpeza deixar de ser simulação, a leitura precisa usar o arquivo atual.
- Nenhum arquivo é apagado hoje, então "não excluir antes da confirmação" já vale.

**Proposta (correção pequena; depende de autorização):**
- `uploadService.uploadImage` passa a devolver também o caminho do arquivo enviado.
- O editor grava `{ logoUrl, logoStoragePath }` juntos **só depois** de o envio terminar.
- As regras já permitem isso à gestão.
- Nenhum arquivo é apagado. O antigo vira candidato na auditoria simulada.
- Limite atual da auditoria: ela só cancela o candidato quando um documento de `users` ou `frotas` volta a usar o arquivo. Ela **não** confere quem ainda o usa em outras coleções.
- Antes de qualquer limpeza real (melhoria futura, fora desta etapa), a auditoria deve conferir `frotas`, `public_companies`, `company_registrations` e as cópias do grupo.
- **Testes:** os de logo já existentes, mais uma verificação de que `logoStoragePath` corresponde ao arquivo do `logoUrl` depois da troca.

### 2. Validação de `logoUrl`

**Comportamento atual:** a regra de `frotas` aceita qualquer texto em `logoUrl` vindo da gestão da própria empresa.

**Risco:** baixo a médio. A gestão de uma empresa pode apontar o próprio logo para uma imagem externa (rastreamento por quem abre o perfil, conteúdo impróprio). Nenhuma outra empresa é afetada.

**Proposta:**
- Validar **só quando o valor muda**. Logos antigos que não mudam continuam aceitos, e nenhum cadastro é regravado.
- Valor novo aceito: vazio, ou endereço `https://firebasestorage.googleapis.com/v0/b/<bucket do projeto>/o/empresas%2F<id>%2Fcompany-logos%2F…`.
- O id na pasta deve ser da própria frota **ou do grupo**, porque o logo é compartilhado entre os simuladores da empresa.
- O Sênior fica isento, como no cadastro.
- **Antes de decidir**, rodar o diagnóstico (item `logos`): ele mostra quantos logos atuais estão em cada formato (próprio, do grupo, de outra empresa, externo, vazio). Assim a regra não quebra cadastros que precisam ser editados por outro motivo.
- **Testes:** novos casos em `test-arena-p0-rules`/`test-trip-security-rules`: formato válido aceito, externo negado, valor antigo inalterado aceito, Sênior aceito.

### 3. Recontagem e premiações

**Comportamento atual:**
- Prêmio só existe em **evento patrocinado e financiado** (`prizeEntriesFor`).
- `closeCompetition` cria `competition_wallet_entries/{id}__{uid}` no estado `pending` para os premiados do resultado **preliminar**.
- A recontagem (P0.6) só roda em `preliminary`/`review`, então todos os prêmios ainda estão `pending`, e ela **não mexe na carteira**.
- `homologate` promove a `available` os registros `pending` dos premiados do resultado **atual**.

**Divergências possíveis depois de uma recontagem que muda a classificação:**
- **(a)** Um novo premiado **não tem** registro, porque nenhum é criado na homologação, e fica sem prêmio.
- **(b)** Um ex-premiado fica com um registro `pending` para sempre: não é promovido nem cancelado.
- **(c)** Um premiado que mudou de posição é promovido com o **valor antigo**.

**Proposta, com rastreabilidade e sem mexer em saldo automaticamente:**
- Na homologação, comparar os prêmios esperados (classificação atual) com os registros existentes.
- Se houver diferença, **não homologar**. Gravar `prizeReconciliation` na competição com esperado, existente, diferença e a recontagem que causou a diferença, e avisar a organização.
- A correção é uma ação explícita do Sênior: cancelar `pending` com motivo, criar o que falta, ajustar o valor de `pending`. Cada passo vai para um registro de ajustes, com quem, quando, de, para e motivo.
- Registros já `available` ou pagos **nunca** são alterados automaticamente; passam por processo manual.
- Isso altera a carteira, então fica para a etapa da carteira, com autorização. Nesta etapa só está documentado.
- **Verificação em produção:** o diagnóstico conta eventos patrocinados e financiados e prêmios `pending`/`available`. Se forem zero, o risco hoje é teórico.

### 4. Índices

Ver item 6. Novidade desta etapa: `scripts/test-firestore-indexes.mjs`.
- Confere 16 consultas (funções e app) contra `firestore.indexes.json` e falha se faltar um índice composto. O controle negativo foi feito: removido o índice `status+endsAtMs`, o teste acusa a falta.
- Também falha se uma consulta catalogada mudar no código sem o catálogo acompanhar.
- A confirmação em produção é a consulta real com valor inexistente, feita no diagnóstico. Não depende do emulador.

## 2C — Plano de publicação (aguarda autorização, componente por componente)

**Pré-requisito comum:** rodar o diagnóstico e conferir:
- o papel IAM do Storage;
- o App Check;
- `ensureCompanyAccess`, `registerCanonicalSimpleTrip` e `registerGtoProReceipt` publicadas;
- `pro_receipt_events` com `tripId` e `driverId`;
- competições em andamento e propostas pendentes;
- isenções de índice.

Anote também os **rulesets atuais**, necessários para a reversão.

| Ordem | Componente | Arquivos | Dependências | Testes antes | Riscos | Reversão |
|---|---|---|---|---|---|---|
| 0 | Índices | `firestore.indexes.json` | Nenhuma | `test-firestore-indexes`; diagnóstico (item `indices`) | Nenhum índice novo. **Não publicar**, salvo diferença apontada pelo diagnóstico. | Não se aplica. `firebase deploy` sem `--force` não apaga índices. |
| 1 | Regras do Firestore | `firestore.rules` | Nenhuma: independem das funções | Grupo A (`test-arena-p0-rules`), `test-competitions-rules-emulator`, `role-matrix`, `trip-deletion-legacy`, `operational-commands`, `test-trip-security-rules` (falha pré-existente conhecida, idêntica com as regras antigas) | APK antigo que edite prova ou horário da viagem passa a receber recusa. Acompanhar `permission-denied` em `historico_viagens` nas primeiras horas. | Republicar o ruleset anterior: Console > Firestore > Regras > histórico > reverter, ou workflow com `firestore:rules` a partir de `9532231`. Não há dados para desfazer. |
| 2 | Regras do Storage | `storage.rules` | **Papel IAM `firestoreServiceAgent`**; `ensureCompanyAccess` publicada; App Check não obrigatório (ou app compatível) | `storage-media-rules`, `company-logo-emulator`, `image-uploads-emulator`, `company-logo-ui`, `profile-upload-506-ui` | Se o IAM faltar, todo envio é negado. O workflow já confere o papel e compara com produção antes de publicar, e para se produção tiver linhas que o repositório não tem. | Republicar o ruleset anterior (anotado no diagnóstico) pelo Console > Storage > Regras > histórico |
| 3 | Cloud Functions | As 30 funções da Arena (`functions/.deploy-target`, linha 1, sem `firestore:rules` se já publicado) | `pro_receipt_events` com `tripId` e `driverId` em produção (senão a P0.1 zera a contagem PRO); publicar sem competição ao vivo, de preferência; propostas pendentes antigas expiram e notificam | Grupos B e C, `test-competitions` (núcleo, política, chamadas), `competitions-emulator`, `achievements` | Leituras a mais na varredura paginada, só quando ela é pedida. Notificações de expiração na primeira rodada do agendador. | Republicar as 30 funções a partir de `9532231` pelo workflow. Os campos novos gravados (`expiresAtMs`, `lastProposal.status=expired`, `result.recount`, `recounts`, `valueAdjustments`) são ignorados pela versão anterior, então não há migração. Propostas já expiradas e notificações enviadas não voltam. |
| 4 | Aplicação web | `dist` gerado por `npm run build` (Netlify, `public/_redirects`) | Nenhuma obrigatória; compatível com servidor antigo e novo | QA web, `competitions-ui`, `company-logo-ui` | Baixo: mudanças só de leitura tolerante e aviso de erro | Netlify: publicar de novo o deploy anterior ("Publish deploy"); é instantâneo |
| 5 | Android (se necessário) | APK novo (aviso de erro do logo e leitura tolerante P0.7). **Não gerado nesta etapa.** | Nenhuma; compatível com servidor antigo e novo | QA release (`android-device` só com aparelho), teste manual do logo no celular | Não é urgente: a correção do servidor vale para todos os APKs | Não dá para desinstalar remotamente. Manter o APK anterior disponível; as mudanças são só do cliente. |

**Publicação coordenada:**
- Não há dependência rígida entre regras, funções e app: cada parte é compatível com a versão anterior das outras.
- As dependências reais estão **fora** das mudanças da Etapa 1:
  - Storage: papel IAM e `ensureCompanyAccess`.
  - Funções: recibos com `tripId` e `driverId`.
- Por isso o diagnóstico vem antes de tudo.

## Resultados dos testes (Etapa 2, emuladores locais e rede falsa; nada em produção)

| Suíte | Resultado |
|---|---|
| QA release (`node scripts/qa/run.mjs release`) | **99 aprovadas, 1 bloqueada** (`android-device`, sem aparelho). Antes eram 97 + 1; as 2 a mais são os testes novos desta etapa. |
| Arena: Grupo A (regras) | BASE 16/16, CORRIGIDO 6/6, REPRODUZ 0 |
| Arena: Grupo B (apuração; inclui documentos antigos B9.1–B9.3) | BASE 17/17, CORRIGIDO 12/12, REPRODUZ 0 |
| Arena: Grupo C (caminhos reais do Modo PRO) | BASE 7/7 |
| Competições: política, núcleo, telas, regras no emulador, fluxo completo no emulador | todas aprovadas |
| Regras do Storage (`storage-media-rules`) | aprovado |
| Logo: editor real (`company-logo-ui`), ponta a ponta (`company-logo-emulator`), envios (`image-uploads-emulator`, `profile-upload-506-ui`) | aprovados |
| Permissões por empresa (`test-role-matrix-emulator`, fora da QA) | 40/40 |
| Índices (`test-firestore-indexes`) | 16/16 consultas; o controle negativo acusa a falta de índice |
| Diagnóstico somente leitura (`test-production-diagnostic-guard`) | 46 chamadas, todas de leitura; relatório sem dados pessoais |
| `test-trip-security-rules` (fora da QA) | **Falha pré-existente**: a fixture de `frotas` não tem `companyName` (`validCompanyIdentity`). A falha é **idêntica com as regras publicadas em produção (`9532231`)**, assim como o aviso "1000 expressões" numa recusa esperada de `historico_viagens`. Não é regressão da Etapa 1. |
