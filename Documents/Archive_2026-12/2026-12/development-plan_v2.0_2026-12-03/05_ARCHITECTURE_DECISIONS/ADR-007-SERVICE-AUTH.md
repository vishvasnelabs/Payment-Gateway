# ADR-007 · Service authentication is mTLS plus short-lived tokens

**Status:** Proposed · 2026-12-03

## Context
The platform calls the engine inside a private network. A shared API key would be simple and would fail badly: it cannot be scoped to a service, it appears in logs, and rotation requires coordinated downtime. The engine also accepts merchant-scoped keys that must never be reused internally.

## Decision
Platform → engine traffic uses mutual TLS with per-environment client certificates, plus a short-lived bearer token (15 minutes) issued to the service, scoped to the endpoints it needs. Merchant traffic uses hashed API keys at the edge only. Certificates rotate quarterly with overlap; tokens are minted per process start and refreshed before expiry.

## Alternatives rejected
| Alternative | Why |
|---|---|
| Shared API key | Unscoped, log-prone, coordinated rotation |
| Network isolation alone | Any compromised pod inherits full trust |
| Long-lived service tokens | Theft window measured in months |

## Consequences
Positive: blast radius is bounded per service; rotation is routine and rehearsed.
Negative: certificate management is real operational work; local development needs a generated certificate, not a disabled check.

## Reopening condition
If managed infrastructure cannot terminate mTLS, the fallback is network policy plus signed service tokens — recorded as a change, not a silent relaxation.
