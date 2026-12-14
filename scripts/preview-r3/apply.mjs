import fs from 'node:fs/promises';
async function edit(file, pairs){
 let s=await fs.readFile(file,'utf8');
 for(const [a,b] of pairs){if(!s.includes(a))throw Error('Missing preview anchor '+file+': '+a);s=s.replace(a,b);}
 await fs.writeFile(file,s);
}
await edit('src/components/admin/management/ManagementDashboard.tsx',[
 ['function FittedAmount({ children }: { children: string })','function FittedAmount({ children, animate = true }: { children: string; animate?: boolean })'],
 ['<strong ref={ref}><AnimatedMetric value={children} /></strong>','<strong ref={ref}>{animate ? <AnimatedMetric value={children} /> : children}</strong>'],
 ['<FittedAmount key={i}>{amount}</FittedAmount>','<FittedAmount key={i} animate={false}>{amount}</FittedAmount>'],
 ['<AnimatedMetric value={tripCount} />','{tripCount.toLocaleString("pt-BR")}']
]);
await edit('src/pages/RankingGlobal.tsx',[
 ['viewType === "podio" && !horizontalRanking','(viewType === "podio" || horizontalRanking)']
]);
const css='src/styles/AdaptiveWorkspace.css';
await fs.appendFile(css, String.raw`
/* R3 preview only — experimental layout geometry, no new visual identity. */
@layer adaptive-workspace {
 @media (orientation: landscape) {
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-content {
   width:100% !important; max-width:1680px !important; padding-inline:clamp(12px,2vw,32px) !important;
  }
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results {
   display:grid !important; grid-template-columns:minmax(0, .94fr) minmax(0, 1.06fr) !important;
   grid-template-rows:minmax(0,1fr) !important; align-items:stretch !important; gap:clamp(12px,2vw,28px) !important;
  }
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results > .nvu-gamer-top {
   grid-column:1 !important; grid-row:1 !important; min-width:0; min-height:0; align-self:center; margin:0 !important;
  }
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results > .nvu-gamer-board {
   grid-column:2 !important; grid-row:1 !important; min-width:0; min-height:0; overflow-y:auto !important; overflow-x:hidden !important;
  }
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-results > :is([data-testid="ranking-empty-state"],[data-testid="ranking-error-state"],[data-testid="ranking-loading-state"]) {grid-column:1/-1 !important;}
  .nvu-gamer-ranking[data-horizontal="true"] .nvu-premium-podium {max-width:min(660px,100%) !important;}
  .nvu-current-op-page .nvu-current-op-side, .nvu-current-op-page .nvu-current-op-panel {overflow-x:hidden !important;}
  .nvu-workspace-shell .nvu-driver-dock {overflow-x:hidden !important;}
  @media (max-height:520px) {
   .nvu-gamer-ranking[data-horizontal="true"] .nvu-gamer-top-title {margin-bottom:2px !important;}
   .nvu-gamer-ranking[data-horizontal="true"] .nvu-podium-scene {padding-top:3px !important;}
   .nvu-gamer-ranking[data-horizontal="true"] .nvu-podium-slot {--podium-photo-size:clamp(44px,15cqw,72px);--podium-base-height:clamp(42px,15cqw,66px);}
   .nvu-gamer-ranking[data-horizontal="true"] .nvu-podium-gold {--podium-photo-size:clamp(50px,17cqw,84px);--podium-base-height:clamp(48px,17cqw,76px);}
  }
  @media (min-width:1100px) and (min-height:600px) {
   :root {--a3-row:clamp(280px,calc(var(--nvu-content-height)*.49),560px) !important;--a3-foot:clamp(56px,calc(var(--nvu-content-height)*.105),100px) !important;--a3-gap:clamp(14px,1.5vw,28px) !important;}
   .nvu-workspace-shell :is(.nvu-profile-cover-stack,.nvu-central-stack) {
    width:100% !important; max-width:1680px !important; margin-inline:auto !important; left:auto !important;
    padding-inline:clamp(14px,2vw,32px) !important; box-sizing:border-box !important;
   }
   .nvu-workspace-shell .nvu-native-content,.nvu-workspace-shell .nvu-route-content {max-width:100% !important;}
   .nvu-workspace-shell :is(.b2p-page,.nvu-rewards-page,.nvu-wallet-page,.nvu-active-jobs-page) {max-width:1680px !important;}
   .nvu-workspace-shell .arena > :is(.arena-main,.arena-top,.arena-brand) {max-width:1480px !important;}
   .nvu-current-op-page .nvu-current-op {height:clamp(420px,calc(var(--nvu-content-height)*.69),760px) !important; min-height:0 !important;}
   :is(#nvu-profile-floating-menu,#nvu-admin-floating-menu) .nvu-profile-logout-button {margin:0 !important;align-self:stretch !important;position:sticky !important;bottom:0 !important;}
  }
 }
}
`);
console.log('Experimental frontend patch applied to CI checkout only.');
