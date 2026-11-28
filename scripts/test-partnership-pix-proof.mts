import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeProof } from "../functions/src/receiptProofPolicy.ts";

const read = (path: string) => readFileSync(path, "utf8");
const detail = read("src/components/partnerships/DetailScreens.tsx"), attach = read("src/components/rewards/ReceiptAttach.tsx");
const page = read("src/pages/admin/Partnerships.tsx"), service = read("src/services/partnershipService.ts"), wallet = read("src/components/partnerships/WalletScreen.tsx");
const server = read("functions/src/partnerships.ts"), regions = read("src/lib/callableRegions.ts"), index = read("functions/src/index.ts");

// Pix no aceite: obrigatório com valor do acordo, no app (tela da oferta) e no servidor.
assert.match(detail, /needsPix = open && Boolean\(p\.agreedAmountCents\)/);
assert.match(detail, /Chave Pix para receber/); assert.match(detail, /withPix\(onAccept\)/); assert.match(detail, /withPix\(onPrepare\)/);
assert.match(service, /respond: \(partnershipId: string, decision: "accept" \| "decline", pix\?/);
assert.match(server, /PIX_REQUIRED/); assert.match(server, /Number\(p\.agreedAmountCents\) > 0/);
// Pix antes de qualquer oferta: cartão na Carteira, serviço, callable e regiões.
assert.match(wallet, /CompanyPixCard/); assert.match(page, /<CompanyPixCard/); assert.match(service, /"setCompanyPartnershipPix"/);
assert.match(regions, /"setCompanyPartnershipPix"/); assert.match(index, /\bsetCompanyPartnershipPix\b/);
assert.match(server, /setPartnershipPix[\s\S]{0,1800}\["pending", "accepted", "active", "completed"\]/);
// Comprovante: valor exato, aviso claro, sem "confirmar mesmo diferente" entre empresas.
assert.match(attach, /const exact = scope === "partnership-receipt"/); assert.match(attach, /valor exato/); assert.match(attach, /reading\?\.check === "different" && \(exact \|\| !override\)/);
assert.match(attach, /reading\.check === "different" && !exact \? \{ override: true \}/);
assert.match(server, /normalizeProof\(data\.proof[^\n]*, false\)/);
// Confirmação de recebimento pelo comprovante conferido; a executora só confirma quando o app não leu o valor.
assert.match(server, /settledByProof = action === "paid" && proof\?\.check === "verified"/);
assert.match(detail, /role === "executor" && pay\?\.status === "paid"/);
// Caixa da prestadora (executora): crédito registrado só quando liquidado.
assert.match(server, /cash: \{ companyId: text\(p\.executorCompanyId\), amountCents/); assert.match(wallet, /no caixa/);

// Política do servidor: valor exato verifica; diferente falha mesmo com override; ilegível fica sem verificação.
const url = "https://firebasestorage.googleapis.com/v0/b/b.appspot.com/o/" + encodeURIComponent("partnership-receipts/p1/u1/1.jpg") + "?alt=media";
const check = (readCents: number | null, override?: boolean) => normalizeProof({ url, readCents, ...(override ? { override: true } : {}) }, 500_000, "partnership-receipts", "p1", "u1", 1, false);
assert.equal(check(500_000).check, "verified"); assert.equal(check(null).check, "unverified");
assert.throws(() => check(450_000)); assert.throws(() => check(450_000, true));
// Pagamentos aos motoristas (Recompensas) seguem como antes: valor diferente pode ser confirmado pela empresa.
const rewardUrl = "https://firebasestorage.googleapis.com/v0/b/b.appspot.com/o/" + encodeURIComponent("reward-receipts/p1/u1/1.jpg") + "?alt=media";
assert.equal(normalizeProof({ url: rewardUrl, readCents: 450_000, override: true }, 500_000, "reward-receipts", "p1", "u1", 1).check, "override");
console.log("partnership-pix-proof ok");
