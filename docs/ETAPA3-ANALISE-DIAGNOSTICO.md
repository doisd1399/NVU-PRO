# NVU — Análise do diagnóstico de produção (03/12/2026) e plano de publicação

Fonte: `diagnostico-producao.json`, gerado em 2026-12-03T00:14Z no computador do responsável, com a conta `dctransportesadm@gmail.com`, projeto `vtc-frota-log` (nº 451561168694). 47 chamadas (20 GET + 27 POST de leitura).
Referência do código: branch `claude/nvu-pro-dist-build-mqttrj`, commit `158fd87` (o remoto e o ZIP entregue estavam idênticos).
**Nada foi publicado, gravado ou alterado em produção.**

## A. Diagnóstico real (o que a produção tem hoje)

| Item | Evidência no relatório | Conclusão |
|---|---|---|
| Regras do Firestore | Ruleset `3233afa0…`, release atualizado em 2026-12-02 07:38:58 UTC | **Idêntico ao `firestore.rules` do commit `9532231`** (comparação linha a linha, sem diferença). É a versão publicada em 02/12 pelo workflow. |
| Regras do Storage | Ruleset `01f07604…`, release atualizado em 2026-11-12 14:25 UTC | **Idêntico ao `storage.rules` do commit `1a1b2ed` (12/11)**. Foram publicadas por outro caminho que não o workflow (Console ou CLI). |
| IAM do Storage | Agente `service-451561168694@gcp-sa-firebasestorage` com `roles/firebaserules.firestoreServiceAgent` e `roles/firebasestorage.serviceAgent` | **Confirmado.** O Storage consegue consultar o Firestore nas regras. |
| Funções | 224 funções Gen 1, Node 22, todas ACTIVE, em `us-central1` (144) e `southamerica-east1` (80) | As 30 funções da Arena existem, todas atualizadas em 02/12 (versão do commit `9532231`). |
| `ensureCompanyAccess` | Existe, nas duas regiões, atualizada em 17/11 | **Confirmada.** Os gatilhos `syncCompanyAccess*` e `syncCompanyPublicProfile` também (17/11). |
| `registerCanonicalSimpleTrip` e `registerGtoProReceipt` | Existem nas duas regiões (16/11 e 10/11) | **Confirmadas.** |
| Agendador `competitionTick` | Existe em `us-central1`, ACTIVE | Confirmado. |
| Banco | Firestore Native em `southamerica-east1`; recuperação em ponto no tempo **desligada**; retenção de versões de 1 h; proteção contra exclusão desligada | Não há como voltar dados no tempo. Como a publicação não grava dados, não é bloqueio. |
| Storage (bucket) | `vtc-frota-log.firebasestorage.app`, US-EAST1, sem CORS configurado, exclusão suave de 7 dias | Igual ao que o app usa (`src/lib/firebase.ts`). |
| Web app / Android | Web app "Frota Log" ACTIVE; Android `com.nvu.operacional` ACTIVE | Config igual à do app. |
| App Check | A API `firebaseappcheck` nunca foi usada neste projeto (403) | **Inferência:** sem a API ativada não há imposição do App Check, então ele não bloqueia envios. Não é confirmação direta. |
| Consultas da varredura | As 12 consultas reais (inclusive as 3 novas da P0.5, com `__name__`) foram aceitas pela produção | **Nenhum índice novo é necessário.** A consulta com índice ausente falharia mesmo com a coleção vazia. |

### Dados reais

| Dado | Valor |
|---|---|
| `competitions` (qualquer status) | **0** |
| `competition_trip_ledger`, `competition_progress`, `competition_wallet_entries` | **0**, **0**, **0** |
| Prêmios `pending` ou `available` | **0** |
| `historico_viagens` | 8.731 |
| `pro_receipt_events` (todos com `tripId` e `driverId`) | 1.427, igual ao total de viagens com `receiptEventKey` |
| `frotas` | 38 (18 ativas, 20 excluídas) |
| Envios em `empresas/*/company-logos/` | 14 arquivos, **nenhum nos últimos 7 dias**; o mais recente é de 06/11 |
| `profile-covers/` | 50 arquivos, 15 nos últimos 7 dias (último em 02/12 19:48) |
| `profile-photos/` | 17 arquivos, 1 nos últimos 7 dias |
| `arena-posters/` | **0 arquivos** |

Consequência: **a Arena nunca teve uma competição real em produção.** Toda correção de dados (P0.3 a P0.7) é preventiva, e nenhum dado real existe para ser afetado.

## B. Divergências (código local que ainda não está em produção)

| Componente | Produção | Código (`158fd87`) | Diferença |
|---|---|---|---|
| Regras do Firestore | `9532231` | +45 linhas | P0.1 `preservesTripProofAndTime()` e P0.2 leitura pela gestão das empresas. Nenhuma linha de produção é removida (a única linha diferente é um comentário reescrito). |
| Regras do Storage | `1a1b2ed` | +10 linhas | **(1)** `arena-posters/{uid}/{arquivo}`: só Sênior ativo, imagem de até 2 MB. **(2)** Na pasta `company-logos`, só a gestão da empresa envia. Nenhuma linha de produção é removida. |
| Funções da Arena | `9532231` | P0.1, P0.3 a P0.7 | Sem função nova, sem mudança de assinatura, sem gatilho novo. |
| Índices | Não há índice novo no código | — | Nenhuma ação. |
| Web | Desconhecido (o relatório não cobre o Netlify) | Editor com aviso de erro visível, leitura tolerante de documentos antigos | Só cliente. |

## C. Problemas confirmados

1. **Cartaz de evento da Arena não pode ser enviado em produção.** As regras do Storage publicadas não têm o caminho `arena-posters/`, então o envio é negado. O relatório mostra 0 cartazes enviados na história do bucket. É uma correção necessária e já está no código local.
2. **Logos de empresa: nenhum envio nos últimos 7 dias** (último em 06/11), enquanto capas e fotos de perfil continuam sendo enviadas. A infraestrutura geral está sã: IAM presente, `ensureCompanyAccess` presente e capas enviadas hoje. **A causa exata do problema do logo em produção ainda não está provada.** A hipótese mais forte, já corrigida no código, é o erro de gravação invisível no editor do celular. A outra hipótese é o dono sem o documento de vínculo em `company_access`, que a próxima rodada do diagnóstico (item `acessoEmpresas`) responde.
3. **Logos antigos que uma validação rígida de `logoUrl` quebraria.** Das 38 empresas, 29 apontam para `empresas/company_registrations/recruitment_photos/…` (logo do cadastro aprovado) e 2 são imagens embutidas (`data:`). Só 7 estão em `company-logos/`.
4. **`logoStoragePath` desatualizado em 6 empresas** (aponta para arquivo diferente do `logoUrl`). Não há erro visível. A limpeza do Storage está em modo simulado.
5. **Falha de diagnóstico, não de produção:** a lista de índices compostos não foi lida, porque a API recusa `pageSize` diferente de 0 (erro 400, defeito do meu script). Corrigido no código (ver "Arquivos desta análise").

## D. Pendências (dependem de acesso, validação ou decisão)

| # | Pendência | Como resolver |
|---|---|---|
| 1 | Recibos do Modo PRO: o relatório prova que os 1.427 têm `tripId` e `driverId`, mas **não** que a viagem e o motorista batem com a viagem real | Nova seção `recibosPro` (já no script): confere, por contagem, recibo × viagem × motorista × `receiptEventKey`. |
| 2 | Vínculo da gestão em `company_access`: a nova regra do Storage exige papel `admin` ou `owner` ativo, e a regra antiga exigia só vínculo ativo | Nova seção `acessoEmpresas`: conta, nas 18 empresas ativas, quantos donos têm o acesso de gestão ativo. **Deve ser conferida antes de publicar o Storage.** |
| 3 | Lista de índices publicados (comparar com `firestore.indexes.json`) | Rodar o script corrigido de novo. |
| 4 | Versão do Web (Netlify) e do APK em uso pelos motoristas | O relatório não cobre isso. Conferir no Netlify (último deploy) e na distribuição do APK. |
| 5 | Decisão sobre `logoUrl` e `logoStoragePath` (ver o plano) | Decisão sua. |
| 6 | Premiação × recontagem | Sem dados hoje (0 competições). A solução fica para a etapa da carteira. |

## E. Riscos

| Área | Risco | Probabilidade, pelos dados |
|---|---|---|
| Expiração de propostas (P0.3) | Notificações reais no primeiro processamento do agendador | **Nula hoje**: 0 competições, logo 0 propostas e 0 notificações. A notificação tem chave única por proposta, então não duplica. |
| Comprovantes PRO (P0.1) | Viagem PRO deixar de contar | **Baixa**: só existem 1.427 viagens com recibo, e todos têm `tripId` e `driverId`. A confirmação fina depende da pendência 1. Hoje nenhuma competição conta viagens. |
| Regra de viagens (P0.1, Firestore) | APK antigo que edite os 23 campos de prova ou horário pelo ramo genérico recebe `permission-denied` | **Baixa e visível**: exclusão e edição de rota usam outros ramos e foram testadas. Acompanhar `permission-denied` em `historico_viagens` nas primeiras horas. |
| Storage, logos | Dono sem papel `owner` em `company_access` deixa de enviar o logo | **A confirmar** (pendência 2). Se houver donos assim, a regra nova os bloqueia, enquanto a regra antiga os deixava enviar um arquivo que o cadastro depois recusaria. |
| Storage, cartazes | Hoje negado para todos | Corrigido ao publicar. |
| Fotos | A regra nova só restringe `company-logos`. Fotos de veículo, comprovantes e capas não mudam. | Baixa. |
| Carteira e prêmios | Nada é alterado | Nula. |

## F. Plano de publicação (por dependência; **nada será publicado sem autorização expressa**)

**Como publicar:** o único caminho existente é o workflow "Publicar Functions". Ele dispara por um push que altera a primeira linha de `functions/.deploy-target`, e **qualquer push que altere esse arquivo publica de verdade**. Ele compara as regras com as de produção e para se houver linhas só em produção. Hoje a produção e o repositório são idênticos nas duas regras, então a linha `aceitar-regras-divergentes` **não é necessária** e deve sair do arquivo.

| Ordem | Componente | Alvo | Situação em produção → código | Dependências e pré-condição | Riscos | Testes antes | Como verificar o sucesso | Reversão |
|---|---|---|---|---|---|---|---|---|
| 0 | **Diagnóstico v2** | — (só leitura) | — | Rodar o script corrigido: índices, `recibosPro`, `acessoEmpresas` | Nenhum | `test-production-diagnostic-guard` | Relatório sem erros; pendências 1 a 3 respondidas | — |
| 1 | **IAM** | — | Confirmado | Nada a fazer. **Não alterar IAM.** | — | — | — | — |
| 2 | **Regras do Storage** | `storage` | `1a1b2ed` → `158fd87` (+10 linhas, nenhuma removida) | IAM confirmado e `ensureCompanyAccess` confirmada. **Pré-condição:** `acessoEmpresas` sem donos ativos sem papel de gestão (ou decisão sobre eles) | Dono sem `owner` bloqueado no logo; cartazes liberados | `storage-media-rules`, `company-logo-emulator`, `company-logo-ui`, `image-uploads-emulator` | Sênior envia um cartaz e vê o arquivo em `arena-posters/`; o dono troca o logo e vê o arquivo em `company-logos/`; motorista comum continua negado | Console do Firebase, Storage, Regras, histórico, restaurar `01f07604…` (12/11). Nenhum dado é alterado. |
| 3 | **Regras do Firestore** | `firestore:rules` | `9532231` → `158fd87` (+45 linhas, nenhuma removida) | Nenhuma | `permission-denied` em edições antigas de viagem | Grupo A, `test-competitions-rules-emulator`, `role-matrix` 40/40, `trip-deletion-legacy`, `operational-commands` | Gestor de empresa vê o desafio; motorista não altera `completedAt` etc.; exclusão e edição de rota seguem funcionando | Console, Firestore, Regras, histórico, restaurar `3233afa0…` (02/12) |
| 4 | **Índices** | — | Nenhum índice novo | — | — | `test-firestore-indexes`; 12 consultas aceitas pela produção | — | — |
| 5 | **Funções da Arena (30)** | `functions:…` | `9532231` → `158fd87` | Regras do Firestore (passo 3) publicadas antes. **Não há competição ativa**, então é a melhor janela para publicar | Cold start; nenhum dado novo | Grupos B e C, núcleo e política, `competitions-emulator` | Chamada `syncCompetitionProgress` ou criação de desafio de teste por conta de teste; `competitionTick` roda sem erro nos logs | Republicar as 30 funções a partir do commit `9532231`. Os campos novos que elas gravam são ignorados pela versão antiga. |
| 6 | **Web (Netlify)** | build do `dist` | Desconhecido → `2.3.306` | Nenhuma obrigatória | Baixo | QA web, `company-logo-ui`, `competitions-ui` | O editor mostra o erro ao salvar sem responsável; trocar o logo funciona | Netlify: "Publish deploy" do deploy anterior |
| 7 | **Android** | — | — | **Não necessário agora.** A correção do servidor vale para todos os APKs; o aviso de erro do editor chega pela web, se o aplicativo carregar o pacote web atualizado | — | — | — | Manter o APK anterior disponível |

**Publicação coordenada:** não existe dependência rígida entre regras, funções e app. As dependências reais são o IAM (confirmado), `ensureCompanyAccess` (confirmada), os recibos (confirmados em contagem) e o vínculo da gestão (**a confirmar**, passo 0).

## G. Pendências técnicas (2B), com os dados reais

- **`logoStoragePath`:** em 6 empresas está desatualizado, sem efeito visível. Proposta: gravar o novo caminho junto com o `logoUrl` só depois do envio concluído, sem apagar nada. Nenhum arquivo antigo é excluído.
- **`logoUrl`:** a validação precisa aceitar valores antigos. 29 apontam para `company_registrations/recruitment_photos/` e 2 são `data:`. Proposta: validar **só quando o valor muda**; aceitar valor novo vazio ou do Storage do projeto em `empresas/<própria ou do grupo>/company-logos/`; Sênior isento. Valores antigos inalterados continuam aceitos. Só implementar com a sua autorização.
- **Recontagem × prêmios:** hoje 0 prêmios e 0 competições. Mantida a proposta: bloquear a homologação quando a classificação divergir dos prêmios, registrar a conciliação e pedir decisão administrativa. Fica para a etapa da carteira, sem alterar saldos.

## H. Recomendação

**A produção está tecnicamente pronta para receber as correções, sem bloqueio rígido.** Existe só uma condição: rodar o diagnóstico v2 e conferir `acessoEmpresas` (dono com papel de gestão) antes do passo 2. As demais respostas (`recibosPro`, índices) são confirmações. O risco para dados é praticamente nulo, porque não há nenhuma competição, prêmio ou carteira da Arena em produção.

## Arquivos desta análise
- `scripts/diagnostics/production-readonly.mjs`: corrige a leitura de índices; novas seções `recibosPro` e `acessoEmpresas`; inclui `batchGet` (leitura) na lista permitida.
- `scripts/test-production-diagnostic-guard.mjs`: cobre as seções novas (50 chamadas, todas de leitura; relatório sem ids).
- `docs/ETAPA3-ANALISE-DIAGNOSTICO.md`: este documento.

## Anexo: resultado do diagnóstico v2 (03/12/2026 00:47 UTC; 20 GET + 47 POST de leitura)

| Pendência | Resultado | Conclusão |
|---|---|---|
| Recibos do Modo PRO × viagem × motorista | 1.429 recibos: **1.429 conferem** (0 sem `tripId` ou `driverId`, 0 viagens inexistentes, 0 sem chave de recibo, 0 chaves diferentes, 0 motoristas diferentes) | **Confirmado.** A regra da P0.1 (recibo do servidor com a mesma viagem e o mesmo motorista) aceita todos os recibos existentes. |
| Vínculo da gestão em `company_access` | 18 empresas utilizáveis (de 38): **18 donos com acesso de gestão ativo**, 0 sem documento, 0 revogado ou sem papel, 0 sem dono | **Confirmado.** A restrição nova do Storage (`managesCompany`) não bloqueia nenhum dono atual. A hipótese "dono sem vínculo" para a falha do logo **está descartada**. |
| Índices publicados | 38 compostos, todos `READY`, **iguais aos 38 de `firestore.indexes.json`** (nenhum a mais, nenhum a menos); 1 override é a configuração padrão (`__default__`), não isenta nenhum campo da varredura | **Confirmado.** Nenhum índice a publicar. |
| Consultas reais | 12 de 12 aceitas | Confirmado. |
| Regras e IAM | Mesmos rulesets e datas do relatório anterior; IAM com `firestoreServiceAgent` | Sem mudança. |

Dados no momento: 0 competições, 0 prêmios, 8.735 viagens (1.429 com recibo). O único item que o diagnóstico não responde é a versão do Web (Netlify) e do APK em uso.
