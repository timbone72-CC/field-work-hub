"""Exercise the actual governance workflow offline; no GitHub writes or device tests."""
import base64
import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import textwrap
import unittest
from unittest.mock import patch

WORKFLOW = Path(".github/workflows/governance-check.yml").read_text()
SOURCE = textwrap.dedent(WORKFLOW.split("python3 - <<'PY'\n", 1)[1].rsplit("\n          PY", 1)[0])
CODE = compile(SOURCE, "governance-check.yml", "exec")
BASE, HEAD = "a" * 40, "b" * 40
REPO = "owner/fwh"
BODY = """- Scope key: completion-check-example
- Goal: Finish approved feature
- Affected surfaces: Android
- Change level: Level 2
- Authoritative branch: example
- Required rule packs: GOVERNANCE.md
- Protected behavior: existing authority
- External systems changed: None
- Rollback point: baseline
- Verification boundary: focused CI
- Level 3 merge approval: N/A
- Construction task: 5E-T02
- Feature / milestone: FWH-F05 / FWH-AC2
- Work lane: FINISH
- Business outcome: Finish the normal guarded cleanup feature
- New physical/provider evidence: NONE

## Evidence / Remaining Gates
Verified prior evidence. Next: normal activation.
"""
def roadmap(first="ACTIVE", second="PLANNED", selected="5E-T02"):
    return ("## Completion-first V1 construction register — example\n"
            "- Primary subphase: **5E**\n"
            f"- Next construction task: **{selected}**\n"
            f"| **5E-T02** | FWH-F05 / FWH-AC2 | {first} | detail |\n"
            f"| **5E-T03** | FWH-F05 / FWH-AC2 | {second} | detail |\n")

def health_roadmap(selected="fwh-health-149", paths=None):
    if paths is None:
        paths = ("supabase/migrations/*.sql, "
                 "tests/supabase/phase_5_client_destination_proposal_gate.sql, "
                 "docs/ROADMAP.md")
    return ("## Architectural health improvement plan — example\n"
            "- Health execution order: fwh-health-149, fwh-health-efficiency, "
            "fwh-health-cleanup, fwh-health-production\n"
            f"- Active health scope: {selected}\n"
            f"- Health allowed paths: {paths}\n\n" + roadmap())


class CompletionGovernance(unittest.TestCase):
    def check(self, line="return ownerId.equals(receipt.photoId);", body=BODY,
              filename="app/src/main/X.java", comments=(), after=None, file_changes=None,
              author="owner", head_repo=REPO, before=None):
        event = {"pull_request": {"number": 123, "body": body, "draft": False,
                 "user": {"login": author},
                 "head": {"ref": "example", "sha": HEAD, "repo": {"full_name": head_repo}},
                 "base": {"sha": BASE, "repo": {"owner": {"login": "owner"}}}}}
        def fake_api(request, timeout=30):
            url = request.full_url
            if "/pulls?state=open" in url:
                result = []
            elif "/pulls/123/files?" in url:
                result = file_changes if file_changes is not None else [
                    {"filename": filename, "status": "modified",
                     "additions": 1, "deletions": 0, "patch": "+" + line}]
            elif "/issues/123/comments?" in url:
                result = list(comments)
            elif "/contents/docs/ROADMAP.md?ref=" in url:
                document = after if url.endswith(HEAD) and after is not None else (before or roadmap())
                result = {"content": base64.b64encode(document.encode()).decode()}
            else:
                raise AssertionError(url)
            return io.BytesIO(json.dumps(result).encode())
        with tempfile.NamedTemporaryFile(mode="w") as payload:
            json.dump(event, payload)
            payload.flush()
            output = io.StringIO()
            with patch.dict(os.environ, {"GITHUB_EVENT_PATH": payload.name,
                            "GITHUB_TOKEN": "fake", "GITHUB_REPOSITORY": REPO}), \
                    patch("urllib.request.urlopen", fake_api), contextlib.redirect_stdout(output):
                try:
                    exec(CODE, {})
                    return True, output.getvalue()
                except SystemExit as exc:
                    self.assertEqual(exc.code, 1, output.getvalue())
                    return False, output.getvalue()

    def health_body(self):
        return (BODY.replace("completion-check-example", "fwh-health-149")
                .replace("Affected surfaces: Android", "Affected surfaces: Supabase")
                .replace("Change level: Level 2", "Change level: Level 3")
                .replace("Level 3 merge approval: N/A", "Level 3 merge approval: APPROVED")
                .replace("Construction task: 5E-T02", "Construction task: N/A")
                .replace("FWH-F05 / FWH-AC2", "FWH-SAFETY")
                .replace("Work lane: FINISH", "Work lane: SAFETY")
                .replace("Finish the normal guarded cleanup feature",
                         "Fix authority https://github.com/owner/fwh/issues/149")
                .replace("## Evidence", f"- Level 3 approved head: {HEAD}\n"
                         "- Level 3 approval evidence: CHAT: 2026-12-15 approved selected correction\n\n"
                         "## Evidence"))

    def test_health_sequence_blocks_unselected_and_out_of_scope_work(self):
        road = health_roadmap()
        body = self.health_body()
        regression = "tests/supabase/phase_5_client_destination_proposal_gate.sql"
        migration = {"filename": "supabase/migrations/20261215180000_example.sql",
                     "status": "added", "additions": 1, "deletions": 0, "patch": "+SELECT 1;"}
        test = {"filename": regression, "status": "modified",
                "additions": 1, "deletions": 0, "patch": "+SELECT 1;"}
        self.assertTrue(self.check(body=body, before=road, file_changes=[migration, test])[0])
        self.assertFalse(self.check(body=BODY, before=road)[0])
        self.assertFalse(self.check(body=body.replace("fwh-health-149", "fwh-health-efficiency"),
                                    before=road, file_changes=[migration, test])[0])
        self.assertFalse(self.check(body=body, before=road, file_changes=[migration])[0])
        self.assertFalse(self.check(body=body, before=road,
                                    file_changes=[dict(migration, status="modified"), test])[0])
        self.assertFalse(self.check(body=body, before=road, filename="supabase/functions/extra.ts")[0])
        self.assertFalse(self.check(body=body.replace("/issues/149", "/issues/150"),
                                    before=road, file_changes=[migration, test])[0])
        self.assertFalse(self.check(body=body.replace("APPROVED", "PENDING"),
                                    before=road, file_changes=[migration, test])[0])
        urgent = body.replace("fwh-health-149", "urgent-incident").replace(
            "Fix authority", "URGENT: Fix independent incident").replace("/issues/149", "/issues/150")
        self.assertTrue(self.check(body=urgent, before=road, filename="supabase/functions/other.ts")[0])
        self.assertFalse(self.check(body=urgent.replace("URGENT: ", ""), before=road,
                                    filename="supabase/functions/other.ts")[0])

    def test_health_transition_requires_evidence_and_preserves_order(self):
        road = health_roadmap()
        next_road = health_roadmap("fwh-health-efficiency",
                                   ".github/workflows/android-ci.yml, docs/ROADMAP.md")
        body = self.health_body()
        cited = body.replace("## Evidence",
                             "- Activation evidence: PASS: fwh-health-149 deployed to TEST #123\n"
                             "- Acceptance evidence: PASS: fwh-health-149 verified #123\n\n"
                             "## Evidence")
        def check(candidate, text=cited):
            return self.check(body=text, before=road, after=candidate,
                              filename="docs/ROADMAP.md")[0]
        self.assertFalse(check(next_road, body))
        self.assertTrue(check(next_road))
        self.assertFalse(check(next_road, cited.replace("PASS: fwh-health-149 deployed", "N/A: fwh-health-149 deployed")))
        self.assertFalse(check(health_roadmap("fwh-health-cleanup", "docs/ROADMAP.md")))
        self.assertFalse(check(roadmap()))
        self.assertFalse(check(next_road.replace("fwh-health-149, fwh-health-efficiency", "fwh-health-efficiency, fwh-health-149")))
        self.assertFalse(check(next_road.replace("Health allowed paths:", "Untrusted paths:")))
        self.assertFalse(check(health_roadmap("COMPLETE", "NONE")))
        self.assertTrue(self.check(before=health_roadmap("COMPLETE", "NONE"))[0])

    def test_normal_and_fixture(self):
        self.assertTrue(self.check()[0])
        self.assertTrue(self.check('String id = "TEST-P4-FINISH-1005";',
                                   filename="app/src/test/X.java")[0])

    def test_pins_require_independent_exact_head(self):
        line = 'String id = "d23443e0-2abb-4df4-912f-859b9367aaef";'
        self.assertFalse(self.check(line)[0])
        body = BODY.replace("## Evidence", "- Completion exception: NECESSARY: isolated real failure; Remove when: defect fixed\n\n## Evidence")
        marker = f"APPROVE COMPLETION EXCEPTION #123 {HEAD}"
        self.assertFalse(self.check(line, body)[0])
        self.assertFalse(self.check(line, body, comments=[{"user": {"login": "agent"},
                         "author_association": "OWNER", "body": marker}])[0])
        self.assertFalse(self.check(line, body, comments=[{"user": {"login": "owner"},
                         "author_association": "OWNER", "body": marker.replace(HEAD, BASE)}])[0])
        self.assertTrue(self.check(line, body, comments=[{"user": {"login": "owner"},
                        "author_association": "OWNER", "body": marker}])[0])
        receipt = body.replace("## Evidence",
                               f"- Completion exception approved head: {HEAD}\n"
                               "- Completion exception approval evidence: CHAT: 2026-12-15 operator approved the necessary exception\n\n"
                               "## Evidence")
        self.assertTrue(self.check(line, receipt)[0])
        self.assertFalse(self.check(line, receipt.replace(HEAD, BASE))[0])
        self.assertFalse(self.check(line, receipt.replace("CHAT:", "UNKNOWN:"))[0])
        self.assertFalse(self.check(line, receipt, author="contributor")[0])
        self.assertFalse(self.check(line, receipt, head_repo="contributor/fwh")[0])
        self.assertFalse(self.check(line, receipt.replace("Completion exception approval evidence", "Level 3 approval evidence"))[0])

    def test_level3_approval_is_exact_head_and_owner(self):
        body = BODY.replace("Level 2", "Level 3").replace(
            "Level 3 merge approval: N/A", "Level 3 merge approval: APPROVED")
        marker = f"APPROVE LEVEL 3 MERGE #123 {HEAD}"
        def comment(login="owner", association="OWNER", text=marker):
            return {"user": {"login": login}, "author_association": association, "body": text}
        for comments in [[], [comment(login="agent")], [comment(association="MEMBER")],
                         [comment(text=marker.replace(HEAD, BASE))],
                         [comment(text="quoted: " + marker)]]:
            self.assertFalse(self.check(body=body, comments=comments)[0])
        self.assertTrue(self.check(body=body, comments=[comment()])[0])
        self.assertFalse(self.check(body=body.replace("APPROVED", "PENDING"),
                                    comments=[comment()])[0])

    def test_chat_approval_record_requires_current_head_and_owner_origin(self):
        body = BODY.replace("Level 2", "Level 3").replace(
            "Level 3 merge approval: N/A", "Level 3 merge approval: APPROVED")
        receipt = body.replace("## Evidence",
                               f"- Level 3 approved head: {HEAD}\n"
                               "- Level 3 approval evidence: CHAT: 2026-12-14 operator approved reviewed example\n\n"
                               "## Evidence")
        self.assertTrue(self.check(body=receipt)[0])
        self.assertFalse(self.check(body=receipt.replace(HEAD, BASE))[0])
        self.assertFalse(self.check(body=receipt.replace("CHAT:", "UNKNOWN:"))[0])
        self.assertFalse(self.check(body=receipt, author="contributor")[0])
        self.assertFalse(self.check(body=receipt, head_repo="contributor/fwh")[0])
        self.assertFalse(self.check(body=receipt.replace("APPROVED", "PENDING"))[0])
        checker_body = receipt.replace("Affected surfaces: Android",
                                       "Affected surfaces: GitHub Actions")
        checker = ".github/workflows/governance-check.yml"
        self.assertTrue(self.check(body=checker_body, filename=checker)[0])
        self.assertFalse(self.check(body=checker_body.replace(HEAD, BASE), filename=checker)[0])
        self.assertFalse(self.check(body=checker_body, filename=checker, author="contributor")[0])
        self.assertFalse(self.check(body=checker_body, filename=checker, head_repo="contributor/fwh")[0])
        owner = {"user": {"login": "owner"}, "author_association": "OWNER",
                 "body": f"APPROVE LEVEL 3 MERGE #123 {HEAD}"}
        self.assertTrue(self.check(body=checker_body, filename=checker, comments=[owner])[0])
        renamed_checker = [{"filename": "notes.yml", "previous_filename": checker,
                            "status": "renamed", "additions": 0, "deletions": 0}]
        self.assertTrue(self.check(body=checker_body, file_changes=renamed_checker)[0])
        self.assertFalse(self.check(body=checker_body.replace(HEAD, BASE), file_changes=renamed_checker)[0])
        self.assertFalse(self.check(body=checker_body.replace("Level 3", "Level 2")
                                    .replace("Level 2 merge approval: APPROVED", "Level 3 merge approval: N/A"),
                                    file_changes=renamed_checker)[0])

    def test_protected_removal_requires_review(self):
        for item in [
            {"filename": "app/src/main/X.java", "status": "removed",
             "deletions": 1, "additions": 0, "patch": "-class X {}"},
            {"filename": "notes.txt", "previous_filename": "tests/important.py",
             "status": "renamed", "additions": 0, "deletions": 0},
            {"filename": "tests/example.py", "status": "modified",
             "deletions": 1, "additions": 0, "patch": "-def test_recovery():"},
            {"filename": "tests/example.py", "status": "modified",
             "deletions": 1, "additions": 0},
            {"filename": "tests/example.test.js", "status": "modified",
             "deletions": 1, "additions": 0, "patch": "-test('protected behavior', () => {});"},
        ]:
            ok, output = self.check(file_changes=[item])
            self.assertFalse(ok, output)
            self.assertIn("Protected file or test coverage removal requires Level 3 review", output)
        self.assertTrue(self.check(filename="tests/example.py",
                                   line="def test_added_coverage():")[0])

    def test_platform_maintenance_cannot_include_business_paths(self):
        body = (BODY.replace("Level 2", "Level 3")
                .replace("Affected surfaces: Android", "Affected surfaces: GitHub Actions, Android")
                .replace("Level 3 merge approval: N/A", "Level 3 merge approval: APPROVED")
                .replace("Construction task: 5E-T02", "Construction task: N/A")
                .replace("FWH-F05 / FWH-AC2", "FWH-PLATFORM / FWH-AC2")
                .replace("Finish the normal guarded cleanup feature",
                         "Preserve FWH-F05 coverage while deduplicating CI"))
        comments = [{"user": {"login": "owner"}, "author_association": "OWNER",
                     "body": f"APPROVE LEVEL 3 MERGE #123 {HEAD}"}]
        self.assertTrue(self.check(body=body, filename=".github/workflows/android-ci.yml",
                                   comments=comments)[0])
        self.assertFalse(self.check(body=body, filename="app/src/main/X.java",
                                    comments=comments)[0])
        self.assertFalse(self.check(body=body, filename="tests/dashboard/feature.test.js",
                                    comments=comments)[0])
        self.assertFalse(self.check(body=body, filename=".github/workflows/android-ci.yml")[0])

    def test_health_delivery_maintenance_is_exact_and_level3(self):
        body = (BODY.replace("completion-check-example", "fwh-health-batch-2")
                .replace("Level 2", "Level 3")
                .replace("Affected surfaces: Android", "Affected surfaces: Supabase delivery")
                .replace("Level 3 merge approval: N/A", "Level 3 merge approval: APPROVED")
                .replace("Construction task: 5E-T02", "Construction task: N/A")
                .replace("FWH-F05 / FWH-AC2", "FWH-PLATFORM / FWH-AC1")
                .replace("Finish the normal guarded cleanup feature",
                         "Preserve FWH-F04 delivery while retiring completed TEST pins"))
        comments = [{"user": {"login": "owner"}, "author_association": "OWNER",
                     "body": f"APPROVE LEVEL 3 MERGE #123 {HEAD}"}]
        files = [
            {"filename": name, "status": "modified", "additions": 0,
             "deletions": 1, "patch": "-obsolete"}
            for name in ("supabase/functions/client-delivery/index.ts",
                         "tests/functions/client-delivery-hosted-cutover-off.test.mjs")
        ]
        self.assertTrue(self.check(body=body, file_changes=files, comments=comments)[0])
        self.assertFalse(self.check(body=body, file_changes=files)[0])
        self.assertFalse(self.check(body=body.replace("fwh-health-batch-2", "unrelated"),
                                    file_changes=files, comments=comments)[0])
        self.assertFalse(self.check(body=body.replace("Work lane: FINISH", "Work lane: ACTIVATE"),
                                    file_changes=files, comments=comments)[0])
        self.assertFalse(self.check(body=body, file_changes=files[:1], comments=comments)[0])
        for extra in ("supabase/migrations/change.sql", "dashboard/app.js",
                      "supabase/functions/client-delivery/handler.mjs"):
            self.assertFalse(self.check(body=body, comments=comments, file_changes=files + [
                {"filename": extra, "status": "modified", "additions": 1,
                 "deletions": 0, "patch": "+unrelated"}])[0])
        self.assertFalse(self.check(body=body, comments=comments, file_changes=[
            {**files[0], "status": "renamed", "previous_filename": "dashboard/app.js"},
            files[1]])[0])
        self.assertFalse(self.check(body=body, comments=comments, file_changes=files,
                                    author="contributor")[0])
        self.assertFalse(self.check(body=body, comments=comments, file_changes=files,
                                    head_repo="contributor/fwh")[0])
        self.assertFalse(self.check(body=body.replace("Level 3", "Level 2").replace(
            "Level 2 merge approval: APPROVED", "Level 3 merge approval: N/A"),
                                    file_changes=files, comments=comments)[0])

    def test_ci_runs_full_suites_on_pr_and_main_only(self):
        workflows = Path(".github/workflows")
        for name in ("android-ci.yml", "dashboard-ci.yml", "database-ci.yml"):
            source = (workflows / name).read_text()
            triggers = source.split("jobs:", 1)[0]
            self.assertIn("  pull_request:", triggers)
            self.assertIn("  push:", triggers)
            self.assertIn("main", triggers)
            self.assertNotIn("feat/**", triggers)
            self.assertNotIn("fix/**", triggers)
            self.assertNotIn("paths:", triggers)
        android = (workflows / "android-ci.yml").read_text()
        self.assertEqual(android.count("run: gradle :app:testDebugUnitTest"), 1)
        self.assertNotIn("testDebugUnitTest --tests", android)
        self.assertIn("gradle :app:assembleDebug", android)
        self.assertIn("Verify stable Team test APK signer", android)
        self.assertIn("Build evidence-preserving recovery APK", android)
        dashboard = (workflows / "dashboard-ci.yml").read_text()
        self.assertIn("node --test tests/dashboard/*.test.js", dashboard)
        self.assertNotIn("node --test tests/dashboard/job-workspace.test.js", dashboard)
        self.assertIn("node tests/dashboard/browser/workspace.cjs", dashboard)

    def test_new_or_invalidated_evidence(self):
        for declaration, expected in [
            ("FWH-AC2: repeat old test", False),
            ("FWH-AC2: NEW: first observed deletion", True),
            ("FWH-AC2: INVALIDATED: repeat", False),
            ("FWH-AC2: INVALIDATED: journal; Prior evidence: #104; Changed boundary: observed contradictory journal", True),
        ]:
            with self.subTest(declaration=declaration):
                self.assertEqual(self.check(body=BODY.replace("evidence: NONE", "evidence: " + declaration))[0], expected)

    def test_closeout_and_blocked_transition(self):
        after = roadmap("COMPLETE", "ACTIVE", "5E-T03")
        filename = "docs/ROADMAP.md"
        body = BODY.replace("Change level: Level 2", "Change level: Level 1")
        self.assertFalse(self.check(body=body, filename=filename, after=after)[0])
        cited = body.replace("## Evidence", "- Activation evidence: PASS: 5E-T02 enabled, #129\n- Acceptance evidence: PASS: 5E-T02 observed result, docs/record.md\n\n## Evidence")
        self.assertTrue(self.check(body=cited, filename=filename, after=after)[0])
        self.assertFalse(self.check(body=cited.replace("PASS: 5E-T02 enabled", "PENDING: 5E-T02 disabled"),
                                    filename=filename, after=after)[0])
        blocked = roadmap("BLOCKED", "ACTIVE", "5E-T03")
        self.assertFalse(self.check(body=body, filename=filename, after=blocked)[0])
        stated = body.replace("## Evidence", "- Construction blocker: verified external outage\n- Resume condition: provider recovers\n\n## Evidence")
        self.assertTrue(self.check(body=stated, filename=filename, after=blocked)[0])

if __name__ == "__main__":
    unittest.main()
