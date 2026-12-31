# Test-only WireMock payment provider

This directory is **test-only**. Production code (`src/`) must never import it.

## Purpose

Use WireMock as a simulated payment provider named `wiremock` without touching the real
Hyperswitch execution path or live data.

The harness reuses the production routing core, policy store, permission gate and payment route.
It injects only:

- a test reader that marks `wiremock` as a usable capability in the `test` environment;
- a selector that calls `selectLiveUpiProvider` with `environment: "test"`;
- `WireMockProviderClient` as the executor instead of Hyperswitch.

## Isolation rules

- Use a separate test database; seed `provider_connection(provider='wiremock', env='test')`,
  `provider_permission(provider='wiremock')`, `provider_fee(provider='wiremock')` and the routing
  policy only there.
- Never snake these rows into the live database.
- `WireMockProviderClient` refuses to construct when `NODE_ENV=production`.
- Results are simulated, not real provider verification or settlement evidence.

## Run WireMock locally

Start/stop the test-only container with the helper script:

```bash
cd services/payments/test-support/wiremock
bash run_wiremock.sh start    # start and wait for /health
bash run_wiremock.sh status
bash run_wiremock.sh stop
bash run_wiremock.sh test     # start, run test/wiremock_container.test.ts, stop
```

Equivalent manual command:

```bash
docker run --rm --name nelabs-wiremock-provider \
  -p 127.0.0.1:8099:8080 \
  -v "$PWD/services/payments/test-support/wiremock/mappings:/home/wiremock/mappings:ro" \
  wiremock/wiremock:3.9.1 --verbose
```

## Scenario markers

Request `reference` values select deterministic provider responses:

- `WM-DECLINE` → 422 (declined)
- `WM-AUTH-FAIL` → 401 (bad credentials)
- `WM-PENDING` → 200 pending
- `WM-SERVER-ERROR` → 500
- `WM-UNAVAILABLE` → 503
- `WM-BAD-JSON` → 200 malformed body
- `WM-TIMEOUT` → delayed response (client timeout → UnknownOutcome)
- anything else → default `200` succeeded `wm_pay_001`

`test/wiremock_container.test.ts` runs only when `WIREMOCK_BASE_URL` is set (the script sets it).
`test/wiremock_routing_container.test.ts` runs the full own-UPI → WireMock fallback path against
the running container (same env gate). Both are included by `bash run_wiremock.sh test`.
The owner-only console diagnostic card (`Settings → Developer / Testing`) shows running/stopped
status from `/api/owner/testing/wiremock`; it never creates a provider connection or affects live
payments.

## Provider contract

`POST /v1/payments` (headers: `Idempotency-Key`, `Content-Type: application/json`)

```json
{
  "merchant_id": "mch_...",
  "amount_minor": 10000,
  "currency": "INR",
  "method": "upi_collect",
  "reference": "ORDER-1001",
  "return_url": null
}
```

Response:

```json
{
  "provider_payment_id": "wm_pay_001",
  "status": "succeeded",
  "amount_minor": 10000,
  "currency": "INR",
  "reference": "ORDER-1001"
}
```

Statuses map through the existing engine status mapper: `succeeded`, `failed`, `pending` /
`processing`, `requires_action`. Unknown status, 5xx, timeout or malformed JSON becomes an
unknown outcome (`PENDING_VERIFICATION`) and the create is never retried. A 4xx is a definite
failure (`FAILED`).

## Code

- `wiremock_provider.ts` — HTTP adapter (`WireMockProviderClient`)
- `wiremock_harness.ts` — test capability reader, provider selector and app wiring
- `mappings/` — WireMock stub files for manual/CI runs
- `../../test/wiremock_provider.test.ts` — integration and adapter tests
