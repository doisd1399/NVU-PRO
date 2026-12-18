import assert from "node:assert/strict";
import fs from "node:fs/promises";

const read = (path) => fs.readFile(path, "utf8");
const [root, workspace, dark, foundation, driver, operational, dock, central, senior] = await Promise.all([
  read("src/index.css"),
  read("src/styles/workspaceTheme.css"),
  read("src/styles/darkTheme.css"),
  read("src/styles/NvuDesignFoundation.css"),
  read("src/components/driver/DriverWorkspace.css"),
  read("src/components/driver/DriverOperationalPanel.css"),
  read("src/components/WorkspaceDock.css"),
  read("src/components/admin/management/ManagementDashboard.css"),
  read("src/components/admin/SeniorRota.css"),
]);

for (const token of ["--nvu-page-gradient", "--nvu-card-gradient", "--nvu-strip-gradient", "--nvu-menu-gradient", "--nvu-dock-gradient", "--nvu-success", "--nvu-success-soft"]) {
  assert(root.includes(token), `Missing shared theme token: ${token}`);
}
assert.match(root, /html,\s*body,\s*#root\s*\{[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
assert.match(workspace, /\.nvu-workspace-shell[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
assert.match(workspace, /\[data-slot="card"\][\s\S]*?background-image:\s*var\(--nvu-card-gradient\)/);
assert.match(workspace, /\.rounded-lg,.rounded-xl,.rounded-2xl[\s\S]*?background-image:\s*var\(--nvu-card-gradient\)/);
assert.match(dark, /\[data-nvu-unified-profile-menu\][\s\S]*?background-image:\s*var\(--nvu-menu-gradient\)/);
assert.match(workspace, /\.nvu-profile-menu-item,.nvu-profile-menu-action[\s\S]*?background-image:\s*var\(--nvu-strip-gradient\)/);
assert.match(foundation, /\.nvu-ds-card\s*\{[\s\S]*?background-image:\s*var\(--nvu-card-gradient\)/);
assert.match(driver, /\.nvu-driver-surface\s*\{[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
assert.match(driver, /body \.nvu-workspace-shell main[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
assert.match(driver, /\.nvu-driver-idle-workspace\s*>\s*\.nvu-driver-status-row\s*\{[\s\S]*?background-image:\s*var\(--nvu-card-gradient\)/);
assert.match(driver, /\.dark \.nvu-driver-idle-workspace\s*\{[\s\S]*?--idle-paper:\s*var\(--nvu-surface\)/);
assert.match(dock, /\.nvu-workspace-dock-region\s*\{[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
assert.match(central, /body \.nvu-central-shell\s*\{[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
assert.match(central, /\.nvu-central-section\s*\{[\s\S]*?background-image:\s*var\(--nvu-card-gradient\)/);
assert.match(senior, /--rt-bg:\s*var\(--nvu-page/);
assert.match(senior, /\.nvu-senior-page\.nvu-rota\s*\{[\s\S]*?background-image:\s*var\(--nvu-page-gradient\)/);
const entrance = operational.match(/@keyframes\s+nvu-opg-enter\s*\{([\s\S]*?)\n\}/);
assert(entrance, "Missing nvu-opg-enter keyframes");
assert.match(entrance[1], /opacity:\s*0/);
assert.match(entrance[1], /opacity:\s*1/);
assert.doesNotMatch(entrance[1], /transform|translate/i, "Card entrance must not translate layout elements");
const paused = operational.match(/html:root \.nvu-ops-card-panel\[data-nvu-panel-active="false"\][\s\S]*?\{\s*animation-play-state:\s*paused;\s*\}/);
assert(paused, "Continuous decorative effects should pause while the retained panel is hidden");
assert.doesNotMatch(paused[0], /nvu-opg-(heading|current|feature|shortcut)(?!-rule|-slashes)/, "Card entrance animations must not freeze mid-flight");
console.log("GLOBAL_VISUAL_THEME_701_OK: canvas, dock, cards, status, Central, Senior, floating menu and stable motion.");
