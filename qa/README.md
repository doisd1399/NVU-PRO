# Qualidade automatizada NVU

O processo usa a base 1.0.520 / Web 2.3.197. Nenhuma Function ou regra é publicada ao rodar testes. As contas, empresas, operações e comprovantes são fictícios e ficam no Firebase local `demo-nvu-v36-4-staging`.

## Uso

Pré-requisitos: Node 22+, npm, JDK 21 (`JAVA_HOME`) e curl. No Linux, o Chromium também precisa das bibliotecas indicadas pelo Playwright (`npx playwright install --with-deps chromium`). O fluxo Android usa Android SDK 36, Build Tools 35 e um emulador/dispositivo conectado. Os scripts de release pressupõem Linux, macOS ou WSL.

Uma vez, na pasta do projeto:

```bash
npm ci
npm --prefix functions ci
npm run qa:setup
```

No dia a dia:

```bash
npm run qa
```

O setup também prepara os recursos locais de OCR e imagens, que são reconstruídos a partir das dependências e do modelo de idioma comprimido incluído no Git.

O robô executa compilação, contratos de confirmação, recuperação da fila, telas, imagens offline, políticas Java e integração Auth/Firestore/Storage com os handlers reais do backend. Ao final, abra `qa/results/latest.html`. Os resultados individuais e logs ficam na pasta datada do mesmo diretório. O comando retorna código diferente de zero quando uma etapa obrigatória falha ou fica indisponível.

Para uma versão Android:

```bash
npm run qa:release
npm run qa:gate
```

O perfil `release` exige também testes no Android. O pacote de teste `com.nvu.operacional.qa` tem outro armazenamento, outra assinatura e usa a rede local para os emuladores nas compilações de demonstração. O teste instala somente esse pacote, abre o WebView local, verifica persistência e repete a abertura após `am force-stop`. Não desinstala nem limpa o aplicativo real `com.nvu.operacional`. O SDK e um Android/AVD precisam estar disponíveis. Sem eles, o resultado é `BLOCKED`, nunca aprovado.

Com as credenciais privadas de assinatura configuradas pelo proprietário, `npm run release:checked` executa a bateria completa antes do script de APK. O Gradle também confere a aprovação antes de `preReleaseBuild`, incluindo quem o aciona diretamente. Para distribuição, o relatório precisa ser do perfil release, ter todas as etapas aprovadas, corresponder à fonte atual e ter menos de 24 horas. A fonte não pode mudar durante os testes. Nenhum APK é gerado por `qa` ou por `qa:quick`; o perfil release gera apenas APKs de teste isolados como parte do ensaio Android.

## Perfis

| Comando | Finalidade | Aprova APK? |
|---|---|---|
| `npm run qa:quick` | Retorno rápido com tipos, servidor e transportes controlados | Não |
| `npm run qa` | Bateria Web/Firebase, OCR e persistência reais no navegador, regras e políticas Java | Não |
| `npm run qa:release` | Bateria completa + Gradle/JUnit e APK em Android conectado | Apenas se tudo passar |
| `npm run qa:self-test` | Verifica falha, timeout, relatórios incompletos/antigos e isolamento de credenciais do próprio processo | Não |

`qa/config.json` é o catálogo das etapas obrigatórias. Não reduza o catálogo para contornar falhas; investigue a falha e acrescente o cenário de regressão correspondente.

## Auditoria de estabilidade de 26/10/2026

Consulte `qa/audits/2026-10-26/REPORT.md` para a revisão atual e `REPORT-original.html` na mesma pasta para o relatório histórico preservado. O relatório atual distingue a evidência recuperada, os testes reconstruídos e repetidos e a conferência somente de leitura da produção.

As correções reconstruídas e o limite de implantação estão em `qa/audits/2026-10-26/ROLLOUT.md`. Os pré-requisitos de backend de `ROLL-01` foram comprovados em `verification/rollout-2026-10-27/REPORT.md`. A geração de APK ainda exige QA release/gate atuais; adoção dos clientes e regras restritas são etapas posteriores.

A etapa `notifications` exercita o Provider e o efeito de popup React reais, com transportes controlados e as flags legadas padrão. O cenário de hidratação falha na base anterior e passa após a correção. Isso não comprova entrega FCM em aparelho.

Os perfis Web e quick continuam úteis enquanto existem problemas conhecidos. A aprovação de release e `qa:gate` ficam bloqueados por achados P0/P1 abertos em `qa/audit-blockers.json`, mesmo quando todos os testes funcionais passam. A política configurada ausente, corrompida ou com resolução sem evidência também bloqueia. Resolva a causa e registre evidências antes de alterar o estado de um achado.

## Cobertura e limites

| Camada | O que é exercitado |
|---|---|
| Contratos/recuperação | Código real com transporte e armazenamento controlados, incluindo ACK perdido, recusa e troca de conta |
| Ciclo operacional | Backend real e transações/regras locais: aprovação, identidade, designação, início, replay concorrente, progresso, finalização, acesso e remoção preservando outro vínculo |
| Metas e ranking | Regressões do backend usando o emulador de Firestore |
| Lançamento no navegador | RecordTrip e TripHistory reais, OCR real de fixture, IndexedDB, upload e callable HTTP reais; apenas o read model de sessão/operação é fixado nesse cenário |
| Aplicativo completo | App, providers e seletor reais com Auth local, abrindo Gestão da empresa correta; o login da fixture é feito pelo SDK local, não pelo OAuth Google |
| Imagens | Navegação e reabertura com imagens remotas bloqueadas, bytes em IndexedDB e separação por conta |
| Java sem Android | 27 testes das seis classes de políticas independentes do framework; não equivale aos 35 testes do app completo |
| Windows — núcleo | Diário durável, heartbeat autenticado, reconexão, preparação do plugin, contexto, IPC e comandos reais; Electron, processos Windows e Steam controlados |
| Windows — interface | HTML/CSS/JS reais do assistente e avisos em Chromium, incluindo bloqueio de navegação por teclado, ações pelo mouse, confirmação, distância e ocultação explícita; não comprova entrada nativa ou sobreposição no Windows |
| Windows — ajustes | Componente React/CSS real, temas compartilhados e callbacks controlados de ações e bibliotecas |
| Android completo | Perfil release: testes unitários Gradle e instrumentação real no APK QA, com dois processos e armazenamento preservado |

O processo não declara testados login real Google, a integração completa dentro do GTO, permissões específicas da Motorola, bateria ou latência de produção. Esses itens exigem um aparelho/jogo/acesso apropriado e podem ganhar um job dedicado depois. Emuladores locais também não substituem a validação dos índices e do desempenho do banco em produção.

As etapas `windows-core`, `windows-registry`, `windows-overlay` e `windows-settings` integram o perfil Web. A etapa de interface usa o Chromium preparado pelo setup (ou `PLAYWRIGHT_CHROMIUM_EXECUTABLE`) e dados fictícios. A execução do plugin no SDK do jogo, foco/passagem de cliques nativos, DPI, monitores e desempenho precisam de Windows com ETS2/ATS reais. As fotos do usuário mostram ATS conectado na 0.1.2, com falha de interação. A 0.1.4 ainda exige homologação do cursor, foco e entregas nos jogos reais. Os testes de 510 DIP e recuperação de monitor controlam geometria e DOM; não simulam o subsistema de entrada Windows.

## Execução contínua

O workflow `.github/workflows/nvu-quality.yml` está instalado na branch `qa/automated-tests-520` do repositório privado `doisd1399/NVU-PRO-ANDROID-382-RELEASE`. Pushes nessa branch iniciam os testes automaticamente. Ele executa Web/Firebase e depois o Android virtual API 36, guardando relatórios como artefatos. Não usa credenciais Firebase ou de assinatura do proprietário e não publica releases. A branch principal e sua proteção não foram alteradas. Para executar também nas alterações futuras da principal, incorpore a branch de QA após revisar os resultados.

GitHub Actions usa as condições e a franquia da conta/repositório. Este pacote não contrata nenhum serviço nem agenda cobrança.

## Segurança operacional

- Um único proprietário controla os emuladores; os testes de integração rodam em série porque limpam o mesmo banco fictício.
- Credenciais cloud e variáveis de assinatura não são encaminhadas aos filhos do processo de testes.
- O projeto demo é fixo. O navegador bloqueia hosts externos e o processo dos testes de integração limita HTTP/HTTP2 ao loopback.
- As dependências e os emuladores são baixados somente no setup; em execução, a ausência deles exige setup em vez de uma conexão com produção.
- JUnit e Hamcrest têm checksum SHA-256 fixo. O cache está em `.qa-cache`, separado de dados do aplicativo.
- Execuções simultâneas são bloqueadas. Se um processo for encerrado à força, confira o PID em `qa/results/running.lock` antes de remover um lock antigo.
- Relatórios são evidência de qualidade, não uma assinatura contra alguém com acesso de escrita ao próprio projeto.

## Acrescentar novos fluxos

Crie um cenário com dados fictícios em `qa/tests`, adicione-o ao catálogo apropriado e defina exatamente a camada coberta. Mantenha assertions sobre o resultado no banco, e não somente sobre um toast de sucesso. Não marque uma etapa indisponível como `PASS` nem transforme uma falha de produto em espera sem limite.

## NVU PRO • APK Release assinado no GitHub

Para as próximas implementações, derive a branch da fonte atual com esta revisão de CI. Use o workflow `.github/workflows/unified-qa.yml`. Confira antes do push se a branch de entrega autorizada está na lista e se a alteração corresponde aos caminhos monitorados. Uma branch nova não ganha acesso automático à assinatura. Para Android apenas, evite branches que também acionam Windows.

1. O GitHub executa `visual-qa`, `web-extra` e a matriz `browser` em máquinas separadas. A primeira valida as telas, o Intelligence e as filas. A segunda prepara o plugin Windows e executa os testes exclusivos do perfil Web. Os emuladores de cada máquina usam dados fictícios. Em cada máquina as verificações que usam o mesmo banco continuam em série.
2. Somente após a aprovação de todos os grupos, `qa-and-release` roda o perfil release integral, inclusive os testes compartilhados com a Web. O catálogo `qa/config.json` continua sendo a fonte dos comandos. O complemento é recalculado por ID a cada execução. Um teste adicionado só à Web entra nele automaticamente. Prepare as dependências de novos testes exclusivos no mesmo job.
3. A assinatura exige o relatório completo da fonte atual, `qa:gate`, Android disponível e ausência de bloqueios graves. O pacote QA é interno. O artefato assinado só fica disponível após o teste de abertura do Release e a identificação com versão, build, tentativa e SHA-256. Não há publicação de versão por este passo.
4. Para verificar a política localmente, use `node --test scripts/qa/self-test.mjs scripts/qa/apk-plan.test.mjs`. O comando `node scripts/qa/run.mjs web-extra` sozinho não certifica Web nem Release. Ele grava um relatório parcial. Não o execute entre `qa:release` e `qa:gate`.

A branch `ci/nvu-apk-716` exercita apenas as duas tarefas iniciais. Não há assinatura ou entrega nela. Compare a duração da próxima execução completa com a B182 considerando fila, caches e hardware. Nenhuma duração é garantida.

## Release Android de desenvolvimento

O único fluxo de assinatura continua sendo `.github/workflows/unified-qa.yml`. Para uma entrega Android autorizada, avance `build/nvu-android-716` a partir da fonte atual, sem reescrever histórico. A mensagem do último commit do push escolhe a intenção. O push deve tocar um caminho monitorado. A branch dedicada não aciona a entrega Windows.

| Pedido | Comportamento |
|---|---|
| `[nvu-auto]` ou `[nvu-dev]` | Para uso interno, usa a seleção por arquivos somente se houver referência completa compatível. Caso contrário, executa a validação integral. |
| `[nvu-full]` | Exige o perfil completo, mesmo combinado com outras marcas. |
| Sem marca na branch dedicada | Nenhum APK em push. |
| Outras branches de entrega autorizadas ou disparo manual de entrega | Mantêm o perfil completo. |

O seletor consulta até 30 execuções bem-sucedidas por push do mesmo workflow. Exige aprovação das duas tarefas iniciais, da etapa Android completa e do envio do artefato assinado. O Git compara a fonte cumulativa com o commit daquela execução. Uma entrega DEV não vira referência para a próxima. Na primeira entrega depois de mudar o próprio fluxo, espere uma execução completa.

O caminho seletivo aceita adições ou modificações de arquivos regulares CSS, imagens estáticas PNG/JPEG/WebP/AVIF e fontes WOFF/WOFF2 em `src` ou `public`, com exclusões conservadoras por nome. Também aceita modificações dos dez módulos de apresentação TS/TSX listados em `presentation` de `scripts/qa/dev-release.mjs` (ranking, atividade, avatar de chat, barra do perfil e ajuste da imagem de Trabalho Atual). A análise é por caminho. Se a alteração introduzir lógica de negócio nesses módulos, solicite o perfil completo. Outros módulos, dependências, servidor, regras, Android nativo, configuração, arquivos removidos e áreas sensíveis passam pelo fluxo completo. O classificador considera o caminho e a extensão, sem interpretar o significado visual de um CSS. Prefira o perfil completo para mudanças de escopo incerto.

Os testes básicos incluem Android, login, recuperação da fila, contratos, painel, orientação e integridade. O perfil acrescenta casos específicos conforme o caminho e usa todos os grupos para estilos globais. O relatório DEV exige projeto de demonstração, commit, tentativa, execução, referência, fonte, lista exata de testes aprovados, validade de 24 horas e política de achados graves. Não aprova distribuição. A assinatura original, verificação do certificado, versão, alinhamento, SHA-256 e teste do APK final no emulador são comuns. O nome DEV-RELEASE indica cobertura seletiva. Esse arquivo pode substituir a instalação real e usar dados reais. A distinção é operacional, sem isolamento no aparelho.

Para validar a política, execute `node --test scripts/qa/self-test.mjs scripts/qa/apk-plan.test.mjs scripts/qa/dev-release.test.mjs scripts/qa/browser-batch.test.mjs`. A branch `ci/nvu-release-dev-716` executa o perfil de ensaio com todos os grupos visuais, instala o pacote interno no emulador e exige que a aprovação oficial seja recusada. Não recebe a chave nem entrega APK. Em caso de falha investigue o relatório. Não promova um artefato DEV como oficial.

Em DEV e no ensaio, os testes de Trabalho Atual são obrigatórios em cinco máquinas independentes. Elas cobrem tela, ações, ajuste vertical, horizontal e desktop. O ajuste vertical também verifica os gestos. O horizontal compara a imagem com e sem WebGL. A aprovação exige os cinco resultados positivos no mesmo commit, execução e tentativa antes de acessar a chave. Se precisar repetir após falha, reexecute todas as tarefas. O relatório Android isolado não basta. No perfil oficial os mesmos testes seguem no catálogo, com até dez minutos para o ajuste agregado dos três formatos.


### Validação completa em paralelo

Por padrão, para uso interno autorizado, use `[nvu-auto]` na branch Android. A primeira entrega depois da alteração da infraestrutura precisa de um Release completo aprovado como base. Para distribuição, use sempre `[nvu-full]`. Um push sem marca na branch Android valida a política sem produzir APK.

A matriz do perfil completo separa três cenários de Trabalho Atual e dois da Arena. Cada máquina usa o comando e o limite de tempo do catálogo, gera um registro e preserva o log. O fluxo confere o commit, a execução, a tentativa, o perfil e os cinco resultados antes do Android e novamente na composição do relatório. Ausência ou falha bloqueia a entrega. O ensaio verifica tanto a matriz completa como a divisão DEV e testa a junção sem permitir aprovação oficial. Fora do fluxo, `npm run qa:release` continua rodando todos os itens localmente.

A preparação do Android espera pela inicialização, pelo gerenciador de pacotes e pela leitura da interface. O cache adicional contém só a distribuição do Gradle e as dependências baixadas. O resumo do GitHub registra tempos da tarefa e dos cenários em paralelo. A soma das durações individuais não equivale ao tempo economizado. Compare o tempo total entre execuções com perfil, fila e cache equivalentes.
