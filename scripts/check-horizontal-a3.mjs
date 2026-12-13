import assert from "node:assert/strict";

// Real routes, with the same offline fixture stores as the portrait checks.
export async function checkHorizontal(page, driver) {
  await page.evaluate(()=>{const shell=document.querySelector('.nvu-workspace-shell');shell.dataset.a3WasNative=String(shell.classList.contains('nvu-native-android'))});
  for (const [width, height] of [[915,412],[1440,810],[1024,768],[740,360],[640,320]]) {
    await page.setViewportSize({width,height});
    await page.locator(".a3-actions-row").waitFor();
    await page.evaluate(() => document.fonts.ready);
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
        sameRow: rail.height > rail.width && rail.left >= right.right + 4 && Math.abs(left.top - right.top) < 2 && left.right < right.left,
        visible: left.height > 80 && right.right <= rail.left && row.getBoundingClientRect().bottom <= innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nvu-safe-bottom")) || 0) + 1,
        headingFont: getComputedStyle(document.querySelector(driver ? ".a3-title" : ".nvu-workspace-page-title h1")).fontStretch,
        actions: row.children.length, overflow: document.scrollingElement.scrollHeight - innerHeight,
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
    assert(await drawer.evaluate(el => el.clientWidth < innerWidth * .31 && el.scrollHeight <= el.clientHeight + 1));
    await drawer.locator(".a3-close").click();
    await page.locator(".a3-job").click();
    const start = page.locator(".nvu-current-op-page .nvu-driver-start-work");
    await start.waitFor();
    // R2 uses the approved neutral button without the former A3 reflection.
    const startStyle = await start.evaluate(el => {
      const cs = getComputedStyle(el), reflection = getComputedStyle(el, "::after");
      return { background: cs.backgroundColor, color: cs.color,
        reflection: reflection.display, animation: reflection.animationName };
    });
    assert.deepEqual(startStyle, { background: "rgb(37, 43, 48)", color: "rgb(255, 255, 255)",
      reflection: "none", animation: "none" });
    assert(await start.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    const media = page.locator(".nvu-current-op-media");
    const mediaBefore = await media.boundingBox();
    const mediaContent = await media.innerHTML();
    const startBefore = await start.boundingBox();
    await page.getByRole("button", { name: "Mostrar convite do assistente PRO" }).click();
    const invite = page.getByRole("region", { name: "Convite do assistente PRO" });
    await invite.waitFor();
    assert(await invite.evaluate(el => Boolean(el.closest(".nvu-current-op-side"))), "PRO stays in the right column");
    assert.deepEqual(await media.boundingBox(), mediaBefore, "PRO must preserve the left column geometry");
    assert.equal(await media.innerHTML(), mediaContent, "PRO must preserve the left column controls");
    const inviteBox = await invite.boundingBox(), startWithInvite = await start.boundingBox();
    assert(inviteBox.y + inviteBox.height <= startWithInvite.y + 1, "PRO stays above Start Work");
    assert(Math.abs(startWithInvite.y - startBefore.y) <= 1, "Start Work remains in place");
    await page.getByRole("button", { name: "Fechar convite PRO" }).click();
    await invite.waitFor({ state: "detached" });
    await page.getByRole("progressbar", { name: "Progresso da operação" }).waitFor();
    await page.getByRole("button", { name: "Mostrar convite do assistente PRO" }).click();
    await page.setViewportSize({width:412,height:915});
    await page.locator(".nvu-current-op-page").waitFor({state:"detached"});
    await page.getByTestId("current-operation-back").waitFor();
    await page.setViewportSize({width:915,height:412});
    await start.waitFor();
    assert.equal(await invite.count(), 0, "Returning from portrait resets the PRO invitation");
    await page.locator(".nvu-current-back button").click();
    await page.locator(".a3-job").waitFor();
  }
}
