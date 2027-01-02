# Field Work Hub — Project Governance

## Purpose and authority

This is the universal work-control layer for the separate Field Work Hub (FWH) project. It adapts proven FPP governance without adopting FPP's single-user architecture or modifying FPP. Feature details remain in FWH's existing contracts and approved roadmap. Use the largest coherent change that can be understood, safely reversed, and verified.

## Engineering integrity with minimum necessary complexity

**Operator-approved direction — 2026-12-14.** FWH shall maintain strong contract integrity, feature preservation and accountability without copying FRN's architecture or governance infrastructure. Apply five permanent principles within the existing contracts:

- **Reuse first:** improve the existing authoritative owner rather than add a competing implementation, verifier, approval service or recovery path.
- **Justify complexity:** introduce components, dependencies or procedural controls only for a demonstrated need proportional to the risk.
- **Preserve functionality:** no silent feature removal, regression, data loss or weakening of security, authority, retention or release protections.
- **Verify proportionately:** credit valid accepted evidence, avoid duplicate verification, and retain required coverage and genuine changed-boundary checks.
- **Define completion:** use coherent work packages with finite, evidence-based finish lines; stop when the approved outcome is met.

The [approved architectural health improvement plan](docs/ROADMAP.md#architectural-health-improvement-plan--approved-december-14-2026) is a bounded consolidation effort, not a new product phase, contract, governance platform or recurring audit cycle. Existing approval levels, protected operations, mandatory CI, evidence standards, project separation and production gates remain in force.

## Operating cycle

1. **Discover:** read governed main, relevant open PRs/branches, the active implementation record, and affected live-system state before taking over work.
2. **Classify:** record goal, scope key, affected surfaces, Level 1/2/3, authoritative branch, rule packs, protected behavior, external systems, rollback, and verification.
3. **Continue:** use the existing authoritative line if it already owns the scope. Do not silently restart overlapping work from main.
4. **Implement in the owner:** prefer the largest safe coherent batch; no duplicate authorization, offline, photo, queue, or remote-write path merely to avoid an existing design.
5. **Verify proportionally:** focused evidence during implementation; one final complete suite on the exact runtime head when required; smallest genuine device/provider gate.
6. **Reconcile external state:** source, approved migrations/configuration, real deployed state, and recorded physical evidence must agree.
7. **Handoff:** maintain a durable resume point with exact next checkpoint and unresolved gates.
8. **Close:** evidence, external state, cleanup decisions, roadmap, approval, and merge/deployment state must tell the same story.

## Operator interaction and autonomous execution

The **one-step rule applies only to instructions for the human operator**: give one actionable instruction at a time and await its result. It does not limit the agent to one tool call, commit, fix, check, or development action per response. Within approved scope, complete the largest safe coherent batch without repeatedly requesting “Next” or treating a chat reply as an approval gate. Stop only for genuine blockers, missing required decisions/approvals, changed scope, or necessary human/device/provider evidence. Follow the authorization rule in Durable handoff and closeout; a combined explicit development authorization is not several approvals. Report the actual completed work and remaining gate.

## Completion-first construction direction

**One primary subphase, one selected construction task.** The existing [ROADMAP construction register](docs/ROADMAP.md#completion-first-v1-construction-register--current-execution-direction-november-11-2026) identifies the active unfinished task and exact business Definition of Done. Work should close its implementation and applicable acceptance before starting the next feature. Do not interpret a merged PR, green CI, or a written status change as functional completion. When a specific dependency prevents operational acceptance, keep the feature unfinished and finish the missing dependency first, including across task/subphase boundaries if necessary. An acceptance dependency does not bar safe prerequisite construction. If an external/device/provider blocker cannot be resolved now, continue the next independently eligible approved task, preferring the same subphase. Record the blocker, selected dependency/independent task and return condition through the existing roadmap and handoff; return and combine acceptance where practical. Optional or unrelated functionality is not an activation prerequisite. Never bypass a mandatory security or data-protection dependency. Existing incident/safety, scope approval and Level-3 merge protections remain unchanged. The existing governance check verifies a PR's task identity against the current trusted roadmap; it cannot verify provider or device truth. No new approval or retest stage is created.

**Permanent functionality first.** Build approved permanent business behavior on the existing operational path and test that behavior directly. Do not add pinned TEST photo/job/package identities, test-only runtime branches, alternate test workers/updaters or new default-OFF gates merely to conduct acceptance. Fixtures, mocks and normal environment configuration remain valid; preserve fail-closed security, recovery and operator-selected optional settings. Remove existing temporary mechanisms as part of the selected task without retroactive retesting.

The existing trusted governance check inspects added operational-source lines for identifiable pins, temporary/parallel paths and disabled cleanup/delivery gates. Incomplete inspected diffs block. Ordinary work requires no additional approval. A genuinely necessary exception must use `Completion exception: NECESSARY: concrete reason; Remove when: condition` and explicit operator consent to that specific exception. For an owner-originated PR, record actual chat consent as `Completion exception approved head: FULL_SHA` and `Completion exception approval evidence: CHAT: YYYY-MM-DD decision and exception scope`. One chat approval may cover both the merge and a clearly disclosed exception; ordinary merge consent alone does not approve an undisclosed exception. The operator may alternatively comment directly with `APPROVE COMPLETION EXCEPTION #<PR number> <head SHA>`; the agent must never impersonate that direct comment. A new head invalidates old consent. Disclose exceptions that patterns cannot detect under the same rule. The checker is conservative and cannot judge all architecture or independently distinguish human authorship if credentials are shared. Exceptions do not relax mandatory security or deletion safeguards.

Use the existing physical/provider field as `NONE`, `FWH-AC#: NEW: specific unproven behavior`, or `FWH-AC#: INVALIDATED: scenario; Prior evidence: reference; Changed boundary: concrete change or contradiction`. New commits or phase labels are not invalidation. Roadmap closures require `Activation evidence` and `Acceptance evidence` fields naming closing task IDs and citing the existing record; reasoned N/A is only for tasks without an activation boundary. Moving the selected task past an unfinished task requires a genuine BLOCKED state, `Construction blocker` and `Resume condition`. These checks validate declarations, not the truth of physical evidence. Preserve existing required CI, Level 3 approval and activation authority; no new routine approval or test stage.

## One authoritative implementation line

Only one branch/PR may be authoritative for materially overlapping scope. Before creating a new line, inspect all open PRs, relevant branches and the last durable build-state record.

If replacing a line, explicitly record the reason, what tested or untested work carries forward, the replacement branch/PR, and the old line's disposition. Do not close a branch solely to make GitHub's duplicate-scope check pass. Independent changes may proceed concurrently only when their ownership and touched surfaces do not conflict.

## Source of truth and external-state parity

- Completed code, contracts and approved roadmap: governed FWH main.
- In-progress changes: main **plus** the single authoritative PR/branch, its impact/build-state record and any legitimate live state already changed for that scope.
- Supabase schema, migrations, RLS, grants, Auth callbacks and Edge Functions: reconcile deployed Team state against the exact authoritative line; never infer from main alone while a Level-3 change is pending.
- Team Android packages/signers, hosting and CI configuration: record environment, revision and rollback when modified.
- Company-controlled HNP Drive objects/photos are operational data, not Git-controlled configuration; verify provider truth at the appropriate roadmap gate without manufacturing live work.
- If a persistent external configuration cannot be stored in source, record its non-secret value/class, purpose, environment, verification and rollback in the active record.

Material contradictions stop the affected implementation until reconciled. Never create a substitute backend or rename a technical identity because current main lacks an in-progress change.

## Protected scope and project separation

FWH is the multi-user, offline-capable work-order system; FPP is the separate working single-user photo product. FPP may be read as a proven reference only. FWH work must not mutate FPP's repository, app, package, authentication, storage, permissions, production files or field data.

Preserve FWH's server-controlled organization/role/assignment authority, protected offline evidence, immutable work-order/run/photo identities, fail-closed uncertain remote outcomes and exact server-mediated delivery. No governance/branding task silently changes them.

## FWH Failure Containment and Recovery Standard

**Permanent, cross-phase rule — operator approved 2026-11-01:** A failure in one operation, work order, delivery package, contractor account, device or external integration must **not unnecessarily interrupt independently safe operations**. Preserve durable work and evidence, prevent duplicate or conflicting actions, show truthful affected status and a concrete recovery path, and restore progress without silently reassigning authority or data. When continuing risks integrity, security, authorization or uncertain remote writes, stop **the smallest provably isolatable failure domain**, not the whole system by default.

Every new or changed runtime boundary must identify (1) the failure domain and any truly shared dependency; (2) which unrelated actions can safely continue; (3) durable state and evidence retained before failure; (4) known-safe retry versus identity-bound reconciliation or human intervention; (5) user/Admin-visible problem and next action; and (6) recovery, rollback and narrowly scoped verification. A shared service outage can genuinely affect multiple operations: never invent independent availability, bypass revoked access, replace a remote identity, or claim success to keep the interface moving.

**Enforcement:** `INTEGRATION_CONTRACT.md` specifies cross-system failure behavior; `TESTING_CONTRACT.md` requires proportionate failure and recovery evidence; `docs/ROADMAP.md` incorporates the standard into existing Phase 5–8 release criteria. The authoritative scope record tracks actual PASS/PENDING/BLOCKED evidence. This is **not a new phase**, automatic approval, separate testing campaign, or permission to repeat accepted physical tests. A required failure blocks that affected gate and applicable merge/release, but unrelated approved development may continue safely.

## Classification, approvals and batching

The existing CHANGE_CONTROL_CONTRACT.md defines Level 1/2/3 and approvals. If uncertain, classify upward; scope expansion requires reassessment. Level 3 always requires **explicit operator pre-merge approval**. Design approval and a PR field marked APPROVED alone are not proof of that decision. For all owner-originated PRs, including changes to the trusted governance checker, a single explicit operator approval in chat is sufficient: the agent records the actual decision/date and authorized scope as `Level 3 approval evidence: CHAT: YYYY-MM-DD decision and scope`, the full reviewed SHA as `Level 3 approved head`, and `Level 3 merge approval: APPROVED`. The agent may record this only after the real operator approves that exact revision; no invented, inferred, stale or blanket consent. GitHub checks record shape, exact head and owner-originated PR identity; it cannot independently authenticate chat. Alternatively the operator may comment directly with `APPROVE LEVEL 3 MERGE #<PR number> <head SHA>`. External PR bodies cannot establish owner consent; if the operator wants to approve externally contributed work in chat, first review and bring the proposed changes onto an owner-controlled branch and PR, then present that exact head for approval. The agent must never post the direct owner marker on the operator's behalf. Explicit completion-exception consent and all mandatory CI, branch protection and release gates remain required. A new head requires fresh consent. Account identity is not independent proof of human authorship when credentials are shared. No additional approval service.

Workflow trust and required CI changes, structural deletion/rename of protected application or test files, and identifiable test-case removals require Level 3 review. The existing regression suites remain mandatory; these narrow structural checks do not prove all behavioral preservation. Shared verification maintenance limited to workflow files, CI tests and the named governance documents may use the existing FWH-PLATFORM metadata with Construction task N/A, Level 3 and explicit owner approval; business source, migrations, release helpers and feature tests cannot use that route. Preserve the actual selected business task and all acceptance evidence. The already approved architectural cleanup (scope `fwh-health-batch-2`) may use FWH-PLATFORM / FWH-AC1, FINISH and Construction task N/A only for modifications to the existing delivery `index.ts` and its hosted-cutover-off regression test together. This is limited to retiring the completed fixed-package TEST pins; no migrations, other product source, file deletion/rename, activation, or new feature construction is authorized. Retain exact-head Level 3 approval, all mandatory checks and the selected 6F-T02 business task.

The **numbered parent phase** is the design-approval unit. Its plan must cover every lettered section before implementation begins. A single recorded parent-phase approval authorizes the included implementation across all change levels within unchanged scope; Level 3 still requires separate explicit approval before each runtime merge. Lettered sections organize implementation and evidence, not repeated design approvals.

Do not repeatedly request permission for unchanged approved work because a lettered section, branch/PR, work session or device gate ends. Build through the largest safe verifiable batch and stop only at real decisions, contradicted physical/provider evidence, required failures, unapproved scope or the Level-3 merge gate.

Record the parent-phase plan/revision, approval evidence and planned dependency/evidence boundaries in the active record. Detailed impact records and implementation notes may refine already-approved behavior without becoming new approval gates. A partial-section approval authorizes only its recorded scope; do not infer approval of unspecified remaining sections. When an existing phase has material gaps, preserve approved decisions and passing evidence, finish the missing remainder as one consolidated amendment, and request approval only for material decisions not already authorized. Do not retroactively invalidate completed work or repeat accepted tests merely to comply with the clarified planning format.

## Durable handoff and closeout

For each active Level 2/3 scope, keep one authoritative impact/build-state record with baseline and rollback SHA, branch/PR and current head, implemented scope, external state touched, passed and incomplete evidence, blocked risks, next exact gate, and operator approval/merge status.

A scope is not complete until implementation, required automated and real evidence, live configuration parity, consciously retained or cleaned disposable fixtures, roadmap/current status and merge state agree. **For an approved feature intended to run, the finish line is deployed, enabled and verified in its authorized environment.** Safe staging and default-OFF source switches are temporary rollout controls; an implemented-but-OFF feature remains incomplete. After the applicable acceptance passes, leave the authorized feature enabled. An OFF handoff must identify the actual failed check, unmet dependency, missing authorization or explicit operator choice, plus the exact next action and resume condition in the existing record. Do not turn a passing feature back OFF or switch to another feature merely because staging has ended.

Prepare the complete rollout: exact tested revision, target, switches, affected behavior, rollback and only NEW or INVALIDATED evidence. In the current operator-confirmed isolated FWH development environment (existing TEST; no public or customer work), request one explicit authorization for compatible Level 3 merge, deployment and activation actions with these boundaries stated together. This approval covers only the named actions; ordinary Level 1/2 development proceeds within its authorized scope. Complete the approved rollout and acceptance without routine intermediate approvals. A new material risk, scope change, missing mandatory control, destructive action, unapproved provider write, real-customer or production action requires its own applicable authority; never infer remote-write authority from a merge-only approval. Existing platform restrictions and FPP separation remain. Reclassify the environment before customer intake or outside production use; Phase 7 internal pilot and Phase 8 production readiness retain their required gates. Preserve operator-selected OFF options. Do not create a second environment or release ritual merely because the existing development environment is named TEST.

Use the existing active record and PR handoff for status/evidence, not a new report or commit per checkpoint. Consult historical snapshots only when needed to resolve an actual question or contradiction; do not routinely reread them or archive them again. Consolidate superseded notes into the existing archive only as needed to keep the current record within its existing size gate; retain all evidence. Report completion from the current verified task register (separate built, blocked and operationally complete; no guessed percentage). Verify operator-facing controls against current source or observed screens, preserve settled product decisions, and use the existing update/release path rather than inventing one.

## GitHub's limited enforcement

GitHub can check mandatory PR metadata, exact branch name, duplicate declared scope keys, obvious sensitive-path minimum levels, and CI status. With repository-admin protection, it can also require PRs/checks, block force pushes/deletions and require resolved discussions. It cannot establish correct rule-pack selection, verify physical evidence or authenticate an operator approval where automation shares an identity. These remain human/contract responsibilities. A workflow file is not branch protection: verify admin-side settings before claiming hard enforcement.

## Precedence

When documents materially disagree, stop the affected path and reconcile:
1. GOVERNANCE.md for universal work-control procedure;
2. PROJECT_PROFILE.md for FWH architecture and project boundary;
3. CHANGE_CONTROL_CONTRACT.md, TESTING_CONTRACT.md and INTEGRATION_CONTRACT.md for their respective detailed rules;
4. approved docs/ROADMAP.md plus scope-specific design/impact record for permitted behavior and phase boundaries;
5. current scope build-state/handoff for observed status, never for overriding contracts.

AGENTS.md is the short entry point and RULE_INDEX.md selects the relevant packs. Lower layers may add detail, not silently override higher authority.
