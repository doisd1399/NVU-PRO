# Central de gestão — números sem contagem (ganhos, viagens e meta)

Branch `claude/nvu-swipe-fluid` (base `ea457ab`, depois da integração 1.0.698 `aa409b7`).

## 1. Diagnóstico (antes de qualquer alteração)

### Caminho do dado até a tela

```
Firestore historico_viagens (2 escutas: companyId e empresaId)
  → CanonicalTripRealtimeFirebaseAdapter (projeção do histórico + cobertura por fonte)
  → useTripHistory (cache por empresa; loading / refreshing / coverage)          + usePartnershipTrips (livro das parcerias)
  → OperationsTab: normalizeTrip → calculateWeeklyMetrics(período) → earnings[] e filteredTrips.length
     (com cache "summary" no aparelho: useSaved mostra a última foto completa enquanto atualiza)
  → ManagementDashboard: FittedAmount → AnimatedMetric (contagem 0 → valor em 1500 ms)
                         Viagens → AnimatedMetric;  "% atingido" → AnimatedMetric;  barra → PremiumProgress (1500 ms)
```

### Medição (harness Chromium headless, CPU 4×, emuladores Firebase; 612 viagens; sondas temporárias só na build de medição)

Registrado a cada quadro: o valor **pintado** (o que o usuário vê, inclusive os quadros da contagem), cada emissão
do histórico e cada render da Central.

| Situação | Valores distintos entregues pelos dados (render da Central) | Valores distintos **pintados** |
|---|---|---|
| 1ª abertura após o login (sem cache) | 2: `R$ 0,00 / 0` → final | **58 ganhos / 54 viagens** (R$ 0,00 → 111.501,88 → 224.312,71 → … → 6.414.567,00) |
| Recarga do app (com cache) | 1 (cache e dado ao vivo iguais) | **52 / 47** (R$ 0,00 → 42.378,71 → … → 2.423.398,22) |
| Troca de período | 2 (valor antigo → novo) | **90 / 86** (6.414.567,00 → 6.344.772,20 → … → 2.423.398,22) |
| Troca de empresa (GTO → ETS2) | 2: `€ 0,00 / 0` → final | **91 / 41** |
| Meta configurada | — | "% atingido" contou de 0 (92 quadros) e a barra levou 1500 ms |
| Sair e voltar 10× | 1 | 1 (sem reinício) — 0 emissões novas do histórico |

Os valores do vídeo (R$ 0,00 → 682.985,98 → 1.014.886,74 → 1.018.576,00; 0 → 33 → 49) são quadros de **uma única
contagem**: 682.985,98 / 1.018.576 = 0,671 e 33 / 49 = 0,673 (mesmo instante da curva); 1.014.886,74 / 1.018.576 = 0,996
e 49 × 0,996 = 48,8 → 49.

### Causas comprovadas

1. **A contagem (`AnimatedMetric`)** — responsável por todos os valores intermediários. Na primeira exibição ela parte
   de 0; numa troca de período/empresa, do valor anterior. Os dados entregam só o valor final.
2. **Zero provisório** — enquanto o histórico ainda carrega, `earnings` cai no `formatHistoryMoney(0)` e `tripCount` é 0;
   a Central desenha isso como valor real (`R$ 0,00`, `0`, ou `€ 0,00` na troca de empresa). O `loading` passado ao
   painel só olhava os dados operacionais, não o histórico.
3. **Fontes que chegam separadas** — sem cache no aparelho, a Central passava a usar o dado ao vivo assim que a
   primeira escuta trazia qualquer viagem (`historyReady`), ainda com a cobertura parcial (a outra escuta e o livro das
   parcerias ainda não tinham respondido). No emulador as duas escutas trazem as mesmas 612 viagens, então não aparece;
   em produção, documentos antigos só com `empresaId` e viagens de parceria chegam depois e geram um salto real.
4. **Barra e "% atingido" da meta** — 1500 ms de preenchimento e contagem do percentual.

Não encontrado: consultas ou escutas duplicadas ao reentrar (0 emissões do histórico em 10 reentradas), remontagem da
Central (a página fica retida), timers de número além da contagem, reinício da contagem ao voltar.

### Por que as tentativas anteriores não resolveram

- 1.0.693 criou a contagem; 1.0.694 e 1.0.695 trataram o **sintoma** (contagem travando → esperar a página ficar quieta,
  1500 ms; não reiniciar ao voltar). A contagem continuou existindo, então os quadros intermediários continuaram.
- A nota "1.0.696 removeu a contagem": o commit `89cb6ef` (prévia 1.0.696) só altera CI e versão; `3caf8a6` isolou o
  texto do contador. Nenhum dos dois removeu `AnimatedMetric` da Central.
- Nenhuma tentativa tratou o zero provisório nem a cobertura parcial do histórico.

## 2. Solução

O objetivo não é animar melhor: os números da Central param de animar e só aparecem quando estão completos.

1. **Sem contagem** (`ManagementDashboard.tsx`): ganhos, viagens e "% atingido" deixam de usar `AnimatedMetric` e
   passam a usar `MetricValue`, que escreve o valor final no mesmo elemento, sem timer nem quadro intermediário.
   Quando um dado novo chega (viagem registrada, troca de período ou de empresa), o valor é trocado direto.
   `AnimatedMetric` continua existindo para as outras telas que o usam (Painel do motorista, Resultados, Arena,
   Recompensas). Nada nelas mudou.
2. **Sem zero provisório** (`OperationsTab.tsx`): a Central só considera o total pronto quando o histórico terminou de
   carregar (`!loading && !refreshing`, sem erro) **e** o livro das parcerias já respondeu (`usePartnershipTripsReady`,
   da escuta que já existia e é compartilhada). Até lá, `metricsPending` mostra um marcador neutro
   (`.nvu-metric-pending`, do tamanho do número, `role="status"` "Carregando") no lugar de `R$ 0,00` / `0`, e a meta
   não mostra "faltam" nem percentual.
3. **Consistência** (`OperationsTab.tsx`): a foto salva no aparelho (cache "summary") só é regravada com o total
   completo, e continua sendo exibida enquanto o dado ao vivo está incompleto. Com cache, a Central abre direto no
   valor salvo e só troca se o total completo for diferente. Sem cache, aparece o marcador e depois o valor final, em
   uma troca. Nenhum atraso artificial: a troca acontece no mesmo render em que o dado fica completo.
4. **Barra da meta** (`ManagementDashboard.css`): continua animada, agora em 200 ms (antes 1500 ms). O percentual e
   os valores da meta não contam.
5. **Cálculo repetido** (`CompanyContext.tsx`): a lista de empresas era republicada com o mesmo conteúdo (5× numa
   recarga), e cada nova lista refazia `normalizeTrip` + `calculateWeeklyMetrics` sobre as 612 viagens (~40–55 ms por
   vez, CPU 4×). `mergeCompanyProfile` agora devolve a mesma lista quando nenhum campo mudou de fato
   (`sameCompanyField`). Resultado: 7 → 5 cálculos no login e 8 → 6 na recarga. Os que sobram vêm de entradas reais:
   ids do usuário/empresa chegando, simuladores e as viagens.

Testado e descartado: mesclar as duas escutas do histórico em `useTripHistory` para emitir uma vez só. Não reduziu
nada medível (a segunda escuta sempre traz documentos novos), então foi revertido para manter só mudanças
comprovadas.

Sem alteração de backend, Firestore, regras, índices, Functions ou dados. Layout, cores, tipografia, cartões e textos
continuam iguais (o marcador ocupa o lugar do número só enquanto carrega).

## 3. Resultados (mesmo roteiro, antes × depois)

Roteiro automático: login → Central (sem cache) → sair e voltar N× → período mês → período semana → meta → recarregar o
app (com cache) → trocar a empresa para ETS2 → voltar para GTO. Cada valor pintado na tela é registrado quadro a quadro.

**Rede normal** (CPU 4×; depois: `central-depois-final`, 10 reentradas)

| Situação | Antes: ganhos / viagens pintados | Depois |
|---|---|---|
| 1ª abertura após o login | 58 / 54 a partir de R$ 0,00 | marcador → **R$ 6.414.567,00 / 612** (sem zero, sem intermediário) |
| Sair e voltar 10× | 1 | 1 (nenhuma emissão nova do histórico) |
| Troca de período (mês → semana) | 90 / 86 | **1 / 1**: R$ 2.423.398,22 / 218 direto |
| Recarga do app (com cache) | 52 / 47 a partir de R$ 0,00 | **1 / 1**: valor salvo direto |
| Troca de empresa → ETS2 | 91 / 41 a partir de € 0,00 | **1 / 1**: € 200.085,80 / 40 direto |
| Volta para GTO | 92 / 83 a partir de R$ 0,00 | **1 / 1** |
| Meta | % contava 92 quadros; barra 1500 ms | % direto; barra 200 ms |

**Rede lenta** (cada resposta do Firestore atrasada 1,2 s; 3 reentradas)

| Situação | Antes | Depois |
|---|---|---|
| 1ª abertura após o login | 92 / 88 a partir de R$ 0,00 | marcador → valor final (2 / 2) |
| Troca de período | 91 / 87 | 1 / 1 |
| Recarga (com cache) | 47 / 38 a partir de R$ 0,00 | 1 / 1 |
| Empresa ETS2 / GTO | 91 / 41 · 92 / 83 a partir de zero | 1 / 1 · 1 / 1 |

Nenhum `R$ 0,00`, `€ 0,00` ou `0` provisório em nenhuma situação depois da correção.

**Gravação.** O mesmo roteiro foi gravado com a build anterior e a nova e montado lado a lado (ANTES | DEPOIS), em rede
normal e lenta, com quatro trechos: primeira abertura, troca de período, recarga com cache e troca de empresa. À
esquerda aparecem `R$ 0,00 → 1.552.258,72 → 6.195.995,93 → …`; à direita, o marcador e depois R$ 6.414.567,00.

**Layout em repouso.** O último quadro das duas gravações (Central parada, mesmos dados) não tem nenhum pixel com
diferença acima de 40 níveis (só ruído de compressão), em rede normal e lenta. Os testes visuais da Central (claro e
escuro, em pé, telas baixas e A3 deitado) continuam passando.

Observação fora do escopo: com rede lenta, antes e depois, a tela "Perfil operacional não resolvido" aparece por um
instante durante o login, enquanto o perfil ainda carrega. Já existe na 1.0.698 e não foi alterada.

## 4. Arquivos

- `src/components/admin/management/ManagementDashboard.tsx` e `.css`: `MetricValue`, marcador de carregamento, barra 200 ms.
- `src/pages/admin/fleet/OperationsTab.tsx`: `historyComplete` (histórico + parcerias), `metricsPending`, cache só com total completo.
- `src/context/CompanyContext.tsx`: `mergeCompanyProfile` não republica a lista sem mudança real.
- `scripts/test-rota-675-central-ui.mjs`: a verificação "Ganhos, viagens e meta animados" virou "valor final direto,
  sem contagem" (20 quadros seguidos com um único valor, nenhum `AnimatedMetric` no resumo).

## 5. Testes

- `npm run lint` (tsc): ok.
- `test:rota-675-ui` (motorista 9 + Central 9 verificações), `test:horizontal-r2`, `test:retained-navigation-489-ui`
  (40 retornos sem tela de carregamento), `test:management-offline-cache`, `scripts/test-adaptive-motion.mjs`
  (a contagem continua valendo para as outras telas), `test:workspace-frame-scope`: todos passam.
- `test:central-gestao-ui` / `test:workspace-audit-489-ui` falham **igualmente na base oficial `aa409b7`**: o fixture
  não tem `driverRequests` (desde a 1.0.634) e chama o Firestore real com `db = {}`. Não fazem parte do CI.
- `scripts/test-nvu-foundation-b2p.mjs` precisa de `dist/.vite/manifest.json`, que o build atual não gera; também
  falha na base e não é chamado por nenhum script.

## 6. Limites

Medições em emulação (Chromium headless, CPU 4×, emuladores Firebase, 612 viagens). Em produção, as duas escutas e as
parcerias chegam em momentos diferentes; é exatamente o caso que o marcador cobre, mas **precisa ser confirmado no
aparelho**, principalmente a primeira abertura depois do login com rede móvel.
