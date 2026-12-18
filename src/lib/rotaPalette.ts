/**
 * Compatibilidade com useArenaTheme e as telas Rota. A paleta agora é global
 * em index.css e acompanha :root.dark sem observar ou alterar o documento.
 * Uma tela retida em segundo plano não deve substituir as cores da tela ativa.
 */
export function useRotaPalette(): void {
  // A troca de tema é feita exclusivamente pelo CSS compartilhado.
}
