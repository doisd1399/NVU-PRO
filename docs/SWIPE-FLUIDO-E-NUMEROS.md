# Navegação lateral fluida, números estáveis e desempenho da interface

Branch: `claude/nvu-swipe-fluid` (a partir de `claude/nvu-perf-fase2`, commit `898b4e9`, que já contém as Fases 0–2).
Pedido: "NVU PRO — IMPLEMENTAÇÃO PRIORITÁRIA" (swipe, números, desempenho). Identidade visual, temas, cores,
tipografia e estrutura das páginas foram mantidas; nenhuma função nova; nada removido.

> As medições abaixo são de **emulação** (Chromium headless, CPU 4× mais lenta, tela 412×915, toques reais via CDP
> com o horário de cada amostra, como o Android envia). Não substituem a validação no aparelho; servem para comparar
> antes e depois com o mesmo roteiro.

## 1. Diagnóstico (antes de mudar o código)

### Swipe lateral
| Causa | Efeito visto |
|---|---|
| Durante o arraste só a página atual se movia, a **55 % do dedo e no máximo 96 px** (`.nvu-swiping`). | A página "ficava para trás" do dedo (atraso médio 83–86 px, até 178 px). |
| A página vizinha **não existia** durante o arraste: a rota só mudava depois de soltar, e então a página nova montava/aparecia com um empurrão de 120 ms. | Borda da tela vazia em quase todo o arraste (113–126 de ~130 quadros); a vizinha só aparecia depois. |
| Uma única entrada retida por **rota** (`/driver/profile` servia Trabalho, Atividade, Resultados e Perfil). | Impossível mostrar duas abas da mesma rota lado a lado. |
| O Ranking era uma sobreposição montada só ao abrir `/ranking`. | Ao chegar no Ranking ele montava e buscava dados no meio da transição. |

### Números da Central de Gestão e do Painel
| Causa | Efeito |
|---|---|
| `AnimatedMetric` zerava o valor mostrado na limpeza do efeito; o `<Activity>` do React roda essa limpeza **a cada vez que a página fica oculta**. | Cada volta à página contava de novo a partir de 0. |
| Também zerava ao **girar a tela**. | Contagem reiniciava ao girar. |
| Um `requestAnimationFrame` próprio por número (e outro por espera de "tela calma"). | Vários laços de quadro simultâneos. |
| Barras (`PremiumProgress`, `OperationProgressBar`) zeravam ao ocultar e usavam `location.key` como chave de repetição; as animações CSS de entrada das listas reiniciam toda vez que um elemento sai de `display: none`. | Barras e listas "reanimavam" a cada visita. |

### Problemas encontrados durante a validação (e corrigidos)
- **Documento alargando durante o arraste**: a página fora da tela (vizinha à direita, ou a atual saindo para a direita)
  aumentava a largura do documento (412 → 805 px na Central). No Android isso amplia a área de layout e recalcula a
  página inteira; na Central causava quadros de 200+ ms e deixava a borda vazia.
- **Vizinha sumindo no meio de gestos rápidos e seguidos (gestor)**: logo depois de uma navegação, o React conclui o
  trabalho adiado das páginas ocultas e **reaplica `display: none`** na vizinha que já estava na tela. O Ranking ficava
  visível em 0 de 16 quadros no gesto NVU News → Ranking.
- **Celular deitado: ~50 ms de estilo/layout em todo quadro do arraste**: 4 regras do layout deitado usam
  `:has(... [style*="display: none"])`. Mudar o atributo `style` das páginas a cada quadro obrigava o navegador a
  reavaliar essas regras na árvore inteira. Medido: sem as regras, os quadros > 33 ms do arraste lento caem de 54 para 1.
- **Celular deitado: vão grande entre as páginas**: a distância usada era a largura da tela, mas a área das páginas é
  mais estreita (a dock fica na lateral). A vizinha aparecia longe da página atual.

## 2. O que foi feito

### Swipe interativo (as duas páginas seguem o dedo)
- `src/lib/workspacePager.ts` (novo): ordem da dock, vizinha de cada página, velocidade de soltura (só amostras de
  movimento, descartada se o dedo parou > 100 ms), decisão concluir/voltar (40 % da largura **ou** arremesso ≥ 0,35 px/ms;
  arremesso contrário cancela), resistência curta na primeira/última página (24–48 px) e a conclusão com duração
  120–260 ms e curva que parte da velocidade do dedo (sem elástico exagerado).
- `src/components/WorkspaceSwipeNavigation.tsx` (reescrito):
  - reconhece o gesto em 7 px horizontais (|x| ≥ 1,3·|y|); vertical, bordas de 20 px, campos, listas horizontais,
    menus e janelas continuam fora;
  - página atual e vizinha andam **1:1** com o dedo, só com `translate` (GPU), uma escrita por quadro, nenhum render do
    React e nenhuma leitura de layout por quadro;
  - a vizinha aparece na mesma altura de rolagem em que vai abrir (memória de rolagem), então não há salto ao concluir;
  - inversão no meio do gesto troca a vizinha; gesto interrompido (`touchcancel`) volta; um toque durante a conclusão a
    termina na hora; cliques logo após o arraste são ignorados;
  - `overflow-x: clip` na área das páginas durante o gesto (corrige o alargamento do documento descrito acima);
  - a posição de arraste é aplicada por uma **animação pausada (Web Animations) atualizada a cada quadro**, sem
    reescrever o atributo `style`: só o elemento movido é recalculado, nenhum seletor da página (corrige o custo do
    layout deitado sem remover nenhuma regra visual);
  - enquanto o gesto dura, a vizinha é **protegida contra o `display: none` reaplicado pelo React** (um
    `MutationObserver` só no atributo `style` dela, desligado antes de devolver o estado salvo);
  - a distância entre as páginas é a **largura da área das páginas** (a dock lateral do celular deitado fica fora);
    com o Ranking (tela cheia) continua a largura da tela;
  - só depois da animação a rota muda, e o React mostra a página que já está no lugar.
- `src/components/common/RetainedWorkspaceOutlet.tsx` (reescrito): **uma entrada por página da dock** (as abas do
  Perfil do motorista e Central/Perfil da empresa são páginas separadas), cada uma com o próprio local estável; depois
  da abertura do app, em tempo ocioso, as páginas da dock são **pré-renderizadas ocultas**, a mais próxima primeiro.
  Navegar entre elas não remonta nada (estado, rascunhos e rolagem preservados).
- `src/components/common/RetainedRankingOverlay.tsx` (novo): o Ranking também fica retido e pré-renderizado.
- A placa compacta (Histórico/Relatórios) passou a ficar dentro da página (`leading` nos layouts), para deslizar junto.

### Números e barras
- `metricMotion.ts`: **um único laço de quadros** compartilhado (`onSharedFrame`) para todas as contagens e esperas.
- `AnimatedMetric.tsx`: conta na primeira exibição e depois **só quando o valor muda de verdade**, a partir do valor
  mostrado; não reinicia ao voltar à página, ao renderizar de novo nem ao girar; uma contagem interrompida continua de
  onde parou; termina exatamente no valor recebido (o valor final fica no DOM o tempo todo, com a formatação em R$).
- `workspacePageVisibility.ts` (novo): página montada oculta (pré-renderizada) já aparece com o valor final.
- `PremiumProgress.tsx` / `OperationProgressBar.tsx`: preenchem uma vez; voltar à página não repete; trocar de trabalho
  (nova chave) repete. As chaves deixaram de usar `location.key`.
- Listas com entrada em cascata: tocam uma vez por item (`data-nvu-entered`) e não tocam em página pré-renderizada.

## 3. Arquivos
Novos: `src/lib/workspacePager.ts`, `src/components/common/RetainedRankingOverlay.tsx`,
`src/components/common/workspacePageVisibility.ts`, este documento.
Alterados: `WorkspaceSwipeNavigation.tsx/.css`, `RetainedWorkspaceOutlet.tsx`, `WorkspaceScrollMemory.tsx`,
`AnimatedMetric.tsx`, `metricMotion.ts`, `PremiumProgress.tsx`, `OperationProgressBar.tsx`, `App.tsx`,
`DriverLayout.tsx`, `AdminLayout.tsx`, `routePreload.ts`, `Profile.tsx`, `Dashboard.tsx`, `DriverProfileIsolated.tsx`,
`AdaptiveWorkspace.css`, `LandscapeCompact.css`; testes `test-adaptive-motion.mjs` e `test-rota-675-central-ui.mjs`
(o arraste agora é conferido pelo deslocamento efetivo, `getComputedStyle().translate`). Os testes de interface que
substituem `routePreload` por um módulo falso ganharam `preloadWorkspacePage` (`test-central-gestao-approved-ui`,
`test-chat-ui`, `test-dark-theme-490`, `test-dock-497-ui`, `test-menu-rota-ui`, `test-profile-cover-498-ui`,
`test-rota-675-driver-ui`, `test-senior-panel-496-ui`).

## 4. Resultados antes e depois (Teste A)

Roteiro igual nos dois lados: 13 gestos com toque real (A1 lento esquerda, A2 lento direita, A3 parcial e solta, A4
rápido, A5 inversão no meio, A6 sete gestos rápidos seguidos ida e volta passando pelo Ranking, A7 lento depois de
voltar). Antes = `claude/nvu-perf-fase2` (`898b4e9`); depois = esta branch. Retrato 412×915, CPU 4×.

| Medida (soma dos 13 gestos) | Motorista antes | Motorista depois | Gestor antes | Gestor depois |
|---|---|---|---|---|
| Gestos que terminaram na página certa | 13/13 | 13/13 | 13/13 | 13/13 |
| Quadros do arraste com a próxima página visível | 96/669 (14 %) | 755/806 (94 %) | 0/672 (0 %) | 727/808 (90 %) |
| Quadros com a borda sem página | 535 | 4 | 575 | 48 ¹ |
| Distância média página × dedo | 50 px (máx. 86) | 6 px (máx. 9) | 50 px (máx. 85) | 6 px (máx. 9) |
| Quadros > 33 ms durante o arraste | 43 | 12 | 86 | 14 |

¹ No gestor as páginas têm 16 px de margem de cada lado: entre as duas páginas aparece uma faixa de 32 px do fundo da
própria página (mesma cor), contada pela sonda como "sem página". Não é tela vazia.

- **Arraste lento (A1)**: antes a página andava 82–85 px atrás do dedo e a próxima página aparecia em 9 % (motorista) e
  0 % (gestor) dos quadros; depois 2 px e 98 %.
- **Quadros longos**: depois sobra **um** quadro longo por gesto, no reconhecimento, quando a vizinha aparece
  (50–133 ms nesta emulação). Antes não havia esse quadro porque não havia vizinha; em troca havia dezenas de quadros
  longos espalhados pelo arraste (até 34 num gesto).
- **Celular deitado (915×412)**: os quadros > 33 ms durante o arraste caíram de 224 para 12 com a correção do
  `[style*=]` (versão intermediária desta branch × final); próxima página visível em 77 % dos quadros (motorista).
  No gestor, a página Resultados deitada tem os Relatórios deslizantes no meio da tela: o arraste horizontal sobre eles
  rola os relatórios, como deve (sem conflito com rolagem horizontal), então os gestos desse roteiro que começam sobre
  eles não trocam de página.

### Teste C — números e dados chegando durante os gestos
Durante os 13 gestos, uma viagem nova foi gravada a cada 700 ms (40–43 viagens) e os números da Central/Painel
contaram enquanto isso.

| | Motorista | Gestor |
|---|---|---|
| Gestos corretos | 13/13 | 13/13 |
| Próxima página visível no arraste | 93 % | 90 % |
| Distância média página × dedo | 5 px | 5 px |
| Mudanças de número observadas / **reinícios** | 237 / **0** | 147 / **0** |
| Valor final mostrado = valor recebido | — | R$ 6.429.777,00 e 618 (exatos) |

No gestor, os três primeiros gestos tiveram 4–7 quadros longos (até 300 ms) enquanto cada viagem nova era processada
(o roteiro grava uma viagem a cada 0,7 s sobre 600 existentes, bem acima do uso real).

## 5. Testes executados

| Teste | Resultado |
|---|---|
| A — arraste lento, rápido, parcial, completo, inversão, consecutivos, ida e volta (motorista e gestor, retrato) | 26/26 gestos corretos |
| A — mesmo roteiro deitado (915×412) | motorista 13/13; gestor 6/13 (os 7 restantes começam sobre os Relatórios deslizantes, que ficam com o gesto) |
| B — `scripts/test-adaptive-motion.mjs` (contagem, não reiniciar ao voltar, re-render, página pré-renderizada, contagem interrompida, barras) | PASS |
| B/C — `test-rota-675-central-ui` ("Ganhos, viagens e meta animados com valores finais exatos", arraste 1:1) | 9/9 PASS |
| C — números + dados chegando durante os gestos | 0 reinícios, valores finais exatos |
| D — `test-rota-675-driver-ui`, `test-retained-navigation-489-ui` (40 retornos sem carregamento), `test:horizontal-r2` | 9/9, 5/5, PASS |
| Tipos (`tsc`), lint, `npm run build` | OK |
| `npm run qa` (106 verificações) | 105 PASS; `windows-core` falha só por faltarem dois binários gerados pelo build do Windows e ignorados pelo git (`desktop/windows/plugin/bin/nvu_scs_telemetry.dll`, `desktop/windows/tests/fixtures/nsis-crc.exe`); nada em `desktop/` foi alterado |

Falhas que **já existem na base oficial** (`aa409b7`, conferido numa cópia limpa) e não fazem parte do CI:
`test-central-gestao-approved-ui` (tempo esgotado no painel), `test-dock-497-ui` (faixa inferior),
`test-profile-cover-498-ui` (FirebaseError em `collection()`).

## 6. Limites desta validação
- Tudo acima é **emulação** (Chromium headless sem GPU, CPU 4×). O quadro longo que sobra no início de cada gesto é,
  em boa parte, **rasterização por software** da página que acabou de aparecer: o script da página leva ~50–60 ms e o
  resto do intervalo (até ~300 ms deitado) acontece fora da thread principal, onde a redução de CPU nem atua. No
  aparelho essa etapa é feita pela GPU. **Precisa ser confirmado no aparelho** (Android intermediário).
- Windows/Electron: o arraste é por toque; com mouse a navegação continua pela dock. As correções dos números, barras e
  páginas retidas valem igual (o teste horizontal-r2 cobre 1280×800).
- A aprovação final depende do uso real no aparelho, como pedido.

## 7. Critérios do pedido (§7)
| Critério | Situação (emulação) |
|---|---|
| A próxima página aparece desde o início do arraste | Sim: 90–98 % dos quadros nos gestos lentos; o 1º quadro do gesto é o do reconhecimento (7 px) |
| O movimento acompanha o dedo sem atraso perceptível | Sim: 1–9 px (antes 17–86 px) |
| Sem saltos ou mudanças bruscas | Sim: a página nova já está no lugar e na rolagem certa quando a rota muda |
| Frente e trás com a mesma qualidade | Sim (A1/A2, A6 nos dois sentidos) |
| Sem travamentos em gestos consecutivos | Sim: 7 gestos seguidos corretos, ~1 quadro longo por gesto |
| Números suaves e contínuos | Sim: um laço de quadros, contagem a partir do valor mostrado |
| Números não reiniciam | Sim: 0 reinícios no Teste C; testes automáticos |
| Fluidez durante atualizações de dados | Sim, com a ressalva do Teste C (gestor, primeiros gestos) |
| Sem telas vazias ou flashes | Sim: borda vazia 4 (motorista) e 48 de margem de 32 px (gestor), antes 535/575 |
| Funciona em Android intermediário | **A confirmar no aparelho** |
| Funções e identidade visual preservadas | Sim: nenhuma regra visual removida, nenhuma função removida; testes visuais passam |

## 8. Entrega
- Vídeos (antes e depois, motorista e gestor, e deitado): gravados pelo mesmo roteiro de toques.
- Branch `claude/nvu-swipe-fluid`; o commit e a execução do CI vão na mensagem de entrega.

## 9. Moldura de cada página durante o arraste (vídeo de 17/12)

### O que aparecia
No vídeo, a página vizinha surgia durante o arraste **na posição e com o cabeçalho da página atual**. Ao soltar,
quando a rota mudava, ela pulava para o lugar certo: 44 px em pé, até 316 px deitado (Atividade ↔ Trabalho atual). O
cabeçalho também trocava de uma vez (transparente sobre a capa → sólido).

### Por que acontecia
As classes de moldura (`nvu-native-profile-route`, `nvu-cover-page-shell` etc.: onde a página começa, se fica sob o
cabeçalho transparente, colunas deitado) eram calculadas **uma vez, pela rota atual**, e aplicadas na casca do
layout. Todas as páginas retidas (inclusive a vizinha que aparece no arraste) herdavam a moldura da página atual, e
só ganhavam a própria quando a rota mudava, já no fim do gesto.

### Correção
- Cada página retida recebe a sua moldura em `data-nvu-frame` (`RetainedWorkspaceOutlet` + `src/lib/workspaceFrame.ts`,
  usado por `DriverLayout` e `AdminLayout`).
- As regras de CSS existentes **não foram reescritas à mão**: no build, `src/lib/workspaceFrameScope.ts` (plugin do
  PostCSS em `vite.config.ts`) gera, para cada seletor com uma classe de moldura, a forma da casca (que não vale dentro de
  uma página com outra moldura) e a forma da página (`[data-nvu-frame~="..."]`). Sem `data-nvu-frame`, tudo funciona
  como antes.
- O cabeçalho acompanha o dedo: fundo e cor dos ícones interpolam entre a moldura de origem e a de destino
  (`@property --nvu-swipe-ink/--nvu-swipe-brand`, fundos dentro do próprio cabeçalho, sem cobrir os ícones).
- A posição em repouso de cada página é aprendida e guardada no aparelho (`nvu.workspace.swipe-rest.v1`). O que
  ainda sobrar ao soltar é levado ao lugar em 220 ms (FLIP), sem salto.

### Resultado (deslocamento entre o meio do arraste e a posição final; emulação 412×915 e 915×412)
| Gesto | Antes | Depois (1ª passada) | Depois (2ª passada) |
|---|---|---|---|
| Atividade → Trabalho atual (em pé) | −44 px | 0 | 0 |
| Atividade → Trabalho atual (deitado) | −316 px | 0 | 0 |
| NVU News → Resultados | −8 px | 0 | 0 |
| Trabalho atual → Atividade (em pé) | 58 px | 44 px* | 0 |
| Gestão → Atividade (gestor) | 16 px | 16 px* | 0 |
| Partindo do Ranking (→ News / → Perfil) | 8 / −10 px | 8 / −4 px | 8 / −4 px** |

\* Primeira vez que a página aparece: a posição dela ainda não foi aprendida; o FLIP de 220 ms leva ao lugar.
\*\* Saindo do Ranking (tela cheia por cima do layout) a página de fundo fica presa sob ele e não serve de referência,
então a posição aprendida não é aplicada; o resto (4–8 px) é levado ao lugar pelo FLIP ao concluir.

Teste: `npm run test:workspace-frame-scope` (saída exata do PostCSS para 10 seletores e estilos calculados no
Chromium: página atual, vizinha, moldura com capa e casca legada).
