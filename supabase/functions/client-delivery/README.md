# FWH — trusted client delivery (TEST)

## Current operation

The existing TEST delivery engine receives approved, explicitly Sent packages through the server-selected queue. Immediate Send-event wake and the existing one-minute recovery cron use the same `advance_queued_package_once` operation; [the GitHub wake workflow](../../../.github/workflows/fwh-test-delivery-wake.yml) is a manual-only fallback, not a second automatic scheduler. A manual wake may perform actual delivery; use only under the existing authorized operational procedure. Do not use it as a smoke test.

The queue selects exact frozen package identities from the service-only database. The worker performs one fenced step, preserving per-package ownership, remote IDs, verified parent placement, encrypted resumable session/offset and private-source evidence. Final confirmation requires verified files/manifest and a durable receipt. Never infer delivery from a successful request alone; photo cleanup has its own protected receipt/closure rules.

`index.ts` retains the existing exact TEST project/evidence gates for queue and event wake, the separate read-only preflight gate, and the disabled historical general/recovery modes. `handler.mjs` retains worker authentication, event-ticket consumption and mode conflicts. `queue-wakeup.mjs` uses the existing shared step in `worker-runtime.mjs`; the ledger, provider and storage modules remain unchanged. The former fixed-package HTTP dispatch modes are retired from this source; live retirement requires the authorized full-bundle TEST deployment and readback. No production activation is implied.

## Setup, verification and maintenance

Use the existing scoped Workspace provider setup/read-only preflight and the supported migration CLI procedure (see [issue #149](https://github.com/timbone72-CC/field-work-hub/issues/149)). Provider setup is not Send authorization. Never publish credentials, vault material, private IDs or raw provider responses. Preserve the current configured company destination, exact TEST identity and active switches. Do not run a historical migration launcher for ordinary maintenance.

Use the applicable existing tests and required exact-head CI. For a reviewed TEST worker change, obtain existing merge/rollout authority, retain the previous complete known-good bundle, deploy only the reviewed delivery function, then verify deployed/source parity and unchanged authorization and dispatch configuration. No automatic repeat Send, synthetic provider write or device test for unchanged boundaries. On an actual ambiguous outcome, preserve the original permit/session/remote IDs; use existing read-only evidence and authorized exact-ID reconciliation, not a replacement upload or blind retry.

## Historical recovery — isolated, not routine delivery

The December 15 audit recorded one old expired DELIVERING row without a final receipt and an occupied legacy global permit. The current package-scoped queue operates independently. Keep the historical recovery code, exact IDs, evidence and vault, plus the three historical migration preflight helpers and their launcher tests; the original recovery scripts directly depend on them. Their draft-PR and fixed-migration-count assumptions are historical, not current migration instructions. Do not run or rewrite those helpers, enable old modes, reset the permit, call the provider or change historical records as part of ordinary cleanup. Any original-ID recovery remains subject to the existing explicit provider restriction and separate authorization. The existing `ci/phase5d_delivery_reconciliation_readonly.sql` is a historical read-only diagnostic, not an unlock procedure or a reason to stop independently eligible packages.

## Evidence and authority

- [Current roadmap and approved Package 3 boundary](../../../docs/ROADMAP.md).
- [Current Phase 5/6 implementation record](../../../docs/PHASE_5_6_IMPLEMENTATION_RECORD_2026-10-06.md).
- [Original fixed-package source retirement, PR #150](https://github.com/timbone72-CC/field-work-hub/pull/150).
- [Audit and approved cleanup plan, PR #161](https://github.com/timbone72-CC/field-work-hub/pull/161).
- [Complete historical delivery README at the pre-cleanup revision](https://github.com/timbone72-CC/field-work-hub/blob/09ed59da79503fcb810cb0ce86c734da58babaec/supabase/functions/client-delivery/README.md): retained evidence, former setup steps, provider experiments and original recovery constraints. Its dated SOURCE ONLY/v11/draft PR #40 status is not current operational guidance.

The existing roadmap, governance, integration and testing contracts govern all changes. Preserve accepted delivery/recovery evidence, migration history, protected photos and all current authority boundaries.
