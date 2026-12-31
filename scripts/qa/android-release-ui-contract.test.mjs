import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectPortalUiXml,
  inspectSystemAnrDialog,
} from "./android-release-ui-contract.mjs";

const node = (text) => '<node package="com.nvu.operacional" text="' + text + '" />';
const portal = (action) => "<hierarchy>" + node("Gestão Operacional de Logística") + node(action) + "</hierarchy>";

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
  const xml = "<hierarchy><node package=\"com.nvu.operacional\" text=\"Carregando\" /></hierarchy>";
  assert.equal(inspectPortalUiXml(xml).ok, false);
});
test("rejects a portal heading without an actionable entry state", () => {
  assert.equal(inspectPortalUiXml(portal("Quero me inscrever")).ok, false);
});
test("recognizes a Quickstep system ANR without mistaking it for the NVU portal", () => {
  const xml = "<hierarchy><node package=\"android\" text=\"Quickstep isn't responding\" /><node package=\"android\" text=\"Wait\" bounds=\"[50,668][670,764]\" /></hierarchy>";
  const result = inspectSystemAnrDialog(xml);
  assert.equal(result.isSystemAnr, true);
  assert.equal(result.kind, "quickstep");
  assert.equal(result.launcherPackage, "com.android.launcher3");
  assert.deepEqual(result.waitTap, { x: 360, y: 716 });
  assert.equal(inspectPortalUiXml(xml).ok, false);
});
test("does not classify an ordinary Android screen as a system ANR", () => {
  const xml = "<hierarchy><node text=\"Carregando\" /></hierarchy>";
  assert.equal(inspectSystemAnrDialog(xml).isSystemAnr, false);
});

test("maps a Pixel Launcher ANR to its own package without targeting System UI", () => {
  const xml = `<hierarchy><node package="android" text="Pixel Launcher isn't responding" /><node package="android" text="Wait" bounds="[50,668][670,764]" /></hierarchy>`;
  const result = inspectSystemAnrDialog(xml);
  assert.equal(result.kind, "pixel-launcher");
  assert.equal(result.launcherPackage, "com.google.android.apps.nexuslauncher");
});

test("does not classify an app-owned imitation of a system ANR as Android UI", () => {
  const xml = `<hierarchy><node package="com.nvu.operacional" text="Quickstep isn't responding" /></hierarchy>`;
  assert.equal(inspectSystemAnrDialog(xml).isSystemAnr, false);
});
