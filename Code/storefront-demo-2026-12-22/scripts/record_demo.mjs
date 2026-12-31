import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire("/Users/vishvaspatel/Desktop/Payment_Orchestration_Platform_2026-12/Code/platform/apps/console/package.json");
const { chromium } = require("playwright");

const CONSOLE = process.env.NELABS_CONSOLE_URL || "http://127.0.0.1:8787";
const STORE = process.env.STOREFRONT_URL || "http://127.0.0.1:9090";
const REPORT_DIR = "/Users/vishvaspatel/Desktop/Payment_Orchestration_Platform_2026-12/Reports/storefront_UPI_integration_demo_2026-12-22";
const rawDir = path.join(REPORT_DIR, "raw-recording");
fs.mkdirSync(rawDir, { recursive: true });

const sleep = (page, ms) => page.waitForTimeout(ms);

async function installOverlay(page) {
  await page.evaluate(() => {
    if (window.__demoOverlay) return;
    window.__demoOverlay = true;
    const style = document.createElement("style");
    style.id = "demo-overlay-style";
    style.textContent = `
      #demo-caption {
        position: fixed; left: 26px; bottom: 22px; z-index: 2147483646;
        display: flex; align-items: flex-start; gap: 10px;
        background: rgba(15, 23, 42, .93); color: #FFFFFF;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
        font-size: 13.5px; line-height: 1.42; font-weight: 500;
        border: 1px solid rgba(255,255,255,.16); border-radius: 12px;
        padding: 10px 14px 10px 11px; max-width: 800px;
        box-shadow: 0 12px 30px -12px rgba(0,0,0,.45);
        pointer-events: none; letter-spacing: .005em;
      }
      #demo-caption .demo-step {
        flex: 0 0 auto; background: #2563EB; color: #fff; font-weight: 750;
        font-size: 10px; letter-spacing: .06em; padding: 3px 6px; border-radius: 5px; margin-top: 1px;
      }
      #demo-cursor {
        position: fixed; left: 720px; top: 450px; width: 20px; height: 20px;
        margin-left: -10px; margin-top: -10px; border-radius: 50%;
        border: 2px solid rgba(255,255,255,.96); background: rgba(37, 99, 235, .55);
        box-shadow: 0 2px 10px rgba(0,0,0,.4); z-index: 2147483647;
        pointer-events: none; transition: width .09s ease, height .09s ease, margin .09s ease, background .09s ease;
      }
      #demo-cursor.is-down { width: 30px; height: 30px; margin-left: -15px; margin-top: -15px; background: rgba(37,99,235,.35); }
      #demo-cursor::after { content: ""; position: absolute; inset: 4px; border-radius: 50%; background: rgba(255,255,255,.9); }
    `;
    document.head.appendChild(style);
    const cursor = document.createElement("div");
    cursor.id = "demo-cursor";
    document.body.appendChild(cursor);
    const cap = document.createElement("div");
    cap.id = "demo-caption";
    document.body.appendChild(cap);
    window.addEventListener("mousemove", (e) => {
      cursor.style.left = `${e.clientX}px`;
      cursor.style.top = `${e.clientY}px`;
    }, true);
    window.addEventListener("mousedown", () => cursor.classList.add("is-down"), true);
    window.addEventListener("mouseup", () => cursor.classList.remove("is-down"), true);
  });
}

async function caption(page, step, text) {
  await installOverlay(page);
  await page.evaluate(([s, t]) => {
    const el = document.getElementById("demo-caption");
    if (!el) return;
    el.innerHTML = `<span class="demo-step">${s}</span><span>${t}</span>`;
  }, [step, text]);
}

async function moveTo(page, locator, pause = 280) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(260);
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no bounding box: " + String(locator));
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height / 2, 60);
  await page.mouse.move(x, y, { steps: 16 });
  await page.waitForTimeout(pause);
  return { x, y, box };
}

async function clickLocator(page, locator, pause = 380) {
  await moveTo(page, locator, 240);
  await page.mouse.down();
  await page.waitForTimeout(110);
  await page.mouse.up();
  await page.waitForTimeout(pause);
}

async function go(page, url) {
  await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
  await installOverlay(page);
}

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--hide-scrollbars", "--force-device-scale-factor=1", "--font-render-hinting=medium"],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  recordVideo: { dir: rawDir, size: { width: 1440, height: 900 } },
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await context.newPage();
page.setDefaultTimeout(20000);
const errors = [];
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text().slice(0, 220)); });

console.log("1 intro");
await go(page, `${STORE}/intro.html`);
await sleep(page, 4600);

console.log("2 console login");
await go(page, `${CONSOLE}/login`);
await sleep(page, 900);
await caption(page, "01 · CONNECT", "Sign in to the Nelabs console with the demo Owner account.");
await sleep(page, 700);
await clickLocator(page, page.locator(".auth-role-owner").first());
await page.waitForFunction(() => !document.querySelector(".auth-panel"), null, { timeout: 15000 });
await sleep(page, 1600);
await caption(page, "01 · CONNECT", "Nelabs workspace is open — ready to configure the merchant checkout.");
await sleep(page, 1900);

console.log("3 checkout studio");
await go(page, `${CONSOLE}/checkout-studio`);
await sleep(page, 1100);
await caption(page, "02 · CONNECT", "Checkout Studio: choose the E-commerce setup so UPI is enabled for online checkout.");
await sleep(page, 700);
const ecomCard = page.locator(".setup-card", { hasText: "E-commerce setup" }).first();
await ecomCard.scrollIntoViewIfNeeded();
await sleep(page, 500);
await clickLocator(page, ecomCard.locator(".setup-card-select").first(), 800);
const useBtn = page.locator('button[aria-label="Activate setup E-commerce setup from cards"]').first();
if (await useBtn.count()) {
  await useBtn.scrollIntoViewIfNeeded();
  await sleep(page, 350);
  await caption(page, "02 · CONNECT", "Activate the E-commerce setup for online checkout.");
  await clickLocator(page, useBtn, 1500);
}
await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
await sleep(page, 1000);
await caption(page, "02 · CONNECT", "E-commerce setup active — checkout preview shows UPI, Card and other customer options.");
await sleep(page, 2500);

console.log("4 api docs");
await go(page, `${CONSOLE}/developers/docs`);
await sleep(page, 900);
await caption(page, "03 · INTEGRATE", "Connect the storefront through the Nelabs API — API keys stay server-side.");
const codeBlock = page.locator("pre").first();
await moveTo(page, codeBlock, 500).catch(() => {});
await sleep(page, 2400);

console.log("5 upi collections");
await go(page, `${CONSOLE}/connectors/upi-adapter`);
await sleep(page, 1000);
await caption(page, "04 · CONNECT UPI", "UPI collections uses the merchant's own UPI ID — funds go directly to the merchant's bank.");
const upiRow = page.locator("tbody tr, .vpa-row, table tr").filter({ hasText: "nelabs.collect@okhdfcbank" }).first();
await moveTo(page, upiRow, 500).catch(() => {});
await sleep(page, 2500);

console.log("6 storefront");
await go(page, `${STORE}/`);
await sleep(page, 600);
await caption(page, "05 · SHOP", "The customer shops on Kalaa & Co. — an independent ecommerce storefront connected to Nelabs.");
await sleep(page, 800);
await moveTo(page, page.locator(".product-info h1").first(), 500);
await sleep(page, 1300);
await clickLocator(page, page.locator("#buyNow").first(), 900);

console.log("7 checkout + UPI");
await caption(page, "06 · CHECKOUT", "Store checkout offers UPI as a payment option, orchestrated by Nelabs.");
await sleep(page, 500);
await moveTo(page, page.locator(".pay-method.is-selected").first(), 500);
await sleep(page, 1100);
const payBtn = page.locator("#payBtn").first();
await payBtn.scrollIntoViewIfNeeded();
await sleep(page, 450);
await moveTo(page, payBtn, 400);
await sleep(page, 1100);
await clickLocator(page, payBtn, 600);
await page.waitForSelector(".qr-wrap svg", { timeout: 20000 });
await sleep(page, 650);
await caption(page, "07 · UPI PAYMENT", "Nelabs creates a UPI payment request — QR, merchant UPI ID, amount and reference.");
await sleep(page, 800);
await moveTo(page, page.locator(".qr-wrap").first(), 500);
await sleep(page, 2300);
await moveTo(page, page.locator(".vpa-row").first(), 350);
await sleep(page, 1000);
const simBtn = page.locator("#simulatePaid").first();
await moveTo(page, simBtn, 450);
await sleep(page, 600);
await caption(page, "08 · DEMO CONFIRMATION", "Demo only: simulate the UPI payment through the labelled manual-confirmation path.");
await sleep(page, 500);
await clickLocator(page, simBtn, 500);
await page.waitForSelector(".success-shell", { timeout: 20000 });
await sleep(page, 700);
await caption(page, "09 · DEMO RESULT", "Order confirmed in the demo storefront — manually marked paid, not verified bank evidence.");
await sleep(page, 900);
await moveTo(page, page.locator(".receipt").first(), 500);
await sleep(page, 1600);
await moveTo(page, page.locator(".demo-disclaimer").first(), 500).catch(() => {});
await sleep(page, 2400);

console.log("8 outro");
await go(page, `${STORE}/outro.html`);
await sleep(page, 4700);

const video = page.video();
await context.close();
await browser.close();
const webmPath = await video.path();
console.log(JSON.stringify({ webmPath, errors }, null, 2));
const outTxt = path.join(REPORT_DIR, "recording_meta.json");
fs.writeFileSync(outTxt, JSON.stringify({ webmPath, errors, recordedAt: new Date().toISOString() }, null, 2));
