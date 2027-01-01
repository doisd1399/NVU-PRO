/**
 * O compasso do ambiente vivo: em quais quadros da tela ele é desenhado. Movimento liso é intervalo igual entre os desenhos, e o
 * tempo de cada um vem do quadro da tela, não da hora em que o código rodou. Conta pura, sem página.
 */
export function createPace() {
  let seen = 0, last = 0, beat = 1000 / 60, gaps: number[] = [], due = 0, late = 0, bad = 0, slow = 1, least = 1, cost = 0;
  /** Quantos quadros da tela entre dois desenhos: 60 por segundo em telas de 60 e 120 Hz; na de 90, 90 se a placa der conta com folga. */
  const step = () => { let n = Math.max(1, Math.floor(1000 / 60 / beat + .25)); if (slow === 1 && cost > n * beat * .65) n++; return n * Math.max(slow, least); };
  return {
    /** `spent`: o que um desenho custa à placa (ms); `every`: 1 todos os quadros do compasso, 2 metade, 3 um terço. */
    set(spent: number, every: number) { cost = spent; slow = every; },
    /** O mais depressa que interessa a esta tela: 1 o compasso inteiro, 2 metade (a paisagem só de fundo). */
    atMost(every: number) { least = every; },
    start(at: number) { seen = last = at; due = late = bad = 0; },
    /** `queue`: desenhos que a placa ainda não terminou. Devolve os segundos a avançar, ou 0: este quadro não é de desenho. */
    tick(at: number, queue: number): number {
      const gap = at - seen; seen = at;
      if (gap > 3 && gap < 40) { gaps.push(gap); if (gaps.length > 31) gaps.shift(); if (gaps.length > 6) beat = [...gaps].sort((a, b) => a - b)[gaps.length >> 1]; }
      if (at - last < (step() - .5) * beat) return 0;
      // Dois desenhos já a caminho: mais um só faria fila.
      if (queue > 1) { late++; return 0; }
      const dt = Math.min((at - last) / 1000, .05); last = at; due++; return dt;
    },
    /** A placa vem falhando o compasso com a tela aberta: passa a um mais lento, sempre regular. `true` quando mudou. */
    eased() {
      if (due < 45) return false;
      bad = late > due * .4 ? bad + 1 : 0; due = late = 0;
      if (bad < 2 || slow > 2) return false;
      bad = 0; slow++; return true;
    },
  };
}
