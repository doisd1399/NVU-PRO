# NVU — Sistema de Passes Beta da Arena

## Escopo da primeira entrega

- Concessão e revogação pelo Painel Sênior.
- Passe independente por motorista e por empresa.
- Sem vencimento automático.
- Reativação de passe revogado mantendo o mesmo identificador.
- Auditoria imutável de concessões, reativações e revogações.
- Consulta de autorização centralizada em hasArenaBetaAccess.
- Nenhuma alteração nas coleções financeiras, viagens, contratos ou frota.

## Coleções Firestore

### arena_access_passes/{targetType}_{targetId}

Campos: id, targetType, targetId, targetName, targetEmail, environment, status, createdAt, grantedAt, grantedBy, revokedAt, revokedBy, note, updatedAt, version.

targetType aceita driver ou company. environment permanece beta. status aceita active ou revoked.

### arena_access_pass_audits/{eventId}

Registro append-only com passe, destinatário, ação, administrador e data. O cliente pode criar eventos somente com o claim Sênior; não pode editar nem apagar eventos.

## Regras de autorização

- Somente uma sessão com custom claim senior == true pode conceder, reativar ou revogar passes.
- O destinatário pode consultar seu próprio passe individual.
- Usuários vinculados à empresa podem consultar o passe da empresa.
- A listagem e a auditoria ficam restritas ao Painel Sênior.
- As regras de fallback genéricas excluem explicitamente as duas coleções para não sobrescrever as restrições específicas.

## Isolamento

Esta entrega implementa o controle de passes e o contrato de validação para a Arena. A árvore atual do NVU-PRO não contém ainda um módulo de Arena/desafios/eventos para conectar a tela de entrada. A integração do bloqueio deve chamar hasArenaBetaAccess no ponto de entrada da Arena quando esse módulo for adicionado; a liberação nunca deve ser simulada apenas escondendo componentes no cliente.

Nenhuma coleção de viagens, receitas, despesas, contratos ou operações é escrita por este módulo.
