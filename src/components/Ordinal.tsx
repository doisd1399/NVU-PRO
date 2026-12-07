import React from "react";

/**
 * Indicador ordinal legível em qualquer fonte: o "º" vira um pequeno sobrescrito sublinhado (2º), nunca um "o"/"0" solto
 * ao lado do número ("2º" lido como "20"). O texto copiado, lido por leitor de tela e usado nos testes continua "2º".
 */
export function Ordinal({ n }: { n: number | string }) {
  return <span className="nvu-ord">{n}<sup>º</sup></span>;
}

/** Troca cada "<número>º" de um texto pronto (ex.: "2º de 3 motoristas") pelo ordinal legível. */
export function withOrdinals(text: string): React.ReactNode {
  if (!text.includes("º")) return text;
  const parts = text.split(/(\d+)º/);
  if (parts.length === 1) return text;
  return parts.map((part, index) => (index % 2 === 1 ? <Ordinal key={index} n={part} /> : part ? <React.Fragment key={index}>{part}</React.Fragment> : null));
}
