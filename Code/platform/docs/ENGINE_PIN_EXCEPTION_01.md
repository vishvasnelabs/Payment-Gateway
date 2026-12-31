# Engine pin exception 01 — `drop_id.patch`, one hunk

Status: **proposed for approval** · raised 8 December 2026 · affects ADR-006
Engine: `2026.11.11.1-hotfix12` @ `6eaaaa2`, Apache-2.0
Owner: Head of Engineering · Approver: sponsor (M1 sign-off)

## What is different

One file differs from the pinned commit:

```
M crates/diesel_models/drop_id.patch
```

Four lines of that file change — the last hunk only. No Rust source, no migration
SQL, no runtime behaviour, no payment logic.

## Why

`diesel.toml` excludes `blocklist` from schema printing (the table has no primary
key, which `print-schema` refuses) and restores it with `drop_id.patch`. The patch
was authored when diesel printed the table list one name per line:

```rust
diesel::allow_tables_to_appear_in_same_query!(
    address,
    api_keys,
    ...
```

Diesel 2.3.5 — the version the migration runner installs — prints it on one line:

```rust
diesel::allow_tables_to_appear_in_same_query!(
    address,api_keys,authentication,batch_blocklist_jobs,...);
```

So the hunk no longer matches and `just migrate` stops at hunk #5:

```
Failed to apply patch: error applying hunk #5
error: recipe `run_migration` failed on line 234 with exit code 1
```

Verified twice on a clean checkout of `6eaaaa2`: the failure is in the pinned
version, not in anything we changed.

## Effect of the change

Migration succeeds. On a fresh volume the full schema is created — 565 migrations
recorded in `__diesel_schema_migrations` — and the router reaches `/health` 200.
`crates/diesel_models/src/schema.rs` is rewritten by diesel's printer as a
byproduct; `infra/engine/up.sh` restores it, so the tree returns to exactly this
one-file difference.

## Why not the alternatives

| Alternative | Why not now |
|---|---|
| Revert the hunk and keep the pin pure | A fresh database cannot migrate at all. The pin would be honest and the stack unbuildable |
| Pin diesel 2.2.x in the migration runner | Correct shape, but the 2.2.7 installer produced no usable printer in test; would delay M1 for a build-tool change |
| Upstream the patch fix | Right long-term; review time is weeks |

## Conditions of approval

1. The exception is limited to `drop_id.patch`; the gate `check_engine_pin.sh` fails on anything else.
2. The hunk is re-tested at the next engine version bump; if upstream prints multi-line again, the change is dropped.
3. A one-line note is added to the engine upgrade checklist: "verify `drop_id.patch` still applies before pinning".
4. Removing the exception is a P4 task, not a P12 surprise.

## Approval

| | |
|---|---|
| Head of Engineering | ______________________  date ________ |
| Sponsor | ______________________  date ________ |
