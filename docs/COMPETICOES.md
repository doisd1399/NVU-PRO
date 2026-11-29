# Arena NVU — competições (Android 1.0.636 · Web 2.3.293)

Módulo de desafios e eventos oficiais. Segue a arquitetura existente: **toda escrita passa por callables** (como Parcerias e Recompensas), o app só lê o Firestore (regras só de leitura), avisos usam `notifications`, o dinheiro usa a carteira/Pix já existentes (`rewardPayees`).

## Visual "Linha de largada" (Arena NVU)
A área passou a se chamar **Arena NVU** (a rota continua `/competicoes`; links e avisos antigos seguem valendo). O visual segue a apresentação "Arena NVU — Linha de largada": branco quente e grafite, ação em preto (claro) ou branco (escuro), **fotografia como contexto** e tipografia Urbanist (arquivo local em `src/assets/fonts`, licença OFL). Acompanha o tema claro/escuro do app; enquanto a Arena está aberta, o fundo e o texto da página usam a paleta dela (`useArenaTheme`, restaurada ao sair).
- **Navegação**: Início · Calendário · Desafios · Perfil. O histórico abre pelo Perfil ("Abrir histórico").
- **Início ("Sua Arena")**: próxima largada (ao vivo primeiro, depois a mais próxima; sem nada marcado, a próxima prova aberta), números (em andamento / concluídas homologadas), convites esperando resposta e passes.
- **Calendário**: eventos oficiais por mês (Próximas · Em andamento · Concluídas), com a capa da prova. **Desafios**: Convites · Ativos · Agendados, "Criar desafio" e busca de adversário. **Perfil**: foto, números homologados, garagem (galeria, lista e ficha do veículo).
- **Novo desafio**: "Escolha o adversário" + "Sua proposta" (meta, início e duração em atalhos, regulamento) e, depois, "Confirme o convite" (revisão, passe reservado, leitura das condições).
- **Sala da competição**: capa, situação, percurso (viagens válidas até a meta), participantes, classificação, contestação e ações. Evento: "Inscrever-se" abre "Confirme sua vaga".
- **Fotos**: capas de prova (`src/assets/arena/*.jpg`) vêm da apresentação; cada prova usa sempre a mesma (`sceneFor`, escolhida pelo identificador). A tela já lê `event.cover` (`serra`, `patio`, `terminal`, `hero`) se o servidor passar a gravar esse campo; o editor de evento ainda não oferece essa escolha. Retratos de pessoas e veículos reais vêm do perfil/garagem de cada um.
- Nada do que a apresentação traz como regra nova (checkpoints, tempo, pontos, posição) foi inventado: a Arena continua contando **viagens válidas** e só mostra números homologados.

## Pagamento do passe (ambiente de testes)
- Sem preço definido pela organização, o **ambiente de testes** usa um preço simulado (R$ 10,00, `SANDBOX_PASS_PRICE_CENTS`); pagamento real nunca assume valor.
- Em testes, **quem fez o pedido conclui a compra simulada** em um toque (a organização também pode); pedido de pagamento real só o provedor confirma.
- A organização é reconhecida pela marca `senior` do login (a mesma do servidor e das regras), não só pelo perfil: o botão **Configurar** (preço do passe, contato de patrocínio, modo financeiro) aparece para ela no Início.

## Escopo (e o que ficou de fora)
Desafios: motorista × motorista (2), dupla × dupla (4), 2 a 4 empresas (um motorista representante por empresa). Eventos oficiais de 5 ou 10 participantes, com taxa pelo serviço de organização **ou** gratuitos patrocinados. Critério: maior número de viagens válidas no período; empate fica como empate. **Sem** XP, moedas, medalhas, temporadas, outras modalidades, apostas, depósitos entre adversários ou prêmio formado por perdas.

## Dados (coleções novas; só o servidor escreve)
| Coleção | Conteúdo | Quem lê |
|---|---|---|
| `competitions/{id}` | versão vigente, condições, participantes (identidade pública), aceites, presença/veículo, passes, proposta, resultado | participantes, convidados por proposta, qualquer autenticado se evento publicado, organização |
| `competition_progress/{id}` | viagens válidas por participante, em conferência, atualização (fonte ÚNICA de progresso/classificação/resultado) | participantes, organização |
| `competition_trip_ledger/{id}__{viagem}` | uma viagem por competição (evita contar duas vezes) | ninguém no app |
| `competition_passes`, `competition_pass_orders`, `competition_refund_requests` | passe: `available` → `reserved` → `used`; pedidos e reembolsos | dono, organização |
| `competition_wallet_entries`, `competition_payouts` | prêmios: `pending` → `available` → `in_payment` → `paid`; solicitação semanal | dono, organização |
| `competition_profiles/{driver\|company}_{id}` | favoritos (**só referências** a `veiculos`) e estatísticas homologadas | autenticados (um documento por vez) |
| `competition_settings/global` | preço do passe, contato oficial de patrocínio, modo financeiro | autenticados (leitura) |

## Regras de negócio (todas no servidor, `functions/src/competition*.ts`)
- **Passe**: reservado ao enviar os convites (mesma transação que cria o desafio), consumido só quando começa, liberado em recusa/expiração/cancelamento; remarcação mantém o vínculo. Reservar/consumir repetido não muda nada (`reservePass`/`consumePass`/`releasePass` e id do desafio fixo por `requestId`). Evento com taxa: um passe por participante, reservado na inscrição; evento patrocinado: sem passe.
- **Versões**: alteração de horário/condições/participante vira *proposta*; nada muda até **todos** aceitarem; `acceptedVersions` registra cada versão aceita e quem aceitou.
- **Empresas**: o gestor autoriza (`authorizeCompetitionRepresentation`) e o motorista aceita pessoalmente.
- **Presença**: o veículo da frota da empresa fica registrado e é conferido contra o regulamento (qualquer veículo ou só modelos listados, comparados pelo nome). Só viagens com o veículo registrado contam; viagem sem veículo gravado não dá para conferir e conta.
- **Viagem que conta**: a regra do ranking (`isValidCompletedTrip`: confirmada pelo servidor, concluída, não cancelada) + do participante + dentro do período + simulador + reboque + veículo registrado + não contada antes. O horário é o do **evento** (`completedAt`, `dataFechamento`, `date`, `dataLancamento`); sem ele, a viagem não conta (o horário de envio não é o do percurso). Registros recebidos e ainda não validados aparecem como “aguardando conferência”; o resultado espera até 6 h por eles.
- **Resultado**: preliminar com 24 h para contestação → homologação por quem tem a marca de Sênior e **não** é participante, ligado a empresa participante (nem criador do desafio). Só resultados homologados entram nas estatísticas do perfil.
- **Eventos**: só a organização global (marca de Sênior no token) cria/edita/publica; administrar empresa não basta. Patrocinado só publica com prêmio **já financiado** e referência. Preço do passe e contato de patrocínio vêm de `competition_settings` (nada inventado: sem contato, o botão “Quero patrocinar” fica desabilitado).
- **Carteira**: prêmio em dinheiro existe só em evento patrocinado. Solicitação de pagamento: uma por beneficiário por semana (segunda a domingo, Brasília), saldo disponível ≥ R$ 20,01, chave Pix já cadastrada (`rewardPayees`).
- **Dinheiro real**: depende de provedor aprovado/configurado. Sem isso **tudo é ambiente de testes**, gravado em cada documento (`environment: "test"`) e mostrado na tela. Crédito de passes só após confirmação (`creditPassOrder` confere o valor); a confirmação simulada é só da organização. O pagamento atual da NVU (Pix entre empresas com comprovante) não confirma pagamento de forma automática, por isso não foi reutilizado para vender passes.

## Operação
- `competitionOnTripWrite` (gatilho em `historico_viagens`, `us-central1`): uma consulta por viagem gravada às competições ao vivo do motorista; só escreve quando há competição ao vivo. **Custo**: +1 leitura de índice por escrita de viagem.
- `competitionTick` (a cada 5 min): expira convites, cancela por falta de presença, começa, encerra, passa à homologação.
- Índices novos em `firestore.indexes.json`; regras novas em `firestore.rules`.

## Limites conhecidos
- Nada foi publicado em produção nem enviou aviso real. Regras de segurança e índices só foram revisados por leitura: o emulador do Firestore não roda neste ambiente (`npm run verify:competitions-rules` precisa dele).
- Os testes de lógica usam banco simulado em memória (`scripts/lib/fakeFirestore.mts`).
- Descrição do motorista: o app não tem esse campo; o perfil mostra “Não informado”. A da empresa vem de `profileDescription`.
- Resultado filtrado por vitória/derrota/empate é aplicado na tela sobre a página carregada; modalidade, simulador e período filtram no servidor.
- Eventos exigem a mesma empresa/simulador do participante; evento com taxa não tem prêmio.
