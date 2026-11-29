import React from "react";
import { useParams } from "react-router-dom";
import { ProfileScreen } from "../../components/competitions/ProfileScreen";

/** Perfil competitivo de qualquer motorista ou empresa (consulte antes de convidar). */
export default function CompetitiveProfilePage() {
  const { kind: rawKind = "driver", id = "" } = useParams();
  return <ProfileScreen kind={rawKind === "company" ? "company" : "driver"} id={id} />;
}
