// Foto antiga (data:image) do usuário vira link https no Storage para a projeção pública (Ranking, chat, perfis).
const assert = require("node:assert/strict");
const { initializeApp } = require("../functions/node_modules/firebase-admin/lib/app");
const projectId = process.env.GCLOUD_PROJECT || "demo-legacy-photo";
initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` });
const admin = require("../functions/lib/firebaseAdmin");
const { refreshPublicUser, parseLegacyPhoto, publicUserProfile } = require("../functions/lib/userProfiles");
// JPEG mínimo válido (cabeçalho SOI/EOI): o conteúdo não é decodificado, só guardado.
const bytes = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2Q==", "base64");
const dataUri = `data:image/jpeg;base64,${bytes.toString("base64")}`;
let checks = 0; const ok = (name, fn) => Promise.resolve().then(fn).then(() => { checks++; console.log("PASS", name); });
(async () => {
  const db = admin.firestore();
  await ok("parseLegacyPhoto aceita imagem e recusa lixo/arquivo grande/tipo estranho", () => {
    assert.ok(parseLegacyPhoto(dataUri)); assert.equal(parseLegacyPhoto("data:text/html;base64,PGI+"), null);
    assert.equal(parseLegacyPhoto("data:image/jpeg;base64,"), null); assert.equal(parseLegacyPhoto("https://x/y.jpg"), null);
    assert.equal(parseLegacyPhoto(`data:image/png;base64,${Buffer.alloc(3_000_001).toString("base64")}`), null);
  });
  await ok("sem a conversão, a projeção descartava a foto (comportamento antigo)", () => assert.equal(publicUserProfile("u1", { name: "Ana Souza", profilePhotoURL: dataUri, profilePhotoSource: "user_edit" }).profilePhotoURL, ""));
  await db.doc("users/u1").set({ name: "Ana Souza", profilePhotoURL: dataUri, profilePhotoSource: "user_edit", status: "active" });
  await ok("refreshPublicUser grava link https do Storage no public_users", async () => {
    await refreshPublicUser(db, "u1");
    const url = (await db.doc("public_users/u1").get()).get("profilePhotoURL");
    assert.match(url, /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/.+\/o\/public-profile-photos%2Fu1%2F[0-9a-f]{32}\.jpg\?alt=media&token=[0-9a-f-]{36}$/);
    globalThis.__first = url;
  });
  await ok("repetir não duplica arquivo nem troca o link (idempotente)", async () => {
    await refreshPublicUser(db, "u1");
    assert.equal((await db.doc("public_users/u1").get()).get("profilePhotoURL"), globalThis.__first);
    const [files] = await admin.storage().bucket().getFiles({ prefix: "public-profile-photos/u1/" });
    assert.equal(files.length, 1);
  });
  await ok("foto https continua igual e foto removida continua removida", async () => {
    await db.doc("users/u2").set({ name: "Caio", profilePhotoURL: "https://exemplo.com/a.jpg", profilePhotoSource: "user_edit", status: "active" });
    await refreshPublicUser(db, "u2"); assert.equal((await db.doc("public_users/u2").get()).get("profilePhotoURL"), "https://exemplo.com/a.jpg");
    await db.doc("users/u2").set({ name: "Caio", profilePhotoURL: "", profilePhotoSource: "user_edit", status: "active" });
    await refreshPublicUser(db, "u2"); assert.equal((await db.doc("public_users/u2").get()).get("profilePhotoURL"), "");
  });
  await ok("foto inválida nunca derruba a sincronização do perfil", async () => {
    await db.doc("users/u3").set({ name: "Davi", profilePhotoURL: "data:image/jpeg;base64,@@@", profilePhotoSource: "user_edit", status: "active" });
    await refreshPublicUser(db, "u3"); const row = await db.doc("public_users/u3").get(); assert.equal(row.get("profilePhotoURL"), ""); assert.equal(row.get("name"), "Davi");
  });
  console.log(`\n${checks} checks passed`);
})().catch(error => { console.error(error); process.exit(1); });
