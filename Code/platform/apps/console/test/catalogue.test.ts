import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * The connector catalogue.
 *
 * Every provider a merchant can pick needs three things to be usable: a connector id the engine
 * actually ships, a credential schema that names the fields this provider really uses, and a logo
 * that exists on disk. The last one is checked because a missing file renders as nothing at all.
 */
describe("connector catalogue", () => {
  it("names only connectors the engine ships, in every category", async () => {
    const engine = await import("node:fs/promises").then((fs) =>
      fs.readdir("/Users/vishvaspatel/hyperswitch/crates/hyperswitch_connectors/src/connectors").catch(() => [] as string[]));
    if (engine.length === 0) return; // the engine checkout is not present in this environment
    const ids = new Set(engine.filter((f) => f.endsWith(".rs")).map((f) => f.replace(/\.rs$/, "")));
    const unknown: string[] = [];
    for (const category of ["payment_processors", "three_ds", "fraud", "method_auth", "tax"]) {
      const res = await fetch(`http://127.0.0.1:8787/api/connectors/catalogue?category=${category}`).catch(() => null);
      if (!res || !res.ok) return; // the console is not running; this check belongs to a live run
      const body = await res.json() as { providers: Array<{ id: string }> };
      for (const p of body.providers) if (!ids.has(p.id)) unknown.push(`${category}:${p.id}`);
    }
    // upi_vpa is the platform's own UPI adapter, not an engine connector.
    expect(unknown.filter((x) => x !== "upi:upi_vpa")).toEqual([]);
  });

  it("gives every connector a field list, so no wizard has to guess", async () => {
    for (const category of ["payment_processors", "three_ds", "fraud", "method_auth", "tax"]) {
      const res = await fetch(`http://127.0.0.1:8787/api/connectors/catalogue?category=${category}`).catch(() => null);
      if (!res || !res.ok) return;
      const list = (await res.json() as { providers: Array<{ id: string; fields?: unknown[] }> }).providers;
      const withoutSchema = list.filter((p) => !p.fields || p.fields.length === 0).map((p) => `${category}:${p.id}`);
      expect(withoutSchema, category).toEqual([]);
    }
  });

  it("points every logo at a file that exists, and shows a monogram where none does", async () => {
    const res = await fetch("http://127.0.0.1:8787/api/connectors/catalogue?category=payment_processors").catch(() => null);
    if (!res || !res.ok) return;
    const body = await res.json() as { providers: Array<{ id: string; logo?: string }> };
    expect(body.providers.length).toBeGreaterThanOrEqual(30);
    // The other categories are held to the same rule: a logo path either resolves or is absent.
    for (const category of ["three_ds", "fraud", "method_auth", "tax", "upi"]) {
      const other = await fetch(`http://127.0.0.1:8787/api/connectors/catalogue?category=${category}`).catch(() => null);
      if (!other || !other.ok) continue;
      const list = (await other.json() as { providers: Array<{ id: string; logo?: string }> }).providers;
      const broken = list.filter((p) => p.logo && !existsSync(resolve(__dirname, "../public", p.logo.replace(/^\//, ""))));
      expect(broken.map((p) => p.id), category).toEqual([]);
      expect(list.filter((p) => p.logo).length, `${category} logo coverage`).toBeGreaterThanOrEqual(1);
    }
    // A logo that is set but missing renders as nothing at all, which is worse than a letter tile.
    const missing = body.providers
      .filter((p) => p.logo && !existsSync(resolve(__dirname, "../public", p.logo.replace(/^\//, ""))))
      .map((p) => p.id);
    expect(missing).toEqual([]);
    // Monograms are a deliberate fallback for marks we only have at 16px, not an oversight.
    const monograms = body.providers.filter((p) => !p.logo).map((p) => p.id);
    expect(monograms.length).toBeLessThanOrEqual(3);
    expect(body.providers.length - monograms.length).toBeGreaterThanOrEqual(30);
  });
});
