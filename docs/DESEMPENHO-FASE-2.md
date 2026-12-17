# Desempenho — Fase 2: voltar ao app sem "recarregar"

Branch: `claude/nvu-perf-fase2` (a partir de `claude/nvu-perf-fase1`, commit `fbf5820`).

## O problema relatado

> "ao sair do app e voltar depois de um tempo a página demora ser exibida, às vezes recarrega"

## O que acontece de verdade

1. **Com o app ainda vivo** (voltou rápido): a tela volta como estava. O `nvu-session-refresh`
   só reconstrói as escutas quando elas caíram (`needsSessionReconnect`); não há recarga visível.
2. **Com o app encerrado pelo Android em segundo plano** (falta de memória, economia de bateria):
   ao tocar no ícone, o Android cria um processo novo e a WebView abre na raiz (`/`). O app então
   fazia o caminho de uma abertura do zero: Portal → perfil único (Painel) **ou a tela "Escolher
   perfil"** para quem tem mais de um perfil. É isto que aparece como "demorou e recarregou":
   a pessoa estava em NVU News ou em Resultados e volta para outra tela.

A Fase 0 já registra no aparelho quantas aberturas são desse tipo
(`launchKind: "restored-after-background"` em Painel Sênior › Ajustes › Copiar medições).

## O que foi feito

### Voltar para a última tela após o Android encerrar o app

- `src/lib/sessionResumeRoute.ts`
  - A rota gravada (por conta/UID, já existente) passa a guardar também a **aba do painel do
    motorista** (Atividade, Resultados, Perfil…), que fica no estado da navegação e não no endereço.
  - `markSessionResumeHidden(uid)`: marca a hora em que o app saiu para segundo plano nesta tela.
  - `resolveBackgroundResumeTarget(...)`: decide se a reabertura volta para a última tela.
- `src/App.tsx`
  - `SessionRouteMemory` marca a saída (`visibilitychange`, `pagehide` e `appStateChange` do
    Capacitor) e desfaz a marca ao voltar com o app vivo.
  - O redirecionamento de entrada (só quando o app abre em `/`, no app nativo) usa a última tela
    quando **todas** as condições valem:
    - mesma conta (registro por UID) e saída para segundo plano há **até 30 min**;
    - existe um perfil em uso: o único perfil da conta, ou o perfil ativo gravado desta conta
      (papel + empresa) que continua válido no índice de perfis;
    - a tela é do mesmo espaço desse perfil (motorista ↔ motorista, gestão ↔ gestão);
    - nunca o Painel Sênior (exige o próprio desbloqueio).
  - Fora disso, nada muda: o app abre como antes (perfil único → Painel; vários perfis → seletor).
    `/login` e `/select-profile` abertos de forma explícita nunca são desviados.
  - A autorização continua no `ProtectedRoute`: voltar para a tela equivale a recarregá-la, um
    caminho que o app já suporta ("A direct refresh of a workspace URL is never normalized").
- `src/lib/perfTelemetry.ts`: a sessão registra `restoredRoute: true` quando a volta acontece,
  para conferir no aparelho.

**Mudança de regra, declarada:** os testes de contrato diziam que a memória de rota "nunca força um
redirecionamento na abertura". Esta é uma exceção estreita (só a volta depois de o Android encerrar o
app, só para o perfil em uso, até 30 min). O teste `test-startup-profile-selection.mjs` ganhou o item
10b descrevendo a exceção; as demais garantias (vários perfis exigem escolha numa abertura nova,
rota explícita preservada, sem `readSessionResumeRoute` na abertura) seguem verificadas.

### Prioridade da WebView no Android — sem mudança, por quê

A documentação do Android (`WebView.setRendererPriorityPolicy`) diz que a política padrão já é
`RENDERER_PRIORITY_IMPORTANT` "regardless of visibility" e que qualquer outra configuração faz o
renderizador ser encerrado "more aggressively than the application". Ou seja, o renderizador já
tem a mesma prioridade do app; mudar isso não reduziria as recargas. O caminho existente
`onRenderProcessGone` → `recreate()` (com aviso se repetir em 30 s) foi mantido e agora também se
beneficia da volta para a última tela.

### Cache persistente do Firestore — adiado

`src/lib/firebase.ts` usa `memoryLocalCache` porque o cache em IndexedDB já causou um
`QuotaExceededError` não tratado que derrubava a sessão. Reativá-lo:

- mudaria a camada de dados de todas as consultas (escritas pendentes, várias abas, limpeza);
- não removeria o custo medido na Fase 1 (o SDK continua aplicando os eventos remotos ao abrir);
- só pode ser validado com segurança em aparelhos reais com pouco espaço.

O app já tem caches próprios e limitados para a primeira tela (viagens, perfil, imagens). A
recomendação é decidir com os números do aparelho (Fase 0) antes de mexer nisso.

## Verificação

Emulação (Chromium sem interface, CPU 4×, 412×915, emuladores do Firebase; o "app nativo" é
simulado para o Capacitor se identificar como Android). Usuário de teste com **mais de um perfil**.

**Decisão de rota na reabertura** (página nova na raiz, como a WebView recriada):

| Tela antes de sair | Saiu há | Antes desta fase | Agora |
|---|---|---|---|
| NVU News | 1 s | Escolher perfil | **NVU News** (162–248 ms até a rota) |
| Painel › Resultados | 1 s | Escolher perfil | **Painel, aba Resultados** |
| Painel › Atividade | 1 s | Escolher perfil | **Painel, aba Atividade** |
| qualquer uma | 31 min (controle) | Escolher perfil | Escolher perfil (igual a antes) |

Em todas as voltas a medição local registrou `restoredRoute: true`; nos controles, `false`.

**Aba do painel aberta a partir do estado da navegação** (inicialização nova com o mesmo estado
que a volta usa): Resultados, Atividade, Perfil e Trabalho abriram na aba pedida em 0,6–0,8 s,
sem erros.

Observação: na simulação do "app nativo" o navegador não tem os plugins do Capacitor, e a tela
desenhada fica presa no Portal **também no caso de controle, sem esta mudança**. Por isso a rota foi
conferida pelo endereço e pela medição local, e a aba numa inicialização web com o mesmo estado.

Testes:

- `npm run test:background-route-resume` (novo): 10 cenários — sem saída registrada, volta com
  busca, janela de 30 min, outra conta, espaço diferente, Painel Sênior, volta com o app vivo,
  sem rota gravada, aba do painel (inclusive aba inicial e valor inválido), registro adulterado —
  e o contrato no `App.tsx`.
- Contratos de sessão e rota: `test-startup-profile-selection`, `test-session-boot-foundation`,
  `test-auth-architecture-decoupling`, `test-session-resume-route`, `test-active-profile-resume`.
- `test:boot-scheduler`, `npx tsc --noEmit -p .`.

## Limites honestos

- A emulação não reproduz o Android encerrando o processo; o roteiro abre uma página nova na raiz,
  que é o que a WebView faz. A confirmação final é no aparelho: depois de usar o app, o registro do
  Painel Sênior mostra `launchKind: "restored-after-background"` com `restoredRoute: true`.
- A volta restaura a tela e a aba, não a posição exata de formulários abertos ou janelas por cima.
  A rolagem já é restaurada pela memória de rolagem existente.
