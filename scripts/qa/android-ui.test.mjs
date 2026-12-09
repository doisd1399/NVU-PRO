import test from "node:test";
import assert from "node:assert/strict";
import { findUiNodeCenter } from "./android-ui.mjs";

test("finds the center of an exact UIAutomator text node", () => {
  const xml = '<hierarchy><node text="Fazer Login" clickable="true" bounds="[10,20][110,60]" /></hierarchy>';
  assert.deepEqual(findUiNodeCenter(xml, "Fazer Login"), { x: 60, y: 40 });
});

test("prefers a clickable exact match over a same-text heading", () => {
  const xml = [
    '<node text="Fazer Login" clickable="false" bounds="[0,0][100,20]" />',
    '<node text="Fazer Login" clickable="true" bounds="[20,40][220,100]" />',
  ].join("");
  assert.deepEqual(findUiNodeCenter(xml, "Fazer Login"), { x: 120, y: 70 });
});

test("does not select partial or case-insensitive text matches", () => {
  const xml = '<node text="Entrar com Google agora" clickable="true" bounds="[0,0][100,40]" />';
  assert.equal(findUiNodeCenter(xml, "Entrar com Google"), null);
  assert.equal(findUiNodeCenter(xml, "entrar com Google agora"), null);
});

test("returns null when the label is absent or has no usable bounds", () => {
  assert.equal(findUiNodeCenter("<hierarchy />", "Fazer Login"), null);
  assert.equal(findUiNodeCenter('<node text="Fazer Login" clickable="true" />', "Fazer Login"), null);
});

test("handles empty and invalid inputs without throwing", () => {
  assert.equal(findUiNodeCenter("", "Fazer Login"), null);
  assert.equal(findUiNodeCenter(null, "Fazer Login"), null);
  assert.equal(findUiNodeCenter("<hierarchy />", null), null);
});
