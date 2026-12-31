/** Screenshots every built screen. Usage: node scripts/shots.mjs [baseUrl] */
import { firefox } from "playwright";
import { mkdirSync } from "node:fs";
import os from "node:os";

const base = process.argv[2] ?? "http://localhost:8787";
const dest = `${os.homedir()}/Desktop/Payment_Orchestration_Platform_2026-12/Reports/p8_8.2`;
mkdirSync(dest, { recursive: true });

const screens = ["overview:/", "payments:/payments", "detail:/payments/pay_c29nc000ffj",
  "refunds:/refunds", "providers:/providers", "keys:/keys", "webhooks:/webhooks",
  "team:/team", "routing-rules:/orchestration/routing-rules"];

const browser = await firefox.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1500 } });
const page = await ctx.newPage();

for (const entry of screens) {
  const [name, path] = entry.split(":");
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${dest}/P8_8.2_${name}_2026-12-08.png`, fullPage: true });
  console.log("saved", name);
}
await browser.close();
