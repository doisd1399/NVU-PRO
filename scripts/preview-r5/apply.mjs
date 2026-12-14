import fs from 'node:fs/promises';
const path='src/styles/AdaptiveWorkspace.css';
const base=await fs.readFile(path,'utf8');
if(!base.includes('R4 isolated proposal')||base.includes('R5 density proposal'))throw Error('Unexpected preview baseline');
// Important rules in an earlier cascade layer win over older important geometry.
const css=String.raw`
/* R5 density proposal: intrinsic content, portrait chrome, height-aware spacing. */
@layer r5-preview {
 @media (orientation:landscape) {
  :root {
   --r5-gap:clamp(6px,1.25dvh,14px);
   --r5-pad:clamp(7px,1.65dvh,16px);
   --r5-control:clamp(32px,5.4dvh,42px);
   --r5-title:clamp(18px,3.2dvh,24px);
   --r5-copy:clamp(11px,1.85dvh,13px);
   --nvu-app-bar:clamp(38px,6dvh,48px) !important;
   --a3-row:clamp(150px,calc(var(--nvu-content-height)*.52),390px) !important;
   --a3-gap:var(--r5-gap) !important;
   --a3-foot:clamp(40px,8dvh,68px) !important;
  }
  /* Reuse portrait controls and typography, not a scaled screenshot. */
  .nvu-workspace-shell > :is(.nvu-admin-header,.nvu-native-header) > div {gap:clamp(5px,1.2dvh,12px) !important;min-width:0;}
  .nvu-workspace-shell > :is(.nvu-admin-header,.nvu-native-header) .nvu-wordmark {font-size:18px !important;}
  .nvu-workspace-shell > :is(.nvu-admin-header,.nvu-native-header) :is(.nvu-admin-menu-button,.nvu-native-menu-button,.nvu-admin-avatar-button) {display:inline-flex !important;align-items:center;justify-content:center;flex-shrink:0;}
  .nvu-workspace-shell > :is(.nvu-admin-header,.nvu-native-header) :is(.nvu-native-desktop-brand,[data-nvu-layout-brand].lg\\:flex) {display:none !important;}
  .nvu-workspace-shell > :is(.nvu-admin-header,.nvu-native-header) :is(.nvu-native-mobile-brand,[data-nvu-layout-brand].lg\\:hidden) {display:flex !important;}
  .nvu-workspace-shell > header [data-nvu-header-profile] {min-width:32px;flex-shrink:0;}
  /* Keep company/simulator inside the page heading, not over the app bar. */
  html:root body .nvu-central-page .nvu-workspace-page-heading {
   display:grid !important;grid-template-columns:minmax(0,1fr) minmax(0,.85fr) !important;
   align-items:center !important;gap:var(--r5-gap) !important;margin:0 0 var(--r5-gap) !important;padding:0 !important;
  }
  html:root body .nvu-central-page .nvu-workspace-page-heading:not(:has(.nvu-central-company-row)) {grid-template-columns:minmax(0,1fr) !important;}
  html:root body .nvu-workspace-page-heading .nvu-workspace-page-title {width:auto !important;max-width:none !important;min-width:0;margin:0 !important;padding:0 !important;text-align:center !important;}
  html:root body .nvu-workspace-page-heading .nvu-workspace-page-title h1 {font-size:var(--r5-title) !important;line-height:1.15 !important;text-align:center !important;margin:0 !important;}
  html:root body .nvu-workspace-page-heading .nvu-workspace-page-title > p {display:table !important;max-width:100% !important;margin:3px auto 0 !important;padding:3px 8px !important;border:1px solid var(--nvu-line) !important;border-radius:9px !important;background:var(--nvu-surface) !important;font-size:var(--r5-copy) !important;line-height:1.3 !important;text-align:center !important;white-space:normal !important;overflow-wrap:anywhere;}
  html:root body .nvu-workspace-page-heading .nvu-central-company-row {width:100% !important;max-width:none !important;min-width:0 !important;min-height:var(--r5-control) !important;gap:var(--r5-gap) !important;margin:0 !important;padding:0 !important;align-items:center;justify-content:flex-end;}
  html:root body .nvu-workspace-page-heading .nvu-central-company-name {min-width:0;flex:1;}
  html:root body .nvu-workspace-page-heading .nvu-central-company-name h2 {font-size:clamp(13px,2.2dvh,16px) !important;line-height:1.2;white-space:normal !important;overflow-wrap:anywhere;}
  html:root body .nvu-workspace-page-heading .nvu-central-simulator {position:static !important;inset:auto !important;height:auto !important;min-height:var(--r5-control) !important;flex-shrink:0;}
  html:root body .nvu-central-page:not(.nvu-landscape-central) .nvu-central-stack {max-width:1500px !important;gap:var(--r5-gap) !important;padding:var(--r5-pad) 0 !important;}
  /* Fleet: switch, availability, hint and actions consume one compact toolbar area. */
  html:root body .nvu-fleet-assets-switch {max-width:330px !important;min-height:var(--r5-control) !important;margin:0 0 var(--r5-gap) !important;}
  html:root body .nvu-fleet-assets-switch button {min-height:28px !important;padding:3px 8px !important;font-size:var(--r5-copy) !important;}
  html:root body .nvu-fleet-tab > * + * {margin-top:var(--r5-gap) !important;}
  html:root body .nvu-fleet-tab > .nvu-fleet-available {position:static !important;inset:auto !important;height:auto !important;margin:0 !important;min-height:0 !important;}
  html:root body .nvu-fleet-folders {display:grid !important;grid-template-columns:minmax(0,1fr) auto !important;align-items:center !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-fleet-folders > * {grid-column:1/-1;min-width:0;margin:0 !important;}
  html:root body .nvu-fleet-folders > .nvu-fleet-hint {grid-column:1 !important;padding:var(--r5-pad) !important;font-size:var(--r5-copy) !important;line-height:1.35;}
  html:root body .nvu-fleet-folders > .nvu-fleet-actions {grid-column:2 !important;justify-content:flex-end;gap:5px !important;}
  html:root body .nvu-fleet-actions > button {min-height:var(--r5-control) !important;height:auto !important;padding:5px 9px !important;font-size:var(--r5-copy) !important;}
  html:root body .nvu-fleet-folder > * + * {margin-top:var(--r5-gap) !important;}
  html:root body .nvu-fleet-folder-head {padding:5px 9px !important;}
  html:root body .nvu-fleet-assets {display:grid !important;grid-template-columns:repeat(auto-fill,minmax(min(100%,205px),1fr)) !important;align-items:start !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-fleet-asset-card {width:100% !important;max-width:320px !important;height:auto !important;min-width:0;align-self:start;}
  html:root body .nvu-fleet-asset-card > div {padding:var(--r5-pad) !important;}
  html:root body .nvu-fleet-asset-card h3 {font-size:clamp(12px,2dvh,15px) !important;line-height:1.25;overflow-wrap:anywhere;}
  html:root body .nvu-fleet-asset-card button {min-width:32px !important;min-height:32px !important;padding:5px !important;}
  /* Reports: compact filters, bounded cards and real carousel preserved. */
  html:root body .nvu-company-reports-inner {max-width:1440px !important;gap:var(--r5-gap) !important;padding:0 !important;}
  html:root body .nvu-company-reports-heading {min-height:0 !important;margin:0 !important;padding:0 !important;}
  html:root body .nvu-company-reports-controls {gap:var(--r5-gap) !important;}
  html:root body .nvu-company-reports-toggle {display:flex !important;width:auto !important;flex:0 1 auto !important;max-width:100% !important;gap:4px !important;}
  html:root body .nvu-company-reports-toggle > button {width:auto !important;min-width:0 !important;min-height:var(--r5-control) !important;height:auto !important;padding:4px 10px !important;font-size:var(--r5-copy) !important;}
  html:root body .nvu-company-reports-history-title {margin:0 0 var(--r5-gap) !important;}
  html:root body .nvu-company-reports-history-title h2 {font-size:clamp(13px,2.2dvh,16px) !important;}
  html:root body .nvu-company-reports-list:not(:has(.nvu-report-carousel)) {grid-template-columns:repeat(auto-fill,minmax(min(100%,250px),1fr)) !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-company-reports-list > * {min-width:0;max-width:420px;}
  html:root body .nvu-company-reports-list > .nvu-report-carousel {max-width:none;grid-column:1/-1;}
  html:root body .nvu-company-reports-notice {padding:var(--r5-pad) !important;font-size:var(--r5-copy) !important;}
  /* Assignment: two columns, compact real fields, picker has one scroll area. */
  html:root body .nvu-assignment-page {padding:var(--r5-pad) !important;min-height:0 !important;}
  html:root body .nvu-assignment-panel {max-width:1000px !important;}
  html:root body .nvu-assignment-heading {display:grid !important;grid-template-columns:40px minmax(0,1fr) !important;align-items:center;column-gap:10px;padding:var(--r5-pad) 48px var(--r5-pad) var(--r5-pad) !important;text-align:left !important;}
  html:root body .nvu-assignment-heading .nvu-assignment-hero {grid-row:1/span 2;display:flex !important;width:36px !important;height:36px !important;margin:0 !important;}
  html:root body .nvu-assignment-heading :is(h1,h2) {font-size:var(--r5-title) !important;line-height:1.2;}
  html:root body .nvu-assignment-heading p {margin:2px 0 0 !important;max-width:none !important;font-size:var(--r5-copy) !important;line-height:1.3;}
  html:root body .nvu-assignment-content {display:grid !important;grid-template-columns:repeat(2,minmax(0,1fr)) !important;gap:var(--r5-gap) !important;padding:var(--r5-pad) !important;}
  html:root body .nvu-assignment-content > :not(.nvu-assignment-field) {grid-column:1/-1;}
  html:root body .nvu-assignment-field h2 {font-size:13px !important;margin:0 0 4px !important;}
  html:root body .nvu-assignment-select {min-height:var(--r5-control) !important;padding:7px 10px !important;gap:8px;}
  html:root body .nvu-assignment-drivers {padding-top:var(--r5-gap) !important;}
  html:root body .nvu-assignment-driver-list {grid-template-columns:repeat(auto-fill,minmax(min(100%,220px),1fr)) !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-assignment-driver {min-height:44px !important;padding:6px 9px !important;gap:8px;}
  html:root body .nvu-assignment-footer {padding:var(--r5-pad) !important;}
  html:root body .nvu-assignment-footer > p {margin:0 0 var(--r5-gap) !important;}
  html:root body .nvu-assignment-button {min-height:var(--r5-control) !important;padding:6px 10px !important;}
  html:root body .nvu-assign-picker-overlay {--assignment-header-offset:var(--nvu-content-top,44px) !important;padding:var(--r5-pad) !important;}
  html:root body .nvu-assign-picker-dialog {width:100% !important;max-width:820px !important;max-height:100% !important;min-height:0 !important;}
  html:root body .nvu-assign-picker-list {min-height:0 !important;overflow-y:auto !important;}
  html:root body .nvu-assignment-folder-cards {grid-template-columns:repeat(auto-fill,minmax(min(100%,260px),1fr)) !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-assignment-choice {min-height:46px !important;padding:7px 9px !important;}
  html:root body .nvu-assignment-picker-footer {padding:var(--r5-pad) !important;}
  /* Chat: bounded conversation cards, message region fills useful height. */
  html:root body .nvu-chat-page:not(.nvu-chat-thread-page) .nvu-chat-list {display:grid !important;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr)) !important;gap:var(--r5-gap) !important;align-items:start;}
  html:root body .nvu-chat-list > li {min-width:0;max-width:430px;}
  html:root body .nvu-chat-thread-row {padding:var(--r5-pad) !important;gap:8px !important;}
  html:root body .nvu-chat-thread-page .nvu-central-stack {display:flex !important;flex-direction:column !important;max-width:1000px !important;height:calc(var(--nvu-content-height,100dvh) - 16px) !important;min-height:220px !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-chat-thread-page .nvu-chat-messages {flex:1 1 0 !important;min-height:64px !important;max-height:none !important;overflow-y:auto !important;}
  html:root body .nvu-chat-thread-page :is(.nvu-chat-thread-head,.nvu-chat-composer) {flex-shrink:0;padding:var(--r5-pad) !important;}
  /* Trips: use extra columns rather than stretch receipt cards. */
  html:root body .nvu-trip-history-list {display:grid !important;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr)) !important;align-items:start !important;gap:var(--r5-gap) !important;}
  html:root body .nvu-trip-history-list > :not(.nvu-trip-card) {grid-column:1/-1;}
  html:root body .nvu-trip-history-list > .nvu-trip-card {max-width:460px !important;min-width:0;align-self:start;height:auto !important;padding:var(--r5-pad) !important;}
  html:root body .nvu-trip-card-top {gap:5px;padding-bottom:4px !important;}
  html:root body .nvu-trip-card-meta {padding-block:4px !important;}
  html:root body .nvu-trip-card-foot {gap:5px;margin-top:4px !important;padding-top:5px !important;flex-wrap:wrap;}
  html:root body .nvu-trip-card-actions {flex-wrap:wrap;gap:4px;}
  /* Senior: compact two-dimensional request list, scrollable review body. */
  html:root body .nvu-senior-page {max-width:1320px !important;padding:var(--r5-pad) !important;}
  html:root body .nvu-senior-page > * + * {margin-top:var(--r5-gap) !important;}
  html:root body .nvu-senior-summary > button {padding:var(--r5-pad) !important;gap:8px;}
  html:root body .nvu-senior-summary strong {font-size:clamp(19px,3.5dvh,25px) !important;}
  html:root body .nvu-senior-search {height:var(--r5-control) !important;}
  html:root body .nvu-senior-registration-list {display:grid !important;grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr)) !important;align-items:start;gap:var(--r5-gap) !important;}
  html:root body .nvu-senior-registration-row {padding:var(--r5-pad) var(--r5-pad) 0 !important;max-width:460px;}
  html:root body .nvu-senior-registration-open {padding-bottom:6px !important;}
  html:root body .nvu-senior-registration-footer {min-height:28px !important;padding:4px 0 !important;}
  html:root body .nvu-senior-review-header {min-height:var(--nvu-app-bar) !important;padding:3px var(--r5-pad) !important;}
  html:root body .nvu-senior-review-scroll {padding:var(--r5-pad) !important;}
  html:root body .nvu-senior-review-content {max-width:1000px !important;}
  html:root body .nvu-senior-review-footer {padding:var(--r5-pad) !important;}
  html:root body .nvu-senior-review-footer button {min-height:var(--r5-control) !important;}
  /* Core: avoid fixed desktop heights on short windows. Preserve existing panels. */
  .nvu-current-op-page .nvu-current-op {height:auto !important;min-height:0 !important;align-items:start !important;}
  .nvu-current-op-page :is(.nvu-current-op-side,.nvu-landscape-panel-body) {min-width:0 !important;min-height:0 !important;}
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results {display:grid !important;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr) !important;align-items:start !important;gap:var(--r5-gap) !important;}
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results > .nvu-gamer-top {grid-column:1 !important;grid-row:1 !important;}
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results > .nvu-gamer-board {grid-column:2 !important;grid-row:1 !important;max-height:calc(var(--nvu-content-height,100dvh) - 96px) !important;overflow-y:auto !important;}
 }
 @media (orientation:landscape) and (max-width:700px) {
  html:root body .nvu-central-page .nvu-workspace-page-heading {grid-template-columns:minmax(0,1fr) !important;}
  html:root body .nvu-fleet-folders {grid-template-columns:minmax(0,1fr) !important;}
  html:root body .nvu-fleet-folders > :is(.nvu-fleet-hint,.nvu-fleet-actions) {grid-column:1 !important;}
  html:root body .nvu-assignment-content {grid-template-columns:minmax(0,1fr) !important;}
 }
}
`;
await fs.writeFile(path,'@layer r5-preview, adaptive-workspace, horizontal-a3;\n'+base+'\n'+css);
console.log('R5 frontend density proposal applied to temporary checkout only');
