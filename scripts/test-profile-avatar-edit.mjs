// Tocar na foto do perfil / logo da empresa abre a tela de edição — só para quem pode editar.
// Renderiza o ProfileCoverHero real (SSR) com os ganchos de dados substituídos e confere: (1) quem edita vê o botão sobre a foto,
// com nome acessível e sem mudar o recipiente da imagem; (2) sem permissão, ou sem ação de edição, ou perfil de outra pessoa
// (somente leitura), NÃO há botão; (3) o botão chama a ação; (4) cada tela que mostra o perfil editável liga a ação ao editor certo.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

// O pacote fica dentro de node_modules para que react e lucide-react (externos) sejam resolvidos a partir do projeto.
const cache = path.resolve("node_modules/.cache"); fs.mkdirSync(cache, { recursive: true });
const dir = fs.mkdtempSync(path.join(cache, "nvu-avatar-"));
const stub = (re, code) => ({ filter: re, code });
const stubs = [
  stub(/hooks\/useProfileCover$/, `export const useProfileCover = () => ({ src: "", pending: false, failed: false, retry() {} });`),
  stub(/hooks\/usePersistentRankingImage$/, `export const usePersistentRankingImage = src => ({ src, onLoad() {}, onError() {} });`),
  stub(/components\/ProfileCoverEditorModal$/, `export default function Editor() { return null; }`),
];
const out = path.join(dir, "bundle.mjs");
await build({
  entryPoints: ["src/components/common/ProfileCoverHero.tsx"], bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "silent",
  jsx: "automatic", external: ["react", "react-dom", "react/jsx-runtime", "lucide-react"], loader: { ".css": "empty" },
  define: { "import.meta.env": "{}" },
  plugins: [{ name: "stubs", setup(b) {
    b.onResolve({ filter: /.*/ }, args => { const hit = stubs.find(s => s.filter.test(args.path)); return hit ? { path: args.path, namespace: "stub", pluginData: hit } : undefined; });
    b.onLoad({ filter: /.*/, namespace: "stub" }, args => ({ contents: args.pluginData.code, loader: "js" }));
  } }],
});
const { ProfileCoverHero } = await import(pathToFileURL(out).href);
const base = { profileId: "p1", profile: {}, name: "DC Transportes", description: "Perfil da empresa", avatar: "https://example.test/logo.png", viewerId: "u1", simulator: "GTO", simulatorOpen: false, onSimulator() {} };
const html = props => renderToStaticMarkup(React.createElement(ProfileCoverHero, { ...base, ...props }));
const handler = () => undefined;

const company = html({ scope: "company", canEdit: true, onEditAvatar: handler });
assert.match(company, /<button[^>]*class="nvu-cover-avatar-edit"[^>]*aria-label="Alterar o logo de DC Transportes"/, "gestão vê o botão sobre o logo");
assert.equal((company.match(/nvu-cover-avatar-edit/g) || []).length, 1);
assert.match(company, /class="[^"]*nvu-cover-avatar[^"]*"/, "o recipiente do logo continua o mesmo");
const driver = html({ scope: "driver", canEdit: true, onEditAvatar: handler, name: "David" });
assert.match(driver, /aria-label="Alterar a foto do perfil"/, "motorista vê o botão sobre a foto");
for (const [label, props] of [
  ["sem permissão", { scope: "company", canEdit: false, onEditAvatar: handler }],
  ["sem ação de edição", { scope: "company", canEdit: true }],
  ["perfil de outra pessoa (somente leitura)", { scope: "driver", canEdit: false, readOnlySimulator: true, publicSource: true }],
]) assert.ok(!html(props).includes("nvu-cover-avatar-edit"), `não deve haver botão: ${label}`);
const read = f => fs.readFileSync(f, "utf8");
const css = read("src/components/common/ProfileCoverHero.css");
assert.match(css, /\.nvu-cover-avatar-edit\s*\{[^}]*position:\s*absolute;[^}]*inset:\s*0;/, "o botão cobre a foto inteira");
assert.match(css, /\.nvu-cover-avatar-edit:focus-visible/, "foco visível por teclado");
// Ligação em cada tela que mostra o perfil editável.
assert.match(read("src/pages/driver/Profile.tsx"), /onEditAvatar=\{\(\) => setIsEditProfileOpen\(true\)\}/, "perfil do motorista");
assert.match(read("src/layouts/DriverLayout.tsx"), /<WorkspaceProfileCover scope="driver" compact\/>/, "Viagens e Relatórios do motorista: só a identificação compacta, sem a capa");
assert.doesNotMatch(read("src/layouts/AdminLayout.tsx"), /<WorkspaceProfileCover scope="company" compact\/>/, "o layout não duplica a barra da empresa acima do título");
for (const [file, description, controls] of [
  ["src/pages/driver/TripHistory.tsx", "Consulte as viagens da sua empresa.", "nvu-trip-history-driver-filter"],
  ["src/pages/admin/Reports.tsx", "Fechamento de entregas e ganhos", "nvu-company-reports-controls"],
]) {
  const source = read(file), tag = '<WorkspaceProfileCover scope="company" compact/>';
  const at = source.indexOf(tag), desc = source.indexOf(description);
  assert.equal(source.split(tag).length, 2, file + " deve ter uma única barra compacta");
  assert.ok(desc > 0 && desc < at && source.indexOf(controls, at) > at, file + " deve identificar a empresa após a descrição e antes dos filtros");
}
const fleet = read("src/pages/admin/Fleet.tsx");
assert.match(fleet, /onEditProfile=\{canEditCompany \? /, "só quem administra a empresa recebe a ação");
assert.match(fleet, /openCompanyEditor: true/, "nas outras abas leva à aba da empresa com o editor aberto");
assert.match(read("src/components/common/WorkspaceProfileCover.tsx"), /canEdit=\{scope === "driver" \|\| isManager\(company\.id\)\} onEditAvatar=\{onEditProfile\}/, "a capa só repassa a ação a quem pode editar");
fs.rmSync(dir, { recursive: true, force: true });
console.log("PASS toque na foto/logo abre a edição: botão só para quem edita (motorista e gestão), cobre a foto sem mudar o layout, ligado nas 4 telas");
