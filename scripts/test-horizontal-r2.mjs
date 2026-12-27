import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
const read = (file) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const css = read("src/styles/HorizontalR2.css");
const main = read("src/main.tsx");
const dock = read("src/components/WorkspaceDock.css");
const history = read("src/pages/driver/TripHistory.tsx");
const card = read("src/components/driver/DriverOperationCard.tsx");
const timing = read("src/components/driver/DriverOperationTiming.tsx");
const panel = read("src/components/operations/LandscapeOperationPanel.tsx");
const dashboard = read("src/pages/driver/Dashboard.tsx");
const androidSmoke = read("scripts/qa/android-release-smoke.mjs");
const pkg = JSON.parse(read("package.json"));
assert.match(css, /@media\s*\(orientation:\s*landscape\)/);
assert.ok(main.includes('import "./styles/HorizontalR2.css";'), "R2 stylesheet must be loaded globally");
assert.doesNotMatch(css, /orientation:\s*portrait/i);
assert.match(css, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
assert.match(css, /nvu-profile-cover-stack:has\(> \.nvu-cover-hero\)/);
assert.match(css, /#nvu-profile-floating-menu[\s\S]*width:\s*clamp\(204px/);
assert.ok(css.includes("nvu-driver-idle-workspace .nvu-idle-menu-item"), "quick action cards must use the compact idle-panel layout");
assert.match(css, /nvu-driver-start-work[\s\S]*background:\s*#252b30/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.match(css, /nvu-trip-history-summary[\s\S]*right:\s*calc\(var\(--nvu-rail-reserve/);
assert.match(dock, /@media \(orientation: landscape\) and \(min-width: 768px\)[\s\S]*inset: 0 0 0 auto/);
assert.match(dock, /--nvu-page-right:\s*var\(--nvu-rail-reserve\)/);
assert.ok(history.includes('data-nvu-history-summary={hideFloatingSummary || compactDriverView ? "hidden" : "visible"}'));
assert.match(history, /data-nvu-history-mode=\{compactDriverView \? "activity" : "trips"\}/);
assert.match(history, /nvu-trip-history-filter-panel/);
assert.match(history, /nvu-trip-history-summary/);
assert.match(history, /data-nvu-trip-modal="details"/);
assert.match(history, /periodCatalogTrips/);
assert.match(history, /if \(horizontalHistoryLayout\)/, "period-scoped driver options must be horizontal-only");
assert.match(history, /const activeDriverIds = new Set/, "portrait driver dropdown must retain the original member/history catalog");
assert.match(history, /filterAndSortTripHistory\(identityNormalizedHistoryTrips, \{[\s\S]*periodPreset: appliedFilters\.periodoPreset/);
assert.match(card, /nvu-pro-invite/);
assert.match(card, /hideRemaining=\{showProPanel\}/);
assert.match(card, /side\(operation, title, proInviteControl\)/);
assert.match(card, /const proInviteControl = null/);
assert.match(timing, /hideRemaining = false/);
assert.match(panel, /proInviteControl\?: React\.ReactNode/);
assert.match(dashboard, /content: workModeChooser\(true\)/);
assert.doesNotMatch(dashboard, /workModeChooser\(false\)/, "1.0.691: portrait also chooses the mode inside the current-work card");
assert.match(card, /showProPanel = \(statusInMedia \|\| layout === "stack"\)/, "the inline chooser serves both card layouts");
assert.ok(androidSmoke.includes('captureOrientation("landscape", 1, "landscape")'), "Android AVD must exercise landscape");
assert.ok(androidSmoke.includes('captureOrientation("portrait-return", 0, "portrait")'), "Android AVD must return to portrait");
assert.match(dashboard, /maintenanceMessage: maintenanceMode\r?\n/, "1.0.691: the maintenance notice is inline in both orientations");
assert.doesNotMatch(dashboard, /<WorkModeMaintenanceDialog/);
assert.equal(pkg.scripts["test:horizontal-r2"], "node scripts/test-horizontal-r2.mjs");
// Foundation: pódio fixo e classificação com rolagem própria; relatórios mantêm o carrossel.
const ranking = read("src/pages/RankingGlobal.tsx");
const reports = read("src/pages/admin/Reports.tsx");
const carousel = read("src/components/admin/ReportCarousel.tsx");
const adaptive = read("src/styles/AdaptiveWorkspace.css");
assert.match(ranking, /const horizontalRanking = useLandscapeWorkspace\(\)/, "landscape ranking follows the shared landscape workspace query");
assert.match(ranking, /viewType === "podio" \|\| horizontalRanking/, "landscape ranking preserves the podium");
assert.match(ranking, /showAdditionalParticipants \|\| horizontalRanking \? rankingData/, "landscape ranking lists every participant");
assert.match(adaptive, /\.nvu-gamer-ranking\[data-horizontal="true"\] \{[^}]*height: 100dvh !important;[^}]*overflow: hidden !important;/s, "landscape ranking page does not scroll");
assert.match(adaptive, /\.nvu-gamer-results > \.nvu-gamer-board \{[^}]*overflow-y: auto;/s, "landscape ranking list scrolls inside its board");
assert.match(reports, /if \(landscapeReports\) \{[\s\S]*?<ReportCarousel count=\{list\.length\}/, "landscape reports use the carousel with every closing");
assert.match(carousel, /aria-roledescription="carrossel"/, "carousel is announced as a carousel");
assert.match(carousel, /nvu-report-carousel-dot/, "carousel shows a page indicator");
assert.match(adaptive, /\.nvu-report-carousel-track \{[^}]*scroll-snap-type: x mandatory;/s, "carousel snaps card by card");
// Computador e Android deitado: a dock e o cabeçalho da moldura ficam acima do Ranking aberto pela dock (sobreposição).
const frame = read("src/styles/desktop/frame.css"), overlay = Number(read("src/App.tsx").match(/nvu-ranking-overlay fixed inset-0 z-\[(\d+)\]/)[1]);
for (const part of ["body \\.nvu-workspace-dock-region", "\\.nvu-workspace-shell > header"]) {
  const rule = frame.match(new RegExp(`:is\\(\\.nvu-ranking-open, \\.nvu-pager-ranking\\) ${part} \\{ z-index: (\\d+) !important`));
  assert.ok(rule && Number(rule[1]) > overlay, `${part}: must stay above the ranking overlay (${overlay})`);
}
// O menu do Painel do motorista continua guardado (escondido) nas outras abas: o estilo do nome sobre a foto só vale com o Painel aberto,
// senão o nome cai em cima do título da Atividade.
const menuScopes = [...read("src/styles/desktop/driver.css").matchAll(/\.nvu-profile-stack((?::has\([^{]*?\))+)[^{]*\{/g)].map(rule => rule[1])
  .filter(scope => scope.includes('[data-view="menu"]'));
assert.ok(menuScopes.length >= 8, "driver menu rules found");
for (const scope of menuScopes) assert.ok(scope.includes('.nvu-driver-surface[data-page="dashboard"]'), `menu rule must require the open dashboard: ${scope}`);
console.log("HORIZONTAL_R2_PASS");
