import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import request from "supertest";
import { testDatabaseUrl } from "../src/config.js";
import { poolFor, closePool, migrate, truncateAll } from "../src/db.js";
import { merchantRepo } from "../src/repo.js";
import { createApp } from "../src/app.js";
import { seedKey } from "../src/auth.js";
import {
  presetTheme, validateTheme, validateOrderSnapshot, sniffImage, MAX_ASSET_BYTES,
} from "../src/checkout_theme.js";
import { signPayPageToken, verifyPayPageToken } from "../src/pay_token.js";

const url = testDatabaseUrl();
const describeDb = url ? describe : describe.skip;
seedKey("key_theme_owner", "tnt_theme", "owner", "theme owner");
const app = createApp();
const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");

describe("checkout theme schema and order snapshot validation", () => {
  it("accepts every preset template and normalizes a stored theme", () => {
    for (const t of ["minimal", "modern", "premium", "dark"] as const) {
      const r = validateTheme(presetTheme(t), { allowedMethodKeys: ["method:upi"] });
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.theme.template).toBe(t);
    }
  });

  it("rejects invalid colours, low contrast and unavailable payment methods", () => {
    const t = presetTheme("modern");
    t.branding.primaryColor = "blue";
    expect(validateTheme(t).ok).toBe(false);
    const low = presetTheme("modern");
    low.branding.textColor = low.branding.backgroundColor;
    const lowRes = validateTheme(low);
    expect(lowRes.ok).toBe(false);
    if (!lowRes.ok) expect(lowRes.errors.some((e) => e.code === "contrast_too_low")).toBe(true);
    const badMethod = presetTheme("modern");
    badMethod.payment.methodKeys = ["method:upi", "method:card"];
    const mRes = validateTheme(badMethod, { allowedMethodKeys: ["method:upi"] });
    expect(mRes.ok).toBe(false);
    if (!mRes.ok) expect(mRes.errors.some((e) => e.code === "payment_method_not_available")).toBe(true);
  });

  it("validates arithmetic on the optional merchant order snapshot", () => {
    const order = {
      currency: "INR", items: [{ name: "Kurta", quantity: 2, unit_amount_minor: 50000 }],
      subtotal_minor: 100000, shipping_minor: 5000, tax_minor: 18000, total_minor: 123000,
    };
    expect(validateOrderSnapshot(order, 123000).ok).toBe(true);
    expect(validateOrderSnapshot({ ...order, total_minor: 100000 }, 123000).ok).toBe(false);
    expect(validateOrderSnapshot({ ...order, items: [{ name: "", quantity: 0, unit_amount_minor: -1 }], subtotal_minor: 0, total_minor: 23000 }, 23000).ok).toBe(false);
    expect(validateOrderSnapshot(order, 999).ok).toBe(false);
    const badImage = { ...order, items: [{ name: "X", quantity: 1, unit_amount_minor: 100000, image_url: "javascript:alert(1)" }], shipping_minor: 0, tax_minor: 0, total_minor: 100000 };
    expect(validateOrderSnapshot(badImage, 100000).ok).toBe(false);
  });

  it("sniffs PNG/JPEG/WebP and rejects SVG content", () => {
    const img = sniffImage(PNG_1X1);
    expect(img).toMatchObject({ mime: "image/png", width: 1, height: 1 });
    expect(sniffImage(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(MAX_ASSET_BYTES).toBe(512 * 1024);
  });

  it("carries the pinned theme snapshot and optional order in the signed hosted token", () => {
    const theme = presetTheme("premium") as unknown as Record<string, unknown>;
    const order = {
      currency: "INR", items: [{ name: "Kurta", quantity: 1, unit_amount_minor: 100000 }],
      subtotal_minor: 100000, shipping_minor: 0, tax_minor: 0, total_minor: 100000,
    };
    const token = signPayPageToken({
      v: 1, env: "live", kind: "hosted", paymentId: "pay_theme_token", vpa: "x@upi",
      payee: "Merchant", amountMinor: 100000, currency: "INR", reference: "Order 1",
      uri: "upi://pay?pa=x@upi", expiresAt: Math.floor(Date.now() / 1000) + 600,
      theme, order,
    }, "test-pay-page-secret");
    const verified = verifyPayPageToken(token, "test-pay-page-secret");
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload.theme).toEqual(theme);
      expect(verified.payload.order).toEqual(order);
    }
    expect(verifyPayPageToken(token, "wrong-secret").ok).toBe(false);
  });
});

describeDb("checkout theme persistence and API", () => {
  beforeAll(async () => { poolFor(url!); await migrate(); });
  afterAll(async () => { await closePool(); });
  beforeEach(async () => {
    await truncateAll();
    await merchantRepo.upsert("tnt_theme", "Theme Test Merchant");
  });

  it("seeds a draft, validates method permissions, publishes versions and restores", async () => {
    const current = await request(app).get("/v1/checkout-themes/current").set("X-Api-Key", "key_theme_owner");
    expect(current.status).toBe(200);
    expect(current.body.data.draft.template).toBe("modern");
    expect(current.body.data.allowed_method_keys).toEqual(["method:upi"]);
    expect(current.body.data.published).toBeNull();

    const badDraft = current.body.data.draft;
    badDraft.payment.methodKeys = ["method:upi", "method:card"];
    const rejected = await request(app).put("/v1/checkout-themes/draft").set("X-Api-Key", "key_theme_owner")
      .send({ draft: badDraft, draft_version: 1 });
    expect(rejected.status).toBe(422);
    expect(rejected.body.code).toBe("invalid_theme");

    const draft = presetTheme("premium");
    draft.branding.brandName = "Nelabs Test";
    const saved = await request(app).put("/v1/checkout-themes/draft").set("X-Api-Key", "key_theme_owner")
      .send({ draft, draft_version: 1 });
    expect(saved.status).toBe(200);
    const stale = await request(app).put("/v1/checkout-themes/draft").set("X-Api-Key", "key_theme_owner")
      .send({ draft, draft_version: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe("draft_conflict");

    const pub1 = await request(app).post("/v1/checkout-themes/publish").set("X-Api-Key", "key_theme_owner").send({});
    expect(pub1.status).toBe(201);
    expect(pub1.body.version.versionNumber).toBe(1);
    expect(pub1.body.data.published.template).toBe("premium");

    const draft2 = presetTheme("dark");
    draft2.branding.brandName = "Nelabs Dark";
    const saved2 = await request(app).put("/v1/checkout-themes/draft").set("X-Api-Key", "key_theme_owner")
      .send({ draft: draft2, draft_version: pub1.body.data.draftVersion });
    expect(saved2.status).toBe(200);
    const pub2 = await request(app).post("/v1/checkout-themes/publish").set("X-Api-Key", "key_theme_owner").send({});
    expect(pub2.status).toBe(201);
    expect(pub2.body.version.versionNumber).toBe(2);

    const versions = await request(app).get("/v1/checkout-themes/versions").set("X-Api-Key", "key_theme_owner");
    expect(versions.body.data.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([2, 1]);

    const restore = await request(app).post(`/v1/checkout-themes/versions/${pub1.body.version.id}/restore`)
      .set("X-Api-Key", "key_theme_owner").send({});
    expect(restore.status).toBe(200);
    expect(restore.body.data.draft.template).toBe("premium");
    expect(restore.body.data.published.template).toBe("dark");
  });

  it("rejects a malformed merchant order snapshot before payment side effects", async () => {
    const bad = await request(app).post("/v1/payments").set("X-Api-Key", "key_theme_owner")
      .set("Idempotency-Key", "theme-bad-order-1").send({
      amount: 100000, currency: "INR", method: "upi_collect",
      order: {
        currency: "INR", items: [{ name: "Kurta", quantity: 1, unit_amount_minor: 90000 }],
        subtotal_minor: 90000, shipping_minor: 0, tax_minor: 0, total_minor: 90000,
      },
    });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe("invalid_order");
  });

  it("uploads safe raster logos only and serves them publicly after publication", async () => {
    const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>");
    const rejected = await request(app).post("/v1/checkout-themes/assets").set("X-Api-Key", "key_theme_owner")
      .send({ filename: "x.svg", mime: "image/svg+xml", base64: svg.toString("base64") });
    expect(rejected.status).toBe(422);
    expect(rejected.body.code).toBe("unsupported_asset");

    const uploaded = await request(app).post("/v1/checkout-themes/assets").set("X-Api-Key", "key_theme_owner")
      .send({ filename: "logo.png", mime: "image/png", base64: PNG_1X1.toString("base64"), kind: "logo" });
    expect(uploaded.status).toBe(201);
    const id = uploaded.body.data.id as string;
    expect(uploaded.body.data.mime).toBe("image/png");
    expect(uploaded.body.data.byteSize).toBe(PNG_1X1.length);

    // Not referenced by a published theme yet, so the public route must not serve it.
    const before = await request(app).get(`/v1/checkout-themes/public-assets/${id}`);
    expect(before.status).toBe(404);

    const current = await request(app).get("/v1/checkout-themes/current").set("X-Api-Key", "key_theme_owner");
    expect(current.status).toBe(200);
    const draft = presetTheme("modern");
    draft.branding.logoAssetId = id;
    const saved = await request(app).put("/v1/checkout-themes/draft").set("X-Api-Key", "key_theme_owner")
      .send({ draft, draft_version: current.body.data.draftVersion });
    expect(saved.status).toBe(200);
    const pub = await request(app).post("/v1/checkout-themes/publish").set("X-Api-Key", "key_theme_owner").send({});
    expect(pub.status).toBe(201);

    const after = await request(app).get(`/v1/checkout-themes/public-assets/${id}`);
    expect(after.status).toBe(200);
    expect(after.headers["content-type"]).toContain("image/png");
    expect(after.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.compare(after.body, PNG_1X1)).toBe(0);
  });
});
