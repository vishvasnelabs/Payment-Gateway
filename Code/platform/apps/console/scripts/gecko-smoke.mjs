/**
 * Smoke test in a Gecko engine.
 *
 * Zen Browser is a Firefox fork, so Chromium is the wrong engine to trust. This
 * drives Playwright's Firefox through every built screen and fails on console
 * errors, horizontal overflow, or missing content — the things that differ between
 * engines rather than between designs.
 *
 *   node scripts/gecko-smoke.mjs            # against http://localhost:5273
 *   BASE=http://localhost:8787 node ...      # against the built app behind the BFF
 */
import { firefox } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:5273";
const SHOTS = process.env.SHOTS ?? "";

const browser = await firefox.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 2100 } });
const page = await ctx.newPage();

const consoleErrors = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(String(e)));

const screens = [
  { name: "overview", path: "/", expect: ".grid-kpi" },
  { name: "payments", path: "/payments", expect: "table" },
  { name: "detail", path: "/payments/pay_c29nc000ffj", expect: ".timeline" },
  { name: "refunds", path: "/refunds", expect: "table" },
  { name: "providers", path: "/providers", expect: "table" },
  { name: "keys", path: "/keys", expect: "table" },
  { name: "webhooks", path: "/webhooks", expect: "table" },
  { name: "team", path: "/team", expect: ".card" },
];

const results = [];

for (const s of screens) {
  await page.goto(`${BASE}${s.path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);

  const found = await page.locator(s.expect).count();
  const facts = await page.evaluate(() => ({
    heading: document.querySelector(".topbar h1")?.textContent ?? null,
    source: document.querySelector(".source")?.textContent ?? null,
    overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    rows: document.querySelectorAll("tbody tr").length,
  }));

  results.push({ screen: s.name, ...facts, expectFound: found > 0 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gecko_${s.name}.png`, fullPage: true });
}

// Narrow viewport: the layout must not fall apart on a laptop half-screen.
await page.setViewportSize({ width: 820, height: 1200 });
await page.goto(`${BASE}/payments`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
const narrow = await page.evaluate(() => ({
  overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
  width: window.innerWidth,
}));

const ua = await page.evaluate(() => navigator.userAgent);
const ok =
  results.every((r) => r.expectFound && !r.overflowX) &&
  !narrow.overflowX &&
  consoleErrors.length === 0;

console.log(JSON.stringify({ engine: ua.split(")")[0] + ")", results, narrow, consoleErrors, ok }, null, 1));
await browser.close();
process.exit(ok ? 0 : 1);
