import React from "react";
import { Building2 } from "lucide-react";
import { StableImage } from "../common/StableImage";
import { initialOf } from "../../lib/chat";

/**
 * Foto (ou logo) com reserva: sem imagem ou com erro, a inicial (motorista) ou o ícone da empresa. Com `viewerId` + `assetId`
 * a imagem fica salva no aparelho (abre na hora nas próximas vezes, mesmo sem conexão).
 */
export function ChatAvatar({ name, photoURL, kind, size = 42, viewerId, assetId }: { name: string; photoURL?: string; kind: "driver" | "company"; size?: number; viewerId?: string; assetId?: string }) {
  const fallback = kind === "company" ? <Building2 size={Math.round(size * 0.45)} /> : <b>{initialOf(name)}</b>;
  return <span className={`nvu-chat-avatar${kind === "company" ? " is-company" : ""}`} style={{ width: size, height: size }} aria-hidden="true">
    {photoURL ? <StableImage src={photoURL} alt="" loading="eager" decoding="async" referrerPolicy="no-referrer" persistentViewerId={viewerId} persistentAssetId={assetId ? `chat:${assetId}` : undefined}
      wrapperClassName="nvu-chat-avatar-img" className="object-cover" fallback={fallback} /> : fallback}
  </span>;
}
