import React from "react";
import "../admin/DriverProfileReference.css";

/** Estados antes do perfil (carregando, não encontrado, sem conexão) na mesma moldura do perfil, sempre com saída. */
export function ProfileStatus({ kind, status, onBack, onRetry }: { kind: "company" | "driver"; status: "loading" | "missing" | "error"; onBack: () => void; onRetry?: () => void }) {
  const subject = kind === "company" ? "empresa" : "motorista";
  const text = status === "loading" ? `Carregando ${subject}…` : status === "missing" ? `${kind === "company" ? "Empresa" : "Motorista"} não encontrado${kind === "company" ? "a" : ""}.` : `Não foi possível carregar ${kind === "company" ? "a" : "o"} ${subject} agora.`;
  return <div className="nvu-driver-reference-empty" role={status === "loading" ? "status" : "alert"} data-testid="profile-status" data-status={status}>
    <p>{text}</p>
    {status === "error" && onRetry && <button type="button" onClick={onRetry}>Tentar de novo</button>}
    {status !== "loading" && <button type="button" onClick={onBack}>Voltar</button>}
  </div>;
}
