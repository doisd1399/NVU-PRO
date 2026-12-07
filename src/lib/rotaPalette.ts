import { useEffect } from "react";

/* Paleta do tema Rota (Arena NVU desde a 1.0.671 e Painel Sênior desde a 1.0.672): claro neutro e escuro grafite, sem o tom azulado.
   Vale para a página, o cabeçalho e as folhas do app enquanto a tela está aberta. */
const THEME_KEYS = ["--nvu-page", "--nvu-surface", "--nvu-strip", "--nvu-line", "--nvu-text", "--nvu-muted"] as const;
const LIGHT = ["#f4f4f4", "#ffffff", "#eaeaea", "rgba(23,23,23,.12)", "#171717", "rgba(23,23,23,.62)"] as const;
const DARK = ["#111213", "#191b1d", "#232528", "#2c2f32", "#eef0f1", "#a3a8ac"] as const;

/** Enquanto a tela está montada, o fundo, o cabeçalho e o texto do app usam a paleta Rota (claro ou escuro, seguindo o app) e voltam ao normal ao sair. */
export function useRotaPalette(): void {
  useEffect(() => {
    const root = document.documentElement, before = THEME_KEYS.map(key => root.style.getPropertyValue(key));
    const apply = () => { const palette = root.classList.contains("dark") ? DARK : LIGHT; THEME_KEYS.forEach((key, index) => root.style.setProperty(key, palette[index])); };
    apply();
    const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(apply);
    observer?.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => { observer?.disconnect(); THEME_KEYS.forEach((key, index) => before[index] ? root.style.setProperty(key, before[index]) : root.style.removeProperty(key)); };
  }, []);
}
