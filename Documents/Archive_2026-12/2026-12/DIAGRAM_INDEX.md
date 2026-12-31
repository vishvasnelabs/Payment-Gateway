# Diagram index

32 diagrams, all vector SVG, all referenced from the document.

| Diagram | Title | Section | Caption | File |
|---|---|---|---|---|
| D01 | System context | §4 | Every actor, what they touch, and where the Nelabs trust boundary sits. | `diagrams/D01.svg` |
| D02 | End-to-end system architecture | §5 | The one page an engineer keeps open: who calls whom, and where state lands. | `diagrams/D02.svg` |
| D03 | Layered architecture | §5.1 | Seven layers; only the domain layer holds business rules. | `diagrams/D03.svg` |
| D04 | Platform component architecture | §6 | Twelve modules, four stores. Names are the code module names used in the plan. | `diagrams/D04.svg` |
| D05 | Hyperswitch integration | §20 | Two systems, one credential copy each, one authoritative lifecycle. | `diagrams/D05.svg` |
| D06 | Provider integration | §21 | Connectors are configuration plus validation, not custom code. | `diagrams/D06.svg` |
| D07 | Payment lifecycle | §22 | Unknown is a state, not an error path. Nothing leaves it without provider evidence. | `diagrams/D07.svg` |
| D08 | Normal UPI payment | §7.1 | The happy path, including the two persistence points and the two webhook hops. | `diagrams/D08.svg` |
| D09 | Timeout and unknown outcome | §7.2 | Six scheduled reads; zero new authorisations; the customer is told the truth at every step. | `diagrams/D09.svg` |
| D10 | Duplicate payment request | §7.3 | The second request never reaches the engine. The third is refused outright. | `diagrams/D10.svg` |
| D11 | Provider permission revoked | §7.4 | Revocation is effective on the next payment, not the next deployment. | `diagrams/D11.svg` |
| D12 | Customer does not return | §7.5 | The payment completes without the browser; the page catches up from server state. | `diagrams/D12.svg` |
| D13 | Ambiguous refund | §7.6 | Same rule as payments: verify before retry, and never report an unknown as failed. | `diagrams/D13.svg` |
| D14 | Routing decision | §18 | Permission is the first gate and cannot be overridden by preference or health. | `diagrams/D14.svg` |
| D15 | UPI intent and QR | §19 | Two customer paths, one rule: the payee PSP issues the QR. | `diagrams/D15.svg` |
| D16 | UTR verification and escalation | §19.3 | Evidence is not proof, and the diagram says so in the only place it matters. | `diagrams/D16.svg` |
| D17 | Data model (Nelabs-owned entities) | §25 | Sixteen platform tables; payment state lives in the engine and is referenced, not duplicated. | `diagrams/D17.svg` |
| D18 | Tenant isolation | §27 | Tenant comes from the token, is required by the repository, and is proven by an adversarial suite. | `diagrams/D18.svg` |
| D19 | Credential vault and provisioning | §37 | The dual-copy design, drawn once and referenced everywhere else. | `diagrams/D19.svg` |
| D20 | Rotation and revocation | §37.4 | Dual-key rotation with a defined failure path at every step. | `diagrams/D20.svg` |
| D21 | Event-driven architecture | §29 | Transactional outbox in, at-least-once out, idempotent consumers everywhere. | `diagrams/D21.svg` |
| D22 | Provider webhook processing | §30 | Verification stays in the engine; normalisation and audit stay with us. | `diagrams/D22.svg` |
| D23 | Merchant webhook delivery | §31 | Signed, retried, replayable — and visible to the merchant in their own delivery log. | `diagrams/D23.svg` |
| D24 | Settlement matching | §33 | Match first, cost second. An unmatched line never becomes a cost figure. | `diagrams/D24.svg` |
| D25 | Cost intelligence | §34 | Cost comes from settlement data, never from published rate cards. | `diagrams/D25.svg` |
| D26 | Frontend architecture | §23 | Three surfaces, one contract, zero secrets client-side. | `diagrams/D26.svg` |
| D27 | API communication | §28 | One edge, one contract, one authenticated hop into the engine. | `diagrams/D27.svg` |
| D28 | Trust boundaries | §40 | Three zones; every crossing is authenticated and logged. | `diagrams/D28.svg` |
| D29 | Deployment | §48 | Two hosts, one image per role, no orchestration framework at this size. | `diagrams/D29.svg` |
| D30 | Observability | §41 | One trace id from merchant request to settlement match. | `diagrams/D30.svg` |
| D31 | Backup and recovery | §44 | A restore nobody has run is a hope, not a control. | `diagrams/D31.svg` |
| D32 | Production architecture | §52 | Everything in one frame: request path, data, external systems and the secrets boundary. | `diagrams/D32.svg` |
