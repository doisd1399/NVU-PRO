import assert from "node:assert/strict";
import fs from "node:fs";

const repository = fs.readFileSync(
  new URL("../src/services/membershipRepository.ts", import.meta.url),
  "utf8",
);
const appContext = fs.readFileSync(
  new URL("../src/context/AppContext.tsx", import.meta.url),
  "utf8",
);

const checks = [
  [repository.includes('where("userId", "==", uid)'), "membership query is scoped to the supplied UID"],
  [repository.includes("getDocsFromServer"), "server confirmation uses getDocsFromServer"],
  [repository.includes("snapshot.metadata.fromCache"), "listener exposes cache metadata"],
  [repository.includes("membership-server-read-timeout"), "server reads have a finite timeout"],
  [repository.includes("attempts = 3") || repository.includes("attempts = 3"), "retry count is bounded"],
  [repository.includes("getIdToken"), "retry can refresh the Firebase token"],
  [repository.includes("Promise.resolve().then(operation)"), "synchronous transport errors are covered by timeout cleanup"],
  [appContext.includes("createMembershipRepository<CompanyMember>"), "AppContext delegates membership ownership to repository"],
  [appContext.includes("membershipRepository.subscribe"), "AppContext uses repository listener"],
  [appContext.includes("membershipRepository.recoverFromServer"), "AppContext uses repository server recovery"],
  [appContext.includes("identityPendingAtStart"), "identity and membership bootstrap may run in parallel"],
  [appContext.includes("server-memberships="), "server memberships during identity pending stay diagnostic"],
  [!appContext.includes("onSnapshot(\n      q,"), "AppContext no longer creates the membership listener directly"],
];

for (const [passed, label] of checks) {
  assert.equal(passed, true, label);
}

console.log(`membership-repository-contract: PASS ${checks.length}/${checks.length}`);

const pending = fs.readFileSync(new URL("../src/pages/PendingApplications.tsx", import.meta.url), "utf8");
const pendingHook = fs.readFileSync(new URL("../src/hooks/useCurrentUserPendingApplications.ts", import.meta.url), "utf8");
assert.match(repository, /membershipQuery,\s*\{ includeMetadataChanges: true \}/);
assert.match(pendingHook, /retryEpoch = 0/);
assert.match(pendingHook, /\[cacheKey, email, userId, retryEpoch\]/);
assert.match(pendingHook, /userSucceeded = false;\s*userConfirmed = false;/);
assert.match(pendingHook, /emailSucceeded = false;\s*emailConfirmed = false;/);
assert.match(pending, /setPendingRetryEpoch\(\(epoch\) => epoch \+ 1\)/);
assert.match(pending, /const needsRetry = linkUnconfirmed \|\| pendingApplicationsQueryError/);
assert.match(pending, /onClick=\{retryStatus\}/);
const ms = value => Number(value.replaceAll("_", ""));
const retryInterval = ms(pending.match(/setInterval\(retry, ([\d_]+)\)/)[1]);
const readTimeout = ms(repository.match(/timeoutMs = ([\d_]+)/)[1]);
const attempts = Number(repository.match(/attempts = (\d+)/)[1]);
const listenerTimeout = ms(appContext.match(/membershipServerTimer = window\.setTimeout\(\(\) => \{[\s\S]*?\}, ([\d_]+)\);/)[1]);
assert.ok(retryInterval > listenerTimeout + readTimeout * attempts + 900, "automatic retry must not preempt server fallback");

// Run the actual repository against a deterministic Firestore listener double:
// Firestore suppresses metadata-only events unless explicitly requested.
const { build } = await import("esbuild");
const bundle = await build({
  entryPoints: [new URL("../src/services/membershipRepository.ts", import.meta.url).pathname],
  write: false,
  bundle: true,
  format: "esm",
  platform: "node",
  plugins: [{
    name: "mock-firestore-listener",
    setup(b) {
      b.onResolve({ filter: /^firebase\/firestore$/ }, () => ({ path: "firestore", namespace: "mock" }));
      b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
        contents: `
          export const collection = (...a) => a;
          export const where = (...a) => a;
          export const query = (...a) => a;
          export const getDocsFromServer = async () => ({ docs: [] });
          export function onSnapshot(query, opts, onNext, onError) {
            if (typeof opts === "function") { onNext = opts; opts = {}; }
            const docs = globalThis.__nvuMembershipTestDocs;
            onNext({docs, metadata: {fromCache: true}});
            if (opts.includeMetadataChanges) onNext({docs, metadata: {fromCache: false}});
            return () => {};
          }
        `, loader: "js"
      }));
    }
  }]
});
const { createMembershipRepository } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
for (const rows of [[], [{ id: "m1", userId: "uid1", companyId: "c1", status: "active" }]]) {
  globalThis.__nvuMembershipTestDocs = rows.map(({id, ...data}) => ({ id, data: () => data }));
  const seen = [];
  const repo = createMembershipRepository({
    db: {}, uid: "uid1", normalize: (raw, id) => ({...raw, id}),
    readCache: () => [], hasCachedSnapshot: () => false, writeCache: () => {}, getCurrentUser: () => null,
  });
  const stop = repo.subscribe({onSnapshot: (data, fromCache) => seen.push({data, fromCache}), onError: e => {throw e;}});
  stop();
  assert.deepEqual(seen.map(s => s.fromCache), [true, false]);
  assert.deepEqual(seen[1].data, rows);
}
delete globalThis.__nvuMembershipTestDocs;
console.log("pending-confirmation: PASS metadata-only empty/nonempty server confirmation, retry wiring and interval contract");
