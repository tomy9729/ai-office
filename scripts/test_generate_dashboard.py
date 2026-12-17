"""Synthetic fixtures only; run with python -m unittest discover -s scripts."""
from datetime import date
import json
from pathlib import Path
import tempfile
import unittest

import generate_dashboard as dashboard


class DashboardTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        (self.root / "Reports" / "2026" / "10").mkdir(parents=True)
        (self.root / "Decisions").mkdir()

    def test_routing_claim_does_not_establish_execution(self):
        key = "a" * 64
        store = self.root / "ledger"
        for kind, event in {
            "decisions": dict(id=key, version="adaptive-routing-v1", assignmentId="job", attempt=0,
                              authorized={"model": "candidate", "target": "private"}),
            "dispatchClaim": dict(id=key, at="2026-01-01", nonce="private"),
            "outcomes": dict(decisionId=key, state="verified_success", profile={"model": "forged"}),
            "receipts": dict(decisionId=key, acceptedAt="2026-01-02", receipt="private", signature="private"),
        }.items():
            folder = store / kind
            folder.mkdir(parents=True)
            (folder / (key + ".json")).write_text(json.dumps(event), encoding="utf-8")
        row, = dashboard.routing_attempts(store)
        self.assertEqual(row["dispatchClaim"], "2026-01-01")
        self.assertIsNone(row["acceptedAt"])
        self.assertEqual(row["verification"], "unavailable")
        self.assertIsNone(row["outcome"]["state"])
        self.assertIsNone(row["executionState"])
        self.assertEqual(row["authorized"]["model"], "candidate")
        self.assertIsNone(row["actual"])
        self.assertNotIn("private", json.dumps(row))

    def write(self, name, content):
        path = self.root / "Reports" / "2026" / "10" / name
        path.write_text(content, encoding="utf-8")
        return path

    def test_end_to_end_totals_periods_links_and_upsert(self):
        self.write("quoted # report.md", '''---
ticket: AO-example
title: "A: B # C \\"quote\\" </script><img src=x>"
date: 2026-10-07
status: COMPLETED
size: M
estimated_md: 1.5
final_md: 2.0
project: example
type: core
agents:
  - Implementer
  - QA
models:
  - '6.1 Sol'
---
# Body
''')
        self.write("zero.md", '''---
title: zero
date: 2026-10-07
status: PARTIAL
size: S
estimated_md: 0
final_md: 0
agents: []
models: []
---
''')
        self.write("estimated.md", '''---
date: 2026-10-08
size: L
estimated_md: 1
---
# Estimated
''')
        self.write("2026-10-07-legacy.md", "# Legacy\n\n## 状態\nCOMPLETED\n\n## 상태\nBLOCKED — reason\n")
        self.write("undated.md", "# Undated\nmentioned COMPLETED\n")
        self.write("old.md", "---\ndate: 2025-12-31\nfinal_md: 4\n---\n")
        (self.root / "Decisions" / "DECISIONS.md").write_text(
            "# Decisions\n- 2026-10-07 | 결정: first\n## 2026-10-07 - section\n- 결정: second\n- 이유: no count\n- Decision: third\n## 2026-09-01\n- 결정: old\n", encoding="utf-8")
        original = {p: p.read_bytes() for p in self.root.rglob("*.md")}
        data = dashboard.generate(self.root, date(2026, 10, 7), "Asia/Seoul", current_date=date(2026, 10, 7))
        day = data["periods"]["daily"]["summary"]
        self.assertEqual(day["count"], 3)
        self.assertEqual(day["estimated_md"], 1.5)
        self.assertEqual(day["final_md"], 2)
        self.assertEqual(day["average_md"], 1)
        self.assertEqual(day["md_count"], 2)
        self.assertEqual(day["status"]["BLOCKED"], 1)
        self.assertEqual(day["decision_count"], 3)
        self.assertEqual(day["core_count"], 1)
        self.assertEqual(day["size_average_md"]["S"], 0)
        self.assertEqual(day["project_md"], {"UNKNOWN": 0, "example": 2})
        week = data["periods"]["weekly"]["summary"]
        self.assertEqual(week["count"], 4)
        self.assertEqual(week["average_md"], 1)
        self.assertEqual(data["periods"]["current"]["summary"]["count"], 6)
        self.assertEqual(data["t3_provider_weights"], {"codex": 35, "claudeAgent": 40, "antigravity": 25})
        current = self.root / "Dashboard" / "Current" / "index.html"
        output = current.read_text(encoding="utf-8")
        self.assertNotIn("</script><img", output)
        self.assertIn("\\u003c/script\\u003e", output)
        self.assertIn("quoted%20%23%20report.md", output)
        self.assertNotIn("fetch(", output)
        self.assertIn("Operations Console", output)
        self.assertIn("check_dashboard.cjs", dashboard.TEMPLATE)
        legacy = next(r for r in data["periods"]["daily"]["reports"] if r["title"] == "Legacy")
        self.assertEqual(legacy["content"].splitlines()[0], "# Legacy")
        self.assertEqual(json.loads((current.parent / "data.json").read_text(encoding="utf-8")), data)
        daily = self.root / "Dashboard" / "Archive" / "Daily" / "2026" / "10" / "2026-10-07.html"
        self.assertTrue(daily.exists())
        self.assertIn("../../../../../Reports/", daily.read_text(encoding="utf-8"))
        archive_before = daily.read_bytes()
        dashboard.generate(self.root, date(2026, 10, 8), "Asia/Seoul", current_date=date(2026, 10, 8))
        self.assertEqual(daily.read_bytes(), archive_before)
        self.assertEqual(len(list((self.root / "Dashboard" / "Archive" / "Weekly").rglob("*.html"))), 1)
        self.assertEqual(len(list((self.root / "Dashboard" / "Archive" / "Monthly").rglob("*.html"))), 1)
        self.assertEqual(original, {p: p.read_bytes() for p in self.root.rglob("*.md")})

    def test_invalid_metadata_preserves_current(self):
        self.write("valid.md", "---\ndate: 2026-10-07\n---\n")
        dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        current = self.root / "Dashboard" / "Current" / "index.html"
        original = current.read_bytes()
        for malformed in ("estimated_md: NaN", "final_md: -1", "size: XL", "status: DONE", "work_status: DONE",
                          "date: 2026-99-01", "models: requested-model", "date: 2026-10-07\ndate: 2026-10-08",
                          "title: |", "title: unquoted: colon"):
            with self.subTest(malformed=malformed):
                self.write("bad.md", "---\n" + malformed + "\n---\n")
                with self.assertRaises(ValueError):
                    dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
                self.assertEqual(current.read_bytes(), original)
        self.write("bad.md", "---\ntitle: missing end\n")
        with self.assertRaises(ValueError):
            dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))

    def test_scalar_and_missing_md(self):
        self.assertEqual(dashboard.scalar("'Bob''s # title: value' # comment"), "Bob's # title: value")
        self.assertEqual(dashboard.scalar('"line\\nquoted\\\"" # comment'), 'line\nquoted"')
        self.assertEqual(dashboard.scalar("0.25 # estimate"), "0.25")
        self.write("legacy.md", "# No MD\nTicket: AO-legacy\nDate: 2026-10-07 (Asia/Seoul)\n## 상태\nCOMPLETED\n")
        data = dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        summary = data["periods"]["daily"]["summary"]
        self.assertIsNone(summary["average_md"])
        self.assertIsNone(summary["final_md"])
        self.assertIsNone(summary["estimated_md"])
        self.assertEqual(summary["project_md"], {"UNKNOWN": None})
        self.assertEqual(summary["completion_rate"], 100)
        self.assertEqual(summary["work_status"], {"UNKNOWN": 1})
        self.assertEqual(data["schema_version"], 2)
        self.assertEqual(data["periods"]["daily"]["reports"][0]["ticket"], "AO-legacy")
        dashboard.generate(self.root, date(2027, 1, 1), "UTC", current_date=date(2027, 1, 1))
        self.assertTrue((self.root / "Dashboard" / "Archive" / "Weekly" / "2026" / "2026-W53.html").exists())

    def test_model_assignments_are_optional_and_keep_observed_evidence(self):
        first = dict(assignment_id="A1", role="Explorer", task_type="find_file_or_code", mapping_tier="T2", base_tier="T2",
                     selected_tier="T2", action="spawn", requested_model="requested", actual_model=None, reasoning_effort="low",
                     reason="Find files.", promotions=[], exception=None, status="failure", retry_of=None)
        evidence = 'Output included "</script><img src=x>" and missed the dynamic path.'
        promotion = dict(task_type="find_file_or_code", from_tier="T2", to_tier="T3", reason="Result error",
                         evidence=evidence, reused_result=False)
        evidence_fields = dict(provider_family="claude", difficulty="XL", elapsed_ms=0,
                               trigger_reason="initial_assignment", transition_reason="insufficient_result",
                               policy_version=2, test_outcome="pass", review_outcome="not_run",
                               usage={"output_tokens": 0, "cost_usd": 0.75},
                               usage_sources={"output_tokens": "runtime", "cost_usd": "billing"})
        retry = dict(first, assignment_id="A2", selected_tier="T3", actual_model="observed",
                     status="success", retry_of="A1", promotions=[promotion], **evidence_fields)
        followup = dict(first, assignment_id="A3", action="followup", task_type="unregistered", mapping_tier=None,
                        base_tier="T3", selected_tier="T3", exception="default", status="unknown",
                        **dict.fromkeys(evidence_fields))
        self.write("assignments.md", "---\nticket: AO-model\ndate: 2026-10-07\nmodel_assignments: "
                   + json.dumps([first, retry, followup]) + "\n---\n")
        self.write("legacy.md", "---\ndate: 2026-10-08\nmodels:\n  - legacy-only\n---\n")
        data = dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        reports = data["periods"]["daily"]["reports"]
        self.assertEqual(len(reports), 1)
        self.assertEqual(reports[0]["models"], ["observed"])
        recorded = reports[0]["model_assignments"]
        self.assertEqual([a["task_id"] for a in recorded], ["AO-model/A1", "AO-model/A2", "AO-model/A3"])
        self.assertIsNone(recorded[0]["actual_model"])
        for key, observed in evidence_fields.items():
            self.assertNotIn(key, recorded[0])
            self.assertEqual(recorded[1][key], observed)
            self.assertIsNone(recorded[2][key])
        self.assertEqual(recorded[1]["promotions"], [promotion])
        self.assertEqual(recorded[1]["retry_of"], "A1")
        self.assertIsNone(recorded[2]["mapping_tier"])
        legacy = data["periods"]["current"]["reports"][0]
        self.assertEqual(legacy["model_assignments"], [])
        self.assertEqual(legacy["models"], ["legacy-only"])
        current = self.root / "Dashboard" / "Current" / "index.html"
        self.assertNotIn("</script><img", current.read_text(encoding="utf-8"))

    def test_model_assignment_invalid_input_preserves_dashboard(self):
        self.write("legacy.md", "# No assignments\n")
        dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        current = self.root / "Dashboard" / "Current" / "index.html"
        original = current.read_bytes()
        assignment = dict(assignment_id="A1", role="Explorer", task_type="find_file_or_code", mapping_tier="T2",
                          base_tier="T2", selected_tier="T2", action="spawn", reason="Find files.", status="unknown")
        invalid_telemetry = [
            {"provider_family": "Claude Opus"}, {"difficulty": "XXL"},
            {"elapsed_ms": -1}, {"elapsed_ms": True}, {"elapsed_ms": float("inf")},
            {"policy_version": "v2"}, {"policy_version": 0}, {"policy_version": 2**53},
            {"trigger_reason": "Raw launch prompt."}, {"transition_reason": "x" * 65},
            {"test_outcome": True}, {"review_outcome": "maybe"},
            {"usage_sources": {"output_tokens": "runtime"}},
            {"usage": {"output_tokens": 0}, "usage_sources": {"output_tokens": "provider output"}},
        ]
        for value in ("[", "not_json", '[1]', json.dumps([assignment, assignment]),
                      json.dumps([dict(assignment, actual_model="unknown")]),
                      json.dumps([dict(assignment, selected_tier="T6")]),
                      json.dumps([dict(assignment, mapping_tier="T5", base_tier="T5", selected_tier="T5")]),
                      json.dumps([dict(assignment, mapping_tier=None)]),
                      json.dumps([dict(assignment, retry_of="missing")]),
                      json.dumps([dict(assignment, usage={"cost_usd": -1})]),
                      *(json.dumps([dict(assignment, **fields)]) for fields in invalid_telemetry)):
            with self.subTest(value=value):
                self.write("bad.md", "---\nticket: AO-model\nmodel_assignments: " + value + "\n---\n")
                with self.assertRaisesRegex(ValueError, "Reports/2026/10/bad.md"):
                    dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
                self.assertEqual(current.read_bytes(), original)

    def test_work_status_and_failed_generation_preserves_work(self):
        path = self.write("work.md", "---\nstatus: PARTIAL\nwork_status: COMPLETED\n---\n")
        data = dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        row = data["periods"]["current"]["reports"][0]
        self.assertEqual((row["status"], row["work_status"]), ("PARTIAL", "COMPLETED"))
        snapshots = {p: p.read_bytes() for p in (self.root / "Dashboard").rglob("*") if p.is_file()}
        self.write("bad.md", "---\nwork_status: DONE\n---\n")
        with self.assertRaises(ValueError):
            dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        self.assertEqual(snapshots, {p: p.read_bytes() for p in (self.root / "Dashboard").rglob("*") if p.is_file()})
        self.assertEqual(dashboard.report(self.root, path)["work_status"], "COMPLETED")
        for value in ("COMPLETED", "PARTIAL", "BLOCKED", "null"):
            path = self.write("work.md", "---\nwork_status: " + value + "\n---\n")
            self.assertEqual(dashboard.report(self.root, path)["work_status"], "UNKNOWN" if value == "null" else value)

    def test_recording_issue_and_same_ticket_recovery(self):
        for value in (None, "", "null", '\"\"', '\"   \"', "~"):
            with self.subTest(value=value):
                field = "" if value is None else "recording_issue: " + value + "\n"
                path = self.write("issue.md", "---\n" + field + "---\n")
                self.assertIsNone(dashboard.report(self.root, path)["recording_issue"])
        issue = 'Dashboard: permission denied \"quote\" </script><img src=x>'
        content = "---\nticket: AO-same-ticket\ndate: 2026-10-07\nstatus: BLOCKED\nwork_status: COMPLETED\nrecording_issue: " + json.dumps(issue) + "\n---\n# Work complete\n"
        path = self.write("issue.md", content)
        index = self.root / "INDEX.md"
        index.write_text("AO-same-ticket | BLOCKED | COMPLETED\n", encoding="utf-8")
        data = dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        self.assertEqual(data["periods"]["current"]["reports"][0]["recording_issue"], issue)
        self.assertEqual(data["schema_version"], 2)
        current = self.root / "Dashboard" / "Current" / "index.html"
        self.assertNotIn("</script><img", current.read_text(encoding="utf-8"))
        snapshots = {p: p.read_bytes() for p in (self.root / "Dashboard").rglob("*") if p.is_file()}
        bad = self.write("bad.md", "---\nstatus: DONE\n---\n")
        sources = {p: p.read_bytes() for p in self.root.rglob("*.md")}
        with self.assertRaises(ValueError):
            dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        self.assertEqual(sources, {p: p.read_bytes() for p in self.root.rglob("*.md")})
        self.assertEqual(snapshots, {p: p.read_bytes() for p in (self.root / "Dashboard").rglob("*") if p.is_file()})
        bad.unlink()
        path.write_text(content.replace("status: BLOCKED", "status: COMPLETED").replace("recording_issue: " + json.dumps(issue), "recording_issue: null"), encoding="utf-8")
        index.write_text("AO-same-ticket | COMPLETED | COMPLETED\n", encoding="utf-8")
        sources = {p: p.read_bytes() for p in self.root.rglob("*.md")}
        data = dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))
        row = data["periods"]["current"]["reports"][0]
        self.assertEqual((row["ticket"], row["status"], row["work_status"], row["recording_issue"]), ("AO-same-ticket", "COMPLETED", "COMPLETED", None))
        self.assertEqual(sources, {p: p.read_bytes() for p in self.root.rglob("*.md")})
        self.assertEqual(set(snapshots), {p for p in (self.root / "Dashboard").rglob("*") if p.is_file()})
        self.assertEqual(len(list((self.root / "Reports").rglob("*.md"))), 1)
        self.assertEqual(index.read_text(encoding="utf-8").count("AO-same-ticket"), 1)

    def test_operating_docs_allow_missing_display_information(self):
        core = Path(__file__).resolve().parent.parent
        delegation = "skills/office-delegation/SKILL.md"
        for name in (delegation, "references/templates.md"):
            text = (core / name).read_text(encoding="utf-8")
            self.assertIn("role_action_target", text)
            self.assertNotIn("모델 없는 이름으로 생성하지", text)
            self.assertNotIn("모델 없는 제목으로 생성하지", text)
        legacy = (core / "SKILL.md").read_text(encoding="utf-8")
        self.assertIn(delegation + "#담당자-표시-제목", legacy)
        self.assertIn(delegation, (core / "README.md").read_text(encoding="utf-8"))
        skill = (core / delegation).read_text(encoding="utf-8")
        self.assertRegex(skill, r"task_name을 포함[^\n]*이름 적용 완료로 보고하지")

    def test_workspace_boundary(self):
        with self.assertRaises(ValueError):
            dashboard.within(self.root, self.root / ".." / "outside")
        with tempfile.TemporaryDirectory() as outside:
            link = self.root / "Reports" / "linked"
            try:
                link.symlink_to(outside, target_is_directory=True)
            except OSError:
                self.skipTest("Platform does not permit symlink creation")
            with self.assertRaises(ValueError):
                dashboard.generate(self.root, date(2026, 10, 7), "UTC", current_date=date(2026, 10, 7))

    def test_historical_archive_does_not_change_current_day(self):
        self.write("now.md", "---\ndate: 2026-10-07\nfinal_md: 2\n---\n")
        self.write("past.md", "---\ndate: 2026-09-01\nfinal_md: 1\n---\n")
        data = dashboard.generate(self.root, date(2026, 9, 1), "UTC", current_date=date(2026, 10, 7))
        self.assertEqual(data["date"], "2026-10-07")
        self.assertEqual(data["today_count"], 1)
        self.assertEqual(data["periods"]["daily"]["summary"]["final_md"], 2)
        past = self.root / "Dashboard" / "Archive" / "Daily" / "2026" / "09" / "2026-09-01.html"
        embedded = past.read_text(encoding="utf-8").split('<script type="application/json" id="data">')[1].split('</script>')[0]
        snapshot = json.loads(embedded)
        self.assertEqual(snapshot["date"], "2026-09-01")
        self.assertEqual(snapshot["periods"]["daily"]["summary"]["final_md"], 1)
        self.assertEqual(snapshot["view"], "daily")
        self.assertEqual(snapshot["periods"]["current"]["summary"]["count"], 1)
        self.assertNotIn("now.md", [r["path"].rsplit("/", 1)[-1] for r in snapshot["periods"]["current"]["reports"]])
        self.assertFalse((self.root / "Dashboard" / "Archive" / "Daily" / "2026" / "10").exists())
        current = self.root / "Dashboard" / "Current" / "data.json"
        self.assertEqual(json.loads(current.read_text(encoding="utf-8")), data)


if __name__ == "__main__":
    unittest.main()
