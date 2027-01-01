# Asfalto, sombras, entrada e padrão de movimento

Base: `claude/nvu-intelligence-visual` (`f574c4d`).

## Causas e correções

| Sintoma | Causa | Correção |
|---|---|---|
| Rachaduras repetidas na pista | Textura ladrilhada pintada nas 8 fotos da encosta (`v/h-dia, tarde, noite, postes`) | Pista retificada pela câmera e pelo traçado de `places.ts`; rachaduras retiradas, asfalto novo sem repetição. Faixas, mureta, postes e sombras das árvores preservados. 8 `aberta-*` refeitas com a cena real |
| Mancha marrom em volta dos veículos | Sombra por 6 amostras de uma caixa, preta, com contato de 0,8 m em toda a volta | `cars.ts`: silhueta por volumes (carro, cavalo, baú), penumbra que abre com a altura, contato curto e o azul do céu na sombra |
| Tela escura ao voltar para Selecionar perfil | A volta esperava a cena 3D ser remontada, até o limite de 900 ms | `world.ts` (`back`): abre com as imagens já decodificadas; a cena é montada depois da chegada |
| Cena 3D parada depois de usar o app em segundo plano | Cada placa tomada pelo Android gastava uma das 3 tentativas da vida do app | `again`: queda de cena estável não conta; com o app escondido espera a volta |
| Travada na chegada de Selecionar perfil | Os painéis eram interpretados no meio do movimento | `whenEntryRests`: só com a entrada parada; o toque continua pedindo a própria página |
| Script do Google na abertura do Android | `index.html` carregava sempre; o login lá é nativo | Não é pedido quando há `androidBridge` |
| Janelas, folhas e cartões abrindo de uma vez | `animate-in`, `fade-in`… usadas em ~50 lugares sem definição; janelas sem entrada | `styles/Motion.css`, 120 a 220 ms, só opacity/transform |
| `transition-all` (63 usos) | Animava também largura, altura e margem | `transition`, ou `transition-[width]` nas barras |

## Limites

Medido em Chromium com placa por software e CPU 4× mais lenta. Não foi testado em aparelho Android. O fechamento das janelas continua imediato.
Nas páginas da dock, os cartões continuam sem entrada, por decisão anterior (`index.css`).
