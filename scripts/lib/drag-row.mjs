/** Arraste de verdade (mouse), pela alça da linha `from` até o lugar da linha `to`. */
export async function dragRow(page, list, from, to, { touch = false } = {}) {
  const rows = page.getByRole("list", { name: list }).locator(":scope > li");
  // Centraliza e espera a rolagem parar: perto da borda a lista rola sozinha e o destino mudaria.
  await rows.nth(Math.round((from + to) / 2)).evaluate((n) => n.scrollIntoView({ block: "center", behavior: "instant" })); await page.waitForTimeout(80);
  const a = await rows.nth(from).locator("[data-sort-handle]").boundingBox(), b = await rows.nth(to).boundingBox();
  const x = a.x + a.width / 2, y = a.y + a.height / 2, end = b.y + b.height / 2;
  if (touch) {
    const cdp = await page.context().newCDPSession(page), send = (type, py) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: py }] });
    await send("touchStart", y); for (let i = 1; i <= 10; i++) { await send("touchMove", y + ((end - y) * i) / 10); await page.waitForTimeout(16); }
    await page.waitForTimeout(60); await send("touchEnd");
  } else {
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, end, { steps: 10 }); await page.waitForTimeout(60); await page.mouse.up();
  }
  await page.waitForTimeout(260);
}
