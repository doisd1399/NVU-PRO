# NVU — evolução estrutural (preview isolado)

Base oficial: 8e7f47e451971f53bd3f98c95814f46987589618. R5 é uma proposta independente ainda em validação; não incorporar suas alterações automaticamente.

## Contrato visual

- Preservar identidade, fontes, paleta, conteúdo, ações e comportamento aprovado em retrato.
- Quatro densidades horizontais: ultracompacta (até 480 px de altura), compacta (481–700), padrão, expandida (altura acima de 900 e largura de pelo menos 1440). Limiares iniciais para avaliação, não especificação final. A área útil deve descontar barras e insets.
- Mesmo arranjo sem distinção por marca ou tipo de ponteiro. Controles de toque mantêm área interativa adequada. Em dimensões extremas, permitir fluxo e rolagem acessível em vez de cortar ou ocultar dados.
- Não usar zoom, scale global, alturas artificiais para preencher tela, margens negativas para encaixar ações, nem esconder overflow como correção.
- Um proprietário para geometria da shell; tokens compartilhados e componentes opt-in. Remover regra antiga ao migrar uma página, sem acumular camadas de !important.

## Etapas

1. Fundação: tokens de densidade e superfícies, integração à shell horizontal existente, frota como piloto, inventário estático CSS e teste em Chromium com dados fictícios. Revisão humana das capturas obrigatória.
2. Migrar cabeçalhos, Central, painel do motorista, trabalho atual, ranking e demais rotas, uma a uma. Comparar retrato e paisagem, estados vazios, longos, carregando e com erros. Preservar Arena, Parcerias e Carteira. Remover animação de contagem apenas de ganhos e viagens na Central, manter meta.
3. Laboratório visual: reutilizar fixtures reais e bloquear rede por padrão no ambiente de demonstração; navegação e controle de viewport, temas e dados de teste. Não publicar como versão oficial.
4. Performance: medir primeiro tempo de renderização, tarefas longas, uso de memória, listeners, retenção de rotas e estabilidade do PRO. Não alterar regras operacionais nem persistência sem escopo e aprovação específicos. Verificar em Android emulado e aparelho real quando disponível.
5. QA visual: comparar imagens com referência aprovada, checar hit-testing, recortes internos, contraste, foco, rolagem, densidade, resize/rotação e funcionalidades. Baseline visual só após aprovação humana. Um teste automatizado verde não prova ausência de todos os defeitos.

## Segurança

Somente branch preview. Sem deploy, credenciais, Firebase de produção, alterações de backend, APK ou Windows. Sem commit de resultados de QA. Nenhum push à integração sem autorização expressa. Artefatos de diagnóstico somente no Actions. Não declarar release pronta sem as verificações do HANDOFF.

## Migração 2 — Ranking e Central

Pódio horizontal à esquerda e classificação completa à direita, com rolagem própria; removido o bloco de geometria duplicado do LandscapeCompact. Filtros no fluxo, com rolagem acessível quando expandidos ou em altura extrema. Ganhos e viagens da Central passam a ser estáticos nas duas orientações; meta e demais animações preservadas. Validação adicional em cinco resoluções horizontais e retorno ao retrato, além das regressões existentes. Revisão visual e emulador ainda necessários.

## Migração 3 — Encaminhar trabalho e contrato visual

A captura R4 mostrou o formulário sem formatação. A causa provável no fixture era seleção de CSS por nome de chunk, não comprovação de falha no app distribuído. O novo teste resolve a dependência de CSS pelo manifesto Vite e não injeta CSS-fonte para mascarar ausência de asset. Controle negativo desativa as folhas e exige rejeição do formulário sem estilo. Testes de mouse/toque, temas, 10 tamanhos/retorno, seleção real dos dois pickers, envio em fixture local, geometria e screenshots. O formulário horizontal usa a mesma composição em duas colunas e tokens Foundation, com rolagem natural quando necessário. Retrato preservado. A cobertura ainda não inclui todas as rotas nem WebView real; expansão do contrato e revisão visual são obrigatórias antes da entrega.

## Migração 4 — Viagens, relatórios e trabalhos ativos

Densidade compartilhada, cartões com largura limitada, carrossel de relatórios preservado e histórico com rolagem natural para não cortar filtros ou detalhes. Gate de componentes reais com fixtures locais e CSS compilado do manifesto; geometria, temas, mouse/toque, expansão de viagens, paginação e seleção de relatórios. Sem alteração de cálculos ou dados. Revisão visual e emulador ainda pendentes.

### Correção do gate 4

A primeira execução aprovou 96 verificações de relatórios, mas o fixture Central não registrava a rota real `/admin/trabalhos-ativos` e buscava uma classe exclusiva do retrato. O teste agora monta ActiveJobs sob AdminLayout e usa o nome acessível do botão nas duas orientações. O manifesto diagnóstico, habilitado apenas no build de preview, mapeia módulos de origem aos chunks reais, incluindo módulos agrupados por Rollup. Não há fallback para CSS-fonte nem aprovação quando o mapa é ausente ou ambíguo. Cards de operação são intencionalmente sem borda: seu contrato exige fundo não transparente, raio e flex, além da geometria. Nenhuma regra operacional foi alterada. A aprovação depende de nova execução completa.

### Ajuste geométrico de Trabalhos ativos

A execução 49449931994 aprovou 96/96 relatórios, 64/64 viagens e 28/32 trabalhos ativos; as quatro falhas foram overflow interno em 1920×1080 (mouse/toque, claro/escuro). A grade horizontal agora reserva 360px por coluna quando houver espaço e mantém cartões limitados a 480px; linhas de motorista, veículo e etiquetas podem quebrar naturalmente, sem ocultar controles ou reduzir a fonte global. Retrato não recebe estas regras. O gate mantém o limite de overflow anterior, registra os descendentes causadores e acrescenta 32 verificações do estado expandido com foto e retorno ao estado recolhido. A causa exata por descendente ainda depende dos novos resultados; não há aprovação antes do gate completo.

### Migração 5A — chrome compartilhado

A etapa 4 foi aprovada na execução 49452412308 (224/224). A etapa 5A mantém o cabeçalho horizontal com a marca Saira de 22px e dimensões comuns para os controles, reserva a dock direita com cálculo de altura pelo número real de destinos e elimina as margens negativas do rodapé dos menus. O menu horizontal tem uma única rolagem, título e fechar presos no topo, recursos, tema e Sair no fluxo normal; em janelas baixas o usuário rola até o rodapé, em vez de controles sobrepostos. Não muda a composição em retrato. O gate monta os layouts reais, GlobalMenu e WorkspaceDock, com CSS compilado dos módulos de Perfil e Parcerias, 9 tamanhos, 2 temas, 2 papéis, mouse/toque, 72 casos; verifica geometria, toque/clique de cada destino, acesso a tema/Sair sem executar logout e Escape. Os demais fluxos e perfis, Arena, Parcerias e Carteira serão tratados individualmente depois deste gate. Não equivale a validação no Android físico/emulador.

### Correção do gate 5A

Execução 49498102551: 54/72 casos do shell aprovados, todas as regressões anteriores aprovadas. Dezesseis falhas empresariais foram a campainha 3,6875px acima do cabeçalho de 40px; duas foram o botão lg:hidden em 1920×1080 com toque. O wrapper da campainha agora usa flex e altura explícita no horizontal, com contador dentro do botão. Os dois botões de menu são exibidos no horizontal independentemente do breakpoint lg; o fundo modal acompanha o menu aberto. O gate mantém as mesmas tolerâncias, acrescenta contador de três notificações locais, clique de prova da campainha, botão fechar e reabertura antes de Escape. Nenhuma alteração em regras de notificação ou em retrato. A aprovação depende da nova execução.

### Migração 5B — perfis próprios
Gate 5A aprovado em 49513377332 (72/72, todas as regressões aprovadas). A composição horizontal dos perfis próprios mantém capa à esquerda e conteúdo à direita, agora com altura útil descontando barra e safe area, largura máxima de 1280px e capa proporcional à altura. Resumo do motorista usa foto ao lado das informações somente quando a coluna real tem pelo menos 480px; resumo empresarial não reserva coluna vazia para foto inexistente. Estatísticas usam duas colunas somente a partir de 650px de espaço real, calendário de sete colunas, cards com altura natural. O painel de conteúdo é o dono da rolagem, sem caixa adicional de rolagem nas estatísticas. Retrato e dados/regras operacionais intactos. Novo gate usa os componentes reais de perfil e empresa e CSS do manifesto Vite, 144 casos de resumo/estatísticas, nove tamanhos incluindo retorno ao retrato, dois temas, mouse/toque. Perfis públicos/de terceiros, edição de capa e demais fluxos precisam de validação complementar; não são declarados aprovados por este gate.

### Migração 5C — Arena, Parcerias e Carteira
Gate 5B aprovado em 49517221033 (144/144 e regressões). Arena horizontal mantém hero cinematográfico proporcional à esquerda, seções compactas à direita e dock exclusiva; elimina extensão da capa sobre a reserva da dock, ajusta títulos longos, listas, garagem e ações. Parcerias e Carteira usam densidade comum, cards de ofertas e operações com largura limitada, linhas de valores que quebram sem cortar texto, formulários limitados a 780px e Pix sem rolagem interna artificial. Nenhuma regra de dinheiro, passe, comissão, acesso, pagamento ou backend alterada. Gate B2P: 288 casos, páginas reais com 12 parcerias fictícias e valores longos, incluindo filtros, formulário sem enviar e abas da carteira. Gate Arena: 252 casos, sete seções reais com serviços simulados e wrapper representativo (layouts completos e dock concorrente cobertos pela regressão anterior), CSS do manifesto de produção, nove dimensões, dois temas, mouse/toque. Nenhum pagamento, oferta ou saque real é executado. As capturas, validação no emulador e fluxos adicionais de detalhes, editores e Painel Sênior continuam pendentes. Retrato não recebe as novas regras CSS.

### Etapa 6 — assinaturas de orientação
Um grupo por consulta de mídia compartilha os eventos de janela, viewport e insets. A última saída cancela o frame, a confirmação Android de 220 ms e todos os ouvintes. O ensaio controlado de 120 consumidores e 100 eventos compara 600 ouvintes e 120 frames pendentes na base com 10 ouvintes e dois frames pendentes. O teste repete a desmontagem por 20 ciclos. O resultado mede agendamentos simulados, sem inferir consumo real de RAM. A prévia executa QA Web e instrumentação no pacote isolado com Android virtual, sem assinatura de distribuição ou publicação. A validação visual 5C é acompanhada separadamente.

### Revisão 5C e auditoria complementar
Execução 49519440251: Parcerias/Carteira 276/288, Arena 244/252. Em paisagem foram 300/300. Exceção autorizada em retrato somente para encaixe do resumo e dos tipos de chave Pix na Carteira de parcerias e dos cards de Início e Passe da Arena. Os limites geométricos dos testes foram mantidos. A fonte horizontal de rótulos em Parcerias agora exclui os números animados para evitar exibir o número final junto do intermediário.
O fluxo visual separa quatro grupos com falhas independentes e artefatos por tentativa. Inclui navegação de leitura em detalhes, amostras do Chromium, capa de outro usuário, editor e verificações do Sênior. Os testes de capa não enviam alterações. O diagnóstico não constitui autorização para integrar ou distribuir.
