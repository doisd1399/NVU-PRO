import assert from "node:assert/strict";

// Real routes, with the same offline fixture stores as the portrait checks.
export async function checkHorizontal(page, driver) {
  for (const [width, height] of [[915,412],[1440,810],[1024,768],[740,360],[640,320]]) {
    await page.setViewportSize({width,height});
    await page.locator(".a3-actions-row").waitFor();
    await page.evaluate(() => document.fonts.ready);
    const bounds = await page.evaluate(driver => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const left = box(driver ? ".nvu-cover-image" : ".nvu-central-summary");
      const right = box(driver ? ".a3-job" : ".a3-tracking");
      const rail = box(".nvu-workspace-dock-region nav");
      const row = document.querySelector(".a3-actions-row");
      const simulator = document.querySelector(driver ? ".nvu-cover-simulator" : ".nvu-central-simulator");
      const rect = simulator.getBoundingClientRect();
      return {
        sameRow: rail.height > rail.width && rail.right <= left.left && Math.abs(left.top - right.top) < 2 && left.right < right.left,
        visible: left.height > 90 && right.right <= innerWidth && row.getBoundingClientRect().bottom <= innerHeight + 1,
        actions: row.children.length, overflow: document.scrollingElement.scrollHeight - innerHeight,
        accessible: simulator.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2))
      };
    },driver);
    const info = JSON.stringify({width,height,bounds});
    assert(bounds.sameRow && bounds.visible && bounds.overflow <= 2 && bounds.accessible, info);
    assert.equal(bounds.actions, driver ? 6 : 8, info);
  }
  await page.setViewportSize({width:915,height:412});
  if (driver) {
    await page.locator(".nvu-native-menu-button").click();
    const drawer = page.locator("#nvu-profile-floating-menu");
    await drawer.locator(".a3-close").waitFor();
    assert(await drawer.evaluate(el => el.clientWidth < innerWidth * .31 && el.scrollHeight <= el.clientHeight + 1));
    await drawer.locator(".a3-close").click();
    await page.locator(".a3-job").click();
    const start = page.locator(".nvu-current-op-page .nvu-driver-start-work");
    await start.waitFor();
    assert(await start.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await page.setViewportSize({width:412,height:915});
    await page.locator(".nvu-current-op-page").waitFor({state:"detached"});
    await page.getByTestId("current-operation-back").waitFor();
    await page.setViewportSize({width:915,height:412});
    await start.waitFor();
    await page.locator(".nvu-current-back button").click();
    await page.locator(".a3-job").waitFor();
  }
}
