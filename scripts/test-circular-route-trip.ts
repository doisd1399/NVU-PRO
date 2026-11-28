import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertScsTrip } from '../functions/src/scsTelemetryEvidence';
import { isEligiblePrintProtocolReplay, pendingTripFailureExplanation } from '../src/lib/printProtocolRecovery509';

// Servidor: viagem de turismo (origem = destino) é aceita normalmente; só origem/destino vazios são recusados.
const source = readFileSync('functions/src/registerCanonicalSimpleTrip.ts', 'utf8');
assert.ok(!/toLowerCase\(\)\s*===\s*destination\.toLowerCase\(\)/.test(source), 'registro não recusa mais rota com origem = destino');
assert.ok(/if \(!origin \|\| !destination\) fail\("invalid-argument", "Rota inválida\."\)/.test(source), 'origem/destino vazios continuam recusados');
const evidence = readFileSync('functions/src/scsTelemetryEvidence.ts', 'utf8');
assert.ok(!/origin\.trim\(\)\.toLowerCase\(\) === e\.destination/.test(evidence), 'telemetria SCS não recusa mais rota circular');

// Cliente: recusa antiga explicada e reenvio manual só para o mesmo registro preservado.
const error = 'functions/invalid-argument: REQUEST_INVALID: Rota inválida.';
const trip: Record<string, any> = {
  origem: 'Saragoça - Espanha', destino: 'Saragoça - Espanha', valor: 10967, valorCents: 1096700,
  imageHash: 'sha256-original', offlineReceiptKey: 'stored-receipt',
};
assert.ok(isEligiblePrintProtocolReplay(trip, error));
assert.ok(!isEligiblePrintProtocolReplay({ ...trip, destino: 'Madri - Espanha' }, error), 'rota diferente não é reenviada por este caminho');
assert.ok(!isEligiblePrintProtocolReplay({ ...trip, valorCents: 1 }, error), 'valor incoerente não é reenviado');
assert.ok(!isEligiblePrintProtocolReplay({ ...trip, offlineReceiptKey: '' }, error), 'sem comprovante preservado');
assert.ok(!/ainda não classificada/.test(pendingTripFailureExplanation(error)));
assert.match(pendingTripFailureExplanation(error), /origem e destino iguais/);
void assertScsTrip;
console.log('circular-route-trip ok');
