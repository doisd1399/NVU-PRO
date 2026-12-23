import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import path from "node:path";
const browser = await chromium.launch({
  executablePath: process.env.NVU_CHROMIUM_EXECUTABLE,
  args: ["--no-sandbox"],
});
try {
  for (const base of process.env.NVU_SWIPE_BASE
    ? [process.env.NVU_SWIPE_BASE, "."]
    : ["."]) {
    const result = await build({
      stdin: {
        resolveDir: path.resolve(base),
        loader: "tsx",
        contents: `
import React from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter,Route,Routes} from "react-router-dom";
import {WorkspaceSwipeNavigation} from "./src/components/WorkspaceSwipeNavigation";
import {RetainedWorkspaceOutlet} from "./src/components/common/RetainedWorkspaceOutlet";
import {pagerSettle} from "./src/lib/workspacePager";
window.durations=[pagerSettle(300,0).duration,pagerSettle(120,4).duration];
window.prepared=[];
const load=async (p,id)=>{window.prepared.push(id)};
function Panel(){return <section style={{height:800}}>Aba</section>}
createRoot(document.getElementById("root")).render(<BrowserRouter><WorkspaceSwipeNavigation/><Routes>
<Route path="/admin" element={<main><RetainedWorkspaceOutlet scope="demo" role="admin" preload={load}/></main>}>
{["fleet","history","reports","news"].map(k=><Route key={k} path={k} element={<Panel/>}/>)}</Route></Routes></BrowserRouter>);
`,
      },
      bundle: true,
      write: false,
      format: "iife",
      platform: "browser",
      jsx: "automatic",
      loader: { ".css": "empty" },
      define: {
        "process.env.NODE_ENV": '"production"',
        "import.meta.env.MODE": '"test"',
      },
      plugins: [
        {
          name: "local",
          setup(b) {
            b.onResolve(
              { filter: /context\/AppContext|lib\/routePreload/ },
              (a) => ({ path: a.path, namespace: "mock" }),
            );
            b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
              contents:
                'const user={id:"demo"}; export const useSessionStore=()=>({currentUser:user,activeRole:"admin"}); export const preloadRoute=async()=>{}; export const preloadFleetPanel=async()=>{};',
            }));
          },
        },
      ],
    });
    const page = await browser.newPage({
      viewport: { width: 390, height: 824 },
      hasTouch: true,
    });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (e) => {
      console.error(e);
      errors.push(e.message);
    });
    await page.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<style>body{margin:0}main{position:relative}</style><div id="root"></div>',
      }),
    );
    async function boot(cold = false) {
      await page.goto("http://localhost/admin/history");
      await page.evaluate((cold) => {
        window.__NVU_REAL_BACKGROUND__ = cold;
        if (cold) localStorage.setItem("nvu.perf.background-paused", "1");
        else localStorage.clear();
      }, cold);
      await page.addScriptTag({ content: result.outputFiles[0].text });
      await page.waitForSelector('[data-nvu-active-route="true"]');
      if (!cold)
        await page.waitForSelector("[data-nvu-swipe-page=news]", {
          state: "attached",
        });
      await page.waitForTimeout(70);
    }
    await boot();
    const run = async (dir, twice = false, cancel = false) =>
      page.evaluate(
        ({ dir, twice, cancel }) => {
          const target = document.querySelector(
            "[data-nvu-active-route=true] section",
          );
          function send(type, x, y = 200) {
            const t = new Touch({
              target,
              identifier: 1,
              clientX: x,
              clientY: y,
            });
            target.dispatchEvent(
              new TouchEvent(type, {
                bubbles: true,
                cancelable: true,
                touches:
                  type === "touchend" || type === "touchcancel" ? [] : [t],
                changedTouches: [t],
              }),
            );
          }
          function drag(stop) {
            send("touchstart", 195 - dir * 125);
            send("touchmove", 195 + dir * 125);
            send(stop ? "touchcancel" : "touchend", 195 + dir * 125);
          }
          drag(cancel);
          if (twice) drag(false);
        },
        { dir, twice, cancel },
      );
    const active = () =>
      page.evaluate(
        () =>
          document.querySelector("[data-nvu-active-route=true]").dataset
            .nvuSwipePage,
      );
    const times = [];
    for (let i = 0; i < 8; i++) {
      const start = await page.evaluate(() => performance.now());
      await run(i % 2 ? 1 : -1);
      await page.waitForFunction(
        (id) =>
          document.querySelector("[data-nvu-active-route=true]")?.dataset
            .nvuSwipePage === id,
        i % 2 ? "activity" : "results",
        { timeout: 2000 },
      );
      times.push(
        Math.round((await page.evaluate(() => performance.now())) - start),
      );
    }
    await run(-1, false, true);
    assert.equal(await active(), "activity");
    await run(-1, true);
    if (base === ".")
      await page.waitForSelector('[data-nvu-active-route="true"][data-nvu-swipe-page="news"]');
    else await page.waitForTimeout(600);
    const double = await active();
    if (base === ".") {
      assert.equal(double, "news");
      await run(1, true);
      await page.waitForSelector('[data-nvu-active-route="true"][data-nvu-swipe-page="activity"]');
      assert.equal(await active(), "activity");
      assert.equal(
        await page.locator("[data-nvu-preview],html.nvu-pager-active").count(),
        0,
      );
    }
    await boot(true);
    await run(-1);
    await page.waitForSelector('[data-nvu-active-route="true"][data-nvu-swipe-page="results"]');
    const cold = await page.evaluate(() => ({
      prepared: window.prepared,
      route: location.pathname,
      durations: window.durations,
    }));
    console.log({
      base,
      times,
      median: (times.sort((a, b) => a - b)[3] + times[4]) / 2,
      double,
      cold,
      errors,
    });
    if (base === ".") {
      assert.deepEqual(cold.prepared, ["results"]);
      assert.equal(cold.route, "/admin/reports");
      assert.deepEqual(cold.durations, [150, 90]);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
