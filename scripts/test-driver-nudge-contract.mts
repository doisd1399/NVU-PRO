// "Cobrar motorista" virou mensagem no chat: o empresário envia pelo chat (texto sugerido, editável) e o motorista lê na conversa.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(p, "utf8");
test("a mensagem sobre o trabalho vai pelo chat (função do servidor), só para o empresário e só de trabalho de outro motorista", () => {
  const composer = read("src/components/chat/MessageComposer.tsx");
  assert.match(composer, /chatService\.send\(\{ kind: "company_driver", companyId, driverId: nudge\.driverId, text: text\.trim\(\), jobId: nudge\.workId \}\)/);
  assert.doesNotMatch(composer, /nudgeDriverAboutWork/, "o compositor não usa mais a função de aviso avulso");
  const panels = read("src/components/AssistantPanels.tsx");
  // v107: os botões vêm de cardActionsOf (só há "Cobrar" com card.nudge e sem trabalho próprio); a tela só repassa onCompose ao empresário.
  const actions = read("src/lib/assistant/cardActions.ts");
  assert.match(panels, /cardActionsOf\(card, viewer\)/); assert.match(panels, /onCompose=\{admin \? onCompose : undefined\}/); assert.match(panels, /if \(id === 'nudge'\) onCompose\?\.\(card\)/);
  assert.match(actions, /card\.own \|\| !card\.nudge/, "trabalho próprio ou sem motorista não tem Cobrar"); assert.match(actions, /label: again \? 'Cobrar de novo' : 'Cobrar'/);
  const driverBranch = actions.split("if (viewer === 'driver') {")[1]?.split("return { buttons, snooze };")[0] ?? "";
  assert.ok(driverBranch.length > 0 && !/nudge/.test(driverBranch), "o motorista nunca recebe o botão Cobrar");
  const situation = read("src/lib/assistant/situation.ts");
  assert.match(situation, /mk\('ready'[^\n]*, null, false\)/, "pronto para finalizar não gera mensagem");
  assert.match(situation, /nudge && !own \? \{ nudge: nudgeOf/, "o próprio trabalho do usuário não gera mensagem");
  assert.doesNotMatch(situation.split("buildDriverCards")[1] ?? "", /nudge:/, "cartões do motorista não têm mensagem ao motorista");
});
test("o servidor valida a mensagem sobre o trabalho (empresa e motorista do trabalho) e o motorista a recebe como mensagem do tipo trabalho", () => {
  const chat = read("functions/src/chat.ts");
  assert.match(chat, /O trabalho não pertence a este motorista nesta empresa/); assert.match(chat, /kind: ctx\.job \? "work" : "text"/);
  assert.match(read("src/components/chat/ChatThreadView.tsx"), /m\.kind === "work" && m\.jobId/);
});
