# Pull request

## What this changes

<!-- one paragraph, no diff narration -->

## Gate checklist

- [ ] No secret, key, certificate or real credential in the diff
- [ ] No settlement, payout, ledger or split-payment code path (fund neutrality)
- [ ] Contract change? If yes, `Documents/p2/openapi.yaml` updated and `redocly lint` clean
- [ ] Migration reversible, or a documented reason it is not
- [ ] Tests added for new behaviour; the failing test was written first
- [ ] Trace id propagated on every new call path
- [ ] Logs contain no PAN, CVV, UTR or credential

## Risk

<!-- what breaks if this is wrong, and how you would notice -->
