// P2 (Etapa 4): resolveNotifications consulta so os avisos do proprio usuario (a regra so permite ao destinatario ler/atualizar).
import fs from "node:fs";
import assert from "node:assert/strict";
const src = fs.readFileSync("src/services/notificationService.ts", "utf8");
const fn = src.slice(src.indexOf("export async function resolveNotifications"));
assert.match(fn, /auth\.currentUser\?\.uid/, "usa o uid da sessao");
assert.match(fn, /where\("userId", "==", currentUserId\)/, "filtra por userId");
assert.ok(fn.indexOf('where("userId"') < fn.indexOf('where("type"'), "userId entra na consulta");
assert.match(fn, /if \(!currentUserId\) return;/, "sem sessao nao consulta");
console.log("resolve-notifications-own: PASS");
