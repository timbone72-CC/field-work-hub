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
