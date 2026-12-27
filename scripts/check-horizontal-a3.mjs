import assert from "node:assert/strict";

// Real routes, with the same offline fixture stores as the portrait checks.
export async function checkHorizontal(page, driver) {
  await page.evaluate(()=>{const shell=document.querySelector('.nvu-workspace-shell');shell.dataset.a3WasNative=String(shell.classList.contains('nvu-native-android'))});
  // Telas de toque deitadas com menos de 1024 px; a partir daí a página é a do computador (styles/desktop).
  for (const [width, height] of [[915,412],[1000,600],[1020,690],[740,360],[640,320]]) {
    await page.setViewportSize({width,height});
    await page.locator(".a3-actions-row").waitFor();
    await page.evaluate(() => document.fonts.ready);
    // 1.0.692: list items enter with a short slide; measure the settled layout, not a frame of that entrance.
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => /^nvu-list-enter/.test(a.animationName || "")).map(a => a.finished.catch(() => {}))));
    for (const insets of [null, {top:24,bottom:24,left:28,right:0}, {top:24,bottom:24,left:0,right:28}]) {
    await page.evaluate(insets => {
      const root=document.documentElement;
      root.dataset.nvuRailSide = insets?.left ? "right" : "left";
      for(const side of ["top","bottom","left","right"]){
        if(insets)root.style.setProperty("--nvu-safe-"+side,insets[side]+"px");
        else root.style.removeProperty("--nvu-safe-"+side);
      }
      document.querySelector(".nvu-workspace-shell").classList.toggle("nvu-native-android",!!insets || document.querySelector(".nvu-workspace-shell").dataset.a3WasNative === "true");
    },insets);
    const bounds = await page.evaluate(driver => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const left = box(driver ? ".nvu-cover-image" : ".nvu-central-summary");
      const right = box(driver ? ".a3-job" : ".a3-tracking");
      const rail = box(".nvu-workspace-dock-region nav");
      const row = document.querySelector(".a3-actions-row");
      const simulator = document.querySelector(driver ? ".nvu-cover-simulator" : ".nvu-central-simulator");
      const rect = simulator.getBoundingClientRect();
      return {
        details: innerWidth===640 ? [...document.querySelectorAll(".nvu-central-intro,.nvu-central-summary,.nvu-central-summary-heading,.nvu-central-summary-body,.nvu-central-financial-metrics,.nvu-central-goal,.a3-tracking,.a3-tracking>*,.a3-actions,.a3-actions h2,.a3-actions-row")].map(n=>({c:n.className,h:n.getBoundingClientRect().height,y:n.getBoundingClientRect().y,g:getComputedStyle(n).gap})) : undefined, leftHeight:left.height, rightHeight:right.height, rowBottom:row.getBoundingClientRect().bottom, stack:box(".nvu-profile-cover-stack,.nvu-central-stack").toJSON(), rowVar:getComputedStyle(document.documentElement).getPropertyValue("--a3-row"), sameRow: rail.height > rail.width && rail.left >= right.right + 4 && Math.abs(left.top - right.top) < 2 && left.right < right.left,
        visible: left.height >= Math.min(80, innerHeight * .2) && right.right <= rail.left && row.getBoundingClientRect().bottom <= innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nvu-safe-bottom")) || 0) + 1,
        headingFont: getComputedStyle(document.querySelector(driver ? ".a3-title" : ".nvu-workspace-page-title h1")).fontStretch,
        headerCss: {top:getComputedStyle(document.querySelector(".nvu-native-header,.nvu-admin-header")).top, safe:getComputedStyle(document.documentElement).getPropertyValue("--nvu-safe-top"), scroll:scrollY}, header: box(".nvu-native-header,.nvu-admin-header").toJSON(), shell: box(".nvu-native-shell,.nvu-admin-shell-content").toJSON(), actions: row.children.length, overflow: document.scrollingElement.scrollHeight - innerHeight,
        accessible: simulator.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2))
      };
    },driver);
    const info = JSON.stringify({width,height,insets,bounds});
    assert(bounds.sameRow && bounds.visible && bounds.overflow <= 2 && bounds.accessible, info);
    assert.equal(bounds.actions, driver ? 6 : 8, info);
    assert.equal(bounds.headingFont,"78%",info);
    }
    await page.evaluate(()=>{
      const shell=document.querySelector(".nvu-workspace-shell");shell.classList.toggle("nvu-native-android",shell.dataset.a3WasNative === "true");
      for(const s of ["top","bottom","left","right"])document.documentElement.style.removeProperty("--nvu-safe-"+s);
      delete document.documentElement.dataset.nvuRailSide;
    });
  }
  await page.setViewportSize({width:915,height:412});
  await page.waitForTimeout(180);
  if (driver) {
    await page.locator(".nvu-native-menu-button").click();
    const drawer = page.locator("#nvu-profile-floating-menu");
    await drawer.locator(".a3-close").waitFor();
    assert(await drawer.evaluate(el => el.clientWidth < innerWidth * .36 && el.scrollWidth <= el.clientWidth + 1 && getComputedStyle(el).overflowY === "auto"));
    await drawer.locator(".a3-close").click();
    await page.locator(".a3-job").click();
    const start = page.locator(".nvu-current-op-page .nvu-driver-start-work");
    await start.waitFor();
    // Keep the neutral fill and use the same reflection as the portrait button.
    const startStyle = await start.evaluate(el => {
      const cs = getComputedStyle(el), reflection = getComputedStyle(el, "::after");
      return { background: cs.backgroundColor, color: cs.color,
        reflection: reflection.display, animation: reflection.animationName };
    });
    assert.deepEqual(startStyle, { background: "rgb(37, 43, 48)", color: "rgb(255, 255, 255)",
      reflection: "block", animation: "nvu-operation-start-reflection" });
    assert(await start.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    const tools = page.locator(".nvu-current-back .nvu-work-tools");
    assert.equal(await tools.getByRole("button").count(), 2);
    const detail = page.getByTestId("work-detail-panel");
    const queueButton = tools.getByRole("button", {name:"Ver fila operacional"});
    const tripButton = tools.getByRole("button", {name:/Ver histórico de viagens/});
    const toolsBefore = await tools.boundingBox();
    await queueButton.click();
    await detail.getByRole("heading", {name:"Fila operacional",exact:true}).waitFor();
    assert.equal(await page.getByRole("dialog", {name:"Fila operacional"}).count(), 0, "Queue is inline");
    await page.getByTestId("work-completed-results").waitFor();
    assert.equal(await queueButton.getAttribute("aria-pressed"), "true");
    assert.equal(await start.isVisible(), false, "Only the selected panel is visible");
    assert.deepEqual(await tools.boundingBox(), toolsBefore, "Shortcut position is stable");
    await tripButton.click();
    await detail.getByRole("heading", {name:"Viagens da operação",exact:true}).waitFor();
    assert.equal(await page.getByRole("dialog", {name:"Viagens da operação"}).count(), 0, "Trips are inline");
    assert.equal(await tripButton.getAttribute("aria-pressed"), "true");
    await page.getByRole("button", {name:"Voltar ao trabalho atual",exact:true}).click();
    await detail.waitFor({state:"detached"});
    await start.waitFor();
    await page.evaluate(() => window.__scenario({noPhoto:true}));
    await page.getByTestId("vehicle-photo-alert").waitFor();
    await start.click();
    const blocked = page.getByRole("dialog", {name:"Foto do veículo obrigatória"});
    await blocked.waitFor();
    assert.match(await blocked.innerText(), /Adicione a foto do veículo em Trabalho atual para iniciar os trabalhos/);
    assert.equal(await page.locator(".nvu-inline-work-modes").count(),0);
    const file = page.waitForEvent("filechooser");
    await blocked.getByRole("button",{name:"Adicionar foto"}).click();
    await (await file).setFiles([]);
    await page.evaluate(() => window.__scenario({noPhoto:false}));
    await page.getByTestId("vehicle-photo-alert").waitFor({state:"detached"});
    const media = page.locator(".nvu-current-op-media");
    const mediaBefore = await media.boundingBox();
    const mediaContent = await media.innerHTML();
    assert.equal(await page.locator('.nvu-current-op-pro-trigger').count(), 0, 'No separate PRO trigger');
    await start.click();
    const invite = page.locator('.nvu-inline-work-modes');
    await invite.waitFor();
    assert(await invite.evaluate(el => Boolean(el.closest('.nvu-current-op-side'))), 'Modes occupy the current-work information area');
    assert.deepEqual(await media.boundingBox(), mediaBefore, 'Mode selection preserves the left column');
    assert.equal(await media.innerHTML(), mediaContent, 'Mode selection preserves the left controls');
    assert.equal(await invite.locator('[data-testid="work-mode-vehicle-card"]').count(), 0, 'No vehicle duplicated in the chooser');
    assert.equal(await page.getByRole('dialog').count(), 0, 'Horizontal selection is embedded, not a modal');
    await invite.getByRole('button', {name: 'Voltar ao trabalho atual'}).click();
    await invite.waitFor({state:'detached'});
    await page.getByRole('progressbar', {name:'Progresso da operação'}).waitFor();
    await start.click();
    await page.setViewportSize({width:412,height:915});
    await page.locator(".nvu-current-op-page").waitFor({state:"detached"});
    await page.getByTestId("current-operation-back").waitFor();
    await page.setViewportSize({width:915,height:412});
    await start.waitFor();
    assert.equal(await invite.count(), 0, "Returning from portrait resets the PRO invitation");
    await page.getByRole("button",{name:"Voltar ao painel do motorista",exact:true}).click();
    await page.locator(".a3-job").waitFor();
  }
}
