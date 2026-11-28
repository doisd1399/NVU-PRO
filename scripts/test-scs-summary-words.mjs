// ETS2/ATS modo print: leitura por palavras do resumo "Trabalho concluído" (ônibus e demais telas coloridas).
// Palavras reais do OCR no print do ônibus (Porto -> Gijón, 618 km, Total € 10.595).
import assert from "node:assert/strict";
import fs from "node:fs";
import { __scsOcrTestUtils as u } from "../src/services/scsTripOcrService.ts";

const fixture = JSON.parse(fs.readFileSync(new URL("./fixtures/scs-bus-summary-words.json", import.meta.url), "utf8"));
const toWords = (rows) => rows.map(([text, conf, x, y]) => ({ text, conf, x, y }));
const [good, bad] = fixture.passes.map(toWords);
let checks = 0;
const ok = (fn, label) => { fn(); checks += 1; console.log("PASS", label); };

ok(() => {
  const r = u.parseScsSummaryWords(good, fixture.frameWidth);
  assert.equal(r.origin, "Porto");
  assert.equal(r.destination, "Gijon");
  assert.equal(r.value, "10.595,00", "Total € 10.595 (a coluna de XP 1.026 não entra)");
}, "rota e valor lidos; XP nunca vira ganho");

ok(() => {
  const r = u.parseScsSummaryWords(good, fixture.frameWidth);
  assert.equal(r.distanceKm, null, "topo lê 618 e a tabela lê 616: não escolhe sozinho");
  assert.deepEqual(r.kmReads.map((k) => `${k.location}:${k.km}`), ["header:618", "reward:616"]);
}, "km divergente (618 x 616) não é aceito sem votação");

ok(() => {
  const r = u.parseScsSummaryWords(bad, fixture.frameWidth);
  assert.equal(r.value, null, "Total mal lido (40595) não bate com a soma 9.855 + 740 + 0 e é recusado");
}, "valor só entra se a soma das linhas bater com o Total");

ok(() => {
  const read = (location, km, unit = "km") => ({ location, km, unit, conf: 95, box: null });
  assert.deepEqual(u.resolveKmVotes([read("header", 618), read("reward", 616), read("header", 618), read("header", 618), read("reward", 618)]), { km: 618, unit: "km" });
  assert.equal(u.resolveKmVotes([read("header", 618), read("reward", 616), read("header", 618), read("reward", 616)]), null, "empate não escolhe");
  assert.equal(u.resolveKmVotes([read("header", 618), read("header", 618), read("header", 618), read("reward", 616)]), null, "vencedor precisa aparecer nas duas posições");
  assert.equal(u.resolveKmVotes([read("header", 618), read("reward", 618)]), null, "2 votos não bastam");
  assert.equal(u.resolveKmVotes([read("header", 618), read("header", 618), read("header", 618)])?.km, 618, "uma só posição legível com 3 leituras iguais");
}, "votação de km: 3+ votos, vencedor único e nas duas posições");

ok(() => {
  const w = (text, x, y, conf = 95) => ({ text, conf, x, y });
  const noMoney = [w("Total", 321, 552), w("1.026", 870, 554), w("EXP", 900, 554)];
  assert.equal(u.parseScsSummaryWords(noMoney, 1280).value, null, "linha Total só com XP não vira dinheiro");
  const truck = [
    w("Recompensa", 321, 291), w("Dinheiro", 748, 291), w("Experiência", 865, 291),
    w("Recompensa", 321, 321), w("base", 390, 321), w("1.234", 568, 321), w("km", 600, 321), w("+€", 743, 321), w("9.855", 760, 321), w("+618", 868, 321), w("EXP", 895, 321),
    w("Total", 321, 552), w("€", 747, 554), w("9.855", 758, 554), w("1.026", 870, 554), w("EXP", 900, 554),
  ];
  assert.equal(u.parseScsSummaryWords(truck, 1280).value, "9.855,00", "uma linha de dinheiro igual ao Total");
}, "Total só com XP é recusado; tabela simples confere");

ok(() => {
  const line = (text) => [{ text, conf: 95, x: 400, y: 160 }];
  const en = u.parseScsSummaryWords([..."transported from Madrid to Lisbon .".split(" ")].map((t, i) => ({ text: t, conf: 95, x: 300 + i * 40, y: 160 })), 1280);
  assert.equal(en.origin, "Madrid");
  assert.equal(en.destination, "Lisbon");
  assert.equal(u.parseScsSummaryWords([], 1280).value, null);
  void line;
}, "rota em inglês e entrada vazia");

const w = (text, x, y, conf = 95) => ({ text, conf, x, y });
const cell = (role, index, amount) => ({ role, index, amount, box: null });

ok(() => {
  const table = { total: cell("total", 0, 10595), rows: [cell("row", 0, 9655), cell("row", 1, 740), cell("row", 2, 0)] };
  // leitura mais votada de cada célula e soma que fecha
  assert.equal(u.resolveMoneyVotes({ total: cell("total", 0, 10595), rows: [cell("row", 0, 9855), cell("row", 1, 740)] },
    { "total:0": [10595], "row:0": [9855], "row:1": [740] }), "10.595,00");
  // 1ª linha lida de 4 jeitos (caso real em 1366x768): só uma combinação fecha a conta
  assert.equal(u.resolveMoneyVotes(table, { "total:0": [10595, 1405, 10595], "row:0": [9855, 5, 9865], "row:1": [740, 740], "row:2": [0, 0] }), "10.595,00");
  // ambiguidade (duas combinações fecham) ou nenhuma: vazio
  assert.equal(u.resolveMoneyVotes({ total: cell("total", 0, 100), rows: [cell("row", 0, 40), cell("row", 1, 60)] },
    { "total:0": [100], "row:0": [60], "row:1": [40] }), null, "40+60 e 60+40 são a mesma soma mas duas combinações");
  assert.equal(u.resolveMoneyVotes(table, { "total:0": [10595, 10595], "row:0": [9000, 9100], "row:1": [740], "row:2": [0] }), null, "nenhuma combinação fecha");
  assert.equal(u.resolveMoneyVotes(table, { "total:0": [], "row:0": [9855], "row:1": [740], "row:2": [0] }), null, "Total com 1 voto só não basta fora da maioria");
}, "valor por votação de células: só aceita quando a soma fecha de um único jeito");

ok(() => {
  // o OCR separa "10.595" em "10" e "595" em resoluções menores
  const split = [
    w("Recompensa", 321, 291), w("Dinheiro", 748, 291),
    w("Recompensa", 321, 321), w("base", 390, 321), w("+€", 743, 321), w("9", 760, 321), w("855", 772, 321),
    w("Bonus", 321, 347), w("+€", 748, 347), w("740", 765, 347),
    w("Total", 321, 552), w("€", 747, 554), w("10", 758, 554), w("595", 775, 554), w("1.026", 870, 554), w("EXP", 900, 554),
  ];
  assert.equal(u.parseScsSummaryWords(split, 1280).value, "10.595,00");
}, "milhar separado pelo OCR (10 + 595) é juntado antes da soma");

ok(() => {
  const rows = (label) => [
    w("Belohnung", 321, 291), w("Geld", 748, 291),
    w("Basis", 321, 321), w("+€", 743, 321), w("9.855", 760, 321), w("+618", 868, 321), w("EXP", 895, 321),
    w("Bonus", 321, 347), w("+€", 748, 347), w("740", 765, 347),
    w(label, 321, 552), w("€", 747, 554), w("10.595", 758, 554), w("1.026", 870, 554), w("EXP", 900, 554),
  ];
  assert.equal(u.parseScsSummaryWords(rows("Gesamt"), 1280).value, "10.595,00", "rótulo em alemão");
  assert.equal(u.parseScsSummaryWords(rows("Xyz"), 1280).value, "10.595,00", "sem rótulo conhecido: a soma das 2 linhas identifica o Total");
  const wrong = rows("Xyz").map((word) => (word.text === "10.595" ? { ...word, text: "10.585" } : word));
  assert.equal(u.parseScsSummaryWords(wrong, 1280).value, null, "Total errado não fecha a soma");
}, "Total em outro idioma: rótulo conhecido ou checagem pela soma");

ok(() => {
  // distância sem palavra-chave: km sem dinheiro acima da tabela + km na linha com dinheiro
  const noKeywords = [
    w("Fahrt", 400, 160), w("618", 584, 174), w("km", 608, 174),
    w("Basis", 321, 321), w("618", 568, 321), w("km", 589, 321), w("+€", 743, 321), w("9.855", 760, 321),
  ];
  const reads = u.parseScsSummaryWords(noKeywords, 1280);
  assert.equal(reads.distanceKm, 618);
  assert.equal(reads.sourceDistanceUnit, "km");
}, "km por estrutura da tela (sem palavra-chave do idioma)");

console.log(`SCS_SUMMARY_WORDS_PASS ${checks}/${checks}`);
