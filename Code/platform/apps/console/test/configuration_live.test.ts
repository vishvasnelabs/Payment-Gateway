import { describe, it, expect } from "vitest";
import {
  buildLiveCatalog, buildLiveView, liveApplyConfiguration, liveConfigurationView,
  liveCreateSetup, liveActivateSetup, liveDuplicateSetup, liveSetupRolesForProvider,
  liveRenameSetup, liveArchiveSetup, liveRestoreSetup, liveRestoreVersion, liveSaveBranding,
  type LiveDeps, type LiveContext,
} from "../server/configuration_live.js";

const context: LiveContext = {
  vpas: [{ id: "vpa_1", vpa: "shop@okaxis", label: "main", status: "active", accepting: true }],
  connections: [],
  fees: new Map(),
};

const rows = [
  { id: "pay_1", status: "SUCCEEDED", method: "upi_collect", provider: "upi_vpa", amount: 10000, createdAt: "2026-12-24T10:00:00.000Z", checkoutSetupId: "setup_live_default" },
  { id: "pay_2", status: "FAILED", method: "upi_collect", provider: "upi_vpa", amount: 5000, createdAt: "2026-12-24T10:05:00.000Z", checkoutSetupId: "setup_live_default" },
  { id: "pay_3", status: "SUCCEEDED", method: "upi_collect", provider: "upi_vpa", amount: 7000, createdAt: "2026-12-24T10:10:00.000Z" },
];

function memoryDeps(initial: Record<string, unknown> | null = null): LiveDeps & { saved: Record<string, unknown> | null } {
  const deps: LiveDeps & { saved: Record<string, unknown> | null } = {
    saved: initial,
    platform: async (path) => {
      if (path === "/v1/upi/vpas") return { data: context.vpas };
      if (path === "/v1/providers") return { data: [] };
      if (path === "/v1/fee-schedule") return { rates: [] };
      return {};
    },
    loadState: async () => deps.saved,
    saveState: async (state) => { deps.saved = state; },
    rows,
    actor: "owner@nelabs.example",
    now: () => new Date("2026-12-24T12:00:00.000Z"),
  };
  return deps;
}

describe("live Checkout Studio configuration", () => {
  it("publishes only live-eligible options with honest reasons", () => {
    const catalog = buildLiveCatalog(rows, context);
    const upi = catalog.find((o) => o.optionKey === "method:upi")!;
    expect(upi.selectable).toBe(true);
    expect(upi.demoOnly).toBe(false);
    expect(upi.demoProfile.simulated).toBe(false);
    expect(upi.demoProfile.transactionCount).toBe(3);
    expect(upi.demoProfile.successRatePct).toBe(66.67);
    expect(catalog.find((o) => o.optionKey === "method:card")!.selectable).toBe(false);
    expect(catalog.find((o) => o.optionKey === "provider_hosted:razorpay")!.reason).toMatch(/not wired for live payments/i);
  });

  it("builds attributed live performance and does not count historical unattributed rows", () => {
    const deps = memoryDeps();
    const view = buildLiveView({
      activeSetupKey: "setup_live_default",
      setups: [{
        id: "setup_live_default", name: "Default checkout", kind: "ecommerce", description: "",
        version: 1, selectedOptionKeys: ["method:upi"], selectedOptions: [buildLiveCatalog(rows, context).find((o) => o.optionKey === "method:upi")!],
        createdAt: "2026-12-24T00:00:00.000Z", updatedAt: "2026-12-24T00:00:00.000Z", updatedBy: "owner@nelabs.example", history: [],
      }],
    }, rows, context);
    expect(view.source).toBe("live");
    expect(view.configuration.performance.transactionCount).toBe(2);
    expect(view.configuration.performance.estimatedRevenueMinor).toBe(10000);
    expect(view.configuration.performance.successRatePct).toBe(50);
    expect(view.configuration.performance.simulated).toBe(false);
    expect(view.configuration.performance.note).toMatch(/Historical payments created before setup attribution are not included/i);
    void deps;
  });

  it("seeds a default setup without writing, then persists apply/create/activate/duplicate", async () => {
    const deps = memoryDeps();
    const seeded = await liveConfigurationView(deps);
    expect(seeded).toMatchObject({ source: "live", available: true, activeSetupKey: "setup_live_default" });
    expect(deps.saved).toBeNull();
    expect(seeded.configuration.selectedOptionKeys).toEqual(["method:upi"]);

    const created = await liveCreateSetup(deps, {
      name: "Festival UPI", kind: "custom", option_keys: ["method:upi"],
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(deps.saved).not.toBeNull();

    const createdId = created.setup_id;
    const dup = await liveDuplicateSetup(deps, createdId);
    expect(dup.ok).toBe(true);
    if (!dup.ok) return;
    expect(dup.setup_name).toBe("Festival UPI copy");

    const activated = await liveActivateSetup(deps, createdId);
    expect(activated.ok).toBe(true);
    if (!activated.ok) return;
    expect(activated.view.activeSetupKey).toBe(createdId);

    const applied = await liveApplyConfiguration(deps, { setup_id: createdId, option_keys: ["method:upi"] });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.changed).toBe(false);

    const refused = await liveApplyConfiguration(deps, { setup_id: createdId, option_keys: ["method:card"] });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.errors[0]!.code).toBe("option_unavailable");
  });

  it("reports active live setup roles for a provider", async () => {
    const deps = memoryDeps();
    const roles = await liveSetupRolesForProvider(deps, "upi_vpa");
    expect(roles.setupsAvailable).toBe(true);
    expect(roles.roles.some((r) => r.isActive && r.roles.some((x) => /Own UPI/i.test(x)))).toBe(true);
  });

  it("renames, archives, restores setups and persists branding without deleting data", async () => {
    const deps = memoryDeps();
    const created = await liveCreateSetup(deps, { name: "Festival UPI", kind: "custom", option_keys: ["method:upi"] });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const id = created.setup_id;

    const renamed = await liveRenameSetup(deps, id, { name: "Festival UPI 2026" });
    expect(renamed.ok).toBe(true);
    if (renamed.ok) expect(renamed.setup_name).toBe("Festival UPI 2026");

    const archived = await liveArchiveSetup(deps, id);
    expect(archived.ok).toBe(true);
    if (archived.ok) {
      const row = archived.view.setups.find((s) => s.id === id);
      expect(row?.archived).toBe(true);
      expect(archived.view.setups.some((s) => s.id === id && !s.archived)).toBe(false);
    }
    expect((await liveArchiveSetup(deps, "setup_live_default")).ok).toBe(false);

    const restored = await liveRestoreSetup(deps, id);
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(restored.view.setups.find((s) => s.id === id)?.archived).toBeUndefined();

    const rejected = await liveSaveBranding(deps, { brandName: "Kapi", accentColor: "red" });
    expect(rejected.ok).toBe(false);
    const saved = await liveSaveBranding(deps, {
      brandName: "Kapi & Co.", accentColor: "#B45309", headerNote: "Thank you", footerNote: "Help",
    });
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(saved.branding).toEqual({ brandName: "Kapi & Co.", accentColor: "#B45309", headerNote: "Thank you", footerNote: "Help" });
      expect(saved.view.branding?.headerNote).toBe("Thank you");
    }

    // Apply a second version, then restore version 1 as a new version (history is retained).
    const first = await liveApplyConfiguration(deps, { setup_id: id, option_keys: ["method:upi"], change: "v1" });
    expect(first.ok).toBe(true);
    const state = deps.saved as { setups: Array<{ id: string; name: string; version: number; history: Array<{ version: number; selectedOptions: unknown[] }> }> } | null;
    const setup = state?.setups.find((s) => s.id === id);
    if (setup && setup.history.length > 0) {
      const restoredV1 = await liveRestoreVersion(deps, id, { version: setup.history[0]!.version });
      expect(restoredV1.ok).toBe(true);
    }
  });
});
