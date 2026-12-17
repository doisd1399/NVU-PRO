// Modo Pro: "A captura autorizada não forneceu imagens". O aviso sai quando nenhum quadro chegou ao OCR em 30 s.
// Contrato do código nativo (sem aparelho): o reenvio de quadros começa junto com a captura, um leitor silencioso é
// refeito na MESMA tela virtual (nunca um segundo createVirtualDisplay, que o Android 14+ recusa) e o aviso traz diagnóstico.
import assert from "node:assert/strict";
import fs from "node:fs";

const read = f => fs.readFileSync(f, "utf8");
const service = read("android/app/src/main/java/com/nvu/operacional/SimpleAutomationService.java");
const probe = read("android/app/src/main/java/com/nvu/operacional/ProOverlayProbeService.java");
const body = (src, signature) => {
  const start = src.indexOf(signature);
  assert.ok(start >= 0, `não achou ${signature}`);
  let depth = 0, i = src.indexOf("{", start);
  for (const from = i; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    if (src[i] === "}") { depth -= 1; if (depth === 0) return src.slice(from, i + 1); }
  }
  throw new Error(`bloco aberto: ${signature}`);
};

// 1) O reenvio de quadros começa no início de cada captura (direta e pela sessão única), não só depois da 1ª leitura.
assert.match(body(service, "private void beginCapture("), /scheduleCaptureWatchdog\(\);\s*[^}]*scheduleCaptureRetry\(captureStartedElapsedAt\)/s, "captura direta");
assert.match(body(service, "private void attachTemporaryReceiptCapture("), /scheduleCaptureWatchdog\(\);\s*[^}]*scheduleCaptureRetry\(captureStartedElapsedAt\)/s, "captura pela sessão única");

// 2) Leitor silencioso é refeito, com limite, só enquanto não houve nenhuma leitura e nenhuma leitura em andamento.
const rebuild = body(service, "private boolean rebuildCaptureReaderIfSilent()");
assert.match(rebuild, /captureOcrAttempts != 0 \|\| captureOcrInFlight \|\| captureReaderRebuilds >= CAPTURE_MAX_READER_REBUILDS/);
assert.match(rebuild, /CAPTURE_REBUILD_AFTER_MS \* \(captureReaderRebuilds \+ 1\)/);
assert.match(rebuild, /if \(rebuilt\) lastFrameReader = null/, "nunca consulta o leitor já fechado");
assert.match(service, /CAPTURE_MAX_READER_REBUILDS = 2/);
assert.match(service, /CAPTURE_REBUILD_AFTER_MS = 3500L/);
assert.match(body(service, "private void retryCaptureFrame("), /before > 0 \|\| !rebuildCaptureReaderIfSilent\(\)/);

// 3) Nunca cria outra tela virtual nem pede nova autorização ao refazer o leitor.
for (const [name, text] of [["serviço", body(service, "private boolean rebuildDirectCaptureReader()")], ["sessão única", body(probe, "private boolean installReceiptReader(")], ["reconstrução da sessão", body(probe, "private synchronized boolean rebuildReader(")]]) {
  assert.ok(!/createVirtualDisplay|getMediaProjection|startActivity/.test(text), `${name}: não cria tela virtual nem nova autorização`);
}
assert.match(body(probe, "private boolean installReceiptReader("), /display\.setSurface\(next\.getSurface\(\)\)/);
assert.match(body(service, "private boolean rebuildDirectCaptureReader()"), /virtualDisplay\.setSurface\(next\.getSurface\(\)\)/);
assert.match(body(service, "private boolean rebuildDirectCaptureReader()"), /next\.close\(\);\s*throw error;/, "não vaza o leitor novo se falhar");
// O dono do leitor é a interface do recibo; o serviço de captura a implementa e chama a reconstrução.
assert.match(probe, /public static boolean rebuildReceiptReader\(ProReceiptFrameSink owner\)/);
assert.match(service, /public (?:final )?class SimpleAutomationService extends [A-Za-z.]+ implements ProReceiptFrameSink/);
assert.match(body(service, "private boolean rebuildCaptureReaderIfSilent()"), /ProOverlayProbeService\.rebuildReceiptReader\(this\)/);

// 4) Orçamentos separados: os pedidos feitos sem nenhuma leitura não gastam os das novas tentativas do OCR.
const fresh = body(service, "private void requestFreshCaptureFrame()");
assert.match(fresh, /captureOcrAttempts == 0\)\s*\{\s*if \(captureNoFrameKicks >= CAPTURE_MAX_NO_FRAME_KICKS\) return;/);
assert.match(fresh, /captureFreshFrameRequests >= CAPTURE_MAX_FRESH_FRAME_REQUESTS/);
assert.match(fresh, /now - captureLastFreshFrameAt < 1000L/, "no máximo um pedido por segundo");

// 5) O aviso carrega o diagnóstico (quadros recebidos, pedidos, leitores refeitos, tipo de captura).
assert.match(service, /não forneceu imagens\. Reabra o resultado e tente novamente\." \+ captureFrameDebug\(\)/);
assert.match(body(service, "private String captureFrameDebug()"), /quadros.*pedidos de quadro.*leitores refeitos.*captura única.*captura direta/s);
assert.match(service, /framesSeen=" \+ captureFramesSeen \+ " kicks="/, "o log também registra");

// 6) Estado zerado a cada captura.
const reset = body(service, "private void resetCaptureRetryState()");
assert.match(reset, /captureNoFrameKicks = 0/);
assert.match(reset, /captureReaderRebuilds = 0/);

// 7) Acesso ao leitor/tela da sessão única serializado.
for (const sig of ["private synchronized boolean attachReceiptReader(", "private synchronized boolean rebuildReader(", "private synchronized void rebindSurface(", "private synchronized void detachReceiptReader("]) assert.ok(probe.includes(sig), sig);

// 8) O primeiro quadro estático precisa chegar ao leitor correto, inclusive após girar a tela.
const install = body(probe, "private boolean installReceiptReader(");
assert.match(install, /next\.setOnImageAvailableListener[\s\S]*display\.setSurface\(next\.getSurface\(\)\)/);
assert.match(install, /reader == source && receiptOwner == owner && !finished/);
assert.match(probe, /onCapturedContentResize[\s\S]*resizeReceiptReader\(owner\)/);
assert.match(body(probe, "private synchronized void rebindSurface("), /setSurface\(null\)[\s\S]*postDelayed[\s\S]*reader != expected[\s\S]*expected\.getSurface/);
assert.match(body(service, "private void beginCaptureFromTemporaryProjection("), /postDelayed[\s\S]*captureStartedElapsedAt == captureId[\s\S]*attachTemporaryReceiptCapture\(2\)[\s\S]*CAPTURE_FRAME_WARMUP_MS/);

// 9) Após esgotar as recuperações sem quadro, apenas nova ação do motorista pede consentimento.
const retry = body(service, "private void retryCaptureFrame(");
assert.match(retry, /temporaryReceiptCapture && captureFramesSeen == 0 && captureOcrAttempts == 0[\s\S]*captureReaderRebuilds >= CAPTURE_MAX_READER_REBUILDS[\s\S]*renewReceiptConsent = true/);
assert.doesNotMatch(retry, /startActivity|getMediaProjection|beginCaptureConsent/);
assert.match(body(service, "private void beginCaptureConsent("), /!renewReceiptConsent && ProOverlayProbeService.isActive/);
assert.match(body(service, "public static void cancelTrip("), /renewReceiptConsent = false/);

console.log("PASS: Modo Pro — captura sem quadros: reenvio desde o início, leitor refeito na mesma tela e diagnóstico no aviso");
