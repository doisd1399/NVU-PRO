import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Voltar da Arena NVU: volta para a tela de onde a pessoa veio (histórico do navegador, o mesmo que o botão Voltar do Android).
 * Só quando a tela foi aberta direto (link, aviso, sem histórico) usa o destino de reserva.
 */
export function useArenaBack(): (fallback: () => void) => void {
  const navigate = useNavigate(), location = useLocation();
  return useCallback((fallback: () => void) => { if (location.key !== "default") navigate(-1); else fallback(); }, [navigate, location.key]);
}
