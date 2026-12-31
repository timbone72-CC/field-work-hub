"""Exercise the actual Android scope decision embedded in the existing CI workflow."""
import pathlib
import textwrap
import unittest

workflow = pathlib.Path(".github/workflows/android-ci.yml").read_text()
source = textwrap.dedent(workflow.split("python3 - <<'PY'\n", 1)[1].split("\n          PY", 1)[0])
namespace = {"__name__": "test_scope"}
exec(compile(source, "android-ci.yml", "exec"), namespace)
reusable = namespace["reusable"]
BASE = "a" * 40
GOOD = dict(head_sha=BASE, head_branch="main", event="push", status="completed",
            conclusion="success", path=".github/workflows/android-ci.yml")

class AndroidScope(unittest.TestCase):
    def test_only_reviewed_independent_paths_with_exact_main_evidence(self):
        for path in ("docs/ROADMAP.md", "dashboard/styles.css"):
            self.assertTrue(reusable("pull_request", [("M", path)], [GOOD], BASE))
        self.assertTrue(reusable("pull_request", [("M", "docs/ROADMAP.md"),
                                                 ("M", "dashboard/styles.css")], [GOOD], BASE))

    def test_backend_node_test_only_changes_reuse_android_evidence(self):
        path = "tests/functions/client-delivery-hosted-cutover-off.test.mjs"
        self.assertTrue(reusable("pull_request", [("M", path)], [GOOD], BASE))
        self.assertFalse(reusable("pull_request", [("M", path)], [], BASE))
        for other in ("supabase/functions/client-delivery/index.ts",
                      "supabase/migrations/new.sql", "app/build.gradle",
                      "tests/functions/helper.mjs", "tests/functions/nested/a.test.mjs",
                      ".github/workflows/dashboard-ci.yml"):
            self.assertFalse(reusable("pull_request", [("M", path), ("M", other)], [GOOD], BASE))
        for status in ("A", "D", "T", "R100"):
            self.assertFalse(reusable("pull_request", [(status, path)], [GOOD], BASE))

    def test_full_when_scope_unknown_or_runtime_sensitive(self):
        for path in ("app/src/main/AndroidManifest.xml", "app/build.gradle",
                     "dashboard/app.js", "supabase/functions/client-delivery/index.ts",
                     "supabase/migrations/new.sql", ".github/workflows/android-ci.yml",
                     "tests/ci/test_android_ci_scope.py", "TESTING_CONTRACT.md", "unknown"):
            self.assertFalse(reusable("pull_request", [("M", "docs/ROADMAP.md"),
                                                      ("M", path)], [GOOD], BASE))
        for status in ("A", "D", "T", "R100"):
            self.assertFalse(reusable("pull_request", [(status, "dashboard/styles.css")], [GOOD], BASE))
        self.assertFalse(reusable("pull_request", [], [GOOD], BASE))

    def test_full_when_prior_evidence_missing_or_wrong(self):
        changes = [("M", "docs/ROADMAP.md")]
        self.assertFalse(reusable("pull_request", changes, [], BASE))
        for field, value in (("head_sha", "b"*40), ("head_branch", "topic"),
                             ("event", "pull_request"), ("status", "in_progress"),
                             ("conclusion", "failure"), ("path", ".github/workflows/other.yml")):
            self.assertFalse(reusable("pull_request", changes, [dict(GOOD, **{field: value})], BASE))

    def test_main_and_release_always_full(self):
        for event in ("push", "workflow_dispatch", "pull_request_target"):
            self.assertFalse(reusable(event, [("M", "docs/ROADMAP.md")], [GOOD], BASE))


def component_scope(name):
    path = f".github/workflows/{name}-ci.yml"
    text = pathlib.Path(path).read_text()
    script = textwrap.dedent(text.split("python3 - <<'PY'\n", 1)[1].split("\n          PY", 1)[0])
    ns = {"__name__": "test_scope"}
    exec(compile(script, path, "exec"), ns)
    return ns["reusable"], dict(GOOD, path=path), text


class DatabaseAndDashboardScope(unittest.TestCase):
    def test_reviewed_independent_paths_only(self):
        for component, allowed in (
            ("database", ("docs/ROADMAP.md", "dashboard/styles.css", "tests/functions/example.test.mjs")),
            ("dashboard", ("docs/ROADMAP.md",)),
        ):
            decide, good, _ = component_scope(component)
            for path in allowed:
                with self.subTest(component=component, path=path):
                    self.assertTrue(decide("pull_request", [("M", path)], [good], BASE))
                    for status in ("A", "D", "T", "R100"):
                        self.assertFalse(decide("pull_request", [(status, path)], [good], BASE))
            self.assertTrue(decide("pull_request", [("M", p) for p in allowed], [good], BASE))
            for path in ("app/src/main/AndroidManifest.xml", "app/build.gradle",
                         "dashboard/app.js", "supabase/functions/client-delivery/index.ts",
                         "supabase/migrations/new.sql", "tests/supabase/phase_5_access_gate.sql",
                         "tests/functions/helper.mjs", "tests/functions/nested/a.test.mjs",
                         ".github/workflows/android-ci.yml", ".github/workflows/database-ci.yml",
                         ".github/workflows/dashboard-ci.yml", "TESTING_CONTRACT.md",
                         "tests/ci/test_android_ci_scope.py", "unknown"):
                self.assertFalse(decide("pull_request", [("M", "docs/ROADMAP.md"),
                                                       ("M", path)], [good], BASE))
            self.assertFalse(decide("pull_request", [], [good], BASE))
        decide, good, _ = component_scope("dashboard")
        for path in ("dashboard/styles.css", "tests/functions/example.test.mjs"):
            self.assertFalse(decide("pull_request", [("M", path)], [good], BASE))

    def test_main_or_missing_or_ineligible_evidence_always_runs_full(self):
        for component in ("database", "dashboard"):
            decide, good, _ = component_scope(component)
            changes = [("M", "docs/ROADMAP.md")]
            self.assertFalse(decide("pull_request", changes, [], BASE))
            for field, value in (("head_sha", "b"*40), ("head_branch", "topic"),
                                 ("event", "pull_request"), ("status", "in_progress"),
                                 ("conclusion", "failure"), ("path", ".github/workflows/other.yml")):
                self.assertFalse(decide("pull_request", changes, [dict(good, **{field: value})], BASE))
            for event in ("push", "workflow_dispatch", "pull_request_target"):
                self.assertFalse(decide(event, changes, [good], BASE))

    def test_expensive_steps_are_conditional_but_current_checks_remain(self):
        for component, expensive, retained in (
            ("database", ("Apply every authoritative migration in order",
                          "Run controlled authority, replay and projection gates",
                          "Verify real two-connection mutation races",
                          "Verify nonretryable conflicts through disposable PostgREST 14.5"),
             ("Guard private review bucket configuration (source only)",)),
            ("dashboard", ("Test automatic Admin updates and session races",
                           "Verify trusted private photo bytes and failure handling",
                           "Validate read-only real Storage provider gate without secrets or external calls",
                           "Install isolated browser test runtime",
                           "Verify compact workspace in disposable desktop and mobile browsers"),
             ("Verify permanent-functionality governance (offline)",
              "Enforce active Phase 5/6 handoff size (24 KiB)",
              "Verify exact dashboard release packaging",
              "Preserve reversible, undeployed Admin preview bundle as CI evidence",
              "Upload admin dashboard")),
        ):
            _, _, workflow = component_scope(component)
            for name in expensive:
                self.assertIn(f"      - name: {name}\n        if: steps.scope.outputs.run_full != 'false'\n", workflow)
            for name in retained:
                step = workflow.split(f"      - name: {name}\n", 1)[1].split("\n      - ", 1)[0]
                self.assertNotIn("steps.scope.outputs.run_full", step)
