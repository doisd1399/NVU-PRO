// Modo print: a leitura automática (OCR) nunca pode segurar a tela de envio ("Validando..." / "ENVIANDO..."),
// roda em paralelo com a validação, pode ser cancelada e não sobrescreve o que o motorista digitou.
import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync(new URL("../src/pages/driver/RecordTrip.tsx", import.meta.url), "utf8");
const service = fs.readFileSync(new URL("../src/services/scsTripOcrService.ts", import.meta.url), "utf8");
let checks = 0;
const ok = (condition, label) => { assert(condition, label); checks += 1; console.log("PASS", label); };

const startIndex = page.indexOf("const startReceiptOcr = async () => {");
const callIndex = page.indexOf("void startReceiptOcr()");
const validatingIndex = page.indexOf('setUploadPhase("validating");');
const hashingIndex = page.indexOf('phase = "hashing";');
ok(startIndex > 0 && callIndex > startIndex, "a leitura é uma função própria (startReceiptOcr) chamada sem await");
ok(callIndex < validatingIndex && validatingIndex < hashingIndex, "a leitura começa ANTES da validação/hash/duplicidade (em paralelo, não depois)");
ok(!/await\s+startReceiptOcr\(/.test(page), "o bloco de envio nunca espera a leitura terminar");

const ocrEnd = page.indexOf("void startReceiptOcr()");
const body = page.slice(startIndex, ocrEnd);
for (const call of ["extractScsTripData(", "extractToe3TripData(", "extractWorldTripValue(", "analyzeGtoTripReceipt("]) {
  const outside = page.slice(0, startIndex) + page.slice(ocrEnd);
  ok(body.includes(`await ${call}`) || body.includes(call), `${call.replace("(", "")} roda dentro da leitura em segundo plano`);
  ok(!new RegExp(`await\\s+${call.replace("(", "\\(")}`).test(outside.replace(/import[^;]+;/g, "")), `${call.replace("(", "")} não é esperado fora dela`);
}

ok(/if \(selectionInFlightRef\.current \|\| isUploading\) return;/.test(page) && !/selectionInFlightRef\.current \|\| isReadingValue/.test(page), "dá para trocar a imagem enquanto a leitura roda (a anterior é cancelada)");
ok((page.match(/ocrAbortRef\.current\?\.abort\(\)/g) || []).length >= 4, "cancelamento ao trocar imagem, remover, enviar manualmente e sair da tela");
ok((page.match(/ocrAbort\.abort\(\)/g) || []).length >= 2, "duplicada e falha de envio cancelam a leitura em andamento");
ok((page.match(/valorTouchedRef\.current/g) || []).length >= 5, "valor digitado pelo motorista nunca é sobrescrito pela leitura");
ok(/signal: ocrAbort\.signal/.test(page), "o OCR do ETS2/ATS recebe o sinal de cancelamento");
ok(/if \(isReadingValue && !isGtoPrintMode\)/.test(page) && /A leitura automática do print ainda está em andamento/.test(page), "enviar durante a leitura: segue se já está preenchido, senão espera com aviso claro");
ok(/Preencha origem, destino, km e valor: o lançamento segue normal/.test(page), "quando não lê, a mensagem diz o que fazer");

ok(/workerPath: LOCAL_TESSERACT_WORKER_PATH/.test(service) && /corePath: LOCAL_TESSERACT_CORE_PATH/.test(service) && /gzip: false/.test(service), "OCR do ETS2/ATS usa o motor e o modelo empacotados (sem CDN)");
ok(/OCR_STEP_TIMEOUT_MS = 15_000/.test(service) && /DEFAULT_SCS_OCR_DEADLINE_MS = 40_000/.test(service), "cada leitura e a leitura inteira têm limite de tempo");
ok(/signal\?: AbortSignal/.test(service) && /deadlineMs\?: number/.test(service), "o serviço aceita cancelamento e orçamento de tempo");

console.log(`PRINT_OCR_NONBLOCKING_PASS ${checks}/${checks}`);
