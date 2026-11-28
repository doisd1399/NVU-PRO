import assert from "node:assert/strict";
import path from "node:path";
import { BASE } from "./harness.mjs";

export const bodyText = async page => (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
export async function enterRole(page, label) { await page.getByRole("button", { name: new RegExp(label, "i") }).first().click(); await page.waitForURL(/\/(admin|driver)\//, { timeout: 30_000 }); await page.waitForTimeout(1500); }
export async function go(page, url, wait = 1500) { await page.goto(`${BASE}${url}`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(wait); }
/** Navegação interna sem recarregar (como um toque no app): usa o roteador. */
export async function pushRoute(page, url, state) {
  await page.evaluate(({ url, state }) => { history.pushState({ usr: state ?? null, key: Math.random().toString(36).slice(2, 8), idx: (history.state?.idx ?? 0) + 1 }, "", url); window.dispatchEvent(new PopStateEvent("popstate")); }, { url, state });
  await page.waitForTimeout(800);
}
export async function waitText(page, pattern, timeout = 25_000) { await page.waitForFunction(source => new RegExp(source, "i").test(document.body.innerText), pattern instanceof RegExp ? pattern.source : String(pattern), { timeout }); }
export async function imageLoaded(locator) { return locator.evaluate(img => img.complete && img.naturalWidth > 0); }
export async function expandRankingFilters(page) {
  const toggle = page.locator('[aria-controls="ranking-gamer-filter-body"]').first();
  if (await toggle.count() && (await toggle.getAttribute("aria-expanded")) !== "true") { await toggle.click(); await page.waitForTimeout(300); }
}
export function makeRunner(onFail) {
  const results = [];
  const test = async (name, fn) => {
    const started = Date.now();
    try { await fn(); results.push({ name, ok: true }); console.log(`PASS ${name} (${Date.now() - started} ms)`); }
    catch (error) {
      results.push({ name, ok: false, error: String(error?.stack || error).slice(0, 900) });
      console.error(`FAIL ${name}\n  ${String(error?.message || error).slice(0, 700)}`);
      try { await onFail?.(name); } catch { /* a captura é só diagnóstico */ }
    }
  };
  return { test, results, summary: () => ({ passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, total: results.length }) };
}
export const shot = (dir, page, name) => page.screenshot({ path: path.join(dir, `${name}.png`) });
export { assert };
