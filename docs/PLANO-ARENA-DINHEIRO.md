# Plano Arena NVU com dinheiro — versão para aprovação

> **Estado: PLANO, nada construído.** Os valores e taxas são hipóteses a testar e ficam configuráveis no Painel Sênior.
> Desafio com valor entre adversários e prêmio formado por inscrições mudam uma decisão registrada em `docs/COMPETICOES.md`
> ("sem depósitos entre adversários / sem prêmio formado por taxa"). Só vão para produção depois da validação jurídica e contábil
> e da escolha do provedor de pagamento. Até lá: ambiente de testes.

## Decisões já tomadas
- Foco em **motoristas**. Empresas continuam podendo desafiar, **sem benefícios nem eventos exclusivos por enquanto**; eventos para empresas só no futuro, também sem benefício.
- **Sem eventos semanais automáticos.** Eventos continuam criados pelo Painel Sênior.
- **Eventos patrocinados serão raros**: servem como investimento e incentivo à participação (pote turbinado pelo patrocinador ou pela NVU).
- Taxas: **15% nos desafios, 25% nos eventos**, configuráveis. Botão **Revanche** nos desafios.

## 1. Desafios (3 níveis; cada lado coloca o mesmo valor)
Total retido; o vencedor leva o total menos 15%. Empate ou desafio que não acontece: cada um recebe de volta, sem taxa.

| Nível | Valor por lado | Total | Taxa NVU (15%) | Vencedor recebe | Lucro se vencer | Se perder | Empate |
|---|---|---|---|---|---|---|---|
| Econômico | R$ 10 | R$ 20 | R$ 3,00 | R$ 17,00 | +R$ 7,00 (+70%) | −R$ 10 | devolve R$ 10 |
| Mediano | R$ 15 | R$ 30 | R$ 4,50 | R$ 25,50 | +R$ 10,50 (+70%) | −R$ 15 | devolve R$ 15 |
| Lucrativo | R$ 20 | R$ 40 | R$ 6,00 | R$ 34,00 | +R$ 14,00 (+70%) | −R$ 20 | devolve R$ 20 |

- **Ponto de equilíbrio:** em qualquer nível o motorista precisa vencer cerca de **59%** das disputas para sair no lucro (stake ÷ valor recebido). O app mostra a margem antes de aceitar.
- **Duração opcional**, escolhida por quem cria: 40 min, 1 h ou 1 h 30 (hoje o mínimo do servidor é 1 h).
- Dupla × dupla: cada pessoa coloca o valor do nível; vencedores dividem meio a meio. Empresa × empresa: mesmos níveis, sem benefícios extras.
- Formatos com dinheiro: **Mais viagens** e **Corrida**. "Faturamento" só depois de o Modo Pro provar confiabilidade.
- Desafio **com** valor cobra só a taxa (sem passe). Desafio **sem** dinheiro usa passe.

## 2. Passes
- R$ 4,90 avulso; pacote de 5 por R$ 19,90 (só para desafios sem dinheiro).
- Aceitar sem passe: tela de aceite com "Comprar passe e aceitar" (Pix na hora); começa só depois do pagamento confirmado.

## 3. Eventos com taxa (mínimo 5, máximo 20 inscritos)
Inscrição R$ 10, R$ 15 ou R$ 20. Taxa NVU 25%. O pote acumula a cada inscrição confirmada; abaixo de 5 inscritos, reembolso automático.
Faixas: 5–9 inscritos → 2 premiados (65/35); 10–14 → 3 premiados (50/30/20); 15–20 → 5 premiados (35/25/18/12/10).
Arredondamento: centavos para baixo; a sobra vai para o 1º lugar. Todo premiado recebe mais do que pagou.

| Inscrição | Inscritos | Arrecadado | NVU (25%) | Pote | Premiação |
|---|---|---|---|---|---|
| R$ 10 | 5 | R$ 50 | R$ 12,50 | R$ 37,50 | 24,38 / 13,12 |
| R$ 10 | 10 | R$ 100 | R$ 25 | R$ 75 | 37,50 / 22,50 / 15 |
| R$ 10 | 20 | R$ 200 | R$ 50 | R$ 150 | 52,50 / 37,50 / 27 / 18 / 15 |
| R$ 15 | 5 | R$ 75 | R$ 18,75 | R$ 56,25 | 36,57 / 19,68 |
| R$ 15 | 10 | R$ 150 | R$ 37,50 | R$ 112,50 | 56,25 / 33,75 / 22,50 |
| R$ 15 | 20 | R$ 300 | R$ 75 | R$ 225 | 78,75 / 56,25 / 40,50 / 27 / 22,50 |
| R$ 20 | 5 | R$ 100 | R$ 25 | R$ 75 | 48,75 / 26,25 |
| R$ 20 | 10 | R$ 200 | R$ 50 | R$ 150 | 75 / 45 / 30 |
| R$ 20 | 20 | R$ 400 | R$ 100 | R$ 300 | 105 / 75 / 54 / 36 / 30 |

- **Evento patrocinado (raro):** pote turbinado por patrocinador ou pela NVU como investimento; só publica com o valor já financiado.

## 4. Pix (entrada)
Pix copia e cola/QR com valor exato e código do pedido (já existe para passes) → motorista envia o **comprovante** pelo app → o sistema confere valor, data, chave e código → válido libera; duplicado ou inconsistente vai ao Sênior. Só então a inscrição ou o valor em disputa é confirmado. Comprovante por imagem não impede falsificação: provedor com confirmação automática é o caminho seguro.

## 5. Saque
Mínimo R$ 20,00, 1 pedido por semana. O pedido **notifica todos os gestores do Painel Sênior**, que confirmam o pagamento no painel; o motorista é avisado.

## 6. Painel Sênior — "Financeiro da Arena"
Pagamentos recebidos (com comprovante), solicitações de saque, valores retidos, histórico por pessoa e **parâmetros ajustáveis** (valores dos níveis, taxas, vagas, divisão por faixa).

## 7. Receita estimada (hipótese, sem eventos semanais)
40 desafios/mês × R$ 4,50 médio = R$ 180; 2 eventos/mês (R$ 15, 20 inscritos) × R$ 75 = R$ 150 → **≈ R$ 330/mês**. Com **Revanche** (80 desafios/mês): **≈ R$ 510/mês**.

## 8. Ordem
0 Jurídico/contábil + provedor (você) → 1 níveis, duração 40 min, parâmetros → 2 aceite sem passe + comprovante → 3 evento com pote e reembolso → 4 retenção e liquidação nos desafios → 5 Financeiro no Painel Sênior, aviso de saque e Revanche.
