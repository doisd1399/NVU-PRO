import test from "node:test";
import assert from "node:assert/strict";
import { inspectPortalUiXml } from "./android-release-ui-contract.mjs";

const node = (text) => `<node package="com.nvu.operacional" text="${text}" />`;
const portal = (action) => `<hierarchy>${node("Acesse sua conta")}${node(action)}</hierarchy>`;

test("accepts the fresh unauthenticated portal with Fazer Login", () => {
  assert.equal(inspectPortalUiXml(portal("Fazer Login")).ok, true);
});
test("accepts the restored-session portal with Pendências", () => {
  assert.equal(inspectPortalUiXml(portal("Pendências")).ok, true);
});
test("accepts the approved-session portal with Escolher perfil", () => {
  assert.equal(inspectPortalUiXml(portal("Escolher perfil")).ok, true);
});
test("rejects a blank or unrelated screen", () => {
  assert.equal(inspectPortalUiXml("<hierarchy><node package=\"com.nvu.operacional\" text=\"Carregando\" /></hierarchy>").ok, false);
});
test("rejects a portal heading without an actionable entry state", () => {
  assert.equal(inspectPortalUiXml(portal("Quero me inscrever")).ok, false);
});
