import fs from 'node:fs/promises';
// R4 is an incremental, isolated proposal on top of R3. No backend changes.
const path='src/styles/AdaptiveWorkspace.css';
const original=await fs.readFile(path,'utf8');
if(!original.includes('R3 preview only'))throw Error('Apply R3 baseline first');
if(original.includes('R4 isolated proposal'))throw Error('R4 already applied');
await fs.appendFile(path,String.raw`
/* R4 isolated proposal: shared geometry and legacy surface harmonization. */
@media (orientation: landscape) {
 html:root body {
  --r4-gap:clamp(10px,1.25vw,22px);
  --r4-pad:clamp(10px,1.4vw,24px);
  --r4-radius:14px;
 }
 /* No negative offset or absolute edit/delete controls in fleet cards. */
 html:root body .nvu-fleet-assets-switch {
  width:min(100%,380px) !important;height:auto !important;min-height:38px !important;
  margin:0 0 8px !important;
 }
 html:root body .nvu-fleet-tab > .nvu-fleet-available {
  position:static !important;top:auto !important;height:auto !important;
  margin:0 !important;pointer-events:auto !important;flex-wrap:wrap;
 }
 html:root body .nvu-fleet-folders {
  display:grid !important;grid-template-columns:minmax(0,1fr) !important;
  align-items:start !important;gap:var(--r4-gap) !important;
 }
 html:root body .nvu-fleet-folders > :is(.nvu-fleet-hint,.nvu-fleet-actions) {grid-column:1/-1 !important;}
 html:root body .nvu-fleet-actions {display:flex !important;flex-wrap:wrap;gap:8px !important;}
 html:root body .nvu-fleet-assets {
  display:grid !important;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr)) !important;
  align-items:start !important;gap:var(--r4-gap) !important;
 }
 html:root body .nvu-fleet-asset-card {min-width:0;max-width:460px;width:100%;height:auto !important;border-radius:var(--r4-radius) !important;box-shadow:none !important;}
 html:root body .nvu-fleet-asset-card > div {padding:12px !important;}
 html:root body .nvu-fleet-asset-card > div > div {margin:0 !important;gap:8px;align-items:center !important;}
 html:root body .nvu-fleet-asset-tools {position:static !important;flex:0 0 auto;gap:4px !important;}
 html:root body .nvu-fleet-asset-card h3 {padding-right:0 !important;white-space:normal;overflow-wrap:anywhere;}
 html:root body .nvu-fleet-asset-card button {min-width:36px;min-height:36px;padding:7px !important;}
 html:root body .nvu-fleet-asset-card :is([data-nvu-fleet-vehicle-icon],.h-10.w-10) {width:36px;height:36px;border-radius:10px;}
 html:root body .nvu-fleet-hint {background:var(--nvu-surface) !important;border-color:var(--nvu-line) !important;color:var(--nvu-muted) !important;border-radius:12px !important;}
 html:root body .nvu-fleet-actions > button {background:var(--nvu-surface) !important;border:1px solid var(--nvu-line) !important;color:var(--nvu-text) !important;box-shadow:none !important;}
 /* Reports: retain carousel controls and data; avoid oversized toggles. */
 html:root body .nvu-company-reports {min-height:0 !important;background:transparent !important;padding-bottom:var(--r4-pad) !important;}
 html:root body .nvu-company-reports-inner {max-width:1440px !important;min-width:0;gap:var(--r4-gap) !important;padding-inline:var(--r4-pad) !important;}
 html:root body .nvu-company-reports-controls {display:flex !important;flex-wrap:wrap;align-items:center;gap:12px !important;}
 html:root body .nvu-company-reports-controls > * {margin:0 !important;}
 html:root body .nvu-company-reports-toggle {width:min(100%,380px);flex:1 1 260px;max-width:380px;}
 html:root body .nvu-company-reports-toggle button {min-width:0;min-height:40px !important;white-space:normal;}
 html:root body .nvu-company-reports-history {margin-top:0 !important;min-width:0;}
 html:root body .nvu-company-reports-list:not(:has(.nvu-report-carousel)) {display:grid !important;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr)) !important;align-items:start !important;gap:var(--r4-gap) !important;}
 html:root body .nvu-company-reports-list > * {min-width:0;margin:0 !important;}
 html:root body .nvu-company-report-card {height:auto !important;border-radius:var(--r4-radius) !important;box-shadow:none !important;}
 html:root body .nvu-company-reports-notice {margin:0 !important;}
 /* Assignment: real form, same order; use available width without stretching controls. */
 html:root body .nvu-assignment-page {padding:var(--r4-pad) !important;min-height:0 !important;}
 html:root body .nvu-assignment-panel {max-width:1080px !important;}
 html:root body .nvu-assignment-heading {padding:16px 48px 12px !important;}
 html:root body .nvu-assignment-hero {margin-bottom:8px !important;}
 html:root body .nvu-assignment-content {grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--r4-gap) !important;padding:var(--r4-pad) !important;}
 html:root body .nvu-assignment-content > :not(.nvu-assignment-field) {grid-column:1/-1;min-width:0;}
 html:root body .nvu-assignment-driver-list {grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));align-items:start;}
 html:root body .nvu-assignment-footer {padding:var(--r4-pad) !important;}
 html:root body .nvu-assignment-footer-actions {max-width:560px;margin-left:auto;}
 html:root body .nvu-assign-picker-dialog {max-width:min(760px,100%) !important;}
 /* Chat: message area uses height; keep composer in flow and reachable. */
 html:root body .nvu-chat-thread-page .nvu-central-stack {max-width:1100px !important;min-width:0;}
 html:root body .nvu-chat-thread-page .nvu-chat-messages {min-height:100px !important;max-height:max(100px,calc(100dvh - 230px)) !important;overflow-y:auto;}
 html:root body .nvu-chat-thread-page .nvu-chat-bubble {max-width:min(84%,640px);overflow-wrap:anywhere;}
 html:root body .nvu-chat-composer {min-width:0;}
 html:root body .nvu-chat-composer :is(input,textarea) {min-width:0;}
 /* Senior review: wider readable form, same controls and scroll ownership. */
 html:root body .nvu-senior-review-content,html:root body .nvu-senior-review-footer > div {max-width:820px !important;}
 html:root body .nvu-senior-review-scroll {padding:var(--r4-pad) !important;}
 html:root body .nvu-senior-review-header {flex-wrap:wrap;}
 /* Trip list: preserve filters and expanded card content, no equal-height stretching. */
 html:root body .nvu-trip-history-header,html:root body .nvu-trip-history-header > div:first-child {flex-wrap:wrap;}
 html:root body .nvu-trip-history-list {grid-template-columns:repeat(2,minmax(0,1fr)) !important;align-items:start !important;gap:var(--r4-gap) !important;}
 html:root body .nvu-trip-history-list > .nvu-trip-card {min-width:0;align-self:start;height:auto !important;}
 html:root body .nvu-trip-history-period-options > div {flex-wrap:wrap;}
 @media (max-width:760px) {
  html:root body .nvu-assignment-content {grid-template-columns:minmax(0,1fr);}
  html:root body .nvu-trip-history-list {grid-template-columns:minmax(0,1fr) !important;}
 }
}
`);
console.log('R4 isolated frontend geometry applied');
