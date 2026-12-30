import React from "react";
import "./NvuStar.css";

/** A estrela de cristal do NVU em tamanho pequeno, com o giro, o brilho e as órbitas dela. Só transformações e opacidade: não pesa na tela. */
export const NvuStar = ({ tone }: { tone?: "warn" }) => <span className="nvu-star" data-tone={tone} aria-hidden="true"><i /><u /><u /><s><b /></s></span>;
