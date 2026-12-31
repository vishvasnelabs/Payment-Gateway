import { describe, it, expect } from "vitest";
import { money, moneyCompact, countOf, percent, timestamp, relative, shortId } from "../src/format.js";

describe("money — paise in, rupees out", () => {
  it("formats the exact paise with two decimals", () => {
    expect(money(5392)).toBe("₹53.92");
    expect(money(100)).toBe("₹1.00");
    expect(money(1)).toBe("₹0.01");      // one paisa is not zero
    expect(money(0)).toBe("₹0.00");
  });

  it("groups the Indian way, not the western way", () => {
    expect(money(1_00_00_000)).toBe("₹1,00,000.00");   // one lakh rupees
    expect(money(1_23_45_678)).toBe("₹1,23,456.78");
  });

  it("never loses a paisa to floating point", () => {
    for (const paise of [1, 2, 3, 7, 99, 101, 10_001, 999_999]) {
      const text = money(paise);
      const rupees = Number(text.replace(/[₹,]/g, ""));
      expect(Math.round(rupees * 100)).toBe(paise);
    }
  });

  it("shows a minus for credit notes rather than a confusing positive", () => {
    expect(money(-5392)).toBe("−₹53.92");
  });

  it("refuses nonsense instead of printing NaN", () => {
    expect(() => money(Number.NaN)).toThrow(TypeError);
    expect(() => money(Infinity)).toThrow(TypeError);
  });
});

describe("compact money — for tiles, where the paisa is noise", () => {
  it("scales to crore and lakh", () => {
    expect(moneyCompact(29_15_43_065_79)).toBe("₹29.15 Cr");
    expect(moneyCompact(1_50_00_000)).toBe("₹1.50 L");
  });

  it("falls back to full rupees below a thousand", () => {
    expect(moneyCompact(53_92)).toBe("₹53.92");
  });
});

describe("counts, percentages, times", () => {
  it("groups counts the Indian way", () => {
    expect(countOf(100000)).toBe("1,00,000");
    expect(countOf(3096)).toBe("3,096");
  });

  it("percent has one decimal and never says NaN", () => {
    expect(percent(0.8754)).toBe("87.5%");
    expect(percent(0)).toBe("0.0%");
    expect(percent(Number.NaN)).toBe("—");
  });

  it("timestamps render in IST, because that is the merchant's day", () => {
    // 2026-12-08T10:00Z is 15:30 in IST.
    expect(timestamp("2026-12-08T10:00:00Z")).toMatch(/08 Dec 2026/);
    expect(timestamp("2026-12-08T10:00:00Z")).toMatch(/15:30/);
    expect(timestamp("not a date")).toBe("—");
  });

  it("relative time stops at the largest sensible unit", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    expect(relative("2026-12-08T09:59:30Z", now)).toBe("30s ago");
    expect(relative("2026-12-08T09:30:00Z", now)).toBe("30m ago");
    expect(relative("2026-12-08T04:00:00Z", now)).toBe("6h ago");
    expect(relative("2026-12-05T10:00:00Z", now)).toBe("3d ago");
  });

  it("short ids keep enough to identify the row", () => {
    expect(shortId("pay_short")).toBe("pay_short");
    expect(shortId("pay_c29nc0000001234567")).toHaveLength(15);   // 14 chars + ellipsis
    expect(shortId("pay_c29nc0000001234567").startsWith("pay_c29nc")).toBe(true);
  });
});
