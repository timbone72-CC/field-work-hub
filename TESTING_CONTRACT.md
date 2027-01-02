# Field Photo Prep Team Testing Contract

## Purpose

Define which tests run, when they run, and when testing must stop work. The goal is proportional verification: enough evidence to protect multi-user authorization, offline work, and field photos without repeating expensive checks after every small edit.

## Mandatory reread before test planning

Follow `AGENTS.md` and `RULE_INDEX.md` for the mandatory reads and approved behavior; testing cannot invent a product rule. Read the staging doctrine for genuine device boundaries. Prior CI from another runtime head cannot establish final-head verification unless the current required workflow positively verifies identical relevant inputs and eligible successful trusted main evidence under the approved change-aware rule below.

## Development loop

- Documentation-only changes require diff/contract review only.
- For runtime changes, run the smallest focused test set that directly covers the changed behavior.
- After fixing a focused failure, rerun that focused test first.
- Do not run the complete suite after every edit unless the change is so broad that no meaningful focused boundary exists.

## Final runtime gate

Before merging a runtime change:

1. focused tests for the changed behavior pass;
2. complete affected automated suites pass once on the exact final runtime head; unaffected component evidence may be reused only under an implemented, verified, approved change-aware rule;
3. affected checks that genuinely gate merge pass; checks requiring deployed operation occur at the authorized activation/acceptance boundary, not before deployment;
4. the tested head is the head proposed for merge.

A successful CI run on the exact final runtime head satisfies the complete-suite requirement. Do not duplicate it locally without a concrete reason.

**Change-aware Android verification (Package 2):** Keep the required Android workflow/job. For PRs based on an ancestor main commit with a successful complete Android main-push run, reuse that evidence only when the entire exact base-to-head change set consists of modifications to `docs/ROADMAP.md`, `dashboard/styles.css` and/or existing top-level `tests/functions/*.test.mjs` Node test files (the existing required dashboard/functions gate runs these tests). Missing evidence, other paths, additions/deletions/renames, changed workflows, shared contracts, source or dependencies, ambiguous comparisons and main pushes run full Android verification. Record the reused base in the job log; do not claim a new APK or test execution. Exact-main build, signer and artifact verification remain mandatory. Backend runtime source, migrations, shared contracts and security-sensitive changes still require full applicable verification. Do not add one-off exceptions for individual PRs. Expand only after demonstrating independence in the existing workflow and regression suite.

**Change-aware database and dashboard verification (Package 2):** Retain the existing required workflow/job names and full main-push checks. Use the same exact-head, complete-diff and successful exact-base main-push evidence rule as Android, including full fallback for missing, failed, stale or ambiguous evidence. The database gate may reuse the existing SQL/migration/race-suite evidence only for modifications to the roadmap, dashboard CSS, or existing top-level Node function test files; the cheap storage configuration check still runs and the existing PostgreSQL service still starts. The dashboard may reuse prior Node/browser runtime-suite evidence only for roadmap modifications; its current governance, source guards, packaging and undeployed preview artifacts still run. Browser evidence is not regenerated on reuse. All application/backend source, shared contracts, verification changes, new/deleted/renamed/unknown paths require the existing full applicable suites. No required check or approval rule changes. These narrow cases are deliberate; do not treat general Android-only or backend-only source changes as independent without additional dependency evidence.

## Accepted evidence and retest decision

**A passed physical/device/provider observation remains accepted.** A new PR, commit, CI run, app version, work session, phase heading, changed checklist, or desire for reassurance **does not invalidate it**. Reuse the evidence in the existing authoritative implementation record. Before asking the operator to repeat any real phone, browser, Google Drive, email or backend/provider action, name the exact feature and compare its affected authority, data identity, configuration, OS/device behavior and provider side effect with the accepted evidence.

Use one decision per proposed reality check:

- **COVERED:** The required behavior and protected boundary are already evidenced and unchanged. Credit the previous result and do not rerun it; report the next implementation/activation task.
- **NEW:** A required business behavior or real environment boundary has never been observed. State precisely what software/CI cannot prove, combine compatible observations into the smallest operator-facing scenario, and accept the resulting evidence once.
- **INVALIDATED:** A specific code/configuration/identity change or actual contradiction undermines a previously accepted assertion. Record **what changed and why that exact proof no longer applies**; repeat *only* the affected observation, not the whole old test or unrelated phases.
- **BLOCKED:** Required credentials, permission, provider access or a safety fact are unavailable. Stop the dependent action without faking PASS or provoking retries. Continue other independent approved work; do not create substitute test work orders or a new review gate.

This classification is a **decision rule inside existing Phase 5–8 acceptance**, not a new approval, document, PR, checklist or physical test. The operator may report a result once; preserve it without requesting a second screenshot. If a newly affected security/data-preservation/remote-identity boundary genuinely needs verification, fail closed until that narrow evidence exists. Existing Level 3 operator approval, exact-head final CI and documented deployment/rollback authority are governed by GOVERNANCE.md; compatible development rollout actions may be authorized together.

**Phase 7 pilot interpretation:** The roadmap's scenario catalog describes coverage for realistic repeated *operation*, not a command to rerun every historical camera, offline, receipt or Google Drive test. Review credited evidence first, observe normal integrated field use for *unproven interactions or newly activated behavior*, and record only missing/invalidated boundaries. This does not waive the actual integrated pilot or Phase 8 production-specific reality gates.


## Required behavior boundaries

As Team grows, automated coverage should be organized around state/identity boundaries rather than UI snapshots alone.

### Authorization and assignment

Cover:
- organization isolation;
- Admin vs Contractor and tier-authorized Supervisor permissions, scoped team/organization isolation and Product Owner-only entitlement authority;
- server-authoritative assignment;
- assign/reassign validation;
- durable contractor download receipt versus human acceptance: explicit Accept or the operator-approved deliberate Start Work tap queues exact-instance ACK before START atomically; duplicate/restart/replay preserves both UUIDs/times, existing acknowledgment is reused, and download/sign-in/refresh/Finish or historical Start never backfills acceptance;
- consent-required handoff of in-progress work;
- stale/unauthorized client requests denied by server;
- narrow RPC behavior and direct-table privilege boundaries.

### Offline work orders

When Phase 3 is implemented, cover:
- assigned WOs persisted locally;
- cached WOs survive process/app restart;
- offline opening of downloaded assignments;
- offline ACK/Start/Complete intent persisted durably;
- reconnect sync is idempotent;
- locally started work is not silently destroyed by remote reassignment/cancellation;
- conflicts remain visible/recoverable until resolved;
- one WO failure does not corrupt unrelated local WOs.

### Photo identity and capture

When photo capture is implemented, preserve FPP-proven boundaries:
- permanent photo UUID reserved before capture;
- every shutter press has unique protected identity/file;
- immutable Team WO binding;
- protected original persists despite callback/preparation/network/upload failure;
- multi-shot capture cannot overwrite prior shots;
- process restart recovers durable captured photos;
- camera controls cannot mutate photo/WO identity.

### Preparation

Cover:
- prepared/compressed copy is separate from original;
- orientation remains usable;
- preparation failure preserves original;
- restart can resume/recreate missing eligible prepared derivatives;
- preparation concurrency cannot corrupt identity/files.

### Sync/upload

Cover:
- queued state survives restart;
- retry preserves exact original Team WO and remote destination identity;
- known-safe failure remains retryable;
- confirmed success is durable before cleanup;
- `UNCERTAIN`/ambiguous remote outcome stops blind retry;
- duplicate-prevention/reconciliation rules;
- one photo failure does not corrupt unrelated photos;
- local original deletion requires confirmed applicable final client-package delivery + durable local/server bookkeeping + verified private retention/closure of excluded evidence;
- private holding receipt, review/package approval, Send and notifications cannot authorize original cleanup;
- rejected/excluded/cancelled/never-sent evidence stays truthful and protected; terminal cleanup restart never triggers re-upload.

### Admin visibility

Cover that dashboard/server-derived counts distinguish:
- field status;
- assignment receipt;
- captured photos known to server;
- privately received prepared evidence versus confirmed client-package delivery;
- waiting/failed/uncertain photos;
- review policy/decisions, selected coverage and package approval separately from Send/confirmed delivery;
- complete/problem derived presentation without falsely marking excluded evidence client-delivered.

### Phase 5/6 workflow and optional alerts

The complete plans approved 2026-10-05 govern additional coverage: company/template/destination isolation and defaults, private object authorization/content receipts, Review required On/Off, bulk revision races, approval invalidation, immutable Send/remote IDs, cross-run release coverage and active correction-obligation supersession. Follow-ups preserve same WO/client number and old history while requiring new run/assignment/receipt/Accept and zero capture counts. Verify bounded workspace navigation, server-saved drafts, stale refresh conflicts and account isolation.

Optional alerts require per-type/channel/device authorization, timing/timezone/DST/quiet-hour rules, snooze versus resolution, deduplication, role/endpoint revocation, generic private payloads and authorized click. Real supported phone/computer delivery and OS/browser limitations are a Phase 6 device gate; mocked push success cannot prove them. Notification failure does not change job or photo authority. See the complete Phase 5/6 plans linked from the approved roadmap for exact combined gates; preserve accepted Phase 4 observations.

### Approved shared-access and recovery amendment

The [shared-access amendment](docs/SUPERVISOR_ACCESS_RECOVERY_AMENDMENT_2026-10-05.md), revision 1, approved **2026-10-05 at 17:40:18 America/Chicago (22:40:18 UTC)** in [PR #39](https://github.com/timbone72-CC/field-work-hub/pull/39), adds its section 11 matrix to the whole Phase 5/6 evidence gates. Verify every allowed/denied tier action, owner-only tier/allowance changes, Admin delegation within capacity, owner suspension precedence, stale JWT/session denial, scope-filtered joins/counts/drafts/templates/photo paths/history and all direct-table/Storage/RPC boundaries. The owner's platform capability alone cannot inspect customer photos or Send.

Prove roster transfer does not move active WO authority/history, explicit handoff preserves photo/run/provider identity, started reassignment retains consent, and disabled Admin jobs remain manageable only by an authorized replacement. Exact recovery cutoffs include pre-cutoff registered accepted evidence received later but exclude later photos under an old WO, removed team's future work, cross-user/tenant evidence and reused email/new UUID. A valid recovery Auth session still cannot use work/account mutations or enroll for new work alerts.

Prove accepted original-owner transfers/receipts continue narrowly after ordinary work disablement, unaccepted offline evidence stays protected/exportable without false acceptance, and same-device read-only export/cancellation/storage failure cannot delete sources. Test additive migrations/account isolation and unchanged cleanup/retention guards. Recovery email tests cover existing verified recipient, no implicit signup, generic requests, rate limits, fixed callback, expiry/replay/token scrub and exact authorization on every request.

Add the amendment's disable/reconnect/transfer/old-photo recovery sequence to the existing combined Phase 5 gate, and its tier/owner/team/shared-edit/recovery-email/scoped-push sequence to the combined Phase 6 gate. Actual permitted TEST mailbox delivery/link exchange and protected device export are genuine evidence boundaries. Missing sender/verified identity is BLOCKED; no mocks claim physical PASS. Phase 7 observes these behaviors as part of integrated pilot operation, crediting accepted evidence rather than rerunning every prior scenario; Phase 8 proves production sender/domain/callback/retention and second-device cloud recovery. Preserve accepted Phase 4 camera observations. No letter-level plan approval is introduced.

## Realistic integration tests

Mocks/fakes are useful during development but do not prove physical Android, network, camera, or Google Drive/provider reality.

Use real-device checks only for the smallest boundary automation cannot honestly prove, such as:
- actual CameraX capture/controls;
- app/process restart on a real device;
- offline/airplane-mode usability;
- Android background execution behavior;
- real remote upload/resume/reconciliation behavior;
- device storage pressure where relevant.

Never use live customer work/photos when disposable test data can prove the behavior.

## Supabase verification

For Supabase Level 3 changes, test the exact authorization boundary using real JWT/RLS behavior or an equivalent controlled project context:
- allowed same-org action succeeds;
- wrong-role action fails;
- wrong-org/cross-tenant action fails;
- bogus/invalid assignee/target fails;
- direct broad table operations remain denied when narrow RPCs are intended;
- migrations are mirrored and advisors checked.

## Offline/retry coverage

Changes affecting offline work or retry must include at least:
- network unavailable before action;
- network loss during/after action where meaningful;
- process/app restart with pending local work;
- repeat sync/retry is idempotent;
- stale server data does not silently overwrite protected local progress;
- reconnection converges or surfaces a conflict instead of guessing.

## Failure-containment and recoverability evidence

For a new or materially changed boundary, use the approved [FWH Failure Containment and Recovery Standard](GOVERNANCE.md#fwh-failure-containment-and-recovery-standard) with the relevant existing phase test suite. Test **both sides** of an affected failure domain: the risky operation stops safely and a genuinely independent eligible operation can continue. Do not infer independence when the dependency (service, authorization, company root, rate limit or provider quota) is shared.

Select proportionate checks for the actual touched boundary:
- Lost connection, denied Auth/RLS, failed preparation/provider response, server restart, expired worker lease or lost acknowledgment: retained original/local outbox/remote IDs and truthful status; never false success or premature cleanup.
- Duplicate/overlapping requests, two workers/packages/users/organizations and shared-parent folder creation: per-identity single-flight, current authorization, immutable destination, no duplicate remote files or cross-tenant access.
- Known-safe retry, uncertain upload, recovery after restart and stale response: safe idempotent continuation where proven; otherwise the affected operation stays held and requires exact-ID reconciliation.
- Admin save conflict, optional alert/email outage and app-update failure: unrelated jobs remain functional where authorized; unsaved input, local records and old supported data remain recoverable; a useful problem/recovery message is surfaced.

Use mocked/source/SQL failure injection for deterministic cases, and **only the smallest previously unproven physical/device/provider gate** for outcomes that software cannot verify. Record exact failure scope, retained evidence, unaffected progress, user-visible status, recovery result and PASS/FAIL/BLOCKED in the current authoritative implementation record. Reuse accepted earlier phone/provider tests; a changed failure boundary, not reassurance, justifies a targeted retest. No extra numbered phase, redundant complete suite, or separate approval is created by this standard.

## Failure gate

A required test failure stops:
- verification claims;
- merge;
- publication/deployment;
- device-gate progression that assumes the failed behavior works.

Fix the failure, rerun the focused test, then run the final complete suite once when the branch is ready.

## Device-gate staging

The approved numbered parent-phase plan owns the verification schedule for all its lettered sections. For each phone, laptop or provider gate, record the concrete behavior software cannot prove and which subsequent work depends on that observation. A laptop check is selected for its actual workflow boundary, not as an automatic companion to every phone check. Lettered-section, branch/PR and session boundaries alone do not justify another device gate or design approval.

Combine checks that can safely share one staged runtime. More than one device/provider gate inside a phase is justified only by a real evidence dependency or newly observed contradiction, with its reason recorded. Reuse accepted observations; repeat only the affected checks when a changed runtime or failure invalidates their evidence. Required tests, exact-head complete-suite verification and Level 3 pre-merge approval still apply.

Do not fragment development into repeated phone checks. Follow `docs/PHASE_STAGING_DOCTRINE.md`:

**build as far as automated evidence can honestly prove → freeze the tested runtime at the genuine device boundary → run one straight-line device gate → record PASS/BLOCKED/FAIL → continue from that evidence.**

## Reporting

When reporting verification:
- label focused vs complete-suite runs accurately;
- distinguish mocked/fake integration evidence from real backend/provider/device evidence;
- record the exact branch/SHA for staged device builds;
- do not claim a physical behavior passed from unit tests alone;
- record real-device observations once when they prove the required behavior.

## Relationship to the governance set

- `AGENTS.md` owns mandatory entry/reread rules.
- `docs/ROADMAP.md` owns approved phase behavior and completion gates.
- `CHANGE_CONTROL_CONTRACT.md` owns risk classification, approval, diff control, and rollback.
- `INTEGRATION_CONTRACT.md` owns authority/synchronization boundaries across systems.
- `docs/PHASE_STAGING_DOCTRINE.md` owns staging at genuine real-device boundaries.
