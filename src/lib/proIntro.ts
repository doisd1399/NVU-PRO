import star from "../assets/guide-star.webp";
import "./proIntro.css";

/** Quem tem a cena na tela faz a introdução nela. Devolve `null` quando não pode (sem placa de vídeo, por exemplo). */
type Player = () => Promise<void> | null;
const players = new Set<Player>();
export function registerProIntro(player: Player) { players.add(player); return () => { players.delete(player); }; }

/** A mesma estrela em tela cheia, para as telas que não têm a cena do Trabalho atual. */
const LENGTH = 2700;
function curtain(): Promise<void> {
  return new Promise((resolve) => {
    const node = document.createElement("div");
    node.className = "nvu-pro-intro"; node.setAttribute("role", "status"); node.setAttribute("aria-label", "Abrindo o Modo PRO");
    node.innerHTML = '<i></i><i></i><u></u><img alt="" draggable="false"><b></b>';
    node.querySelector("img")!.src = star;
    document.body.append(node);
    window.setTimeout(() => { resolve(); node.classList.add("is-out"); window.setTimeout(() => node.remove(), 320); }, LENGTH);
  });
}

let running: Promise<void> | null = null;
/**
 * Introdução do Modo PRO: a animação da estrela roda inteira e só então a promessa se cumpre — o jogo abre depois dela.
 * Nunca impede a abertura: com animações desligadas no aparelho, ou com o app fora da frente, segue direto.
 */
export function playProIntro(): Promise<void> {
  if (running) return running;
  if (typeof document === "undefined" || document.hidden || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  let task: Promise<void> | null = null;
  for (const player of players) { task = player(); if (task) break; }
  running = (task || curtain()).catch(() => undefined).finally(() => { running = null; });
  return running;
}
