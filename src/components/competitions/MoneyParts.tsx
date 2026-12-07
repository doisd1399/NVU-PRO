import React from "react";
import { Ticket } from "lucide-react";
import { PASS_TIERS, type PassTierId } from "../../lib/competitions";
import { durationText, eventPot, eventTable, nextBracket, percentText, prizeTable, reais, tierPreview, type MoneyBracket, type MoneyInfo, type MoneyProjection, type MoneyTier } from "../../lib/competitionMoney";
import "./PotForecast.css";
import { Ordinal } from "../Ordinal";

/**
 * Níveis do desafio com valor: o que cada lado coloca, quanto recebe se vencer, perde ou empata e o ponto de equilíbrio. Tudo calculado com as
 * mesmas contas do servidor (um teste compara); o valor oficial é o gravado no desafio quando ele é criado.
 */
export function TierPicker({ tiers, feeBps, participants, winners, value, onChange }: { tiers: MoneyTier[]; feeBps: number; participants: number; winners: number; value: string; onChange: (id: string) => void }) {
  return <div className="arena-tiers" role="radiogroup" aria-label="Nível do desafio" data-testid="tier-picker">
    {tiers.map(tier => {
      const p = tierPreview(tier.stakeCents, feeBps, participants, winners);
      return <button type="button" key={tier.id} role="radio" aria-checked={value === tier.id} className="arena-tier" data-on={value === tier.id ? "1" : "0"} data-tier={tier.id} onClick={() => onChange(tier.id)}>
        <span className="arena-tier-head"><b>{tier.label}</b><strong>{reais(tier.stakeCents)}</strong></span>
        <span className="arena-tier-lines">
          <span data-k="win">Se vencer<b>+ {reais(p.profitCents)}</b></span>
          <span data-k="draw">Se empatar<b>devolve</b></span>
          <span data-k="loss">Se perder<b>− {reais(tier.stakeCents)}</b></span>
        </span>
        <span className="arena-tier-foot">Vencedor recebe {reais(p.winCents)}: taxa NVU de {percentText(feeBps)} sobre o total ({reais(p.feeCents)}), descontada do prêmio. Empate e cancelamento não têm taxa. Para sair no zero, vença {p.breakEvenPct}% das disputas.</span>
      </button>;
    })}
  </div>;
}

/**
 * Passe do desafio: as três faixas (Econômico, Mediano e Lucrativo) no MESMO visual dos níveis com valor em dinheiro. Cada faixa mostra o bilhete e
 * quantos passes DISPONÍVEIS a pessoa tem nela (também quando é zero, para ela saber que precisa obter um). Escolher a faixa escolhe o passe que
 * fica reservado ao enviar o desafio.
 */
export function PassTierPicker({ counts, value, onChange }: { counts: Record<PassTierId, number>; value: PassTierId; onChange: (id: PassTierId) => void }) {
  return <div className="arena-tiers" role="radiogroup" aria-label="Passe do desafio" data-testid="pass-tier-picker">
    {PASS_TIERS.map(tier => {
      const n = counts[tier.id] || 0;
      return <button type="button" key={tier.id} role="radio" aria-checked={value === tier.id} aria-label={`${tier.name}, ${reais(tier.cents)}, ${n} ${n === 1 ? "passe" : "passes"}`} className="arena-tier" data-on={value === tier.id ? "1" : "0"} data-tier={tier.id} data-have={n > 0 ? "1" : "0"} onClick={() => onChange(tier.id)}>
        <span className="arena-tier-head"><b>{tier.name}</b><strong>{reais(tier.cents)}</strong></span>
        <span className="arena-tier-pass" data-testid="pass-count"><Ticket size={20} strokeWidth={1.8} aria-hidden="true" /><b>{n}</b><span>{n === 1 ? "passe" : "passes"}</span><em>{n > 0 ? "disponível" : "você não tem"}</em></span>
      </button>;
    })}
  </div>;
}

/** Resumo do dinheiro de um desafio já criado (quanto cada um coloca, o que o vencedor leva, o que acontece em empate ou cancelamento). */
export function ChallengeMoneySummary({ money, participants }: { money: MoneyInfo; participants: number }) {
  const p = tierPreview(money.stakeCents, money.feeBps, participants, Math.max(1, participants / 2));
  return <div className="arena-money" data-testid="challenge-money">
    <b>Desafio com valor{money.environment === "test" ? " (ambiente de testes)" : ""}</b>
    <div className="arena-money-big"><strong>{reais(money.stakeCents)}</strong><span>cada participante</span></div>
    <span className="arena-note">Vencedor recebe {reais(p.winCents)}: taxa NVU de {percentText(money.feeBps)} sobre o total ({reais(p.feeCents)}), descontada do prêmio. Empate, cancelamento ou desafio que não acontece: o valor volta inteiro para a carteira. Nenhum passe é usado.{money.minDurationMs ? ` Duração mínima: ${durationText(Math.round(money.minDurationMs / 60_000))}.` : ""}</span>
  </div>;
}

/**
 * Previsão da premiação por número de inscritos: uma linha por faixa (5, 10, 15…), já com a taxa da NVU descontada. Serve antes de o evento
 * ter o mínimo de inscritos (quanto cada colocação leva se chegar a 5) e para quem cria o evento ver o que vai oferecer. `count` marca a faixa atual.
 */
export function PotForecast({ entryCents, feeBps, brackets, count }: { entryCents: number; feeBps: number; brackets: MoneyBracket[]; count?: number }) {
  return <div className="pot-forecast" data-testid="pot-forecast">{brackets.map(b => {
    const pot = eventPot(entryCents, b.from, feeBps), prizes = prizeTable(pot.potCents, b.shares), now = count !== undefined && count >= b.from && count <= b.to;
    return <div key={b.from} data-now={now ? "1" : "0"} data-from={b.from}>
      <header><b>Com {b.from} inscritos</b><span>pote {reais(pot.potCents)}</span></header>
      <p>{prizes.map((cents, index) => <span key={index}><Ordinal n={index + 1} /> <b>{reais(cents)}</b></span>)}</p>
    </div>;
  })}</div>;
}

/** Pote do evento: cresce a cada inscrição confirmada; mostra a faixa atual, a tabela de prêmios e quantas inscrições faltam. */
export function PotPanel({ money, count, me }: { money: MoneyInfo; count: number; me?: number }) {
  const table = eventTable(money, count), next = nextBracket(money.brackets, count);
  return <div className="arena-sec" style={{ gap: 12 }} data-testid="event-pot">
    <div className="arena-pot"><small>Premiação acumulada</small><strong data-testid="pot-value">{reais(table.potCents)}</strong>
      <span>{count} de {money.capacity} inscritos · inscrição {reais(money.entryCents)}</span>
      <div className="arena-pot-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.round(count / Math.max(1, money.capacity) * 100))}%` }} /></div></div>
    {table.missing > 0 ? <p className="arena-note" data-tone="warn" data-testid="pot-missing">Faltam {table.missing} {table.missing === 1 ? "inscrição" : "inscrições"} para o evento acontecer (mínimo {money.minParticipants}). Se não chegar ao mínimo até o início, todas as inscrições são devolvidas.</p>
      : <p className="arena-note">O evento está confirmado com {count} {count === 1 ? "inscrito" : "inscritos"}.{next ? ` Com ${next.from} inscritos a premiação sobe para ${next.shares.length} ${next.shares.length === 1 ? "colocação" : "colocações"}.` : ""}</p>}
    <h3 className="arena-h3">Previsão da premiação</h3>
    <PotForecast entryCents={money.entryCents} feeBps={money.feeBps} brackets={money.brackets} count={count} />
    {table.bracket ? <><h3 className="arena-h3">Premiação com {count} inscritos</h3>
      <div className="arena-prizes" data-testid="pot-prizes">{table.prizes.map((cents, index) => <div key={index} data-now={me === index + 1 ? "1" : "0"}><span>{index + 1}º lugar · {table.bracket!.shares[index]}%</span><b>{reais(cents)}</b></div>)}</div></>
      : null}
    <p className="arena-note">Taxa de organização NVU: {percentText(money.feeBps)} do total das inscrições ({reais(table.feeCents)} agora). Quem fica na premiação recebe mais do que pagou. Sem pontuação não há prêmio: sem nenhuma viagem válida, todas as inscrições são devolvidas.</p>
  </div>;
}

/** O dinheiro da pessoa nesta disputa: retido (antes do resultado), prévia (resultado preliminar) ou liquidado (homologado). */
export function MoneyResult({ money, projection, uid, result }: { money: MoneyInfo; projection: MoneyProjection | null; uid: string; result: "none" | "preliminary" | "final" }) {
  const hold = money.holds[uid];
  if (!hold) return null;
  const line = projection?.entries[uid];
  let title = "Valor retido", text = `${reais(hold.amountCents)} ficam retidos até o resultado ser homologado.`, tone: "good" | undefined;
  if (hold.state === "refunded") { title = "Valor devolvido"; text = `${reais(hold.amountCents)} voltaram para a sua carteira da Arena (sem taxa).`; }
  else if (result === "final" || hold.state === "settled") {
    if (line?.kind === "prize") { title = "Você recebeu"; text = `${reais(line.amountCents)} entraram na sua carteira da Arena.`; tone = "good"; }
    else if (line?.kind === "refund") { title = "Valor devolvido"; text = `${reais(line.amountCents)} voltaram para a sua carteira da Arena (sem taxa).`; }
    else { title = "Sem prêmio desta vez"; text = `Você colocou ${reais(hold.amountCents)} nesta disputa. Na próxima, a revanche está a um toque.`; }
  } else if (result === "preliminary") {
    if (line?.kind === "prize") { title = "A receber (prévia)"; text = `${reais(line.amountCents)} entram na carteira quando o resultado for homologado.`; tone = "good"; }
    else if (line?.kind === "refund") { title = "Devolução (prévia)"; text = `${reais(line.amountCents)} voltam para a carteira, sem taxa, quando o resultado for homologado.`; }
    else { title = "Sem prêmio (prévia)"; text = "Com o resultado atual não há prêmio para você. A contestação pode mudar a classificação."; }
  }
  return <div className="arena-money" data-tone={tone} data-testid="money-result"><b>{title}</b><span className="arena-note">{text}</span></div>;
}
