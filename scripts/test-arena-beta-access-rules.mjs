import assert from "node:assert/strict";
import fs from "node:fs";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { collection, doc, getDoc, getDocs, setDoc } from "firebase/firestore";

const projectId = "demo-nvu-v36-4-staging";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.match(process.env.FIRESTORE_EMULATOR_HOST || "", /^127\.0\.0\.1:\d+$/);
const environment = await initializeTestEnvironment({
  projectId,
  firestore: { rules: fs.readFileSync("firestore.rules", "utf8") },
});
const as = (uid, token = {}) => environment.authenticatedContext(uid, token).firestore();

try {
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "users/mA"), { name: "Gestor A", status: "active", role: "admin", companyId: "A" });
    await setDoc(doc(db, "users/u1"), { name: "Motorista A", status: "active", role: "driver", companyId: "A" });
    await setDoc(doc(db, "users/senior"), { name: "Sênior de teste", status: "active", role: "senior" });
    await setDoc(doc(db, "frotas/A"), { ownerId: "mA", userId: "mA", companyName: "Empresa A", status: "active" });
    await setDoc(doc(db, "frotas/B"), { ownerId: "mB", userId: "mB", companyName: "Empresa B", status: "active" });
    await setDoc(doc(db, "arena_beta_access/driver/targets/u1"), {
      schema: "arena_beta_access_v1", targetType: "driver", targetId: "u1", targetName: "Motorista A", status: "active",
    });
    await setDoc(doc(db, "arena_beta_access/company/targets/A"), {
      schema: "arena_beta_access_v1", targetType: "company", targetId: "A", targetName: "Empresa A", status: "active",
    });
    await setDoc(doc(db, "arena_beta_access_audits/a1"), {
      passId: "driver_u1", targetType: "driver", targetId: "u1", targetName: "Motorista A", action: "granted", actorId: "senior",
    });
  });

  const driver = as("u1");
  const otherDriver = as("u2");
  const companyManager = as("mA");
  const otherManager = as("mB");
  const senior = as("senior", { senior: true });

  await assertSucceeds(getDoc(doc(driver, "arena_beta_access/driver/targets/u1")));
  await assertFails(getDoc(doc(otherDriver, "arena_beta_access/driver/targets/u1")));
  await assertSucceeds(getDoc(doc(otherDriver, "arena_beta_access/driver/targets/u2")));
  await assertSucceeds(getDoc(doc(companyManager, "arena_beta_access/company/targets/A")));
  await assertFails(getDoc(doc(driver, "arena_beta_access/company/targets/A")));
  await assertFails(getDoc(doc(otherManager, "arena_beta_access/company/targets/A")));
  await assertSucceeds(getDoc(doc(senior, "arena_beta_access/company/targets/A")));
  await assertFails(getDocs(collection(senior, "arena_beta_access/driver/targets")));
  await assertFails(setDoc(doc(senior, "arena_beta_access/driver/targets/u1"), {
    schema: "arena_beta_access_v1", targetType: "driver", targetId: "u1", status: "revoked",
  }));
  await assertFails(getDoc(doc(driver, "arena_beta_access_audits/a1")));
  await assertFails(getDoc(doc(senior, "arena_beta_access_audits/a1")));
  await assertFails(setDoc(doc(senior, "arena_beta_access_audits/a2"), { action: "granted" }));

  console.log("Arena Beta Access Firestore Rules: todos os contratos passaram.");
} finally {
  await environment.cleanup();
}
