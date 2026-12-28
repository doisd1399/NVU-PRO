import assert from "node:assert/strict";
// Voltar do Android e da seta do Windows: janela aberta → tela interna → rota anterior → tela inicial → sair.
let backs = 0, exits = 0; const pops: any[] = [];
const history = { state: null as any, length: 9, back: () => { backs++; }, replaceState(state: any, _t: string, path: string) { this.state = state; location.pathname = path; } };
const location = { pathname: "/admin/assistente" };
Object.assign(globalThis, { window: { history, location, dispatchEvent: (e: any) => pops.push(e) }, document: { body: { style: { overflow: "" } } }, PopStateEvent: class { constructor(public type: string, public init: any) {} } });
const { handleSafeAppBack, handleSafeRouteBack } = await import("../src/lib/safeBackNavigation");
const { registerPageBack, hasPageBack } = await import("../src/lib/pageBackStack");
const { registerOptionModal } = await import("../src/lib/optionModalStack");
const back = () => handleSafeAppBack({ canGoBack: true, exitApp: () => { exits++; } });
const done: string[] = [];
history.state = { idx: 3 };
const page = registerPageBack(() => { done.push("etapa"); page(); });
const outer = registerPageBack(() => { done.push("detalhe"); outer(); });
const sheet = registerOptionModal(() => { done.push("janela"); sheet.dispose(); }, { lock: false });
assert.equal(document.body.style.overflow, "", "janela sem trava não mexe na rolagem");
back(); back(); back(); assert.deepEqual(done, ["janela", "detalhe", "etapa"]); assert.equal(backs, 0); assert.equal(hasPageBack(), false);
back(); assert.equal(backs, 1, "sem telas abertas, rota anterior");
// Primeira tela do app, com telas já visitadas à frente (length > 1): antes o toque chamava history.back() e nada acontecia.
history.state = { idx: 0 }; back(); assert.equal(backs, 1); assert.equal(location.pathname, "/admin/fleet"); assert.deepEqual(history.state.usr, { activeTab: "operations" });
back(); assert.equal(exits, 1, "na Central, sem tela anterior, sai do app");
// Outra aba da Central (Operações, Frota…) volta para a principal antes de sair.
history.state = { idx: 0, usr: { activeTab: "contracts" } }; back(); assert.equal(exits, 1); assert.deepEqual(history.state.usr, { activeTab: "operations" });
// Botão de voltar da página usa o histórico; só abre a página de origem quando não há tela anterior.
const went: any[] = []; const navigate = (...args: any[]) => went.push(args);
history.state = { idx: 2 }; handleSafeRouteBack(navigate as any, "/admin/fleet", { activeTab: "contracts" });
history.state = { idx: 0 }; handleSafeRouteBack(navigate as any, "/admin/fleet", { activeTab: "contracts" });
assert.deepEqual(went.map((a) => a[0]), [-1, "/admin/fleet"]);
const { operationTitle } = await import("../src/lib/missionOperation");
assert.deepEqual(operationTitle({ name: "Truck · Carga aberta", intelligenceKind: "truck" }), { title: "Truck", detail: "Aberta" });
assert.deepEqual(operationTitle({ name: "Truck · Baú", intelligenceKind: "truck" }), { title: "Truck", detail: "Baú" });
assert.deepEqual(operationTitle({ name: "Carreta · Rodocaçamba 6 eixos", intelligenceKind: "carreta" }, "Rodocaçamba 6 eixos"), { title: "Carreta", detail: "Rodocaçamba 6 eixos" });
assert.deepEqual(operationTitle({ name: "Minha operação" }), { title: "Minha operação", detail: "Qualquer reboque" });
console.log("PAGE_BACK PASS • janela, tela interna, rota, tela inicial, sair; títulos das operações da missão");
