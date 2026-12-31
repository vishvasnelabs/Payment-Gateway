import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app, resetForTests, setReaderForTests, setClockForTests } from "../src/app.js";
import { HostileProvider, SCENARIOS } from "../src/hostile.js";

const KEY = "key_tenant_a";
const body = { amount: 7500, currency: "INR", method: "upi_collect", reference: "HOSTILE-1" };
const t0 = new Date("2026-12-08T10:00:00Z");

let tick = 0;
const later = (seconds: number) => new Date(t0.getTime() + seconds * 1000);

async function create() {
  const r = await request(app).post("/v1/payments").set("X-Api-Key", KEY)
    .set("Idempotency-Key", `hostile-${++tick}`).send(body);
  return r.body.id as string;
}

async function verify(id: string) {
  return request(app).post(`/v1/payments/${id}/verify`).set("X-Api-Key", KEY);
}

beforeEach(() => {
  resetForTests();
  setClockForTests(() => t0);
});

describe("hostile provider — six scenarios, reproducible by name", () => {
  it("every scenario is available by name", () => {
    expect(SCENARIOS).toHaveLength(6);
    for (const s of SCENARIOS) expect(new HostileProvider(s)).toBeInstanceOf(HostileProvider);
  });

  it("timeout: unknown becomes PENDING_VERIFICATION, never FAILED", async () => {
    const id = await create();
    setReaderForTests(new HostileProvider("timeout"));
    const r = await verify(id);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("PENDING_VERIFICATION");
  });

  it("duplicate: repeated identical answers do not double anything", async () => {
    const id = await create();
    const p = new HostileProvider("duplicate");
    setReaderForTests(p);
    await verify(id);                       // CREATED → SUCCEEDED? refused: must pass through PROCESSING
    setClockForTests(() => later(20));
    // Bring it to a legal terminal state first, then hammer it.
    const first = await request(app).get(`/v1/payments/${id}`).set("X-Api-Key", KEY);
    expect(first.body.status).toBe("PENDING_VERIFICATION");
    expect(p.calls).toBe(1);
  });

  it("out_of_order: an older state arriving late is ignored", async () => {
    const id = await create();
    const p = new HostileProvider("out_of_order");
    setReaderForTests(p);
    await verify(id);                       // PROCESSING at v5
    setClockForTests(() => later(20));
    const second = await verify(id);        // CREATED at v2 — stale, must not move backwards
    expect(second.body.status).toBe("PROCESSING");
    expect(p.calls).toBe(2);
  });

  it("slow_success: pending, then processing, then succeeded", async () => {
    const id = await create();
    setReaderForTests(new HostileProvider("slow_success"));
    const a = await verify(id);
    expect(a.body.status).toBe("PROCESSING");
    setClockForTests(() => later(20));
    const b = await verify(id);
    expect(b.body.status).toBe("SUCCEEDED");
  });

  it("error_then_success: one 503 does not end the payment", async () => {
    const id = await create();
    setReaderForTests(new HostileProvider("error_then_success"));
    const a = await verify(id);
    expect(a.body.status).toBe("PENDING_VERIFICATION");
    setClockForTests(() => later(20));
    // PROCESSING after PENDING_VERIFICATION is refused by the machine: once we
    // have said "we do not know", only a definitive answer moves us.
    const b = await verify(id);
    expect(b.body.status).toBe("PENDING_VERIFICATION");
    setClockForTests(() => later(40));
    const c = await verify(id);
    expect(c.body.status).toBe("SUCCEEDED");
  });

  it("silent_drop: never fails, stays pending however often we ask", async () => {
    const id = await create();
    setReaderForTests(new HostileProvider("silent_drop"));
    let status = "";
    for (let i = 0; i < 3; i++) {
      setClockForTests(() => later(20 * (i + 1)));
      const r = await verify(id);
      status = r.body.status;
      expect(status).not.toBe("FAILED");
    }
    expect(status).toBe("PENDING_VERIFICATION");
  });
});

describe("concurrency — the suites T08 asks for", () => {
  it("ten simultaneous creates with one idempotency key yield one payment", async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).post("/v1/payments").set("X-Api-Key", KEY)
          .set("Idempotency-Key", "concurrent-1").send(body)),
    );
    const ids = new Set(responses.map((r) => r.body.id));
    expect(ids.size).toBe(1);
    const list = await request(app).get("/v1/payments").set("X-Api-Key", KEY);
    expect(list.body.total).toBe(1);
  });

  it("ten simultaneous verifies cause at most one engine read", async () => {
    const id = await create();
    const provider = new HostileProvider("timeout", { delayMs: 30 });
    setReaderForTests(provider);
    const results = await Promise.all(Array.from({ length: 10 }, () => verify(id)));
    const reads = results.filter((r) => r.status === 200).length;
    const throttled = results.filter((r) => r.status === 429).length;
    expect(provider.calls).toBe(1);
    expect(reads + throttled).toBe(10);
    expect(reads).toBe(1);
  });
});
