# Plano de implementação — Arena NVU com dinheiro

> **Estado: IMPLEMENTADO em ambiente de testes (Android 1.0.658). Nada foi publicado e nenhum valor real pode circular.** As fases 1 a 5 abaixo foram
> construídas e testadas (servidor com banco simulado, regras no emulador e telas reais com serviços simulados — veja `docs/COMPETICOES.md`,
> seção "Dinheiro da Arena"). Tudo nasce em **ambiente de testes** (`environment: "test"` em cada documento financeiro) e atrás de uma chave
> desligada por padrão (`competition_settings/money.enabled = false`; `pilotUids` libera pessoas para o teste fechado). Produção só depois da
> **Fase 0** (jurídico + provedor): o texto dos termos (`TERMS_TEXT` em `competitionMoney.ts`) é provisório e ligar a chave no Painel Sênior exige
> confirmar que a Fase 0 foi concluída. Publicar funções, regras e índices exige autorização sua a cada vez.

## 0. Como ler
- **Regras de negócio** (níveis R$ 10/15/20, taxa 15% nos desafios e 25% nos eventos, passes, Pix, saque): `docs/PLANO-ARENA-DINHEIRO.md`.
- **Este arquivo**: o *como*. Esforço em P (poucos dias), M (cerca de uma semana), G (duas semanas ou mais) — estimativa de ordem de grandeza, não compromisso.
- Palavras entre crases são arquivos, funções ou coleções que **já existem** no projeto (conferidos no código de hoje).

## 1. O que já existe e será reaproveitado
| Peça | Onde | Uso no plano |
|---|---|---|
| Pedido de passe com Pix copia e cola (valor exato + código do pedido) | `functions/src/competitionFinance.ts` — `createPassOrder`, `declarePassOrderPaid`, `confirmPixPassOrder`, `creditPassOrder` | Base de TODA entrada de dinheiro (passe, valor do desafio, inscrição de evento) |
| Conta Pix da NVU configurável | `savePixReceiver`, `competition_settings` | Mesma chave para todos os recebimentos |
| Carteira de prêmios (`available` → `in_payment` → `paid`) | `competition_wallet_entries`, `walletTotals` em `competitionPolicy.ts` | Destino do prêmio e da devolução |
| Saque semanal (1 por semana, segunda a domingo BRT) | `requestPayout`, `settlePayout`, `competition_payouts` | Passa a mínimo R$ 20,00 e a avisar os gestores |
| Eventos oficiais com vagas e passe de taxa | `functions/src/competitionEvents.ts` — `saveOfficialEvent`, `joinEvent` | Ganham `mode: "pot"` (pote acumulado) |
| Tarefa agendada de 5 em 5 minutos | `competitionTick` (`competitions.ts`) | Fecha inscrições, reembolsa, libera retenções |
| Homologação e contestação | `homologate`, `contestResult`, `resolveContest` | Momento de liquidar o dinheiro |
| Notificações | `notify` (`competitionShared.ts`) | Avisos a motoristas e gestores |
| Painel Sênior de pagamentos da Arena | `src/components/admin/ArenaPaymentsManagerModal.tsx`, `ArenaEventsManagerModal.tsx` | Vira "Financeiro da Arena" |
| Limites e parâmetros | `LIMITS` e `normalizeTerms` em `competitionPolicy.ts` | Passam a ser lidos de configuração |

**Política a mudar de forma explícita (depende da sua aprovação e da Fase 0):** o cabeçalho de `competitionFinance.ts` e o `docs/COMPETICOES.md` dizem "sem prêmio em dinheiro nos desafios, sem aposta, sem depósito entre adversários, sem prêmio formado por perdas". O dinheiro nos desafios e o pote dos eventos contradizem isso — por isso a Fase 0 vem antes e o texto só é trocado depois dela.

## 2. Princípios que valem para todas as fases
1. **Só o servidor mexe em dinheiro.** O app pede; a função valida, grava e responde. Regras do Firestore/Storage continuam negando escrita do cliente em toda coleção financeira.
2. **Centavos inteiros**, nunca decimais. Arredondamento sempre explícito e testado (taxa: meia-unidade para cima no desafio; prêmio de evento: centavos para baixo e a sobra vai ao 1º lugar).
3. **Livro-razão imutável** (`competition_ledger`): cada movimento é uma linha com id determinístico (idempotência), tipo (`deposit`, `hold`, `release`, `fee`, `refund`, `payout`), valor, pessoa, competição e ambiente. Saldo é soma de linhas, não campo editável. **Invariante testada:** por competição, entradas = saídas + taxa NVU.
4. **Tudo em transação** e com id fixo por operação: repetir a chamada devolve o mesmo resultado, sem cobrar nem pagar duas vezes.
5. **Parâmetros gravados na competição** no momento da criação (`money: { tierId, stakeCents, feeBps, … }`): mudar a taxa no painel nunca altera uma disputa em andamento.
6. **Modo PRO continua a única fonte de contagem** (nada muda na apuração). Dinheiro só entra em *Mais viagens* e *Corrida*; *Faturamento* fica de fora até o Modo Pro provar confiabilidade.
7. **Compatibilidade com apps antigos:** o servidor só aceita/entrega convite com valor quando o app informa versão mínima (`minAppVersion`); app antigo vê "Atualize o app para aceitar este desafio".
8. **Auditoria:** toda ação de Sênior (conferir pagamento, pagar saque, mudar parâmetro) grava quem, quando, antes e depois em `competition_audit`.

## 3. Fases

### Fase 0 — Jurídico, contábil e provedor (você; bloqueia produção, não bloqueia testes)
- Enquadramento da atividade: competição de habilidade com taxa de participação e prêmio **pode** ser tratada como jogo/aposta, concurso ou promoção comercial. Precisa de parecer de advogado antes de qualquer valor real.
- Guarda de dinheiro de terceiros: a NVU **não** deveria reter saldo de usuários em conta própria sem instituição de pagamento autorizada. Avaliar provedor com conta de pagamento/split (confirmação automática de Pix, repasse, KYC, MED/estorno de Pix).
- Tributação (a receita da NVU é a taxa; o resto é de terceiros), emissão de nota, termos de uso, política de reembolso, idade mínima 18, LGPD, limites por pessoa.
- **Saída da fase:** parecer + provedor escolhido + decisão sobre comprovante manual × confirmação automática (ver Fase 2). Sem isso, tudo permanece em testes.

### Fase 1 — Parâmetros e níveis (base; tamanho M)
**Objetivo:** os três níveis, a duração opcional e os parâmetros configuráveis, ainda sem mover dinheiro.
- **Servidor**
  - Documento `competition_settings/money`: `enabled`, `desafio { tiers: [{ id, label, stakeCents }…], feeBps: 1500, durationsMin: [40, 60, 90] }`, `evento { entryCents: [1000,1500,2000], feeBps: 2500, minParticipants: 5, capacity: 20, splits: { "5-9": [65,35], "10-14": [50,30,20], "15-20": [35,25,18,12,10] } }`, `saque { minCents: 2000, perWeek: 1 }`, `passe { unitCents: 490, pack5Cents: 1990 }`. Leitura/validação por `readSettings`; gravação por `saveCompetitionSettings` (limites: taxa 0–50%, soma da divisão = 100%, valores > 0).
  - Módulo puro novo `competitionMoney.ts`: `tierTable`, `challengeFee`, `challengePayout`, `eventPayouts(entryCents, n)` — **sem acesso a banco**, só contas, para testar à exaustão. Os testes reproduzem as tabelas do plano de negócio linha a linha (ex.: R$ 10 × 5 inscritos → 24,38 / 13,12).
  - Duração de 40 min: `LIMITS.minDurationMs` deixa de ser fixo; vale `min(durationsMin)` quando o desafio tem nível com valor e continua 1 h nos sem valor.
  - `minPayoutCents` 2001 → 2000 e a comparação passa a `>=` (hoje é "a partir de R$ 20,01").
- **App**
  - Criar desafio: três cartões de nível (Econômico, Mediano, Lucrativo) com, ao vivo, "se vencer / se perder / empate" e o **ponto de equilíbrio (~59%)**; seletor de duração 40 min · 1 h · 1 h 30 (opcional). Sem nível = desafio sem valor, como hoje.
  - Usa o `DateTimeField` e o `VehiclePicker` já entregues; nenhum campo novo de data.
- **Painel Sênior:** tela "Parâmetros da Arena" (valores, taxas, vagas, divisão por faixa, saque), com pré-visualização da tabela de ganhos antes de salvar.
- **Testes:** unidade de `competitionMoney.ts` (tabelas + propriedade: a divisão soma exatamente o pote); regras de `competition_settings`; UI dos cartões (Playwright) em 360×640 e 390×844.
- **Aceite:** com `enabled=false` nada muda para o usuário; com `enabled=true` em testes os níveis aparecem e o convite carrega `money` gravado.

### Fase 2 — Entrada de dinheiro: aceitar sem passe + comprovante Pix (tamanho G)
**Objetivo:** qualquer cobrança (passe, valor do desafio, inscrição) segue o mesmo caminho: pedido → Pix → comprovante → confirmação.
- **Dados:** generalizar `competition_pass_orders` com `purpose: "pass" | "stake" | "event_fee"`, `competitionId?`, `orderCode`, `pixCopyPaste`, `proof { storagePath, sha256, e2eId?, sentAtMs }`, `checks { amount, window, key, code, duplicate }`, `state: awaiting_payment | proof_sent | confirmed | rejected | expired | refunded`.
- **Funções novas:** `submitCompetitionPaymentProof` (grava a referência do arquivo, calcula o `sha256`, marca `proof_sent`), `reviewCompetitionPayment` (Sênior: confirma/recusa com motivo), e, com provedor, `competitionPaymentWebhook` (assinatura validada; é o que realmente confirma).
- **Storage:** `competition_proofs/{uid}/{paymentId}` — dono grava uma vez (JPG/PNG/PDF, até 5 MB), leitura só de Sênior. Regras e teste de regras no emulador.
- **Conferência do comprovante** (em duas etapas):
  - **2a — conferência guiada:** fila no Painel Sênior mostra comprovante, valor esperado, código e checagens automáticas (duplicidade por `sha256` e id da transação, janela de tempo, valor). O Sênior confere no extrato e confirma. É o que o sistema de passes já faz hoje (`confirmPixPassOrder`).
  - **2b — leitura automática** (valor, data/hora, chave, id da transação) para pré-aprovar. **Aviso de segurança:** comprovante em imagem é falsificável; só confirmação do provedor é segura. Por isso, sem provedor, valores ficam limitados (R$ 10–20) e a confirmação final continua no extrato.
- **App:** no convite, "**Comprar passe e aceitar**" / "**Pagar e aceitar**": abre o checkout já existente (`PassCheckout`), mostra o Pix, recebe o comprovante e deixa o aceite em `accept_pending_payment`; o desafio só segue quando o pagamento é confirmado. O prazo de 72 h do convite continua valendo; vencido, o pagamento é devolvido.
- **Notificação:** cada comprovante enviado avisa **todos os gestores Sênior** (`notify`), com contador na fila.
- **Testes:** comprovante duplicado, valor diferente, fora da janela, dois comprovantes simultâneos, repetição de chamada (idempotência), aceite que expira com pagamento pendente, regras de Storage.
- **Aceite:** em testes, o fluxo "convidado sem passe aceita e paga" termina com o aceite registrado e uma linha `deposit` no livro-razão.

### Fase 3 — Eventos com pote e reembolso (tamanho G)
**Objetivo:** inscrição paga, pote acumulado, divisão por faixa e reembolso automático.
- **Servidor**
  - `saveOfficialEvent` aceita `mode: "pot"` com `entryCents` (10/15/20), `capacity ≤ 20`, `minParticipants = 5`, `feeBps` (snapshot). Evento patrocinado (raro): `sponsor { fundedCents }` e **só publica com o valor já financiado**.
  - `joinEvent`: exige pagamento `confirmed` da Fase 2; cria linha `hold` por inscrição. **Pote = soma das inscrições retidas × (1 − taxa)**.
  - `competitionTick`: no início do evento, **menos de 5 inscritos → cancela e devolve 100%** (linha `refund`); **5 ou mais → trava a faixa** (5–9, 10–14, 15–20) e a divisão correspondente.
  - Ao homologar: `eventPayouts()` gera as linhas de prêmio na carteira (`available`); taxa vai para `fee`. Arredondamento para baixo; sobra ao 1º; teste garante que **todo premiado recebe mais do que pagou**.
- **App:** página do evento mostra pote acumulado ao vivo, a faixa atual ("faltam 2 inscritos para 3 premiados"), a tabela de prêmios e o aviso de reembolso; inscrição leva ao pagamento.
- **Painel Sênior:** criar evento já com inscrição e vagas; **sem eventos semanais automáticos** (continuam criados à mão).
- **Testes:** simulação de 5, 9, 10, 14, 15 e 20 inscritos × 3 valores (as 9 linhas do plano de negócio); entrada e saída de inscritos; cancelamento; patrocinado sem financiamento recusado.
- **Aceite:** evento de teste com 4 inscritos reembolsa todos; com 5 paga 65/35.

### Fase 4 — Retenção e liquidação dos desafios, antifraude e Revanche (tamanho G, a mais delicada)
**Objetivo:** o valor de cada lado fica retido, é liquidado na homologação e devolvido nos demais casos.
- **Fluxo:** o criador escolhe o nível → ao **enviar** o convite o valor dele é retido (pagamento confirmado) → o convidado, ao **aceitar**, paga o mesmo valor → o desafio só vira `confirmed` com os dois valores `hold`.
- **Liquidação em `homologate`** (e após `resolveContest`):
  - vencedor leva **total − taxa** (R$ 17 / 25,50 / 34); taxa vai para `fee`;
  - **empate, cancelamento, recusa, expiração, desafio que não aconteceu → devolução integral sem taxa**;
  - resultado contestado mantém tudo retido até a decisão;
  - dupla × dupla: cada pessoa paga o valor do nível; vencedores dividem meio a meio (centavo sobrando ao melhor colocado).
- **Pendências de regra (ver §5):** W.O./presença não confirmada, quem paga em empresa × empresa.
- **Antifraude mínimo (antes de ligar em produção):** limite diário por pessoa, limite de repetição do mesmo par (conluio), revisão manual acima de um teto, conta nova com limite menor, bloqueio de saque com disputa contestada. O Modo PRO segue como única fonte de contagem.
- **Revanche:** botão na sala de um desafio concluído que reabre a criação com os mesmos participantes e nível, nova janela e **novo aceite e novo pagamento** (nunca reaproveita o valor anterior); intervalo mínimo entre revanches.
- **Testes:** propriedade/fuzz do livro-razão (milhares de combinações de resultado, cancelamento e contestação → **entradas = saídas + taxa**); cada transição de estado com e sem dinheiro; concorrência (dois aceites ao mesmo tempo); repetição de chamada.
- **Aceite:** em testes, 100 desafios simulados fecham com saldo de custódia zero e taxa igual à tabela.

### Fase 5 — "Financeiro da Arena" no Painel Sênior, saque e avisos (tamanho G)
- **Painel (só Sênior):** abas **Recebimentos** (fila de comprovantes), **Retidos** (por competição), **Saques** (fila), **Pessoas** (saldo e histórico), **Parâmetros** (Fase 1) e **Relatório** (taxa arrecadada, repasses, conciliação diária: *custódia = retido + disponível + em pagamento*).
- **Saque:** mínimo **R$ 20,00**, 1 por semana, chave Pix cadastrada. `requestPayout` passa a **notificar todos os gestores Sênior** (todos que têm o papel, via `hasSeniorClaim`) e o motorista recebe aviso do andamento.
  - **Decisão técnica:** hoje `settlePayout` recusa pagamento real ("só o provedor confirma"). Sem API do provedor, é preciso permitir **confirmação manual pelo Sênior** (campo com o id da transação Pix enviada) no modo real — com auditoria e limite por saque.
- **Testes:** fila de saque com vários gestores (todos notificados, só um paga, repetição não paga duas vezes), conciliação com dados simulados, permissões.
- **Aceite:** ciclo completo em testes: depósito → disputa → liquidação → saque → pago → conciliado.

## 4. Transversais
- **Chave de liberação:** `money.enabled` (global) e lista de pessoas liberadas para piloto (`money.pilotUids`). Desligar a chave **não** apaga nada e **não** libera valores retidos sozinho: há rotina de devolução.
- **Migração:** competições antigas continuam sem `money` e se comportam como hoje.
- **Regras e índices:** novas coleções financeiras com `allow write: if false` para clientes; índices por `userId + state`, `competitionId + type`. Cada publicação pede seu OK.
- **Telas:** sempre o selo "Ambiente de testes" enquanto `environment = test`; valores com o símbolo de moeda real (R$) só em produção.
- **Qualidade:** cada fase só termina com `scripts/qa/run.mjs release` verde, testes de unidade do servidor, testes de regras no emulador, UI com Playwright nas larguras 360, 390 e 1100, e ensaio manual no aparelho com valores simbólicos.

## 5. Decisões em aberto (preciso da sua resposta antes da fase indicada)
| # | Pergunta | Antes de |
|---|---|---|
| 1 | Sair de um evento devolve a inscrição? (sugestão: sim até o fechamento das inscrições; depois, não) | Fase 3 |
| 2 | Presença não confirmada ou desistência no desafio com valor: devolve ou o outro lado leva (W.O.)? (sugestão: devolve, sem taxa, na primeira versão) | Fase 4 |
| 3 | Em empresa × empresa, quem paga o valor: a empresa (caixa) ou o representante? | Fase 4 |
| 4 | Limite diário por pessoa e teto por disputa (sugestão inicial: R$ 100/dia, nível Lucrativo no máximo) | Fase 4 |
| 5 | Comprovante manual (2a) basta no começo ou só abrimos com provedor automático? | Fase 2 |
| 6 | Saque real manual pelo Sênior enquanto não há API do provedor? | Fase 5 |
| 7 | Intervalo mínimo entre revanches do mesmo par (sugestão: 10 min e no máximo 3 seguidas) | Fase 4 |
| 8 | Idade mínima 18 e aceite de termos antes do primeiro valor? | Fase 2 |

### Respostas adotadas na implementação (podem ser mudadas em Parâmetros ou no código)
| # | Decisão adotada |
|---|---|
| 1 | Sair do evento antes do início devolve a inscrição inteira. Depois do início não há saída. |
| 2 | Presença não confirmada, convite expirado, recusa, cancelamento ou desafio que não acontece: devolve tudo, sem taxa. **Empate também devolve, sem taxa.** |
| 3 | Empresa × empresa ficou **sem dinheiro** nesta versão (só motorista × motorista e dupla × dupla; só Mais viagens e Corrida). |
| 4 | Limite diário de R$ 100,00 por pessoa (parâmetro); o maior nível é o Lucrativo (R$ 20,00). Mesmo par: no máximo 3 desafios com valor por dia e 10 min de intervalo (parâmetros, revanche incluída). |
| 5 | Comprovante manual conferido pelo Sênior (com aviso de arquivo/transação repetidos). Provedor automático fica para depois da Fase 0. |
| 6 | Saque manual: o Sênior paga por Pix na chave inteira (`pixKey` no documento do saque) e informa o código da transação; todos os gestores Sênior são avisados. Mínimo R$ 20,00 (inclusive), 1 por semana. Não há limite por saque. |
| 7 | 10 min entre desafios com valor das mesmas duas pessoas e 3 por dia (mesma regra do item 4). |
| 8 | 18+ e aceite dos termos exigidos a cada pagamento (`acceptTerms`); o texto definitivo depende da Fase 0. |
| — | Removido o campo `perWeek` (eventos por semana): não há eventos semanais automáticos. Evento patrocinado com "boost" sobre o pote **não foi implementado**. |

## 6. Riscos e como reduzi-los
| Risco | Mitigação |
|---|---|
| Enquadramento como aposta/jogo | Fase 0 antes de qualquer valor real; feature desligada por padrão |
| Comprovante falso | Conferência no extrato (2a), duplicidade por hash, limites de valor; provedor com confirmação automática |
| Guardar dinheiro de terceiros | Provedor/conta de pagamento autorizada; NVU só reconhece a taxa como receita |
| Erro de conta (taxa, divisão, centavos) | Módulo puro `competitionMoney.ts` + testes de propriedade + invariante do livro-razão |
| Conluio entre dois motoristas | Limites por par e por dia, revisão manual, bloqueio de saque em disputa |
| Estorno de Pix (MED) depois do pagamento | Reserva técnica e janela antes de liberar saque do dinheiro recém-depositado (a definir com o provedor) |
| App antigo aceitando valor | `minAppVersion` no convite; servidor recusa aceite de app antigo |

## 7. Ordem e marcos
Fase 0 (você) → **1** parâmetros e níveis → **2** entrada de dinheiro → **3** eventos com pote → **4** desafios com retenção + Revanche → **5** Financeiro + saque.
Marcos de teste fechado (sempre em ambiente de testes): fim da Fase 2 (convidado paga e aceita), fim da Fase 3 (evento com pote), fim da Fase 5 (ciclo completo com saque).
Fases 1 e 2 já podem andar enquanto a Fase 0 acontece, porque rodam só em testes.
