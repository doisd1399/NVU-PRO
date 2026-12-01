/**
 * Catálogo local das cenas da Arena NVU (fotografias da identidade do projeto, em WebP, empacotadas com o app: funcionam offline).
 * Cada cena define o enquadramento (posição focal) para telas em pé e largas e o tipo de movimento da câmera.
 * Para acrescentar uma foto: coloque o arquivo em src/assets/arena/cinematic/ e inclua uma linha aqui. Nada é baixado da internet.
 */
import equipeVolvoFh from "../../assets/arena/cinematic/equipe-volvo-fh.webp";
import motoristaBracosCruzados from "../../assets/arena/cinematic/motorista-bracos-cruzados.webp";
import interiorScania from "../../assets/arena/cinematic/interior-scania.webp";
import duplaGalpaoVolvo from "../../assets/arena/cinematic/dupla-galpao-volvo.webp";
import motoristaScaniaS450 from "../../assets/arena/cinematic/motorista-scania-s450.webp";
import motoristaCabineRetrato from "../../assets/arena/cinematic/motorista-cabine-retrato.webp";
import duplaNaCabine from "../../assets/arena/cinematic/dupla-na-cabine.webp";
import duplaPorDoSol from "../../assets/arena/cinematic/dupla-por-do-sol.webp";
import motoristaVolante from "../../assets/arena/cinematic/motorista-volante.webp";

/** Movimento da câmera: aproximação central, para a esquerda, para a direita, deslocamento horizontal sutil ou leve subida. */
export type CinematicMotion = "center" | "left" | "right" | "pan" | "rise";
export type CinematicScene = {
  id: string; src: string;
  /** posição focal (object-position) em telas em pé (celular) */ focus: string;
  /** posição focal em áreas largas (tablet/computador); sem ela vale `focus` */ focusWide?: string;
  motion: CinematicMotion;
  /**
   * Em que formato a cena aparece: "tall" (área em pé, celular) e/ou "wide" (área larga, tablet/computador). Sem isso, nos dois.
   * Fotos panorâmicas com rosto em primeiro plano ficam só no largo: cortadas em pé elas viram um close desproporcional.
   */
  formats?: readonly ("tall" | "wide")[];
};

/** Ordem pensada para alternar pessoas, veículos e ambientes (e os tipos de movimento). */
export const ARENA_CINEMATIC_SCENES: readonly CinematicScene[] = [
  { id: "equipe-volvo-fh", src: equipeVolvoFh, focus: "24% 40%", focusWide: "50% 42%", motion: "left", formats: ["wide"] },
  { id: "motorista-bracos-cruzados", src: motoristaBracosCruzados, focus: "54% 26%", focusWide: "56% 30%", motion: "rise" },
  { id: "interior-scania", src: interiorScania, focus: "34% 50%", focusWide: "46% 50%", motion: "pan" },
  { id: "dupla-galpao-volvo", src: duplaGalpaoVolvo, focus: "46% 24%", focusWide: "50% 20%", motion: "center" },
  { id: "motorista-scania-s450", src: motoristaScaniaS450, focus: "24% 36%", focusWide: "50% 44%", motion: "right", formats: ["wide"] },
  { id: "motorista-cabine-retrato", src: motoristaCabineRetrato, focus: "42% 26%", focusWide: "46% 24%", motion: "rise" },
  { id: "dupla-na-cabine", src: duplaNaCabine, focus: "40% 30%", focusWide: "50% 34%", motion: "right" },
  { id: "dupla-por-do-sol", src: duplaPorDoSol, focus: "48% 30%", focusWide: "50% 28%", motion: "center" },
  { id: "motorista-volante", src: motoristaVolante, focus: "44% 30%", focusWide: "50% 34%", motion: "left" },
];
