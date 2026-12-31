import { startEntry } from "./world";

/** Vai na frente do app (vite.config.ts): enquanto ele carrega, a tela de entrada já prepara as imagens, a placa de vídeo e os veículos. */
if (document.documentElement.dataset.nvuFechada !== undefined) startEntry();
