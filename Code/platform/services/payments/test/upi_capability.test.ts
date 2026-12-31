import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONNECTORS, factsFor, usableFlows, isUsable, type UpiFlow } from "../src/upi_capability.js";

const CSV = resolve(process.cwd(), "../../docs/UPI_CAPABILITY_MATRIX.csv");

interface Row {
  connector: string;
  collect_matrix: string; collect_config: string; collect_impl: string;
  intent_matrix: string; intent_config: string; intent_impl: string;
  qr_matrix: string; qr_config: string; qr_impl: string;
}

function rows(): Row[] {
  const text = readFileSync(CSV, "utf8").trim().split(/\r?\n/);
  const head = text[0]!.split(",");
  return text.slice(1).map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""])) as unknown as Row;
  });
}

describe("the capability model does not drift from the engine", () => {
  it("every connector the engine declares is in the model", () => {
    for (const row of rows()) {
      expect(CONNECTORS[row.connector], `missing from upi_capability.ts: ${row.connector}`).toBeTruthy();
    }
  });

  it("declared matches the engine's feature matrix", () => {
    for (const row of rows()) {
      const facts = CONNECTORS[row.connector]!;
      for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
        const csv = row[`${flow}_matrix` as keyof Row] === "yes";
        expect(facts[flow].declared, `${row.connector}.${flow} declared`).toBe(csv);
      }
    }
  });

  it("configured matches the connector config toml", () => {
    for (const row of rows()) {
      const facts = CONNECTORS[row.connector]!;
      for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
        const csv = row[`${flow}_config` as keyof Row] === "yes";
        expect(facts[flow].configured, `${row.connector}.${flow} configured`).toBe(csv);
      }
    }
  });

  it("a flow the engine declares nowhere is never usable", () => {
    for (const row of rows()) {
      const facts = CONNECTORS[row.connector]!;
      for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
        if (row[`${flow}_matrix` as keyof Row] === "no" && row[`${flow}_config` as keyof Row] === "no") {
          expect(facts[flow].usable, `${row.connector}.${flow} must not be usable`).toBe(false);
        }
      }
    }
  });
});

describe("the model is internally honest", () => {
  it("anything usable carries no blocker", () => {
    for (const provider of Object.keys(CONNECTORS)) {
      for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
        const f = CONNECTORS[provider]![flow];
        if (f.usable) expect(f.blockedBy, `${provider}.${flow}`).toBe("");
      }
    }
  });

  it("anything unusable says why, in words a non-engineer can act on", () => {
    for (const provider of Object.keys(CONNECTORS)) {
      for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
        const f = CONNECTORS[provider]![flow];
        if (!f.usable) {
          expect(f.blockedBy.length, `${provider}.${flow}`).toBeGreaterThan(20);
          expect(f.blockedBy, `${provider}.${flow}`).not.toMatch(/^todo|^tbd|^unknown$/i);
        }
      }
    }
  });

  it("an unknown provider is blocked everywhere, never assumed working", () => {
    for (const flow of ["collect", "intent", "qr"] as UpiFlow[]) {
      expect(isUsable("some-connector-we-have-never-seen", flow)).toBe(false);
      expect(factsFor("some-connector-we-have-never-seen")[flow].blockedBy).toMatch(/unverified/);
    }
  });

  it("today's usable set is exactly what the deployment can serve: collect on razorpay and iatapay", () => {
    expect(usableFlows().sort((a, b) => `${a.provider}.${a.flow}`.localeCompare(`${b.provider}.${b.flow}`)))
      .toEqual([
        { provider: "iatapay", flow: "collect" },
        { provider: "razorpay", flow: "collect" },
      ]);
  });

  it("no connector can serve UPI QR in this build", () => {
    expect(usableFlows().filter((f) => f.flow === "qr")).toEqual([]);
  });
});
