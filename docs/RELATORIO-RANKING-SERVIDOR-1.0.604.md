# Relatório 1.0.604 — Ranking no assistente sem abrir a tela

## O que mudou
- **Servidor:** nova função `getRankingStanding` (`functions/src/rankingStanding.ts`, política pura em `rankingStandingPolicy.ts`, leitor `readCurrentRankingAggregate` em `rankingAggregates.ts`). Nas duas regiões. **Somente leitura**: 1 documento do agregado do período atual (+ catálogo de simuladores em cache). Não reconstrói nem grava nada.
- **Quem pode pedir o quê:** motorista → só a própria posição; empresa → só quem administra a empresa (`requireCompanyManager`). A resposta traz posição, total, idade do agregado; nunca nomes, valores nem lista.
- **Frescor:** agregado com mais de 6 h, sem carimbo de data, de outra versão, incompleto, de outro período ou ausente → sem posição. O assistente fica em silêncio sobre ranking em vez de afirmar algo antigo.
- **Cliente:** `rankingStandingService` + `VoiceContextBridge` leem **uma vez por abertura do app** (Central do empresário ou área do motorista), com simulador cadastrado e online. O resultado vira observação de ranking com origem própria `srv:global` / `srv:entre`: só se compara com leituras da mesma origem (subiu/caiu entre aberturas, referência até 72 h) e nunca com a tela de Ranking.
- O áudio de ranking continua **qualitativo**. "Situação agora" mostra a posição e marca a origem como "(resumo)".

## Testes
- `ranking-standing-policy` (7) e `ranking-standing-client` (8) no `npm run qa`.
- Emulador: `npm run verify:ranking-standing` — 8 cenários (posição própria, sem posição, empresa só para gestor, entradas inválidas, simulador desconhecido/sem agregado sem criar documento, agregado velho/sem carimbo, outro período/schema/incompleto, ping de aquecimento).

## Limites (sem rodeio)
- **Não validado em aparelho real nem com dados de produção.** Os testes usam dados fictícios e o emulador.
- O agregado só é atualizado quando alguém abre o Ranking (os gatilhos de ranking não estão publicados em produção). Se ninguém abrir por mais de 6 h, o assistente não fala de ranking até o agregado ser atualizado. Isso é proposital (silêncio em vez de dado velho).
- O agregado já vem filtrado por empresa elegível, mas a tela refiltra com vínculos e nomes ao vivo: em empate exato de valor e viagens o desempate por nome pode diferir da tela em uma posição. Por isso o áudio é qualitativo.
- **A função precisa ser publicada** para valer. Sem ela o app mantém o comportamento da 1.0.603.
- Os 66 MP3 do boletim continuam pendentes (reserva/silêncio até a integração).
