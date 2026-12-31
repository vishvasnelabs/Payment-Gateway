import type { TenantId } from "./tenancy.js";
import type { Action, AuditEntry } from "./audit.js";
import { append as appendMemory, list as listMemory, verifyChain as verifyChainMemory } from "./audit.js";

/**
 * One interface, two backings: the process array the tests use, and Postgres, which is
 * what makes the trail survive a restart. Routes depend on this shape, never on which
 * one is wired in.
 */
export interface AuditStore {
  append(
    tenantId: TenantId,
    action: Action,
    actor: string,
    target: string,
    before?: Record<string, unknown>,
    after?: Record<string, unknown>,
    now?: Date,
  ): Promise<AuditEntry>;
  list(tenantId: TenantId): Promise<AuditEntry[]>;
  /** Index of the first broken link in the whole chain, or -1. */
  verifyChain(): Promise<number>;
}

/** In-memory, for tests and for a service running without a database. */
export const memoryAudit: AuditStore = {
  async append(...args) {
    const [tenantId, action, actor, target, before, after, now] = args;
    return appendMemory(tenantId, action, actor, target, before, after, now);
  },
  async list(tenantId) {
    return listMemory(tenantId);
  },
  async verifyChain() {
    return verifyChainMemory();
  },
};
